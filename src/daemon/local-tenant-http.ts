import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import http, {
  type ClientRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import path from "node:path";
import {
  LOCAL_TENANT_API,
  LOCAL_TENANT_EMAIL_PATH,
  LOCAL_TENANT_ACCOUNT_PATH,
  type TenantAccountMode,
  LOCAL_TENANT_LOGIN_MAX,
  LOCAL_TENANT_PASSWORD_MAX,
  LOCAL_TENANT_WORKSPACE_API,
} from "../shared/local-tenant.js";
import {
  LocalTenantRegistrationError,
  localTenantUser,
  verifyLocalTenantPassword,
  type LocalTenantAccount,
  type LocalTenantAccounts,
} from "./local-tenant-accounts.js";
import {
  LocalTenantEmailError,
  type LocalTenantEmailVerification,
} from "./local-tenant-email-verification.js";
import type { LocalTenantWorker } from "./local-tenant-sandbox.js";
import type { LocalTenantTurnstile } from "./local-tenant-turnstile.js";

import {
  RegistrationError,
  type TenantRegistration,
} from "./local-tenant-registration.js";

const COOKIE = "hudong_local_tenant";
const PUBLIC_COOKIE = "__Host-hudong_session";
const SESSION_SECONDS = 8 * 3600;
const HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "te",
  "trailer",
  "upgrade",
  "proxy-authorization",
  "proxy-authenticate",
]);

interface TenantSession {
  account: LocalTenantAccount;
  expires: number;
  requests: Set<ClientRequest>;
}

export interface LocalTenantServerOptions {
  renderer: string;
  /** The one HTTPS origin served by the trusted reverse proxy. The socket stays on loopback. */
  publicOrigin?: string;
  accountMode?: TenantAccountMode;
  registration?: TenantRegistration;
  accounts: Pick<
    LocalTenantAccounts,
    "find" | "register" | "updateName" | "updatePassword"
  >;
  emailVerification?: LocalTenantEmailVerification;
  turnstile?: LocalTenantTurnstile;
  egg?: ReturnType<typeof import("./eggapi-account.js").eggAccounts>;
  personal?: Pick<
    ReturnType<typeof import("./personal-chat.js").personalChat>,
    "status" | "save" | "discover"
  >;
  getWorker(
    account: LocalTenantAccount,
  ): Promise<Pick<LocalTenantWorker, "socketPath">>;
  reportError?(error: unknown): void;
}

