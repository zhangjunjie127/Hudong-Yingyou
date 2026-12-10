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

test.skipIf(process.platform === "win32")(
  "updates display name and password securely, revokes stale sessions, and guards concurrent writes",
  async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "hudong-account-edit-"));
    const workers = new Map<string, string>();
    const servers: Server[] = [];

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
      const initialPassword = "initial-account-secret";
      const [userA, userB] = await Promise.all([
        accounts.register("editor01", initialPassword),
        accounts.register("editor02", initialPassword),
      ]);
      const gateway = createLocalTenantServer({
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
              response.end(JSON.stringify({ accountId: account.id }));
            });
            await listen(worker, { path: socketPath });
            workers.set(account.id, socketPath);
          }
          return { socketPath };
        },
      });
      await listen(gateway, { host: "127.0.0.1", port: 0 });
      const origin = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;

      const signIn = (username: string, password: string) =>
        fetch(`${origin}${LOCAL_TENANT_API}/sign-in`, {
          method: "POST",
          headers: { "content-type": "application/json", origin },
          body: JSON.stringify({ username, password }),
        });
      const postAccount = (
        accountId: string,
        action: "profile" | "password",
        body: object,
        cookie: string,
      ) =>
        fetch(
          `${origin}${LOCAL_TENANT_WORKSPACE_API}/${accountId}/account/${action}`,
          {
            method: "POST",
            headers: { "content-type": "application/json", origin, cookie },
            body: JSON.stringify(body),
          },
        );
      const getProjects = (accountId: string, cookie: string) =>
        fetch(`${origin}${LOCAL_TENANT_WORKSPACE_API}/${accountId}/projects`, {
          headers: { cookie },
        });

      const login1 = await signIn("editor01", initialPassword);
      const login2 = await signIn("editor01", initialPassword);
      const loginB = await signIn("editor02", initialPassword);
      expect(login1.status).toBe(200);
      expect(login2.status).toBe(200);
      expect(loginB.status).toBe(200);
      const session1 = login1.headers.get("set-cookie")!.split(";")[0]!;
      const session2 = login2.headers.get("set-cookie")!.split(";")[0]!;
      const sessionB = loginB.headers.get("set-cookie")!.split(";")[0]!;

      // Cross-workspace edit is forbidden.
      expect(
        (await postAccount(userA!.id, "profile", { name: "Hijack" }, sessionB))
          .status,
      ).toBe(403);
      // Invalid display name is rejected.
      const badName = await postAccount(
        userA!.id,
        "profile",
        { name: "   " },
        session1,
      );
      expect(badName.status).toBe(400);
      expect(await badName.json()).toEqual({ code: "invalid_username" });

      // Update display name; login username and account ID stay intact.
      const renamed = await postAccount(
        userA!.id,
        "profile",
        { name: "剧作者一号" },
        session1,
      );
      expect(renamed.status).toBe(200);
      expect(await renamed.json()).toEqual({
        user: { id: userA!.id, name: "剧作者一号" },
      });
      expect((await signIn("剧作者一号", initialPassword)).status).toBe(401);
      expect((await signIn("editor01", initialPassword)).status).toBe(200);

      // Wrong current password fails; valid password change rotates current cookie and revokes other sessions.
      const wrongPass = await postAccount(
        userA!.id,
        "password",
        { currentPassword: "wrong-password", password: "updated-secret-1" },
        session1,
      );
      expect(wrongPass.status).toBe(400);
      expect(await wrongPass.json()).toEqual({
        code: "invalid_current_password",
      });

      const updatedPass = await postAccount(
        userA!.id,
        "password",
        { currentPassword: initialPassword, password: "updated-secret-1" },
        session1,
      );
      expect(updatedPass.status).toBe(200);
      const rotatedSession = updatedPass.headers
        .get("set-cookie")!
        .split(";")[0]!;
      expect(rotatedSession).not.toBe(session1);
      expect((await getProjects(userA!.id, session1)).status).toBe(401);
      expect((await getProjects(userA!.id, session2)).status).toBe(401);
      expect((await getProjects(userA!.id, rotatedSession)).status).toBe(200);
      expect((await signIn("editor01", initialPassword)).status).toBe(401);
      expect((await signIn("editor01", "updated-secret-1")).status).toBe(200);

      // Persists across reload and rejects stale provisioning CSV password.
      const reopened = await LocalTenantAccounts.open(directory);
      expect(reopened.find("editor01")?.name).toBe("剧作者一号");
      expect(
        await verifyLocalTenantPassword(
          reopened.find("editor01"),
          "updated-secret-1",
        ),
      ).toBe(true);
      await expect(
        reopened.provisionManual([
          { username: "editor01", password: initialPassword },
        ]),
      ).rejects.toMatchObject({ code: "username_taken" });

      // Concurrent password updates with the same old password: only one succeeds.
      const [raceA, raceB] = await Promise.all([
        accounts.updatePassword(
          userB!,
          initialPassword,
          "concurrent-password-a",
        ),
        accounts.updatePassword(
          userB!,
          initialPassword,
          "concurrent-password-b",
        ),
      ].map((promise) =>
        promise.then(
          () => ({ ok: true as const }),
          (error: unknown) => ({ ok: false as const, error }),
        ),
      ));
      expect([raceA.ok, raceB.ok].filter(Boolean)).toHaveLength(1);
      const loser = raceA.ok ? raceB : raceA;
      expect(!loser.ok && loser.error).toMatchObject({
        code: "credential_conflict",
        status: 409,
      });

      // Rate-limits repeated password change attempts per account.
      let limitedStatus = 0;
      for (let i = 0; i < 10; i++) {
        const res = await postAccount(
          userA!.id,
          "password",
          { currentPassword: "wrong", password: "another-password" },
          rotatedSession,
        );
        if (res.status === 429) {
          limitedStatus = res.status;
          expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
          expect(await res.json()).toMatchObject({ code: "rate_limited" });
          break;
        }
      }
      expect(limitedStatus).toBe(429);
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
