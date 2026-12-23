import { readFile } from "node:fs/promises";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { ListenOptions } from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { parse, type ParseError } from "jsonc-parser";

type ProviderConfig = Parameters<ModelRuntime["registerProvider"]>[1];
export type ChatModel = Extract<
  NonNullable<ProviderConfig["models"]>[number],
  { reasoning: boolean }
>;

export const LOCAL_MODEL_PROVIDER = "hudong-shared";
export const tenantModelSocket = (index: number) => `model-${index}.sock`;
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

export type TenantModelApi = "openai-completions" | "google-generative-ai";
export interface TenantProviderManifest {
  id: string;
  name: string;
  api: TenantModelApi;
  models: ChatModel[];
}
export interface TenantProvider {
  dispatcher?: import("undici/index.js").Dispatcher;
  manifest: TenantProviderManifest;
  baseUrl: URL;
  apiKey: string;
}

export function legacyTenantProvider(
  upstream: LocalModelUpstream,
): TenantProvider {
  const baseUrl = new URL(upstream.endpoint);
  baseUrl.pathname = baseUrl.pathname.replace(/\/chat\/completions$/, "");
  return {
    manifest: {
      id: LOCAL_MODEL_PROVIDER,
      name: upstream.manifest.providerName,
      api: "openai-completions",
      models: [upstream.manifest.model],
    },
    baseUrl,
    apiKey: upstream.apiKey,
  };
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

export function completionCompatibility(raw: unknown): ChatModel["compat"] {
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

export function tenantModelBase(value: unknown): URL {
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
  return url;
}

function chatEndpoint(value: unknown): URL {
  return new URL(
    tenantModelBase(value).href.replace(/\/+$/, "") + "/chat/completions",
  );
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

/** SDK-generated paths only. The host checks them again before contacting an upstream. */
function modelRoute(
  api: TenantModelApi,
  raw: string | undefined,
): { suffix: string; modelId?: string } | undefined {
  if (api === "openai-completions")
    return raw === COMPLETIONS_PATH
      ? { suffix: "/chat/completions" }
      : undefined;
  const match =
    /^\/v1\/models\/([a-zA-Z0-9_-][a-zA-Z0-9._-]*):(generateContent|streamGenerateContent)(\?alt=sse)?$/.exec(
      raw ?? "",
    );
  if (!match || (match[2] === "generateContent" && match[3])) return undefined;
  return {
    modelId: match[1],
    suffix: `/models/${match[1]}:${match[2]}${match[3] ?? ""}`,
  };
}

// Shared Google credentials pay for text generation. Keep file stores, caches and managed
// tools outside this relay; agent function calls and inline media are workspace-local.
function googleTextRequest(body: Record<string, unknown>): boolean {
  if (body.cachedContent !== undefined) return false;
  if (
    body.tools !== undefined &&
    (!Array.isArray(body.tools) ||
      !body.tools.every((tool: unknown) => {
        const value = record(tool);
        return (
          Array.isArray(value.functionDeclarations) &&
          Object.keys(value).every((k) => k === "functionDeclarations")
        );
      }))
  )
    return false;
  const modalities = record(body.generationConfig).responseModalities;
  if (
    modalities !== undefined &&
    (!Array.isArray(modalities) || !modalities.every((v) => v === "TEXT"))
  )
    return false;
  const contents = [...(body.contents as unknown[]), body.systemInstruction];
  return !contents.some((content) => {
    const parts = record(content).parts;
    return (
      Array.isArray(parts) &&
      parts.some((part: unknown) => "fileData" in record(part))
    );
  });
}

/** Host-side egress. Each worker can reach only its relay's fixed model and route. */
export async function startLocalModelRelay(
  socketPath: string,
  upstream: TenantProvider,
) {
  let active = 0;
  const server = http.createServer({ requestTimeout: 30_000 }, (req, res) => {
    const route = modelRoute(upstream.manifest.api, req.url);
    if (req.method !== "POST" || !route)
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
      route,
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
  upstream: TenantProvider,
  route: NonNullable<ReturnType<typeof modelRoute>>,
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
  const nativeGoogle = upstream.manifest.api === "google-generative-ai";
  const modelId = nativeGoogle ? route.modelId : request.model;
  if (
    !upstream.manifest.models.some((m) => m.id === modelId) ||
    !Array.isArray(nativeGoogle ? request.contents : request.messages) ||
    (nativeGoogle && !googleTextRequest(request))
  )
    return problem(res, 400, "This workspace model request is not supported.");

  const result = await fetch(
    upstream.baseUrl.href.replace(/\/+$/, "") + route.suffix,
    {
      method: "POST",
      body: JSON.stringify(request),
      signal,
      redirect: "error",
      ...(upstream.dispatcher ? { dispatcher: upstream.dispatcher } : {}),
      headers: {
        "content-type": "application/json",
        ...(nativeGoogle
          ? { "x-goog-api-key": upstream.apiKey }
          : { authorization: `Bearer ${upstream.apiKey}` }),
      },
    },
  );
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
export async function startWorkspaceModelBridge(
  socketPath: string,
  api: TenantModelApi = "openai-completions",
) {
  const server = http.createServer((req, res) => {
    if (req.method !== "POST" || !modelRoute(api, req.url))
      return problem(res, 404, "Unknown model route.");
    const outbound = http.request(
      {
        socketPath,
        method: "POST",
        path: req.url,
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
