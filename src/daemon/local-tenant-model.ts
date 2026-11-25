import { readFile } from "node:fs/promises";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { ListenOptions } from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { parse, type ParseError } from "jsonc-parser";

type ProviderConfig = Parameters<ModelRuntime["registerProvider"]>[1];
type ChatModel = Extract<
  NonNullable<ProviderConfig["models"]>[number],
  { reasoning: boolean }
>;

export const LOCAL_MODEL_PROVIDER = "hudong-shared";
export const LOCAL_MODEL_SOCKET = "model.sock";
const COMPLETIONS_PATH = "/v1/chat/completions";
const MAX_REQUEST_BYTES = 16 * 1024 * 1024;
const MAX_IN_FLIGHT = 4;

export interface LocalModelManifest {
  providerName: string;
  model: ChatModel;
}

export interface LocalModelUpstream {
  manifest: LocalModelManifest;
  endpoint: URL;
  apiKey: string;
}

/** Load one explicit OpenAI-compatible model from the original local app. */
export async function loadLocalModelUpstream(
  env: NodeJS.ProcessEnv,
): Promise<LocalModelUpstream | undefined> {
  const source = env.HUDONG_TENANT_MODEL_SOURCE?.trim();
  if (!source) return undefined;
  const settings = await readConfig(source, "settings.json");
  const override = env.HUDONG_TENANT_MODEL?.trim().match(/^([^/]+)\/(.+)$/);
  if (env.HUDONG_TENANT_MODEL?.trim() && !override)
    throw new Error("Use provider/model for HUDONG_TENANT_MODEL.");
  const providerId = override?.[1] ?? settings.defaultProvider;
  const modelId = override?.[2] ?? settings.defaultModel;
  if (typeof providerId !== "string" || typeof modelId !== "string")
    throw new Error("Select a model in the shared local model configuration.");
  const models = await readConfig(source, "models.json");
  const provider = record(record(models.providers)[providerId]);
  const selected = Array.isArray(provider.models)
    ? provider.models.map(record).find((model) => model.id === modelId)
    : undefined;
  if (!selected || (selected.api ?? provider.api) !== "openai-completions") {
    throw new Error(
      "The selected local model must use the OpenAI-compatible chat API.",
    );
  }
  const endpoint = chatEndpoint(selected.baseUrl ?? provider.baseUrl);
  let apiKey: unknown;
  if (typeof provider.apiKey === "string")
    apiKey = env[provider.apiKey] ?? provider.apiKey;
  else {
    const auth = record((await readConfig(source, "auth.json"))[providerId]);
    if (auth.type === "api_key") apiKey = auth.key;
  }
  if (
    typeof apiKey !== "string" ||
    !apiKey.trim() ||
    apiKey.startsWith("!") ||
    /[^\x20-\x7e]/.test(apiKey)
  ) {
    throw new Error("The selected local model needs a configured API key.");
  }
  const model: ChatModel = {
    id: modelId,
    name: typeof selected.name === "string" ? selected.name : modelId,
    input:
      Array.isArray(selected.input) && selected.input.includes("image")
        ? ["text", "image"]
        : ["text"],
    reasoning: selected.reasoning === true,
    contextWindow: positiveInteger(selected.contextWindow, 128_000),
    maxTokens: positiveInteger(selected.maxTokens, 8_192),
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    compat: completionCompatibility(selected.compat),
  };
  return {
    manifest: {
      providerName:
        typeof provider.name === "string" ? provider.name : providerId,
      model,
    },
    endpoint,
    apiKey: apiKey.trim(),
  };
}

function completionCompatibility(raw: unknown): ChatModel["compat"] {
  const data = record(raw);
  const flags = [
    "supportsStore",
    "supportsDeveloperRole",
    "supportsReasoningEffort",
    "supportsUsageInStreaming",
    "requiresReasoningContentOnAssistantMessages",
    "requiresToolResultName",
    "requiresAssistantAfterToolResult",
    "supportsStrictMode",
    "supportsMidConvoSystemMessages",
  ] as const;
  return {
    ...Object.fromEntries(
      flags
        .filter((flag) => typeof data[flag] === "boolean")
        .map((flag) => [flag, data[flag]]),
    ),
    ...(data.maxTokensField === "max_tokens" ||
    data.maxTokensField === "max_completion_tokens"
      ? { maxTokensField: data.maxTokensField }
      : {}),
    ...(data.thinkingFormat === "deepseek"
      ? { thinkingFormat: "deepseek" as const }
      : {}),
  };
}

function chatEndpoint(value: unknown): URL {
  if (typeof value !== "string")
    throw new Error("The selected local model has no API endpoint.");
  const url = new URL(value);
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "The local model endpoint must use HTTPS or loopback HTTP.",
    );
  }
  url.pathname = url.pathname.replace(/\/+$/, "") + "/chat/completions";
  return url;
}

