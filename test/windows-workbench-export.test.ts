import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { windowsStoryDownload, wrapWindowsStory } from "../src/renderer/windows-workbench-export.js";

it.each([
  ["windows-exe", "HDIDE001"],
  ["windows-preview-exe", "HDWBPK01"],
] as const)("exports %s with the selected launcher and complete ZIP", async (container, magic) => {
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
    await new Response(wrapWindowsStory(head, stream, container)).arrayBuffer(),
  );
  expect(new TextDecoder().decode(b.slice(-16, -8))).toBe(magic);
  const len = Number(new DataView(b.buffer).getBigUint64(b.length - 8, true));
  expect(b.slice(-16 - len, -16)).toEqual(zip);
  expect(b.slice(0, b.length - len - 16)).toEqual(head);
});

it("prepares a fresh ZIP only after the launcher is ready, including a retry for an unfinished story", async () => {
  const bytes = new Uint8Array(300);
  bytes.set([77, 90]);
  new DataView(bytes.buffer).setUint32(60, 128, true);
  bytes.set([80, 69, 0, 0], 128);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  let release!: (r: Response) => void;
  const slowLauncher = new Promise<Response>((resolve) => { release = resolve; });
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith(".json")) return Response.json({ format: "HDIDE001", bytes: bytes.length, sha256 });
    if (url.endsWith(".exe")) return slowLauncher;
    if (url === "/story") return new Response("story ZIP", { headers: { "content-type": "application/zip" } });
    throw new Error("unexpected URL");
  });
  const prepare = vi.fn<() => Promise<string>>()
    .mockRejectedValueOnce(new Error("unfinished"))
    .mockResolvedValueOnce("/story");
  vi.stubGlobal("fetch", fetchMock);
  try {
    const first = windowsStoryDownload(prepare);
    const rejected = expect(first).rejects.toThrow("unfinished");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      "./downloads/DouyinWorkbench.exe", { cache: "no-cache" },
    ));
    expect(prepare).not.toHaveBeenCalled();
    release(new Response(bytes));
    await rejected;
    const body = await windowsStoryDownload(prepare);
    const packed = new Uint8Array(await new Response(body).arrayBuffer());
    expect(new TextDecoder().decode(packed.slice(bytes.length, -16))).toBe("story ZIP");
    expect(new TextDecoder().decode(packed.slice(-16, -8))).toBe("HDIDE001");
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.filter(([url]) => url.endsWith(".exe"))).toHaveLength(1);
  } finally {
    release(new Response(bytes));
    vi.unstubAllGlobals();
  }
});
