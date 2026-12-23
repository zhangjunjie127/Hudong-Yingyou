import { randomUUID } from "node:crypto";
import { lookup } from "node:dns";
import { isIP } from "node:net";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import ipaddr from "ipaddr.js";
import { Agent } from "undici/index.js";
import { parseModel } from "./local-tenant-model-access.js";
import { tenantModelBase, type TenantProvider } from "./local-tenant-model.js";

// Filter at connect time, including after DNS changes. IP literals bypass lookup.
export const publicChatAgent = new Agent({
  connections: 4,
  connect: {
    family: 4,
    autoSelectFamily: false,
    lookup(host, _options, done) {
      lookup(host, { family: 4 }, (error, address) => {
        if (error || ipaddr.parse(address).range() !== "unicast")
          return done(new Error("Public IPv4 required"), "", 4);
        done(null, address, 4);
      });
    },
  },
});

const modelId = /^[\w./:+@-]{1,200}$/;
function connection(input: Record<string, unknown>) {
  const { apiKey } = input;
  const legacy = process.env.HUDONG_CHAT_LEGACY_BASE;
  const base = tenantModelBase(
    legacy &&
      typeof input.baseUrl === "string" &&
      input.baseUrl.replace(/\/+$/, "") === legacy
      ? process.env.HUDONG_CHAT_SECURE_BASE
      : input.baseUrl,
  );
  if (
    base.protocol !== "https:" ||
    base.port ||
    isIP(base.hostname) ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(base.hostname) ||
    !/^\/[a-z0-9._~/-]*$/i.test(base.pathname) ||
    typeof apiKey !== "string" ||
    !/^[!-~]{1,2048}$/.test(apiKey)
  )
    throw new Error("Invalid chat configuration");
  return {
    baseUrl: base.href.replace(/\/+$/, "").replace(/\/chat\/completions$/, ""),
    apiKey,
  };
}

function parse(input: Record<string, unknown>) {
  const { model } = input;
  if (typeof model !== "string" || !modelId.test(model))
    throw new Error("Invalid model");
  return { ...connection(input), model };
}

export async function discoverChat(
  input: Record<string, unknown>,
  request = fetch,
) {
  const { baseUrl, apiKey } = connection(input);
  const options = {
    dispatcher: publicChatAgent,
    headers: { authorization: "Bearer " + apiKey },
    redirect: "error" as const,
    signal: AbortSignal.timeout(10000),
  };
  const response = await request(baseUrl + "/models", options);
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return {
      status: [401, 403].includes(response.status) ? 401 : 502,
      models: [],
    };
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 2097152) throw new Error("Catalog too large");
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel();
  }
  const data = JSON.parse(Buffer.concat(chunks).toString()).data;
  if (!Array.isArray(data)) throw new Error("Invalid catalog");
  const models = [
    ...new Set<string>(
      data
        .map((m) => m?.id)
        .filter(
          (id) =>
            typeof id === "string" &&
            modelId.test(id) &&
            id !== apiKey &&
            !/^(gpt-image|dall-e|text-embedding|whisper|tts-|sora-|omni-moderation)/i.test(
              id,
            ),
        ),
    ),
  ].sort();
  return { status: 200, models };
}

export function personalChat(root: string) {
  const dir = path.join(root, "personal-chat");
  const file = (id: string) => path.join(dir, id + ".json");
  async function read(id: string) {
    try {
      return parse(JSON.parse(await readFile(file(id), "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return undefined;
    }
  }
  return {
    discover: discoverChat,
    async status(id: string) {
      const config = await read(id);
      return config ? { baseUrl: config.baseUrl, model: config.model } : {};
    },
    async save(id: string, input: Record<string, unknown>) {
      if (input.remove === true) return rm(file(id), { force: true });
      const config = parse(input);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const temp = file(id) + "." + randomUUID();
      try {
        await writeFile(temp, JSON.stringify(config), {
          mode: 0o600,
          flag: "wx",
        });
        await rename(temp, file(id));
      } finally {
        await rm(temp, { force: true });
      }
    },
    async providers(id: string): Promise<TenantProvider[]> {
      const config = await read(id);
      if (!config) return [];
      const { baseUrl, model, apiKey } = config;
      return [
        {
          baseUrl: new URL(baseUrl),
          apiKey,
          dispatcher: publicChatAgent,
          manifest: {
            id: "hudong-personal",
            name: "Personal API",
            api: "openai-completions",
            models: [parseModel({ id: model, name: model }, false)],
          },
        },
      ];
    },
  };
}