async function readConfig(
  root: string,
  name: string,
): Promise<Record<string, unknown>> {
  const source = await readFile(path.join(root, name), "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return "{}";
    },
  );
  const errors: ParseError[] = [];
  const value: unknown = parse(source, errors, { allowTrailingComma: true });
  if (errors.length)
    throw new Error("The shared local model configuration is invalid.");
  return record(value);
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : fallback;
}

/** Host-side egress. Each worker can reach only its relay's fixed model and route. */
export async function startLocalModelRelay(
  socketPath: string,
  upstream: LocalModelUpstream,
) {
  let active = 0;
  const server = http.createServer({ requestTimeout: 30_000 }, (req, res) => {
    if (req.method !== "POST" || req.url !== COMPLETIONS_PATH)
      return problem(res, 404, "Unknown model route.");
    if (active >= MAX_IN_FLIGHT)
      return problem(
        res,
        429,
        "Too many simultaneous requests for this workspace model.",
      );
    active++;
    const aborter = new AbortController();
    res.once("close", () => aborter.abort());
    void complete(
      req,
      res,
      upstream,
      AbortSignal.any([aborter.signal, AbortSignal.timeout(240_000)]),
    )
      .catch(() => {
        if (res.headersSent) res.destroy();
        else problem(res, 503, "The shared model could not be reached.");
      })
      .finally(() => {
        active--;
      });
  });
  await listen(server, { path: socketPath });
  return { close: () => stop(server) };
}

async function complete(
  req: IncomingMessage,
  res: ServerResponse,
  upstream: LocalModelUpstream,
  signal: AbortSignal,
): Promise<void> {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json")
    return problem(res, 415, "Send a JSON model request.");
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > MAX_REQUEST_BYTES) {
      req.resume();
      return problem(res, 413, "The model request is too large.");
    }
    chunks.push(chunk as Buffer);
  }
  const body = Buffer.concat(chunks).toString("utf8");
  let request: Record<string, unknown>;
  try {
    request = record(JSON.parse(body));
  } catch {
    return problem(res, 400, "Invalid model request.");
  }
  if (
    request.model !== upstream.manifest.model.id ||
    !Array.isArray(request.messages)
  )
    return problem(res, 400, "This workspace model request is not supported.");

  const result = await fetch(upstream.endpoint, {
    method: "POST",
    body: JSON.stringify(request),
    signal,
    redirect: "error",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${upstream.apiKey}`,
    },
  });
  if (!result.ok) {
    await result.body?.cancel();
    const retry = result.headers.get("retry-after");
    if (retry && !res.destroyed) res.setHeader("retry-after", retry);
    return problem(res, result.status, failureMessage(result.status));
  }
  if (!result.body || res.destroyed) {
    await result.body?.cancel();
    return problem(res, 502, "The shared model returned no response.");
  }
  res.writeHead(result.status, {
    "content-type": result.headers.get("content-type") ?? "application/json",
    "cache-control": "no-store",
  });
  await pipeline(
    Readable.fromWeb(result.body as Parameters<typeof Readable.fromWeb>[0]),
    res,
    { signal },
  );
}

function failureMessage(status: number): string {
  if (status === 401 || status === 403)
    return "The shared model account was not authorized.";
  if (status === 402)
    return "The shared model account has insufficient credits.";
  if (status === 429)
    return "The shared model is rate limited. Try again shortly.";
  if (status === 503)
    return "The shared model is temporarily unavailable or overloaded.";
  return `The shared model returned HTTP ${status}.`;
}

/** A loopback address for the model SDK, inside the worker's own network namespace. */
export async function startWorkspaceModelBridge(socketPath: string) {
  const server = http.createServer((req, res) => {
    if (req.method !== "POST" || req.url !== COMPLETIONS_PATH)
      return problem(res, 404, "Unknown model route.");
    const outbound = http.request(
      {
        socketPath,
        method: "POST",
        path: COMPLETIONS_PATH,
        headers: {
          "content-type": req.headers["content-type"] ?? "application/json",
          ...(req.headers["content-length"]
            ? { "content-length": req.headers["content-length"] }
            : {}),
        },
      },
      (result) => {
        res.writeHead(result.statusCode ?? 502, {
          "content-type": result.headers["content-type"] ?? "application/json",
          ...(result.headers["retry-after"]
            ? { "retry-after": result.headers["retry-after"] }
            : {}),
        });
        result.on("error", () => res.destroy());
        result.pipe(res);
      },
    );
    res.once("close", () => outbound.destroy());
    outbound.on("error", () => {
      if (res.headersSent) res.destroy();
      else problem(res, 503, "The local model relay is unavailable.");
    });
    req.pipe(outbound);
  });
  await listen(server, { host: "127.0.0.1", port: 0 });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Local model bridge address was not assigned.");
  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    close: () => stop(server),
  };
}

async function listen(
  server: http.Server,
  options: ListenOptions,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options, resolve);
  });
}

function stop(server: http.Server): void {
  server.close();
  server.closeAllConnections();
}

function problem(res: ServerResponse, status: number, message: string): void {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify({ error: { message } }));
}
