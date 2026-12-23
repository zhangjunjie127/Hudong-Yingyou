import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  completionCompatibility,
  legacyTenantProvider,
  loadLocalModelUpstream,
  tenantModelBase,
  type ChatModel,
  type TenantProvider,
} from "./local-tenant-model.js";

type Access = (accountId: string) => readonly TenantProvider[];
function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new Error("Invalid shared model catalog.");
  return v as Record<string, unknown>;
}
function text(v: unknown, limit: number): string {
  if (
    typeof v !== "string" ||
    !v.trim() ||
    v.length > limit ||
    /[\x00-\x1f\x7f]/.test(v)
  )
    throw new Error("Invalid catalog text.");
  return v;
}
function integer(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0
    ? v
    : fallback;
}
export function parseModel(raw: unknown, google: boolean): ChatModel {
  const m = object(raw),
    id = text(m.id, 200);
  if (google && !/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(id))
    throw new Error("Invalid Google model ID.");
  const costs = m.cost ? object(m.cost) : {};
  const rate = (p: string) =>
    typeof costs[p] === "number" && Number.isFinite(costs[p]) && costs[p] >= 0
      ? costs[p]
      : 0;
  const map = m.thinkingLevelMap ? object(m.thinkingLevelMap) : {};
  const thinkingLevelMap = Object.fromEntries(
    Object.entries(map).filter(
      ([k, v]) =>
        ["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(
          k,
        ) &&
        (v === null ||
          (typeof v === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(v))),
    ),
  );
  // Build a new object; credentials, headers and upstream URLs must never enter the workspace manifest.
  return {
    id,
    name: text(m.name, 200),
    input:
      Array.isArray(m.input) && m.input.includes("image")
        ? ["text", "image"]
        : ["text"],
    reasoning: m.reasoning === true,
    contextWindow: integer(m.contextWindow, 128000),
    maxTokens: integer(m.maxTokens, 8192),
    cost: {
      input: rate("input"),
      output: rate("output"),
      cacheRead: rate("cacheRead"),
      cacheWrite: rate("cacheWrite"),
    },
    ...(Object.keys(thinkingLevelMap).length ? { thinkingLevelMap } : {}),
    ...(!google && m.compat
      ? { compat: completionCompatibility(m.compat) }
      : {}),
  };
}
export function parseTenantModelAccess(raw: unknown): Access {
  const doc = object(raw);
  if (
    doc.version !== 1 ||
    !Array.isArray(doc.accounts) ||
    !doc.accounts.length ||
    doc.accounts.length > 128 ||
    !Array.isArray(doc.providers) ||
    !doc.providers.length ||
    doc.providers.length > 12
  )
    throw new Error("Invalid shared model access policy.");
  const accounts = new Set(
    doc.accounts.map((v: unknown) => {
      const id = text(v, 36);
      if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id))
        throw new Error("Invalid workspace ID.");
      return id;
    }),
  );
  const providers: TenantProvider[] = doc.providers.map((v: unknown) => {
    const p = object(v),
      id = text(p.id, 100),
      api = p.api;
    if (
      !/^hudong-shared-[a-z0-9-]+$/.test(id) ||
      (api !== "openai-completions" && api !== "google-generative-ai") ||
      !Array.isArray(p.models) ||
      !p.models.length ||
      p.models.length > 100
    )
      throw new Error("Invalid shared provider.");
    const models = p.models.map((m) =>
      parseModel(m, api === "google-generative-ai"),
    );
    if (new Set(models.map((m) => m.id)).size !== models.length)
      throw new Error("Duplicate model ID.");
    const key = text(p.apiKey, 16384);
    if (!/^[\x21-\x7e]+$/.test(key))
      throw new Error("Invalid shared credential.");
    return {
      manifest: { id, name: text(p.name, 128), api, models },
      baseUrl: tenantModelBase(p.baseUrl),
      apiKey: key,
    };
  });
  if (new Set(providers.map((p) => p.manifest.id)).size !== providers.length)
    throw new Error("Duplicate shared provider.");
  return (accountId) => (accounts.has(accountId) ? providers : []);
}

export async function loadTenantModelAccess(
  env: NodeJS.ProcessEnv,
): Promise<Access> {
  const file = env.HUDONG_TENANT_MODEL_CATALOG;
  if (file !== undefined) {
    if (!path.isAbsolute(file))
      throw new Error("Set an absolute path for the host model catalog.");
    return parseTenantModelAccess(JSON.parse(await readFile(file, "utf8")));
  }
  // The unscoped legacy configuration is only for the loopback development server.
  if (env.HUDONG_TENANT_PUBLIC_ORIGIN) return () => [];
  const legacy = await loadLocalModelUpstream(env);
  const providers = legacy ? [legacyTenantProvider(legacy)] : [];
  return () => providers;
}
