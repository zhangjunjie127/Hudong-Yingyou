import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { douyinWorkbenchDownloads } from "../scripts/douyin-workbench-vite.js";
import {
  windowsStoryDownload,
  wrapWindowsStory,
} from "../src/renderer/windows-workbench-export.js";

it.each([
  ["windows-exe", "HDIDE001"],
  ["windows-preview-exe", "HDWBPK01"],
] as const)(
  "exports %s with the selected launcher and complete ZIP",
  async (container, magic) => {
    const head = Uint8Array.of(77, 90, 0, 1),
      zip = Uint8Array.of(80, 75, 3, 4, 5, 6, 7);
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(zip.subarray(0, 2));
        c.enqueue(zip.subarray(2));
        c.close();
      },
    });
    const b = new Uint8Array(
      await new Response(
        wrapWindowsStory(head, stream, container),
      ).arrayBuffer(),
    );
    expect(new TextDecoder().decode(b.slice(-16, -8))).toBe(magic);
    const len = Number(new DataView(b.buffer).getBigUint64(b.length - 8, true));
    expect(b.slice(-16 - len, -16)).toEqual(zip);
    expect(b.slice(0, b.length - len - 16)).toEqual(head);
  },
);

it("prepares a fresh ZIP only after the launcher is ready, including a retry for an unfinished story", async () => {
  const bytes = new Uint8Array(300);
  bytes.set([77, 90]);
  new DataView(bytes.buffer).setUint32(60, 128, true);
  bytes.set([80, 69, 0, 0], 128);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  let release!: (r: Response) => void;
  const slowLauncher = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith(".json"))
      return Response.json({ format: "HDIDE001", bytes: bytes.length, sha256 });
    if (url.endsWith(".exe")) return slowLauncher;
    if (url === "/story")
      return new Response("story ZIP", {
        headers: { "content-type": "application/zip" },
      });
    throw new Error("unexpected URL");
  });
  const prepare = vi
    .fn<() => Promise<string>>()
    .mockRejectedValueOnce(new Error("unfinished"))
    .mockResolvedValueOnce("/story");
  vi.stubGlobal("fetch", fetchMock);
  try {
    const first = windowsStoryDownload(prepare);
    const rejected = expect(first).rejects.toThrow("unfinished");
    await vi.waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "./downloads/DouyinWorkbench.exe",
        { cache: "no-cache" },
      ),
    );
    expect(prepare).not.toHaveBeenCalled();
    release(new Response(bytes));
    await rejected;
    const body = await windowsStoryDownload(prepare);
    const packed = new Uint8Array(await new Response(body).arrayBuffer());
    expect(new TextDecoder().decode(packed.slice(bytes.length, -16))).toBe(
      "story ZIP",
    );
    expect(new TextDecoder().decode(packed.slice(-16, -8))).toBe("HDIDE001");
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(
      fetchMock.mock.calls.filter(([url]) => url.endsWith(".exe")),
    ).toHaveLength(1);
  } finally {
    release(new Response(bytes));
    vi.unstubAllGlobals();
  }
});

