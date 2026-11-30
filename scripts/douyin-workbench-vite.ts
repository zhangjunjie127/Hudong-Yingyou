import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { Plugin } from "vite";

async function collectSignature(target: string, skipDirs: Set<string>, out: string[]): Promise<void> {
  let info;
  try {
    info = await stat(target);
  } catch {
    out.push(`${target}:missing`);
    return;
  }
  if (!info.isDirectory()) {
    out.push(`${target}:${info.size}:${Math.trunc(info.mtimeMs)}`);
    return;
  }
  const entries = await readdir(target, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const child = path.join(target, entry.name);
    if (entry.isDirectory() && skipDirs.has(child)) continue;
    await collectSignature(child, skipDirs, out);
  }
}

async function computeWorkbenchInputStamp(): Promise<string> {
  const skip = new Set([path.resolve("desktop/douyin-workbench/player")]);
  const lines: string[] = [];
  for (const input of [
    path.resolve("desktop/douyin-workbench"),
    path.resolve("src/player"),
    path.resolve("src/shared"),
    path.resolve("scripts/build-douyin-workbench.mjs"),
    path.resolve("package.json"),
  ]) {
    await collectSignature(input, skip, lines);
  }
  for (const artifact of [
    "DouyinWorkbench.exe",
    "DouyinWorkbench.json",
    "douyin-workbench-skill.zip",
  ]) {
    try {
      await stat(path.join(".runtime", "windows-workbench", artifact));
    } catch {
      lines.push(`missing-artifact:${artifact}`);
    }
  }
  return lines.join("\n");
}

export interface DouyinWorkbenchPluginOptions {
  build?: (out?: string) => Promise<void>;
  computeStamp?: () => Promise<string>;
}

export function douyinWorkbenchDownloads(
  options?: DouyinWorkbenchPluginOptions,
): Plugin {
  const build =
    options?.build ??
    (async (out?: string) => {
      await promisify(execFile)(
        process.execPath,
        [
          path.resolve("scripts/build-douyin-workbench.mjs"),
          ...(out ? [out] : []),
        ],
        { maxBuffer: 4 * 1024 * 1024 },
      );
    });
  const computeStamp = options?.computeStamp ?? computeWorkbenchInputStamp;
  let prepared: Promise<void> | undefined;
  let preparedStamp = "";
  return {
    name: "douyin-workbench-downloads",
    async writeBundle(opts) {
      if (opts.dir) await build(opts.dir);
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const pathname = req.url?.split("?")[0] ?? "";
        if (
          !/^\/downloads\/(?:DouyinWorkbench\.(?:exe|json)|douyin-workbench-skill\.zip)$/.test(
            pathname,
          )
        )
          return next();
        if (req.method !== "GET" && req.method !== "HEAD") {
          res.writeHead(405).end();
          return;
        }
        try {
          const stamp = await computeStamp();
          if (!prepared || preparedStamp !== stamp) {
            preparedStamp = stamp;
            const currentStamp = stamp;
            prepared = build().catch((e) => {
              if (preparedStamp === currentStamp) prepared = undefined;
              throw e;
            });
          }
          await prepared;
          const file = path.join(
            ".runtime",
            "windows-workbench",
            path.basename(pathname),
          );
          const info = await stat(file);
          res.setHeader("Content-Length", info.size);
          res.setHeader(
            "Content-Type",
            pathname.endsWith(".exe")
              ? "application/octet-stream"
              : pathname.endsWith(".zip")
                ? "application/zip"
                : "application/json",
          );
          if (req.method === "HEAD") {
            res.end();
            return;
          }
          createReadStream(file)
            .on("error", () => res.destroy())
            .pipe(res);
        } catch {
          res.writeHead(503).end("Windows workbench build unavailable");
        }
      });
    },
  };
}
