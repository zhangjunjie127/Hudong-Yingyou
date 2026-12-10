import { mkdtemp, rm } from "node:fs/promises";
import { type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, vi } from "vitest";
import { LocalTenantAccounts } from "../src/daemon/local-tenant-accounts.js";
import { LocalTenantEmailVerification } from "../src/daemon/local-tenant-email-verification.js";
import { createLocalTenantServer } from "../src/daemon/local-tenant-http.js";
import {
  loadLocalTenantTurnstile,
  type LocalTenantTurnstile,
} from "../src/daemon/local-tenant-turnstile.js";

const siteKey = "unit-test-site-key";
const secret = "unit-test-server-key";
const turnstileEnv = {
  HUDONG_TURNSTILE_SITE_KEY: siteKey,
  HUDONG_TURNSTILE_SECRET_KEY: secret,
};

async function emailGateway(turnstile?: LocalTenantTurnstile) {
  const directory = await mkdtemp(path.join(tmpdir(), "hudong-email-"));
  const accounts = await LocalTenantAccounts.open(directory);
  const password = "isolated-mail-test-password";
  const first = await accounts.register("Editor A", password);
  const second = await accounts.register("Editor B", password);
  const sender = vi.fn(async (_recipient: string, _code: string) => {});
  const emailVerification = new LocalTenantEmailVerification(accounts, sender);
  const gateway = createLocalTenantServer({
      accountMode: "verified",
    renderer: directory,
    accounts,
    emailVerification,
    turnstile,
    getWorker: async () => {
      throw new Error("Email verification belongs to the login service");
    },
  });
  const close = async () => {
    await new Promise<void>((resolve) => {
      gateway.close(() => resolve());
      gateway.closeAllConnections();
    });
    await rm(directory, { force: true, recursive: true });
  };
  try {
    await new Promise<void>((resolve, reject) => {
      gateway.once("error", reject);
      gateway.listen(0, "127.0.0.1", resolve);
    });
    const origin = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
    function post(endpoint: string, data: object, cookie?: string) {
      return fetch(origin + endpoint, {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          ...(cookie && { cookie }),
        },
        body: JSON.stringify(data),
      });
    }
    const [sessionA, sessionB] = await Promise.all(
      [first, second].map(async (account) => {
        const login = await post("/api/local-auth/sign-in", {
          username: account.username,
          password,
        });
        expect(login.status).toBe(200);
        return login.headers.get("set-cookie")!.split(";")[0]!;
      }),
    );
    const pathA = `/api/local-workspace/${first.id}/account/email`;
    const pathB = `/api/local-workspace/${second.id}/account/email`;
    return {
      directory,
      first,
      second,
      sender,
      close,
      get: (endpoint: string, cookie: string) =>
        fetch(origin + endpoint, { headers: { cookie } }),
      post,
      sessionA,
      sessionB,
      pathA,
      pathB,
    };
  } catch (cause) {
    await close();
    throw cause;
  }
}

