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

function parse(input: Record<string, unknown>) {
  const { apiKey, model } = input;
  const base = tenantModelBase(input.baseUrl);
  if (
    base.protocol !== "https:" ||
    base.port ||
    isIP(base.hostname) ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(base.hostname) ||
    !/^\/[a-z0-9._~/-]*$/i.test(base.pathname) ||
    typeof model !== "string" ||
    !/^[\w./:+@-]{1,200}$/.test(model) ||
    typeof apiKey !== "string" ||
    !/^[!-~]{1,2048}$/.test(apiKey)
  )
    throw new Error("Invalid chat configuration");
  return {
    baseUrl: base.href.replace(/\/+$/, "").replace(/\/chat\/completions$/, ""),
    model,
    apiKey,
  };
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
