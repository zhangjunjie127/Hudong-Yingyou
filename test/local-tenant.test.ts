import { randomUUID, scryptSync } from "node:crypto";
import {
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo, ListenOptions } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { TenantRegistration } from "../src/daemon/local-tenant-registration.js";
import {
  LocalTenantAccounts,
  verifyLocalTenantPassword,
} from "../src/daemon/local-tenant-accounts.js";
import { createLocalTenantServer } from "../src/daemon/local-tenant-http.js";
import {
  LOCAL_TENANT_API,
  LOCAL_TENANT_WORKSPACE_API,
} from "../src/shared/local-tenant.js";

test.skipIf(process.platform === "win32")(
  "self-registration creates a session for the new workspace and revokes the previous session on account switch",
  async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "hudong-accounts-"));
    const workers = new Map<string, string>();
    const servers: Server[] = [];
    const password = "isolated-test-password";

    async function listen(
      server: Server,
      address: ListenOptions,
    ): Promise<void> {
      servers.unshift(server);
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(address, resolve);
      });
    }

    try {
      const accounts = await LocalTenantAccounts.open(directory);
      const mailbox = new Map<string, string>();
      const registration = new TenantRegistration(
        async () => ({
          prompt: { kind: "turnstile", siteKey: "test-widget" },
          verify: async (answer) =>
            answer === "fixture-answer" ? "passed" : "invalid",
        }),
        async (email, code) => {
          mailbox.set(email, code);
        },
      );
      const gateway = createLocalTenantServer({
      accountMode: "verified",
        registration,
        renderer: directory,
        accounts,
        getWorker: async (account) => {
          let socketPath = workers.get(account.id);
          if (!socketPath) {
            socketPath = path.join(directory, `${workers.size}.sock`);
            const worker = createServer((request, response) => {
              if (request.url !== "/projects")
                return void response.writeHead(404).end();
              response.writeHead(200, { "content-type": "application/json" });
              response.end(
                JSON.stringify({ project: `Project for ${account.name}` }),
              );
            });
            await listen(worker, { path: socketPath });
            workers.set(account.id, socketPath);
          }
          return { socketPath };
        },
      });
      await listen(gateway, { host: "127.0.0.1", port: 0 });
      const origin = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
      const authenticate = async (
        action: "sign-up" | "sign-in",
        username: string,
        password: string,
        cookie?: string,
      ) => {
        let proof: { flow?: string; code?: string } = {};
        if (action === "sign-up") {
          const email = randomUUID() + "@example.test";
          const { flow } = await registration.start(email);
          await registration.passHuman(flow, "fixture-answer", "127.0.0.1");
          await registration.sendCode(flow);
          proof = { flow, code: mailbox.get(email) };
        }
        return fetch(origin + LOCAL_TENANT_API + "/" + action, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin,
            ...(cookie && { cookie }),
          },
          body: JSON.stringify({ username, password, ...proof }),
        });
      };
      const projects = (id: string, cookie?: string) =>
        fetch(`${origin}${LOCAL_TENANT_WORKSPACE_API}/${id}/projects`, {
          headers: cookie ? { cookie } : undefined,
        });
      const anonymous = await projects("unknown");
      expect(anonymous.status).toBe(401);
      expect(anonymous.headers.has("www-authenticate")).toBe(false);
      const invalid = await authenticate("sign-up", "Editor A", "short");
      expect(invalid.status).toBe(400);
      expect(await invalid.json()).toMatchObject({ code: "invalid_password" });
      expect((await authenticate("sign-in", "Editor A", password)).status).toBe(
        401,
      );

      const [first, duplicate] = await Promise.all([
        authenticate("sign-up", "Editor A", password),
        authenticate("sign-up", "Editor A", password),
      ]).then((responses) => responses.sort((a, b) => a.status - b.status));
      expect(first?.status).toBe(201);
      expect(duplicate?.status).toBe(409);
      expect(await duplicate?.json()).toMatchObject({ code: "username_taken" });
      const { user: a } = await first!.json();
      expect(a).toEqual({
        id: expect.any(String),
        name: "Editor A",
        email: expect.stringContaining("@example.test"),
      });
      const cookie = first!.headers.get("set-cookie")!;
      expect(cookie).toMatch(/; HttpOnly; SameSite=Strict;/);
      const firstSession = cookie.split(";")[0]!;
      expect(await (await projects(a.id, firstSession)).json()).toEqual({
        project: "Project for Editor A",
      });

      const switched = await authenticate(
        "sign-up",
        "创作者乙",
        password,
        firstSession,
      );
      expect(switched.status).toBe(201);
      const { user: b } = await switched.json();
      const secondSession = switched.headers.get("set-cookie")!.split(";")[0]!;
      expect((await projects(a.id, firstSession)).status).toBe(401);
      expect((await projects(a.id, secondSession)).status).toBe(403);
      expect(await (await projects(b.id, secondSession)).json()).toEqual({
        project: "Project for 创作者乙",
      });

      const signOutUrl = `${origin}${LOCAL_TENANT_API}/sign-out`;
      expect(
        (
          await fetch(signOutUrl, {
            method: "POST",
            headers: { cookie: secondSession },
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await fetch(signOutUrl, {
            method: "POST",
            headers: { origin, cookie: secondSession },
          })
        ).status,
      ).toBe(200);
      expect((await projects(b.id, secondSession)).status).toBe(401);
      const returning = await authenticate("sign-in", " editor a ", password);
      expect(returning.status).toBe(200);
      expect(await returning.json()).toEqual({ user: a });
    } finally {
      for (const server of servers) {
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        });
      }
      await rm(directory, { force: true, recursive: true });
    }
  },
);

test("preserves existing email-based accounts and persists new accounts without a password file", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "hudong-accounts-"));
  try {
    const file = path.join(directory, "accounts.json");
    const email = "creator-a@local.test";
    const legacyPassword = "previous-test-password";
    const salt = "1".repeat(32);
    const legacyAccount = {
      id: randomUUID(),
      email,
      name: "Previous editor",
      salt,
      hash: scryptSync(legacyPassword, Buffer.from(salt, "hex"), 32).toString(
        "hex",
      ),
    };
    await writeFile(file, JSON.stringify([legacyAccount]), { mode: 0o600 });

    const password = "current-test-password";
    const accounts = await LocalTenantAccounts.open(directory);
    const added = await accounts.register(" 新编辑者 ", password);
    const reopened = await LocalTenantAccounts.open(directory);
    expect(reopened.find(email)?.id).toBe(legacyAccount.id);
    expect(
      await verifyLocalTenantPassword(reopened.find(email), legacyPassword),
    ).toBe(true);
    expect(reopened.find("新编辑者")?.id).toBe(added.id);
    expect(
      await verifyLocalTenantPassword(reopened.find("新编辑者"), password),
    ).toBe(true);
    expect((await readFile(file, "utf8")).includes(password)).toBe(false);
    expect(await readdir(directory)).toEqual(["accounts.json"]);
    if (process.platform !== "win32")
      expect((await stat(file)).mode & 0o777).toBe(0o600);
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});