export function createLocalTenantServer(
  options: LocalTenantServerOptions,
): http.Server {
  const publicSite = tenantPublicSite(options.publicOrigin);
  const accountMode = options.accountMode ?? "manual";
  const sessions = new Map<string, TenantSession>();
  const passwordAttempts = new Map<
    string,
    { count: number; resetAt: number }
  >();
  const renderer = path.resolve(options.renderer);
  let attempts = 0;
  let resetAt = 0;

  function consumePasswordAttempt(accountId: string): number | undefined {
    const now = Date.now();
    if (passwordAttempts.size > 256) {
      for (const [id, entry] of passwordAttempts) {
        if (entry.resetAt <= now) passwordAttempts.delete(id);
      }
    }
    const existing = passwordAttempts.get(accountId);
    const entry =
      existing && existing.resetAt > now
        ? existing
        : { count: 0, resetAt: now + 60_000 };
    entry.count += 1;
    passwordAttempts.set(accountId, entry);
    if (entry.count > 8) {
      return Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    }
  }

  function revokeOtherSessions(accountId: string, keepToken?: string): void {
    for (const [otherToken, otherSession] of sessions) {
      if (otherToken !== keepToken && otherSession.account.id === accountId) {
        revoke(otherToken);
      }
    }
  }

  function revoke(token: string | undefined): void {
    if (!token) return;
    const session = sessions.get(token);
    sessions.delete(token);
    for (const request of session?.requests ?? []) request.destroy();
  }

  function pruneSessions(): void {
    for (const [token, session] of sessions) {
      if (session.expires <= Date.now()) revoke(token);
    }
  }

  function sessionIsActive(
    token: string | undefined,
    session: TenantSession,
    res: ServerResponse,
  ): boolean {
    return (
      !!token &&
      sessions.get(token) === session &&
      session.expires > Date.now() &&
      !res.destroyed
    );
  }

  function startSession(
    res: ServerResponse,
    account: LocalTenantAccount,
    previousToken: string | undefined,
    status: 200 | 201,
  ): void {
    if (res.destroyed) return;
    revoke(previousToken);
    pruneSessions();
    const sessionToken = randomBytes(32).toString("base64url");
    sessions.set(sessionToken, {
      account,
      expires: Date.now() + SESSION_SECONDS * 1000,
      requests: new Set(),
    });
    res.setHeader(
      "set-cookie",
      cookie(sessionToken, SESSION_SECONDS, !!publicSite),
    );
    json(res, status, { user: localTenantUser(account) });
  }

  const sweep = setInterval(pruneSessions, 60000);
  sweep.unref();
  const server = http.createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      options.reportError?.(error);
      if (!res.headersSent)
        json(res, 503, {
          error: "Local workspace is unavailable.",
          code: "unavailable",
        });
      else res.destroy();
    });
  });
  server.on("close", () => {
    clearInterval(sweep);
    for (const token of sessions.keys()) revoke(token);
  });

  async function handle(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const listening = server.address();
    const authority = req.headers.host;
    if (
      !listening ||
      typeof listening === "string" ||
      (publicSite
        ? authority !== publicSite.host
        : authority !== "127.0.0.1:" + listening.port &&
          authority !== "localhost:" + listening.port)
    ) {
      return json(res, 400, {
        error: "Use the configured workspace address.",
      });
    }
    if (!req.url?.startsWith("/") || req.url.startsWith("//")) {
      return json(res, 400, { error: "Invalid request." });
    }
    const origin = publicSite?.origin ?? "http://" + authority;
    const url = new URL(req.url, origin);
    if (url.origin !== origin)
      return json(res, 400, { error: "Invalid request." });
    const read = req.method === "GET" || req.method === "HEAD";
    if (url.pathname !== "/api" && !url.pathname.startsWith("/api/")) {
      return read
        ? serveFile(renderer, url.pathname, req.method === "HEAD", res)
        : json(res, 405, { error: "Method not allowed." });
    }
    if (
      (req.headers.origin && req.headers.origin !== origin) ||
      (!read && req.headers.origin !== origin)
    ) {
      return json(res, 403, {
        error: "Open the app to make changes.",
        code: "origin",
      });
    }

    const token = sessionCookie(
      req.headers.cookie,
      publicSite ? PUBLIC_COOKIE : COOKIE,
    );
    let session = token ? sessions.get(token) : undefined;
    if (session && session.expires <= Date.now()) {
      revoke(token);
      session = undefined;
    }

    if (
      url.pathname === LOCAL_TENANT_API + "/session" &&
      req.method === "GET"
    ) {
      return json(res, 200, {
        user: session ? localTenantUser(session.account) : null,
        accountMode,
      });
    }
    if (
      url.pathname === LOCAL_TENANT_API + "/sign-out" &&
      req.method === "POST"
    ) {
      revoke(token);
      res.setHeader("set-cookie", cookie("", 0, !!publicSite));
      return json(res, 200, { user: null });
    }
    const signup = url.pathname === LOCAL_TENANT_API + "/sign-up";
    const enroll = LOCAL_TENANT_API + "/registration/";
    if (accountMode === "manual" && (url.pathname.startsWith(enroll) || signup))
      return json(res, 403, { code: "manual_accounts" });
    if ((url.pathname.startsWith(enroll) || signup) && req.method === "POST") {
      try {
        const registration = options.registration;
        if (!registration)
          throw new RegistrationError("registration_unavailable", 503);
        const body = (await jsonBody(req)) ?? {};
        if (url.pathname === enroll + "start")
          return json(res, 200, await registration.start(body.email));
        if (url.pathname === enroll + "human") {
          await registration.passHuman(body.flow, body.answer, url.hostname);
          return json(res, 200, { passed: true });
        }
        if (url.pathname === enroll + "send-code")
          return json(res, 200, await registration.sendCode(body.flow));
        if (!signup) return json(res, 404, { code: "not_found" });
        const account = await registration.finish(
          body.flow,
          body.code,
          async (verifiedEmail) => {
            const input = credentialFields(body);
            if (!input) throw new RegistrationError("invalid_credentials", 400);
            return options.accounts.register(
              input.username,
              input.password,
              verifiedEmail,
            );
          },
        );
        return startSession(res, account, token, 201);
      } catch (error) {
        if (
          error instanceof RegistrationError ||
          error instanceof LocalTenantRegistrationError
        ) {
          if (error instanceof RegistrationError && error.retryAfterSeconds)
            res.setHeader("retry-after", String(error.retryAfterSeconds));
          return json(res, error.status, { code: error.code });
        }
        throw error;
      }
    }
    if (
      url.pathname === LOCAL_TENANT_API + "/sign-in" &&
      req.method === "POST"
    ) {
      const input = credentialFields((await jsonBody(req)) ?? {});
      if (!input)
        return json(res, 400, {
          error: "Enter your username and password.",
          code: "invalid_credentials",
        });
      if (Date.now() >= resetAt) {
        attempts = 0;
        resetAt = Date.now() + 60000;
      }
      // The public Nginx also limits credential submissions per client address.
      if (++attempts > (publicSite ? 120 : 16))
        return json(res, 429, {
          error: "Too many attempts.",
          code: "rate_limited",
        });
      const account = options.accounts.find(input.username);
      const snapshot = account ? { ...account } : undefined;
      if (
        !(await verifyLocalTenantPassword(snapshot, input.password)) ||
        !account ||
        !snapshot ||
        account.salt !== snapshot.salt ||
        account.hash !== snapshot.hash
      ) {
        return json(res, 401, {
          error: "Incorrect username or password.",
          code: "invalid_credentials",
        });
      }
      return startSession(res, account, token, 200);
    }
    if (!session)
      return json(res, 401, {
        error: "Sign in to your workspace.",
        code: "sign_in_required",
      });
    const prefix = `${LOCAL_TENANT_WORKSPACE_API}/${session.account.id}`;
    if (!url.pathname.startsWith(prefix + "/")) {
      return json(res, 403, {
        error: "This request belongs to a different workspace.",
        code: "workspace_mismatch",
      });
    }
    const workspacePath = url.pathname.slice(prefix.length);
    if (workspacePath === "/eggapi") {
      res.setHeader("Cache-Control", "no-store");
      if (!options.egg) return json(res, 404, {});
      try {
        if (req.method === "GET")
          return json(res, 200, {
            configured: !!(await options.egg.read(session.account.id)),
          });
        if (req.method !== "POST") return json(res, 405, {});
        const input = await jsonBody(req);
        if (!sessionIsActive(token, session, res)) return json(res, 401, {});
        if (!input) return json(res, 400, {});
        const status = await options.egg.update(session.account.id, input);
        return json(
          res,
          status,
          status === 200 ? { configured: input.remove !== true } : {},
        );
      } catch {
        return json(res, 502, {});
      }
    }
    const discover = workspacePath === "/personal-chat/models";
    if (workspacePath === "/personal-chat" || discover) {
      res.setHeader("Cache-Control", "no-store");
      if (!options.personal) return json(res, 404, {});
      if (!discover && req.method === "GET")
        return json(
          res,
          200,
          await options.personal.status(session.account.id),
        );
      if (req.method !== "POST") return json(res, 405, {});
      const input = await jsonBody(req);
      if (!sessionIsActive(token, session, res)) return json(res, 401, {});
      if (!input) return json(res, 400, {});
      try {
        if (discover) {
          const { status, models } = await options.personal.discover(input);
          return json(res, status, { models });
        }
        await options.personal.save(session.account.id, input);
        return json(res, 200, {});
      } catch {
        return json(res, 400, {
          error: "Could not update chat configuration.",
        });
      }
    }
    if (
      (workspacePath === `${LOCAL_TENANT_ACCOUNT_PATH}/profile` ||
        workspacePath === `${LOCAL_TENANT_ACCOUNT_PATH}/password`) &&
      req.method === "POST"
    ) {
      const input = (await jsonBody(req)) ?? {};
      if (!sessionIsActive(token, session, res))
        return json(res, 401, { code: "sign_in_required" });
      try {
        if (workspacePath === `${LOCAL_TENANT_ACCOUNT_PATH}/profile`) {
          await options.accounts.updateName(
            session.account,
            typeof input.name === "string" ? input.name : "",
          );
          if (!sessionIsActive(token, session, res))
            return json(res, 401, { code: "sign_in_required" });
          return json(res, 200, { user: localTenantUser(session.account) });
        }
        const retryAfter = consumePasswordAttempt(session.account.id);
        if (retryAfter !== undefined) {
          res.setHeader("retry-after", String(retryAfter));
          return json(res, 429, {
            error: "Too many attempts.",
            code: "rate_limited",
            retryAfterSeconds: retryAfter,
          });
        }
        await options.accounts.updatePassword(
          session.account,
          typeof input.currentPassword === "string"
            ? input.currentPassword
            : "",
          typeof input.password === "string" ? input.password : "",
        );
        revokeOtherSessions(session.account.id, token);
        if (!sessionIsActive(token, session, res))
          return json(res, 401, { code: "sign_in_required" });
        return startSession(res, session.account, token, 200);
      } catch (error) {
        if (error instanceof LocalTenantRegistrationError)
          return json(res, error.status, { code: error.code });
        throw error;
      }
    }
    if (
      accountMode === "manual" &&
      (workspacePath === LOCAL_TENANT_EMAIL_PATH ||
        workspacePath.startsWith(LOCAL_TENANT_EMAIL_PATH + "/"))
    )
      return json(res, 403, { code: "manual_accounts" });
    const mail = options.emailVerification;
    if (workspacePath === LOCAL_TENANT_EMAIL_PATH && req.method === "GET") {
      const status = mail?.status(session.account) ?? { available: false };
      return json(res, 200, {
        ...status,
        turnstileSiteKey: status.available
          ? options.turnstile?.siteKey
          : undefined,
      });
    }
    const sendCode = workspacePath === `${LOCAL_TENANT_EMAIL_PATH}/send-code`;
    const verifyEmail = workspacePath === `${LOCAL_TENANT_EMAIL_PATH}/verify`;
    if ((sendCode || verifyEmail) && req.method === "POST") {
      const input = await jsonBody(req);
      if (!sessionIsActive(token, session, res))
        return json(res, 401, { code: "sign_in_required" });
      if (!mail) return json(res, 503, { code: "mail_unavailable" });
      try {
        if (verifyEmail) {
          return json(
            res,
            200,
            await mail.verify(
              session.account,
              typeof input?.code === "string" ? input.code : "",
            ),
          );
        }

        if (!mail.status(session.account).available)
          return json(res, 503, { code: "mail_unavailable" });
        if (!options.turnstile)
          return json(res, 503, { code: "challenge_unavailable" });
        const challenge = await options.turnstile.verify(
          input?.turnstileToken,
          url.hostname,
        );
        if (!sessionIsActive(token, session, res))
          return json(res, 401, { code: "sign_in_required" });
        if (challenge !== "passed") {
          return challenge === "invalid"
            ? json(res, 400, { code: "challenge_required" })
            : json(res, 503, { code: "challenge_unavailable" });
        }
        return json(
          res,
          200,
          await mail.sendCode(
            session.account,
            typeof input?.email === "string" ? input.email : "",
          ),
        );
      } catch (error) {
        if (!(error instanceof LocalTenantEmailError)) throw error;
        if (error.retryAfterSeconds)
          res.setHeader("retry-after", error.retryAfterSeconds);
        return json(res, error.status, {
          code: error.code,
          retryAfterSeconds: error.retryAfterSeconds,
        });
      }
    }
    const worker = await options.getWorker(session.account);
    if (sessions.get(token!) !== session || res.destroyed)
      return json(res, 401, {
        error: "Session expired.",
        code: "sign_in_required",
      });
    proxyToWorker(
      req,
      res,
      workspacePath + url.search,
      worker.socketPath,
      session,
    );
  }
  return server;
}

