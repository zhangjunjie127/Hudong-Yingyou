import { createHash } from "node:crypto";
import {
  LOCAL_TENANT_EMAIL_CHALLENGE_ACTION,
  LOCAL_TENANT_TURNSTILE_ORIGIN,
} from "../shared/local-tenant.js";

const SITEVERIFY = `${LOCAL_TENANT_TURNSTILE_ORIGIN}/turnstile/v0/siteverify`;
const TOKEN_TTL_MS = 5 * 60_000;
const MAX_PENDING = 8;
const MAX_RECENT = 1024;
const INVALID_TOKEN_ERRORS = new Set([
  "missing-input-response",
  "invalid-input-response",
  "timeout-or-duplicate",
]);

type TurnstileResult = "passed" | "invalid" | "unavailable";

export interface LocalTenantTurnstile {
  readonly siteKey: string;
  verify(token: unknown, hostname: string, action?: string): Promise<TurnstileResult>;
}

export function loadLocalTenantTurnstile(
  env: NodeJS.ProcessEnv,
  request: typeof fetch = fetch,
): LocalTenantTurnstile | undefined {
  const siteKey = env.HUDONG_TURNSTILE_SITE_KEY?.trim();
  const secret = env.HUDONG_TURNSTILE_SECRET_KEY?.trim();
  // Cloudflare's dummy keys are for isolated tests, never for real mail.
  const dummyKey = /^[123]x0+[A-Z]{2}$/;
  if (!siteKey || !secret || dummyKey.test(siteKey) || dummyKey.test(secret))
    return;

  const pending = new Set<string>();
  const used = new Map<string, number>();
  return {
    siteKey,
    async verify(token, hostname, action = LOCAL_TENANT_EMAIL_CHALLENGE_ACTION) {
      if (
        typeof token !== "string" ||
        !token ||
        token.length > 2048 ||
        /[\s\x00-\x1f\x7f]/.test(token)
      )
        return "invalid";

      const now = Date.now();
      for (const [hash, expires] of used) {
        if (expires <= now) used.delete(hash);
      }
      const hash = createHash("sha256").update(token).digest("hex");
      // Siteverify's replay detection can lag across its servers.
      if (pending.has(hash) || used.has(hash)) return "invalid";
      if (pending.size >= MAX_PENDING || pending.size + used.size >= MAX_RECENT)
        return "unavailable";

      pending.add(hash);
      try {
        const response = await request(SITEVERIFY, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ secret, response: token }),
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) {
          await response.body?.cancel();
          return "unavailable";
        }
        const result = (await response.json()) as {
          success?: unknown;
          action?: unknown;
          hostname?: unknown;
          "error-codes"?: unknown;
        } | null;
        if (result?.success === false) {
          const errors = result["error-codes"];
          return Array.isArray(errors) &&
            errors.length > 0 &&
            errors.every((error) => INVALID_TOKEN_ERRORS.has(error))
            ? "invalid"
            : "unavailable";
        }
        if (result?.success !== true) return "unavailable";
        if (
          result.action !== action ||
          result.hostname !== hostname
        )
          return "invalid";
        used.set(hash, Date.now() + TOKEN_TTL_MS);
        return "passed";
      } catch {
        return "unavailable";
      } finally {
        pending.delete(hash);
      }
    },
  };
}