test("checks human verification before sending mail and binds it to the correct workspace", async () => {
  let startCheck!: () => void;
  let finishCheck!: () => void;
  const started = new Promise<void>((resolve) => (startCheck = resolve));
  const finished = new Promise<void>((resolve) => (finishCheck = resolve));
  const siteverify = vi.fn<typeof fetch>(async (_url, init) => {
    const { response } = JSON.parse(String(init?.body)) as { response: string };
    if (response === "offline")
      throw new Error("Verification service unreachable");
    if (response === "bad")
      return Response.json({
        success: false,
        "error-codes": ["invalid-input-response"],
      });
    if (response === "expired")
      return Response.json({
        success: false,
        "error-codes": ["timeout-or-duplicate"],
      });
    if (response === "upstream_error")
      return new Response(null, { status: 503 });
    if (response === "malformed") return Response.json({ success: "true" });
    if (response === "pending") {
      startCheck();
      await finished;
    }
    return Response.json({
      success: true,
      action: response === "other_action" ? "sign_in" : "send_email_code",
      hostname: response === "other_host" ? "localhost" : "127.0.0.1",
    });
  });
  const {
    directory,
    first,
    second,
    sender,
    get,
    post,
    pathA,
    pathB,
    sessionA,
    sessionB,
    close,
  } = await emailGateway(loadLocalTenantTurnstile(turnstileEnv, siteverify));
  try {
    const email = "test@example.test";
    const status = await get(pathA, sessionA);
    expect(await status.json()).toEqual({
      available: true,
      turnstileSiteKey: siteKey,
    });
    expect((await post(pathA + "/send-code", { email })).status).toBe(401);
    expect((await post(pathA + "/send-code", { email }, sessionB)).status).toBe(
      403,
    );
    for (const turnstileToken of [undefined, "", "x".repeat(2049)]) {
      const rejected = await post(
        pathA + "/send-code",
        { email, turnstileToken },
        sessionA,
      );
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toEqual({ code: "challenge_required" });
    }
    expect(siteverify).not.toHaveBeenCalled();
    for (const turnstileToken of [
      "bad",
      "expired",
      "other_action",
      "other_host",
    ]) {
      const rejected = await post(
        pathA + "/send-code",
        { email, turnstileToken },
        sessionA,
      );
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toEqual({ code: "challenge_required" });
    }
    for (const turnstileToken of ["offline", "upstream_error", "malformed"]) {
      const rejected = await post(
        pathA + "/send-code",
        { email, turnstileToken },
        sessionA,
      );
      expect(rejected.status).toBe(503);
      expect(await rejected.json()).toEqual({ code: "challenge_unavailable" });
    }
    expect(sender).not.toHaveBeenCalled();
    expect(
      (
        await post(
          pathA + "/send-code",
          {
            email: "a@example.test,b@example.test",
            turnstileToken: "invalid_email_check",
          },
          sessionA,
        )
      ).status,
    ).toBe(400);
    const sent = await post(
      pathA + "/send-code",
      { email, turnstileToken: "send_once" },
      sessionA,
    );
    expect(sent.status).toBe(200);
    expect(await sent.json()).toEqual({ cooldownSeconds: 60 });
    expect(sender).toHaveBeenCalledTimes(1);
    const [, code] = sender.mock.calls[0]!;
    expect(code).toMatch(/^\d{6}$/);
    expect(siteverify).toHaveBeenLastCalledWith(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ secret, response: "send_once" }),
      }),
    );
    const replay = await post(
      pathB + "/send-code",
      { email: "other@example.test", turnstileToken: "send_once" },
      sessionB,
    );
    expect(replay.status).toBe(400);
    expect(await replay.json()).toEqual({ code: "challenge_required" });
    const retry = await post(
      pathA + "/send-code",
      { email, turnstileToken: "recheck_limit" },
      sessionA,
    );
    expect(retry.status).toBe(429);
    expect(Number(retry.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await post(pathB + "/verify", { code }, sessionB)).status).toBe(
      400,
    );
    const verified = await post(pathA + "/verify", { code }, sessionA);
    expect(verified.status).toBe(200);
    expect(await verified.json()).toEqual({
      available: true,
      verifiedEmail: email,
    });
    expect(await (await get(pathA, sessionA)).json()).toEqual({
      available: true,
      turnstileSiteKey: siteKey,
      verifiedEmail: email,
    });
    expect(
      (
        await post(
          pathB + "/send-code",
          { email, turnstileToken: "existing_email" },
          sessionB,
        )
      ).status,
    ).toBe(409);
    const pending = post(
      pathB + "/send-code",
      { email: "other@example.test", turnstileToken: "pending" },
      sessionB,
    );
    await started;
    const concurrent = await post(
      pathB + "/send-code",
      { email: "other@example.test", turnstileToken: "pending" },
      sessionB,
    );
    expect(concurrent.status).toBe(400);
    expect(await concurrent.json()).toEqual({ code: "challenge_required" });
    expect((await post("/api/local-auth/sign-out", {}, sessionB)).status).toBe(
      200,
    );
    finishCheck();
    expect((await pending).status).toBe(401);
    expect(sender).toHaveBeenCalledTimes(1);
    const stored = await LocalTenantAccounts.open(directory);
    expect(stored.find(first.username)?.verifiedEmail).toBe(email);
    expect(stored.find(second.username)?.verifiedEmail).toBeUndefined();
  } finally {
    finishCheck();
    await close();
  }
});

test("refuses to send real mail without configured Turnstile keys", async () => {
  expect(
    loadLocalTenantTurnstile({
      ...turnstileEnv,
      HUDONG_TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
    }),
  ).toBeUndefined();
  expect(
    loadLocalTenantTurnstile({
      ...turnstileEnv,
      HUDONG_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
    }),
  ).toBeUndefined();
  const { get, post, pathA, sessionA, sender, close } = await emailGateway();
  try {
    expect(await (await get(pathA, sessionA)).json()).toEqual({
      available: true,
    });
    const blocked = await post(
      pathA + "/send-code",
      {
        email: "test@example.test",
        turnstileToken: "unused",
      },
      sessionA,
    );
    expect(blocked.status).toBe(503);
    expect(await blocked.json()).toEqual({ code: "challenge_unavailable" });
    expect(sender).not.toHaveBeenCalled();
  } finally {
    await close();
  }
});

test("expired and exhausted codes cannot bind an email", async () => {
  const account = {
    id: "editor",
    username: "editor",
    name: "Editor",
    salt: "",
    hash: "",
  };
  const bindVerifiedEmail = vi.fn(async () => "verified" as const);
  const sender = vi.fn(async (_recipient: string, _code: string) => {});
  const verification = new LocalTenantEmailVerification(
    { hasVerifiedEmail: () => false, bindVerifiedEmail },
    sender,
  );
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const start = new Date("2026-01-01T00:00:00Z");
    vi.setSystemTime(start);
    await verification.sendCode(account, "test@example.test");
    vi.setSystemTime(start.getTime() + 600_000);
    await expect(
      verification.verify(account, sender.mock.calls[0]![1]),
    ).rejects.toMatchObject({ code: "code_expired" });
    await verification.sendCode(account, "test@example.test");
    const code = sender.mock.calls[1]![1];
    const wrong = code === "000000" ? "000001" : "000000";
    for (let index = 0; index < 5; index++)
      await expect(verification.verify(account, wrong)).rejects.toMatchObject({
        status: 400,
      });
    await expect(verification.verify(account, code)).rejects.toMatchObject({
      code: "code_attempts",
    });
    expect(bindVerifiedEmail).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