function tenantPublicSite(raw: string | undefined): URL | undefined {
  if (!raw) return undefined;
  const url = new URL(raw);
  if (
    url.protocol !== "https:" ||
    (raw !== url.origin && raw !== url.origin + "/")
  )
    throw new Error(
      "HUDONG_TENANT_PUBLIC_ORIGIN must be a single HTTPS origin.",
    );
  return url;
}

function cookie(token: string, age: number, secure: boolean): string {
  return (
    (secure ? PUBLIC_COOKIE : COOKIE) +
    "=" +
    token +
    (secure ? "; Path=/; Secure" : "; Path=/api") +
    "; HttpOnly; SameSite=Strict; Max-Age=" +
    age
  );
}

function sessionCookie(
  raw: string | undefined,
  name: string,
): string | undefined {
  for (const field of raw?.split(";") ?? []) {
    const [key, value] = field.trim().split("=", 2);
    if (key === name && /^[A-Za-z0-9_-]{43}$/.test(value ?? "")) return value;
  }
}

function credentialFields({
  username,
  password,
}: Record<string, unknown>):
  { username: string; password: string } | undefined {
  if (
    typeof username === "string" &&
    username.length > 0 &&
    username.length <= LOCAL_TENANT_LOGIN_MAX &&
    typeof password === "string" &&
    password.length > 0 &&
    password.length <= LOCAL_TENANT_PASSWORD_MAX
  ) {
    return { username, password };
  }
}

