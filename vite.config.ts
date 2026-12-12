/// <reference types="vitest/config" />
import { readFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { douyinWorkbenchDownloads } from "./scripts/douyin-workbench-vite.js";
import { build as buildWithEsbuild } from "esbuild";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { parseChangelog } from "./src/shared/changelog.js";
import { LOCAL_TENANT_MODE, LOCAL_TENANT_TURNSTILE_ORIGIN } from "./src/shared/local-tenant.js";

const packageJson = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const daemonPort = process.env.DAEMON_PORT ?? env.DAEMON_PORT ?? "43110";
  // Vite blocks unknown hostnames; the LAN or custom domain is listed in .env.local.
  const allowedHosts = (env.VITE_ALLOWED_HOSTS ?? "").split(",").map((host) => host.trim()).filter(Boolean);
  return {
    base: "./",
    define: {
      __APP_VERSION__: JSON.stringify(packageJson.version),
      __APP_CHANGELOG__: JSON.stringify(parseChangelog(readFileSync(new URL("./CHANGELOG.md", import.meta.url), "utf8"))),
    },
    plugins: [
      playableSandboxPlugin(),
      react(),
      douyinWorkbenchDownloads(),
      ...(mode === LOCAL_TENANT_MODE ? [localTenantCsp(process.env.HUDONG_OSS_BROWSER_ORIGIN ?? env.HUDONG_OSS_BROWSER_ORIGIN)] : []),
    ],
    build: {
      outDir: "dist/renderer",
      emptyOutDir: true,
      rollupOptions: {
        input: {
          main: path.resolve(import.meta.dirname, "index.html"),
          douyinPreview: path.resolve(import.meta.dirname, "douyin-preview.html"),
          webGameHost: path.resolve(import.meta.dirname, "web-game-host.html"),
          playableSandbox: path.resolve(import.meta.dirname, "playable-sandbox.html"),
        },
      },
    },
    test: {
      include: ["test/**/*.test.{ts,tsx}"],
      setupFiles: ["./test/setup.ts"],
      // Real compiler builds and grammar initialization need bounded parallelism on Bun.
      maxWorkers: 4,
      // Playable build tests run real esbuild/vite builds and exceed the 5s default under parallel load.
      testTimeout: 30_000,
    },
    server: {
      strictPort: true,
      allowedHosts,
      watch: { ignored: ["**/.data/**", "**/dist/**", "**/desktop/douyin-workbench/player/**", "**/.runtime/windows-workbench/**"] },
      proxy: {
        "/api": {
          target: `http://127.0.0.1:${daemonPort}`,
          changeOrigin: false,
          rewrite: (path) => path.replace(/^\/api/, ""),
        },
      },
    },
  };
});

function localTenantCsp(mediaOrigin?: string): Plugin {
  // Only the public editor can contact the configured media bucket. The
  // untrusted playable sandbox and other installations retain their own CSP.
  if (mediaOrigin && !/^https:\/\/[a-z0-9][a-z0-9-]{1,61}[a-z0-9]\.oss-[a-z0-9-]+\.aliyuncs\.com$/.test(mediaOrigin)) {
    throw new Error("HUDONG_OSS_BROWSER_ORIGIN must be an exact HTTPS OSS bucket origin.");
  }
  const index = path.resolve(import.meta.dirname, "index.html");
  return {
    name: "local-tenant-csp",
    transformIndexHtml(html, { filename }) {
      if (filename !== index) return html;
      // The existing frame-src already allows HTTPS frames.
      if (mediaOrigin) html = html.replace(/\bconnect-src ([^;]+);/, `connect-src $1 ${mediaOrigin};`);
      return html.replace(
        /\bscript-src ([^;]+);/,
        `script-src $1 ${LOCAL_TENANT_TURNSTILE_ORIGIN};`,
      );
    },
  };
}

function playableSandboxPlugin(): Plugin {
  const html = readFileSync(
    new URL("./playable-sandbox.html", import.meta.url),
    "utf8",
  );
  const entry = path.resolve(
    import.meta.dirname,
    "src/renderer/playable-sandbox-entry.ts",
  );
  // Keep the full sandbox at its original URL for standalone players and old
  // tabs. Workbench frames use the same CSP and runtime without a second set
  // of all the built-in button PNGs.
  const previewHtml = html.replace("./assets/playable-sandbox.js", "./scene-preview.js");
  async function script(preview: boolean, dev: boolean) {
    const result = await buildWithEsbuild({
      entryPoints: [entry],
      bundle: true,
      charset: "utf8",
      format: "iife",
      platform: "browser",
      define: { __PLAYABLE_ART_FROM_HOST__: String(preview) },
      minify: !dev,
      sourcemap: dev ? "inline" : false,
      target: "es2022",
      write: false,
    });
    const javascript = result.outputFiles[0]?.text;
    if (!javascript) throw new Error("Sandbox build produced no output.");
    return javascript;
  }
  return {
    name: "playable-sandbox",
    async generateBundle() {
      this.emitFile({ type: "asset", fileName: "assets/scene-preview.html", source: previewHtml });
      this.emitFile({ type: "asset", fileName: "assets/scene-preview.js", source: await script(true, false) });
    },
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const pathname = new URL(
          request.url ?? "/",
          "http://localhost",
        ).pathname;
        if (pathname === "/playable-sandbox.html" || pathname === "/assets/scene-preview.html") {
          response.statusCode = 200;
          response.setHeader("Cache-Control", "no-store");
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          response.end(pathname === "/playable-sandbox.html" ? html : previewHtml);
          return;
        }
        const preview = pathname === "/assets/scene-preview.js";
        if (!preview && pathname !== "/assets/playable-sandbox.js") {
          next();
          return;
        }
        try {
          const javascript = await script(preview, true);
          response.statusCode = 200;
          response.setHeader("Cache-Control", "no-store");
          response.setHeader(
            "Content-Type",
            "text/javascript; charset=utf-8",
          );
          response.end(javascript);
        } catch (cause) {
          server.config.logger.error(
            cause instanceof Error ? cause.message : String(cause),
          );
          response.statusCode = 500;
          response.setHeader("Content-Type", "text/plain; charset=utf-8");
          response.end("Playable sandbox could not be built.");
        }
      });
    },
  };
}
