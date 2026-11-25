import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { writeDouyinMiniApp } from "../src/daemon/publish/douyin-mini-app.js";
import type { DouyinMiniAppOptions } from "../src/shared/story-download-formats.js";

const roots: string[] = [];
const ready = { appId: "tt12345678", playerUrl: "https://example.org/story/" };

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function fixture(options: DouyinMiniAppOptions) {
  const root = await mkdtemp(path.join(tmpdir(), "抖音 导出-"));
  roots.push(root);
  await writeDouyinMiniApp(root, "测试", options);
  const tma = {
    open: vi.fn(),
    getProjectSize: vi.fn(async () => ({ total: 100 })),
    preview: vi.fn(async ({ qrcode }: { qrcode: { output: string } }) => {
      await writeFile(qrcode.output, "new preview");
    }),
    upload: vi.fn(async () => ({})),
  };
  const helper = createRequire(import.meta.url)(
    path.join(root, "douyin.cjs"),
  ) as {
    run(
      action: string,
      note: string | undefined,
      tools: typeof tma,
    ): Promise<void>;
  };
  return {
    root,
    tma,
    run: (action: string, note?: string) => helper.run(action, note, tma),
  };
}

it("opens and sizes the extracted miniapp without an account, but checks the URL and AppID before remote actions", async () => {
  const { root, tma, run } = await fixture({});
  const app = path.join(root, "miniapp");
  await run("open");
  expect(tma.open).toHaveBeenCalledWith({
    project: { path: app, mode: "full" },
  });
  await run("size");
  expect(tma.getProjectSize).toHaveBeenCalledWith(app);
  await expect(run("preview")).rejects.toThrow("HTTPS");
  await expect(run("upload", "本次改动")).rejects.toThrow("AppID");
  expect(tma.preview).not.toHaveBeenCalled();
  expect(tma.upload).not.toHaveBeenCalled();
});

it("only replaces the QR outside the miniapp after a fresh preview succeeds", async () => {
  const { root, tma, run } = await fixture(ready);
  const qr = path.join(root, "qr.png");
  await writeFile(qr, "previous preview");
  tma.preview.mockResolvedValueOnce(undefined);
  await expect(run("preview")).rejects.toThrow();
  expect(await readFile(qr, "utf8")).toBe("previous preview");
  await run("preview");
  expect(await readFile(qr, "utf8")).toBe("new preview");
  expect(await readdir(path.join(root, "miniapp"))).not.toContain("qr.png");
  expect(
    (await readdir(root)).filter((file) => file.startsWith(".douyin-qr-")),
  ).toEqual([]);
});

it("requires a release export, a change note and successful sizing before sending a development version", async () => {
  const preview = await fixture({ ...ready, previewUnconnected: true });
  await expect(preview.run("upload", "本次改动")).rejects.toThrow("预览工程");
  expect(preview.tma.upload).not.toHaveBeenCalled();

  const { root, tma, run } = await fixture(ready);
  await expect(run("upload", " ")).rejects.toThrow("更新说明");
  tma.getProjectSize.mockRejectedValueOnce(new Error("size failed"));
  await expect(run("upload", "本次改动")).rejects.toThrow("size failed");
  expect(tma.upload).not.toHaveBeenCalled();
  await run("upload", " 调整难度曲线 ");
  expect(tma.upload).toHaveBeenCalledWith(
    expect.objectContaining({
      project: { path: path.join(root, "miniapp") },
      changeLog: "调整难度曲线",
    }),
  );
});