async function jsonBody(
  req: IncomingMessage,
): Promise<Record<string, unknown> | undefined> {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json") return;
  const parts: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    if ((length += chunk.length) > 4096) return;
    parts.push(chunk as Buffer);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (value && typeof value === "object" && !Array.isArray(value))
      return value as Record<string, unknown>;
  } catch {
    /* Malformed bodies are handled by the route. */
  }
}

function proxyToWorker(
  req: IncomingMessage,
  res: ServerResponse,
  url: string,
  socketPath: string,
  session: TenantSession,
): void {
  const headers = removeHopHeaders(req.headers);
  delete headers.cookie;
  delete headers.authorization;
  delete headers.origin;
  const outbound = http.request(
    { socketPath, method: req.method, path: url || "/", headers },
    (response) => {
      const responseHeaders = removeHopHeaders(response.headers);
      delete responseHeaders["set-cookie"];
      delete responseHeaders["www-authenticate"];
      delete responseHeaders["service-worker-allowed"];
      responseHeaders["cache-control"] = "private, no-store";
      responseHeaders["x-content-type-options"] = "nosniff";
      // Uploaded documents must never execute with the login page's origin.
      responseHeaders["content-security-policy"] = "sandbox";
      res.writeHead(response.statusCode ?? 502, responseHeaders);
      response.on("error", () => res.destroy());
      response.pipe(res);
    },
  );
  session.requests.add(outbound);
  res.once("close", () => {
    session.requests.delete(outbound);
    outbound.destroy();
  });
  outbound.on("error", () => {
    if (!res.headersSent)
      json(res, 502, {
        error: "Your workspace is unavailable.",
        code: "unavailable",
      });
    else res.destroy();
  });
  req.pipe(outbound);
}

