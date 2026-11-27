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

it("claims the story while the launcher is pending and releases it if the launcher fails", async () => {
  const cancel = vi.fn();
  const zip = new ReadableStream<Uint8Array>({ cancel });
  let release!: (r: Response) => void;
  const pending = new Promise<Response>((resolve) => { release = resolve; });
  let claimed = false;
  const fetchMock = vi.fn(async (url: string) => {
    if (url === "/prepared-story") {
      claimed = true;
      return new Response(zip, { headers: { "content-type": "application/zip" } });
    }
    if (url.endsWith(".exe")) return pending;
    return Response.json({});
  });
  vi.stubGlobal("fetch", fetchMock);
  try {
    const result = windowsStoryDownload("/prepared-story");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      "./downloads/DouyinWorkbench.exe", { cache: "no-cache" },
    ));
    const claimedWhilePending = claimed;
    release(new Response(null, { status: 503 }));
    await expect(result).rejects.toThrow();
    expect(claimedWhilePending).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
  } finally {
    release(new Response(null, { status: 503 }));
    vi.unstubAllGlobals();
  }
});
