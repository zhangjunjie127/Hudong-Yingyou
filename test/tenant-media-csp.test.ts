import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { Plugin } from "vite";
import config from "../vite.config.js";

afterEach(() => vi.unstubAllEnvs());

it("permits direct transfers on the tenant editor page without opening the playable sandbox", async () => {
  const origin = "https://editor-test.oss-cn-hangzhou.aliyuncs.com";
  vi.stubEnv("HUDONG_OSS_BROWSER_ORIGIN", origin);
  if (typeof config !== "function")
    throw new Error("Expected mode-specific Vite config");
  const plugins = (await config({ mode: "local-tenant", command: "build" }))
    .plugins;
  const plugin = plugins
    ?.flat()
    .find(
      (p): p is Plugin =>
        !!p &&
        typeof p === "object" &&
        "name" in p &&
        p.name === "local-tenant-csp",
    );
  if (!plugin || typeof plugin.transformIndexHtml !== "function")
    throw new Error("Expected tenant CSP hook");
  // This hook transforms only HTML and never uses Vite's logging context.
  const hook = plugin.transformIndexHtml;
  const transform = hook.bind({} as ThisParameterType<typeof hook>);
  const html = async (name: string) => {
    const filename = path.resolve(name);
    return await transform(await readFile(filename, "utf8"), {
      filename,
      path: "/" + name,
    });
  };
  expect(await html("index.html")).toMatch(
    new RegExp("connect-src [^;]*" + origin.replaceAll(".", "\\.") + ";"),
  );
  const sandbox = await html("playable-sandbox.html");
  expect(sandbox).toContain("connect-src 'none'");
  expect(sandbox).not.toContain(origin);
  expect(
    (await config({ mode: "production", command: "build" })).plugins?.flat(),
  ).not.toContainEqual(expect.objectContaining({ name: "local-tenant-csp" }));
});