function removeHopHeaders(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const nominated = new Set(
    headers.connection
      ?.toLowerCase()
      .split(",")
      .map((entry) => entry.trim()),
  );
  return Object.fromEntries(
    Object.entries(headers).filter(
      ([key]) => !HOP_HEADERS.has(key) && !nominated.has(key),
    ),
  );
}

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".json": "application/json",
  ".ico": "image/x-icon",
};

async function serveFile(
  renderer: string,
  url: string,
  head: boolean,
  res: ServerResponse,
): Promise<void> {
  const name = url === "/" ? "/index.html" : decodeURIComponent(url);
  const file = path.resolve(renderer, "." + name);
  if (!file.startsWith(renderer + path.sep))
    return json(res, 404, { error: "Not found." });
  const info = await stat(file).catch(() => undefined);
  if (!info?.isFile()) return json(res, 404, { error: "Not found." });
  res.writeHead(200, {
    "content-type":
      contentTypes[path.extname(file)] ?? "application/octet-stream",
    "content-length": info.size,
    "cache-control": "no-cache",
    "x-content-type-options": "nosniff",
  });
  if (head) return void res.end();
  const stream = createReadStream(file);
  stream.on("error", () => res.destroy());
  res.once("close", () => stream.destroy());
  stream.pipe(res);
}

function json(res: ServerResponse, status: number, value: object): void {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(value));
}
