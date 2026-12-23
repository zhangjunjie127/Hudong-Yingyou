import { startEggRelay } from "./egg-relay.js";
import { startMediaRelay } from "./tenant-media-relay.js";
import { MEDIA_SOCKET, type TenantVideoStore } from "./tenant-media.js";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import path from "node:path";
import type { LocalTenantAccount } from "./local-tenant-accounts.js";
import {
  tenantModelSocket,
  startLocalModelRelay,
  type TenantProvider,
} from "./local-tenant-model.js";

export interface LocalTenantWorker {
  socketPath: string;
  closed: Promise<void>;
  close(): void;
}

const APP = "/app";
const TENANT = "/tenant";
const SOCKET_MOUNT = "/run/hudong-tenant";
const SOCKET_FILE = "daemon.sock";
const APPLICATION_FILES = [
  "package.json",
  "dist",
  "node_modules",
  "plugins",
  ".runtime/preinstalled-plugins",
];

export async function startLocalTenantWorker(
  root: string,
  repository: string,
  account: LocalTenantAccount,
  providers: readonly TenantProvider[] = [],
  media?: TenantVideoStore & { close(): Promise<void> },
  eggKey?: () => Promise<string | undefined>,
): Promise<LocalTenantWorker> {
  if (process.platform !== "linux")
    throw new Error("Run local tenants on Linux or WSL with Bubblewrap.");
  const storage = path.join(root, "tenants", account.id);
  await mkdir(storage, { mode: 0o700, recursive: true });
  const directory = await realpath(storage);
  const node = await realpath(process.execPath);
  // Unix socket addresses have a short byte limit, independent of where the
  // account's persistent data is stored. Only this worker sees its socket mount.
  const socketDirectory = await mkdtemp("/tmp/hudong-tenant-");
  const socketPath = path.join(socketDirectory, SOCKET_FILE);
  const relays: Awaited<ReturnType<typeof startLocalModelRelay>>[] = [];
  let stopEgg: (() => Promise<void>) | undefined;
  let stopMedia: (() => Promise<void>) | undefined;
  try {
    if (eggKey) stopEgg = await startEggRelay(path.join(socketDirectory, "egg.sock"), eggKey);
    if (media) stopMedia = await startMediaRelay(path.join(socketDirectory, MEDIA_SOCKET), media);
    for (const [index, provider] of providers.entries()) {
      relays.push(
        await startLocalModelRelay(
          path.join(socketDirectory, tenantModelSocket(index)),
          provider,
        ),
      );
    }
  } catch (error) {
    for (const relay of relays) relay.close();
    await stopEgg?.();
    await stopMedia?.();
    await media?.close();
    await rm(socketDirectory, { force: true, recursive: true });
    throw error;
  }
  const args = [
    ["--unshare-user", "--unshare-all", "--disable-userns"],
    ["--die-with-parent", "--new-session", "--clearenv"],
    ["--ro-bind", "/usr", "/usr"],
    ["--symlink", "usr/bin", "/bin"],
    ["--symlink", "usr/sbin", "/sbin"],
    ["--symlink", "usr/lib", "/lib"],
    ["--symlink", "usr/lib64", "/lib64"],
    ["--ro-bind-try", "/etc/ssl/certs", "/etc/ssl/certs"],
    ["--dev", "/dev"],
    ["--proc", "/proc"],
    ["--tmpfs", "/tmp"],
    ["--ro-bind", node, "/tools/node"],
    ...APPLICATION_FILES.map((file) => [
      "--ro-bind",
      path.join(repository, file),
      `${APP}/${file}`,
    ]),
    ["--bind", directory, TENANT],
    ["--bind", socketDirectory, SOCKET_MOUNT],
    ["--setenv", "HOME", `${TENANT}/home`],
    ["--setenv", "PATH", "/tools:/usr/bin"],
    ["--setenv", "LANG", "C.UTF-8"],
    ["--setenv", "OHMYGAME_TENANT_SOCKET", `${SOCKET_MOUNT}/${SOCKET_FILE}`],
    ...(eggKey ? [["--setenv", "HUDONG_EGG_RELAY", "1"]] : []),
    ...(media ? [["--setenv", "HUDONG_MEDIA_RELAY", "1"]] : []),
    ...(providers.length
      ? [
          [
            "--setenv",
            "OHMYGAME_TENANT_MODELS",
            JSON.stringify(providers.map((provider) => provider.manifest)),
          ],
        ]
      : []),
    ["--chdir", TENANT],
    ["--", "/tools/node", `${APP}/dist/daemon/local-tenant-worker.js`],
  ].flat();
  const child = spawn("bwrap", args, { stdio: ["ignore", "pipe", "pipe"] });
  const closed = new Promise<void>((resolve) => {
    child.once("close", () => {
      for (const relay of relays) relay.close();
      void Promise.allSettled([stopEgg?.(), stopMedia?.(), media?.close()]).then(() => rm(socketDirectory, { force: true, recursive: true }))
        .catch(() => {})
        .finally(resolve);
    });
  });
  try {
    await ready(child);
  } catch (error) {
    child.kill("SIGKILL");
    await closed;
    throw error;
  }
  return {
    socketPath,
    closed,
    close: () => {
      child.kill();
    },
  };
}

function ready(child: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    let output = "";
    let errors = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      errors = (errors + chunk.toString()).slice(-1800);
    });
    const timeout = setTimeout(
      () => reject(new Error("The isolated story daemon did not start.")),
      25000,
    );
    function failure(cause: unknown): void {
      clearTimeout(timeout);
      reject(
        cause instanceof Error
          ? cause
          : new Error(errors.trim() || "The isolated story daemon exited."),
      );
    }
    child.once("error", failure);
    child.once("close", failure);
    child.stdout?.on("data", (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-2000);
      if (!output.includes("LOCAL_TENANT_WORKER_READY\n")) return;
      clearTimeout(timeout);
      resolve();
    });
  });
}
