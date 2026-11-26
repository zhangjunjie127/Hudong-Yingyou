import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { buffer } from "node:stream/consumers";
import Fastify from "fastify";
import { afterEach, expect, it, vi } from "vitest";
import { ZipFile } from "yazl";
import { registerDouyinPreviews } from "../src/daemon/douyin-preview-routes.js";
import { openPreviewZip } from "../src/renderer/douyin-preview-zip.js";
import type { ProjectState } from "../src/shared/contracts.js";

const integrity = (text: string) =>
  "sha256-" + createHash("sha256").update(text).digest("base64");
const assetPath = "./assets/media/sample.mp4";
const manifest = {
  version: 1,
  scope: "published:demo",
  graphSignature: "a".repeat(64),
  runtime: "playable-nodes",
  mediaLoading: "scene",
  definition: { path: "./playable.json", integrity: integrity("definition") },
  assets: {
    clip: {
      path: assetPath,
      type: "video",
      contentType: "video/mp4",
      size: 5,
      integrity: integrity("video"),
    },
  },
};
const controller = () => new AbortController();
async function makeZip(files: Record<string, string>, compress: boolean) {
  const zip = new ZipFile();
  for (const [p, s] of Object.entries(files))
    zip.addBuffer(Buffer.from(s), p, { compress });
  const bytes = buffer(zip.outputStream);
  zip.end();
  return new File([new Uint8Array(await bytes)], "story.zip");
}
const packageFiles = {
  "miniapp/project.config.json": JSON.stringify({ compileType: "miniprogram" }),
  "miniapp/app.json": "{}",
  "web/manifest.json": JSON.stringify(manifest),
  "web/playable.json": "definition",
  "web/assets/media/sample.mp4": "video",
  "web/unrelated.js": "this is not a player resource",
};
it.each([false, true])(
  "reads a complete export locally, including a wrapped ZIP (compression: %s)",
  async (compress) => {
    const files = Object.fromEntries(
      Object.entries(packageFiles).map(([key, value]) => [
        compress ? "渡口/" + key : key,
        value,
      ]),
    );
    const zip = await makeZip(files, compress);
    const opened = await openPreviewZip(zip, controller().signal);
    try {
      expect(opened.manifest).toEqual(manifest);
      expect(
        new TextDecoder().decode(await opened.readFile(assetPath, 5)),
      ).toBe("video");
      expect(() => opened.readFile("./unrelated.js", 4096)).toThrow();
      await expect(opened.readFile(assetPath, 2)).rejects.toThrow();
    } finally {
      await opened.close();
    }
  },
);
it("rejects an unrelated ZIP or a manifest referring to a missing file, and cancels a closed reader", async () => {
  const incomplete = { ...packageFiles };
  delete (incomplete as Record<string, string>)["web/assets/media/sample.mp4"];
  for (const files of [incomplete, { "game.js": "", "game.json": "{}" }]) {
    await expect(
      openPreviewZip(await makeZip(files, false), controller().signal),
    ).rejects.toThrow();
  }
  const c = controller();
  const opened = await openPreviewZip(
    await makeZip(packageFiles, false),
    c.signal,
  );
  c.abort();
  try {
    await expect(opened.readFile(assetPath, 5)).rejects.toThrow();
  } finally {
    await opened.close();
  }
});

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((p) => rm(p, { recursive: true, force: true })),
  );
});
it("serves only a project's prepared data and releases the snapshot on close or daemon shutdown", async () => {
  const app = Fastify();
  const ids = new Set(["one", "two"]);
  const made: string[] = [];
  const prepare = vi.fn(async (_: ProjectState, _unfinished?: true) => {
    const dir = await mkdtemp(path.join(tmpdir(), "douyin-preview-test-"));
    roots.push(dir);
    made.push(dir);
    await Promise.all([
      writeFile(path.join(dir, "manifest.json"), JSON.stringify(manifest)),
      writeFile(path.join(dir, "playable.json"), "prepared data"),
      writeFile(path.join(dir, "index.html"), "not a data file"),
    ]);
    return dir;
  });
  registerDouyinPreviews(app, {
    project: (id) =>
      ids.has(id)
        ? ({ id, type: "interactive-story" } as ProjectState)
        : undefined,
    busy: () => false,
    prepare,
    release: () => {},
  });
  const base = "/projects/one/interactive-story/douyin-previews";
  try {
    const start = await app.inject({
      method: "POST",
      url: base,
      payload: { previewUnconnected: true },
    });
    expect(start.statusCode).toBe(200);
    const { id, manifest: actual } = start.json();
    expect(actual).toEqual(manifest);
    expect(prepare).toHaveBeenCalledWith(
      expect.objectContaining({ id: "one" }),
      true,
    );
    const get = (root: string, p: string) =>
      app.inject({
        url: root + "/" + id + "/file?" + new URLSearchParams({ path: p }),
      });
    expect((await get(base, "./playable.json")).body).toBe("prepared data");
    expect((await get(base, "./index.html")).statusCode).toBe(404);
    expect(
      (await get(base.replace("/one/", "/two/"), "./playable.json")).statusCode,
    ).toBe(404);
    await app.inject({
      method: "DELETE",
      url: base.replace("/one/", "/two/") + "/" + id,
    });
    expect((await get(base, "./playable.json")).statusCode).toBe(200);
    await app.inject({ method: "DELETE", url: base + "/" + id });
    expect((await get(base, "./playable.json")).json().code).toBe(
      "preview_expired",
    );
    expect(
      (await app.inject({ method: "POST", url: base, payload: {} })).statusCode,
    ).toBe(200);
  } finally {
    await app.close();
  }
  const { access } = await import("node:fs/promises");
  for (const dir of made) await expect(access(dir)).rejects.toThrow();
});
