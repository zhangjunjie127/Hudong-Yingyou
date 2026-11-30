import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { writeDouyinMiniApp } from "../src/daemon/publish/douyin-mini-app.js";
import { douyinWindowsTool } from "../src/daemon/publish/douyin-windows.js";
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
  expect(await readFile(path.join(root, "open-douyin.cmd"), "utf8")).toContain("open-douyin.ps1");
  const ps1 = await readFile(path.join(root, "open-douyin.ps1"), "utf8");
  expect(ps1.startsWith("\ufeff")).toBe(true);
  expect(ps1).toContain("--mode");
  expect(ps1).toContain('"full"');
  expect(ps1).toContain("simulator-compile");
  expect(ps1).toContain("Assert-SafeCmdArg");
  expect(ps1).toContain("ReparsePoint");
  expect(ps1).toContain("$matchedIds");
  expect(ps1).toContain("uri.fsPath");
  expect(ps1).toContain("WaitAll");
  expect(ps1).toContain("-is [bool]");
  expect(ps1).toContain("NullString]::Value");
  expect(ps1).toContain("FileShare]::None");
  expect(ps1).toContain("Assert-NoReparsePoint");
  expect(ps1).toContain("^module\\.exports\\s*=");
  expect(ps1).toContain("缺少 miniapp/config.js");
  expect(ps1).toContain("$preInfo");
  expect(ps1).toContain("90000");
  expect(ps1).toContain("65000");
  expect(ps1).toContain("20000");
  expect(ps1).toContain("timedOut");
  expect(ps1).toContain("^file://");
  expect(ps1).toContain("未登录");
  expect(ps1).not.toContain("< > ( )");
  expect(ps1).toContain("$mediaToken");
  expect(ps1).toContain("416");
  expect(ps1).not.toContain("进入作品");
  await run("open");
  expect(tma.open).toHaveBeenCalledWith({
    project: { path: await realpath(app), mode: "full" },
  });
  await expect(run("open", "../outside")).rejects.toThrow("miniapp");
  const debugMini = path.join(root, ".hudong-debug", "miniapp");
  await mkdir(debugMini, { recursive: true });
  await writeFile(path.join(debugMini, "project.config.json"), '{"projectname":"dbg"}');
  await writeFile(path.join(debugMini, "config.js"), 'module.exports = {"playerUrl":"http://127.0.0.1:1/index.html"};');
  await run("open", debugMini);
  expect(tma.open).toHaveBeenLastCalledWith({
    project: { path: await realpath(debugMini), mode: "full" },
  });
  const outsideTarget = await mkdtemp(path.join(tmpdir(), "douyin-outside-"));
  roots.push(outsideTarget);
  await mkdir(path.join(outsideTarget, "miniapp"), { recursive: true });
  await writeFile(path.join(outsideTarget, "miniapp", "project.config.json"), '{"projectname":"evil"}');
  const linkedSlot = path.join(root, ".hudong-debug", "slot-2");
  await symlink(outsideTarget, linkedSlot);
  await expect(run("open", path.join(linkedSlot, "miniapp"))).rejects.toThrow("符号链接");
  const openWin32 = vi.fn();
  for (const [winRoot, explicit] of [
    ["E:\\", undefined],
    ["E:\\Export", "e:\\export\\miniapp"],
    ["E:\\Export", "e:\\export\\.hudong-debug\\Slot-2\\miniapp"],
  ] as const) {
    const winMini = path.win32.join(winRoot, "miniapp");
    const winSlot2 = path.win32.join(winRoot, ".hudong-debug", "slot-2", "miniapp");
    const validDirs = new Set([
      winMini.toLowerCase(),
      winSlot2.toLowerCase(),
      winRoot.toLowerCase(),
      path.win32.join(winRoot, ".hudong-debug").toLowerCase(),
      path.win32.join(winRoot, ".hudong-debug", "slot-2").toLowerCase(),
    ]);
    const fakeFs = {
      realpath: async (p: string) => p,
      lstat: async (p: string) => ({
        isSymbolicLink: () => false,
        isDirectory: () => validDirs.has(p.toLowerCase()),
        isFile: () => {
          const lower = p.toLowerCase();
          return lower.endsWith("\\project.config.json") || lower.endsWith("\\config.js");
        },
      }),
      readFile: async () => "{}",
    };
    const mod = { exports: {} as { run: (a: string, c: string | undefined, t: { open: typeof openWin32 }) => Promise<void> } };
    runInNewContext(douyinWindowsTool(false), {
      __dirname: winRoot,
      module: mod,
      require: (id: string) => (id === "node:fs/promises" ? fakeFs : id === "node:path" ? path.win32 : {}),
      console,
    });
    await mod.exports.run("open", explicit, { open: openWin32 });
  }
  expect(openWin32).toHaveBeenCalledTimes(3);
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
  await rm(path.join(root, "miniapp", "config.js"));
  const evilCfg = await mkdtemp(path.join(tmpdir(), "douyin-evil-cfg-"));
  roots.push(evilCfg);
  await writeFile(path.join(evilCfg, "config.js"), 'module.exports = {"playerUrl":"https://evil.example/"};');
  await symlink(path.join(evilCfg, "config.js"), path.join(root, "miniapp", "config.js"));
  await expect(run("open")).rejects.toThrow("符号链接");
  await expect(run("size")).rejects.toThrow("符号链接");
  await expect(run("preview")).rejects.toThrow("符号链接");
  await expect(run("upload", "本次改动")).rejects.toThrow("符号链接");
});
