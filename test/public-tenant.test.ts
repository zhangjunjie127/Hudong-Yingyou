import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { test, expect, vi } from "vitest";
import { TenantRegistration } from "../src/daemon/local-tenant-registration.js";
import { LocalTenantAccounts } from "../src/daemon/local-tenant-accounts.js";
import { createLocalTenantServer } from "../src/daemon/local-tenant-http.js";

test("the HTTPS gateway registers and restores a host-only session behind a loopback proxy", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "hudong-public-auth-"));
  const host = "studio.example";
  const publicOrigin = "https://" + host;
  const mail = vi.fn(async (_email: string, _code: string) => {});
  const accounts = await LocalTenantAccounts.open(dir);
  const register = new TenantRegistration(
    async () => ({
      prompt: { kind: "turnstile", siteKey: "unit-test" },
      verify: async (input, hostname) =>
        input === "unit-human" && hostname === host ? "passed" : "invalid",
    }),
    mail,
  );
  const server = createLocalTenantServer({
      accountMode: "verified",
    registration: register,
    renderer: dir,
    publicOrigin,
    accounts,
    getWorker: async () => {
      throw new Error("Login does not need a worker");
    },
  });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const api =
      "http://127.0.0.1:" +
      (server.address() as AddressInfo).port +
      "/api/local-auth";
    const headers = {
      host,
      origin: publicOrigin,
      "content-type": "application/json",
    };
    const credentials = { username: "creator", password: "test-only-password" };
    const email = "Owner@example.test";
    const post = (endpoint: string, body: object) =>
      fetch(api + "/" + endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
    expect((await post("sign-up", credentials)).status).toBe(403);
    const { flow } = await (await post("registration/start", { email })).json();
    expect((await post("registration/send-code", { flow })).status).toBe(403);
    expect(mail).not.toHaveBeenCalled();
    expect(
      (await post("registration/human", { flow, answer: "unit-human" })).status,
    ).toBe(200);
    expect(mail).not.toHaveBeenCalled();
    expect((await post("registration/send-code", { flow })).status).toBe(200);
    expect(mail).toHaveBeenCalledExactlyOnceWith(
      email,
      expect.stringMatching(/^\d{6}$/),
    );
    const code = mail.mock.calls[0]![1];
    expect(
      (await post("sign-up", { ...credentials, flow, code: "invalid" })).status,
    ).toBe(400);
    expect(accounts.find("creator")).toBeUndefined();
    expect(
      (await (await fetch(api + "/session", { headers: { host } })).json())
        .user,
    ).toBeNull();
    const registration = await post("sign-up", { ...credentials, flow, code });
    expect(accounts.find("owner@example.test")?.verifiedEmail).toBe(email);
    expect(
      (await post("sign-up", { ...credentials, flow, code })).status,
    ).not.toBe(201);
    expect(registration.status).toBe(201);
    const issued = registration.headers.get("set-cookie")!;
    expect(issued).toMatch(/^__Host-hudong_session=/);
    expect(issued).toContain("; Path=/; Secure; HttpOnly; SameSite=Strict;");
    expect(issued).not.toContain("Domain=");
    const cookie = issued.split(";")[0]!;
    const current = await fetch(api + "/session", {
      headers: { host, cookie },
    });
    expect(await current.json()).toMatchObject({ user: { name: "creator" } });
    expect((await fetch(api + "/session")).status).toBe(400);
    const end = await fetch(api + "/sign-out", {
      method: "POST",
      headers: { ...headers, cookie },
    });
    expect(end.status).toBe(200);
    expect(end.headers.get("set-cookie")).toContain("Max-Age=0");
    const ended = await fetch(api + "/session", { headers: { host, cookie } });
    expect(await ended.json()).toEqual({ user: null, accountMode: "verified" });
    const returning = await post("sign-in", {
      username: email.toLowerCase(),
      password: credentials.password,
    });
    expect(returning.status).toBe(200);
    expect((await returning.json()).user.email).toBe(email);
    expect(
      (await (await LocalTenantAccounts.open(dir)).find("creator"))
        ?.verifiedEmail,
    ).toBe(email);
  } finally {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
    await rm(dir, { recursive: true, force: true });
  }
});
