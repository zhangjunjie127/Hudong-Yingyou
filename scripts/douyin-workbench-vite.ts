import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { Plugin } from "vite";

export function douyinWorkbenchDownloads(): Plugin {
  const build = async (out?: string) => {
    await promisify(execFile)(
      process.execPath,
      [
        path.resolve("scripts/build-douyin-workbench.mjs"),
        ...(out ? [out] : []),
      ],
      { maxBuffer: 4 * 1024 * 1024 },
    );
  };
  let prepared: Promise<void> | undefined;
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
          prepared ??= build().catch((e) => {
            prepared = undefined;
            throw e;
          });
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