it("recovers studio UI polling after a transient /api/state failure and retains token across reloads", async () => {
  const src = await readFile(
    path.resolve("desktop/douyin-workbench/ui/studio.js"),
    "utf8",
  );
  const storage = new Map<string, string>();
  const makeEl = (extra: Record<string, unknown> = {}) => {
    const children: unknown[] = [];
    const el: Record<string, unknown> = {
      disabled: false,
      hidden: false,
      textContent: "",
      src: "",
      value: "",
      dataset: {} as Record<string, string>,
      children,
      classList: {
        toggle: () => false,
        add: () => {},
        remove: () => {},
        contains: () => false,
      },
      setAttribute: () => {},
      replaceChildren: (...items: unknown[]) => {
        children.splice(0, children.length, ...items);
      },
      append: (...items: unknown[]) => {
        children.push(...items);
      },
      click: () => {},
      ...extra,
    };
    return el;
  };
  const openBtn = makeEl({ dataset: { act: "open-ide" } });
  const importBtn = makeEl();
  const gearBtn = makeEl();
  const gearMenu = makeEl({ hidden: true });
  const dockEl = makeEl({ hidden: true });
  const statusPill = makeEl({ hidden: true });
  const pickBtn = makeEl();
  const rotateBtn = makeEl();
  const restartBtn = makeEl();
  const fileEl = makeEl();
  const messageEl = makeEl();
  const checksEl = makeEl();
  const summaryLine = makeEl({ hidden: true });
  const rawLog = makeEl();
  const rawDetails = makeEl({ hidden: true });
  const otherEls: Record<string, ReturnType<typeof makeEl>> = {
    "#approval": makeEl({ hidden: true }),
    "#qr-confirm": makeEl({ hidden: true }),
    "#details-sheet": makeEl({ hidden: true }),
    "#gear-btn": gearBtn,
    "#gear-menu": gearMenu,
    "#dock": dockEl,
    "#status-pill": statusPill,
    "#status-details": makeEl({ hidden: true }),
    "#status-close": makeEl({ hidden: true }),
    "#open-details": makeEl({ hidden: true }),
    "#summary-line": summaryLine,
    "#raw-log": rawLog,
    "#raw-details": rawDetails,
    "#import": importBtn,
    "#pick": pickBtn,
    "#rotate": rotateBtn,
    "#restart": restartBtn,
    "#file": fileEl,
    "#message": messageEl,
    "#title": makeEl(),
    "#name": makeEl(),
    "#meta": makeEl(),
    "#frame": makeEl(),
    "#empty": makeEl(),
    "#checks": checksEl,
    "#ai": makeEl(),
    "#qr": makeEl(),
    "#qr-card": makeEl({ hidden: true }),
    "#official": makeEl(),
    "#evidence": makeEl(),
    "#note": makeEl(),
    "#allow": makeEl(),
    "#deny": makeEl(),
    "#qr-cancel": makeEl(),
    "#qr-proceed": makeEl(),
    "#details-close": makeEl(),
  };
  let nextTimer: (() => void) | undefined;
  let stateCall = 0;
  const seenHeaders: string[] = [];
  const runOnce = (hash: string) => {
    nextTimer = undefined;
    const context = {
      location: { hash },
      history: {
        replaceState: () => {
          context.location.hash = "";
        },
      },
      sessionStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storage.set(k, v);
        },
      },
      document: {
        body: makeEl(),
        querySelector: (sel: string) => otherEls[sel] ?? makeEl(),
        querySelectorAll: () => [openBtn],
        createElement: () => makeEl(),
      },
      fetch: async (
        url: string,
        opts?: { headers?: Record<string, string> },
      ) => {
        seenHeaders.push(String(opts?.headers?.["X-Workbench-Session"] ?? ""));
        if (url === "/api/state") {
          stateCall++;
          if (stateCall === 1) {
            return {
              ok: true,
              status: 200,
              text: async () =>
                JSON.stringify({
                  project: {
                    title: "Demo",
                    scenes: 1,
                    media: 0,
                    appId: "testappId",
                  },
                  preview: "http://127.0.0.1:17890/abc/index.html",
                  busy: "open-ide",
                }),
            };
          }
          if (stateCall === 2) {
            throw new Error("loopback reset");
          }
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                project: {
                  title: "Demo",
                  scenes: 1,
                  media: 0,
                  appId: "testappId",
                },
                preview: "http://127.0.0.1:17890/abc/index.html",
                busy: "",
                message: "抖音开发者工具已打开",
                report: {
                  steps: [
                    {
                      name: "官方包体积",
                      status: "passed",
                      detail:
                        '{"main":{"path":"C:\\\\demo\\\\miniapp","size":1092},"sub":[],"total":1092}',
                    },
                  ],
                },
              }),
          };
        }
        return { ok: true, status: 200, text: async () => "{}" };
      },
      setTimeout: (fn: () => void) => {
        nextTimer = fn;
        return 1;
      },
      clearTimeout: () => {
        nextTimer = undefined;
      },
      confirm: () => true,
      URL: { revokeObjectURL: () => {}, createObjectURL: () => "blob:x" },
    };
    runInNewContext(src, context);
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));
  runOnce("#secret-token");
  await flush();
  await flush();
  expect(openBtn.disabled).toBe(true);
  expect(dockEl.hidden).toBe(false);
  expect(nextTimer).toBeTypeOf("function");
  nextTimer?.();
  await flush();
  await flush();
  expect(messageEl.textContent).toContain("正在重新连接");
  expect(nextTimer).toBeTypeOf("function");
  nextTimer?.();
  await flush();
  await flush();
  expect(openBtn.disabled).toBe(false);
  expect(messageEl.textContent).toBe("抖音开发者工具已打开");
  expect(statusPill.hidden).toBe(false);
  expect(summaryLine.textContent).toBe("本次核查：1 项通过");
  expect(
    (
      checksEl.children as Array<{ children: Array<{ textContent: string }> }>
    )[0].children[1].textContent,
  ).toBe("小程序包体积 1.1 KB");
  expect(rawLog.textContent).toContain("C:\\\\demo\\\\miniapp");
  // Toggle gear menu cleanly
  expect(gearMenu.hidden).toBe(true);
  (gearBtn.onclick as () => void)();
  expect(gearMenu.hidden).toBe(false);
  // Simulate reload with empty location.hash — token is retained via sessionStorage.
  runOnce("");
  await flush();
  expect(seenHeaders.at(-1)).toBe("secret-token");
});

it("invalidates Vite workbench dev build cache when source inputs change", async () => {
  let stamp = "v1";
  let resolveFirst!: () => void;
  const build = vi
    .fn<() => Promise<void>>()
    .mockImplementationOnce(
      () =>
        new Promise<void>((r) => {
          resolveFirst = r;
        }),
    )
    .mockResolvedValueOnce(undefined);
  const plugin = douyinWorkbenchDownloads({
    computeStamp: async () => stamp,
    build,
  });
  let middleware!: (
    req: { url?: string; method?: string },
    res: {
      writeHead: (c: number) => { end: (s?: string) => void };
      setHeader: () => void;
      end: () => void;
    },
    next: () => void,
  ) => Promise<void>;
  const configure = plugin.configureServer as unknown as (s: {
    middlewares: { use: (fn: typeof middleware) => void };
  }) => void;
  configure({
    middlewares: {
      use: (fn) => {
        middleware = fn;
      },
    },
  });
  const callHead = () => {
    const res = {
      status: 200,
      writeHead(c: number) {
        this.status = c;
        return { end: () => {} };
      },
      setHeader: () => {},
      end: () => {},
    };
    return middleware(
      { url: "/downloads/DouyinWorkbench.json", method: "HEAD" },
      res,
      () => {},
    );
  };
  const p1 = callHead();
  const p2 = callHead();
  await vi.waitFor(() => expect(build).toHaveBeenCalledTimes(1));
  resolveFirst();
  await Promise.all([p1, p2]);
  stamp = "v2";
  await callHead();
  expect(build).toHaveBeenCalledTimes(2);
});
