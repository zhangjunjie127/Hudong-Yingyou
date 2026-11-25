import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { test, expect } from "vitest";
import { LocalTenantAccounts } from "../src/daemon/local-tenant-accounts.js";
import { createLocalTenantServer } from "../src/daemon/local-tenant-http.js";

test("the HTTPS gateway registers and restores a host-only session behind a loopback proxy", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "hudong-public-auth-"));
  const host = "studio.example";
  const publicOrigin = "https://" + host;
  const server = createLocalTenantServer({
    renderer: dir,
    publicOrigin,
    accounts: await LocalTenantAccounts.open(dir),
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
    const body = JSON.stringify({
      username: "creator",
      password: "test-only-password",
    });
    const registration = await fetch(api + "/sign-up", {
      method: "POST",
      headers,
      body,
    });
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
    expect(await ended.json()).toEqual({ user: null });
  } finally {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
    await rm(dir, { recursive: true, force: true });
  }
});
