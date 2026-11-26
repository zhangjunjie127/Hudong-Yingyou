import { once } from "node:events";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, vi } from "vitest";
import { LocalTenantAccounts } from "../src/daemon/local-tenant-accounts.js";
import { startTenantAdmin } from "../src/daemon/local-tenant-admin.js";
import { createLocalTenantServer } from "../src/daemon/local-tenant-http.js";
import { TenantRegistration } from "../src/daemon/local-tenant-registration.js";

test.skipIf(process.platform === "win32")(
  "only the private operator socket provisions batches; retries preserve IDs and collisions leave the entire store untouched",
  async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "hudong-manual-"));
    const db = await LocalTenantAccounts.open(dir);
    const legacy = await db.register(
      "Existing",
      "previous-secret-value",
      "existing@example.test",
    );
    const socketPath = path.join(dir, "admin.sock");
    const admin = await startTenantAdmin(socketPath, db);
    const sendMail = vi.fn(async () => {});
    const gateway = createLocalTenantServer({
      renderer: dir,
      accounts: db,
      registration: new TenantRegistration(undefined, sendMail),
      getWorker: async () => {
        throw Error("unexpected worker");
      },
    });
    const issue = (body: unknown) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const r = request(
          {
            socketPath,
            path: "/accounts",
            method: "POST",
            headers: { "content-type": "application/json" },
          },
          (res) => {
            let text = "";
            res.on("data", (c) => {
              text += c;
            });
            res.on("end", () =>
              resolve({ status: res.statusCode!, body: text }),
            );
            res.on("error", reject);
          },
        );
        r.on("error", reject);
        r.end(JSON.stringify(body));
      });
    try {
      gateway.listen(0, "127.0.0.1");
      await once(gateway, "listening");
      const origin =
        "http://127.0.0.1:" + (gateway.address() as AddressInfo).port;
      const post = (route: string, body: object, cookie?: string) =>
        fetch(origin + route, {
          method: "POST",
          headers: {
            origin,
            "content-type": "application/json",
            ...(cookie && { cookie }),
          },
          body: JSON.stringify(body),
        });
      await expect(
        (await fetch(origin + "/api/local-auth/session")).json(),
      ).resolves.toEqual({ user: null, accountMode: "manual" });
      for (const route of [
        "registration/start",
        "registration/human",
        "registration/send-code",
        "sign-up",
      ]) {
        const disabled = await post("/api/local-auth/" + route, {});
        expect(disabled.status).toBe(403);
        expect(await disabled.json()).toEqual({ code: "manual_accounts" });
      }
      expect((await stat(socketPath)).mode & 0o777).toBe(0o600);
      const batch = [
        { username: "Member01", password: "first-private-password" },
        { username: "Member02", password: "second-private-password" },
      ];
      const created = await issue(batch);
      expect(created).toEqual({ status: 200, body: '{"count":2}' });
      const saved = await readFile(path.join(dir, "accounts.json"), "utf8");
      expect(saved).not.toContain(batch[0]!.password);
      expect((await issue(batch)).status).toBe(200);
      const collision = await issue([
        { username: "MustNotExist", password: "a-test-password" },
        { username: "member02", password: "different-password" },
      ]);
      expect(collision.status).toBe(409);
      expect(db.find("MustNotExist")).toBeUndefined();
      expect(await readFile(path.join(dir, "accounts.json"), "utf8")).toBe(
        saved,
      );
      const persisted = await LocalTenantAccounts.open(dir);
      expect(persisted.find("Existing")).toEqual(legacy);
      const r = await post("/api/local-auth/sign-in", batch[0]!);
      expect(r.status).toBe(200);
      const user = (await r.json()).user;
      expect(user.id).toBe(persisted.find("Member01")!.id);
      expect(persisted.find("Member01")!.id).not.toBe(
        persisted.find("Member02")!.id,
      );
      const cookie = r.headers.get("set-cookie")!.split(";")[0]!;
      const email = await post(
        "/api/local-workspace/" + user.id + "/account/email/send-code",
        {},
        cookie,
      );
      expect(email.status).toBe(403);
      expect(sendMail).not.toHaveBeenCalled();
    } finally {
      const c = once(gateway, "close");
      gateway.close();
      gateway.closeAllConnections();
      await c;
      await admin.close();
      await rm(dir, { recursive: true, force: true });
    }
  },
);
