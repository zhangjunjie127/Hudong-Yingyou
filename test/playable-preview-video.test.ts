import { readFileSync } from "node:fs";
import { expect, it, vi, afterEach } from "vitest";
import { openMp4Segments } from "../src/renderer/playable-mp4.js";
import { createNodeGraphFixture } from "./playable-fixture.js";
import type { NodePlayerDefinition } from "../src/shared/playable-player-protocol.js";
import { previewVideo } from "../src/renderer/playable-preview-video.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

// Six seconds of synthetic black video, 5 fps, one keyframe per second,
// with silent mono AAC. No external codecs or tools are needed in CI.
const clip = readFileSync(
  new URL("./fixtures/scene-seek.mp4", import.meta.url),
);

it("remuxes both tracks and skips intermediate samples on a seek", async () => {
  const reads: number[][] = [];
  const movie = await openMp4Segments(async (start, end) => {
    reads.push([start, end]);
    return Uint8Array.from(clip.subarray(start, end)).buffer;
  });
  expect(movie.mime).toMatch(/avc1.*mp4a/);
  expect(movie.duration).toBeCloseTo(6, 1);
  expect(Buffer.from(movie.init).includes("moov")).toBe(true);
  const first = await movie.segment();
  expect(first.end).toBe(false);
  const after = await movie.segment(5.3);
  expect(after.end).toBe(true);
  expect(reads.at(-1)![0]).toBeGreaterThan(reads.at(-2)![1]!);
  for (const part of [first, after]) {
    expect(
      Buffer.from(part.bytes).toString("latin1").match(/moof/g),
    ).toHaveLength(2);
  }
  const restart = await movie.segment(0);
  expect(restart.end).toBe(false);
  expect(reads.at(-1)).toEqual(reads[1]);
});

function scene() {
  const graph = createNodeGraphFixture();
  const node = graph.nodes[0]!;
  node.assets = ["clip"];
  graph.assets.clip = {
    type: "video",
    source: { kind: "library", assetId: "original" },
    browserPreviewAssetId: "preview",
  };
  const definition: NodePlayerDefinition = {
    graph,
    graphSignature: "preview",
    version: 1,
    compiled: {
      version: 1,
      nodes: {
        [node.id]: {
          id: node.id,
          html: '<main data-media="backdrop" data-type="video" data-asset="clip"></main>',
          javascript: "",
          css: "",
          inputs: [],
        },
      },
    },
  };
  return { node, definition };
}
it("only streams the declared browser backdrop and preserves a cached local upload", () => {
  const { node, definition } = scene();
  const cache = new Map<string, Blob>();
  expect(previewVideo(definition, node.id, cache)?.url).toBe(
    "/api/library/assets/preview/content",
  );
  cache.set("library:preview", new Blob(["file"]));
  expect(previewVideo(definition, node.id, cache)).toBeUndefined();
  node.assets = [];
  expect(previewVideo(definition, node.id, new Map())).toBeUndefined();
});

it("aborts the range fetch on close and never accepts an arbitrary URL from the frame", async () => {
  const { node, definition } = scene();
  const fetchMock = vi.fn(
    (_input: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal!.addEventListener("abort", () =>
          reject(init.signal!.reason),
        );
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const controller = new AbortController();
  const { port1, port2 } = new MessageChannel();
  try {
    previewVideo(definition, node.id, new Map())!.connect(
      port1,
      controller.signal,
    );
    port2.postMessage("https://example.invalid/other");
    port2.postMessage("open");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]![0]).toBe(
      "/api/library/assets/preview/content",
    );
    const init = fetchMock.mock.calls[0]![1];
    expect(new Headers(init.headers).get("range")).toMatch(/^bytes=0-\d+$/);
    controller.abort();
    expect(init.signal?.aborted).toBe(true);
  } finally {
    controller.abort();
    port2.close();
  }
});

it("reuses a complete HTTP 200 when range loading is unavailable", async () => {
  const { node, definition } = scene();
  const fetchMock = vi.fn(
    async () => new Response("whole-video", { status: 200 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const controller = new AbortController();
  const { port1, port2 } = new MessageChannel();
  async function request(action: string) {
    const message = new Promise<{ kind: string; blob: Blob }>((resolve) => {
      port2.onmessage = (e) => resolve(e.data);
    });
    port2.postMessage(action);
    return message;
  }
  try {
    previewVideo(definition, node.id, new Map())!.connect(
      port1,
      controller.signal,
    );
    expect((await request("open")).kind).toBe("unsupported");
    const response = await request("file");
    expect(response.kind).toBe("file");
    expect(await response.blob.text()).toBe("whole-video");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  } finally {
    controller.abort();
    port2.close();
  }
});
