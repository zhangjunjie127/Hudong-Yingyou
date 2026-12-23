import { eggAccounts } from "./eggapi-account.js";
import { configuredOssClient, tenantOssStore } from "./tenant-oss.js";
import { access, mkdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  LocalTenantAccounts,
  type LocalTenantAccount,
} from "./local-tenant-accounts.js";
import { startTenantAdmin } from "./local-tenant-admin.js";
import { createLocalTenantServer } from "./local-tenant-http.js";
import { loadEnvironmentFiles } from "./environment.js";
import { LocalTenantEmailVerification } from "./local-tenant-email-verification.js";
import { loadLocalTenantEmailSender } from "./local-tenant-mail.js";
import { personalChat } from "./personal-chat.js";
import { loadTenantModelAccess } from "./local-tenant-model-access.js";
import {
  startLocalTenantWorker,
  type LocalTenantWorker,
} from "./local-tenant-sandbox.js";
import { TenantRegistration } from "./local-tenant-registration.js";
import { registrationHumanProvider } from "./local-tenant-registration-human.js";
import { loadLocalTenantTurnstile } from "./local-tenant-turnstile.js";

const repository = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
loadEnvironmentFiles(repository, "development");
const state = path.resolve(
  process.env.HUDONG_TENANT_STATE ??
    path.join(homedir(), ".local/state/hudong-local-tenants"),
);
await mkdir(state, { recursive: true, mode: 0o700 });
const root = await realpath(state);
await serve(root);

async function serve(root: string): Promise<void> {
  const renderer = path.join(repository, "dist", "tenant-renderer");
  await access(path.join(renderer, "index.html"));
  const port = Number(process.env.HUDONG_TENANT_PORT ?? 43130);
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535)
    throw new Error("Invalid HUDONG_TENANT_PORT.");
  const accounts = await LocalTenantAccounts.open(root);
  const accountMode = process.env.HUDONG_TENANT_ACCOUNT_MODE ?? "manual";
  if (accountMode !== "manual" && accountMode !== "verified")
    throw new Error("Invalid HUDONG_TENANT_ACCOUNT_MODE.");
  // Manual mode must not load SMTP credentials, render a captcha or send mail.
  const sender =
    accountMode === "verified"
      ? await loadLocalTenantEmailSender(process.env).catch((error: Error) => {
          console.warn(error.message);
          return undefined;
        })
      : undefined;
  const turnstile =
    accountMode === "verified"
      ? loadLocalTenantTurnstile(process.env)
      : undefined;
  const personal =
    process.env.HUDONG_PERSONAL_CHAT === "1" ? personalChat(root) : undefined;
  const egg = personal ? eggAccounts(root) : undefined;
  const modelsFor = personal
    ? personal.providers
    : await loadTenantModelAccess(process.env).catch(() => {
        console.warn(
          "The shared model configuration could not be loaded; no shared model access was granted.",
        );
        return () => [];
      });
  const oss = await configuredOssClient(process.env.HUDONG_OSS_CONFIG);
  const workers = new Map<string, Promise<LocalTenantWorker>>();
  let stopping = false;

  function getWorker(account: LocalTenantAccount): Promise<LocalTenantWorker> {
    if (stopping)
      return Promise.reject(new Error("The local workspace is shutting down."));
    const current = workers.get(account.id);
    if (current) return current;
    const started = Promise.resolve(modelsFor(account.id)).then((providers) =>
      startLocalTenantWorker(
        root,
        repository,
        account,
        providers,
        oss ? tenantOssStore(oss, account.id) : undefined,
        egg ? () => egg.read(account.id) : undefined,
      ),
    );
    workers.set(account.id, started);
    void started
      .then(
        (worker) => worker.closed,
        () => {},
      )
      .then(() => {
        if (workers.get(account.id) === started) workers.delete(account.id);
      });
    return started;
  }

  const server = createLocalTenantServer({
    renderer,
    egg,
    personal: personal && {
      status: personal.status,
      discover: personal.discover,
      async save(id, input) {
        await personal.save(id, input);
        const current = workers.get(id);
        if (current) {
          const worker = await current;
          worker.close();
          await worker.closed;
        }
      },
    },
    publicOrigin: process.env.HUDONG_TENANT_PUBLIC_ORIGIN,
    accountMode,
    registration:
      accountMode === "verified"
        ? new TenantRegistration(
            registrationHumanProvider(
              process.env.HUDONG_REGISTRATION_HUMAN_CHECK,
              turnstile,
            ),
            sender,
          )
        : undefined,
    accounts,
    emailVerification:
      accountMode === "verified"
        ? new LocalTenantEmailVerification(accounts, sender)
        : undefined,
    turnstile,
    getWorker,
    reportError: (error) =>
      console.error(
        "Local tenant request failed:",
        error instanceof Error ? error.message : error,
      ),
  });
  const adminPath = process.env.HUDONG_TENANT_ADMIN_SOCKET;
  const admin =
    accountMode === "manual" && adminPath
      ? await startTenantAdmin(adminPath, accounts)
      : undefined;
  server.once("error", (error) => {
    console.error(error.message);
    process.exitCode = 1;
    stop();
  });
  server.listen(port, "127.0.0.1", () => {
    console.log("Workspace accounts ready on loopback port " + port);
  });
  function stop(): void {
    if (stopping) return;
    stopping = true;
    if (admin) void admin.close();
    server.close();
    server.closeAllConnections();
    for (const work of workers.values())
      void work.then(
        (worker) => worker.close(),
        () => {},
      );
  }
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
