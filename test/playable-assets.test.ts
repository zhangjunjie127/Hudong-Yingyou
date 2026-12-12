import { describe, expect, it, vi } from "vitest";
import path from "node:path";
import { createNodeGraphFixture } from "./playable-fixture.js";

const assetApi = vi.hoisted(() => ({
  getLibraryAsset: vi.fn(),
  getWorkspaceAsset: vi.fn(),
}));

vi.doMock(path.resolve("src/renderer/api.ts"), async (original) => ({
  ApiError: (await original<typeof import("../src/renderer/api.js")>()).ApiError,
  getLibraryAsset: assetApi.getLibraryAsset,
  getWorkspaceAsset: assetApi.getWorkspaceAsset,
}));

const { loadPlayableAssets } = await import(
  "../src/renderer/playable-assets.js"
);

describe("Playable asset loading", () => {
  it("loads only the requested Scene Assets", async () => {
    const graph = createNodeGraphFixture();
    assetApi.getWorkspaceAsset.mockResolvedValue(new Blob(["background"]));
    assetApi.getLibraryAsset.mockResolvedValue(new Blob(["theme"]));

    const { signal } = new AbortController();
    const assets = await loadPlayableAssets("project", graph, undefined, ["background"], signal);

    expect(Object.keys(assets)).toEqual(["background"]);
    expect(assetApi.getWorkspaceAsset).toHaveBeenCalledWith(
      "project",
      "assets/background.webp",
      signal,
    );
    expect(assetApi.getLibraryAsset).not.toHaveBeenCalled();
  });

  it("loads the declared browser copy without fetching or replacing the original", async () => {
    const graph = createNodeGraphFixture();
    graph.assets.movie = { type: "video", source: { kind: "library", assetId: "original-hevc" }, browserPreviewAssetId: "browser-avc" };
    const cache = new Map([["library:original-hevc", new Blob(["hevc"])]]);
    assetApi.getLibraryAsset.mockResolvedValueOnce(new Blob(["avc"]));
    const loaded = await loadPlayableAssets("project", graph, cache, ["movie"]);
    expect(await loaded.movie?.text()).toBe("avc");
    expect(assetApi.getLibraryAsset).toHaveBeenLastCalledWith("browser-avc", undefined);
    expect(await cache.get("library:original-hevc")?.text()).toBe("hevc");
    expect(graph.assets.movie.source).toEqual({kind:"library",assetId:"original-hevc"});
  });

  it("plays a replacement without downloading an old video, but keeps custom script dependencies", async () => {
    const graph = createNodeGraphFixture();
    graph.assets.previous = { type: "video", source: { kind: "library", assetId: "missing" } };
    graph.assets["previous-2"] = { type: "video", source: { kind: "library", assetId: "new-clip" } };
    const scene = {
      id: "menu", inputs: [], css: "",
      html: '<div data-media="backdrop" data-type="video" data-asset="previous-2"></div>',
      javascript: 'const assetId = backdrop.getAttribute("data-asset"); const url = context.assets.url(assetId);',
    };
    assetApi.getLibraryAsset.mockClear().mockImplementation(async (id) => {
      if (id === "missing") throw new Error("Unavailable");
      return new Blob(["new clip"]);
    });
    const preview = () => loadPlayableAssets("project", graph, undefined, ["previous", "previous-2"], undefined, scene);
    expect(Object.keys(await preview())).toEqual(["previous-2"]);
    expect(assetApi.getLibraryAsset).toHaveBeenCalledTimes(1);
    scene.javascript += " context.assets.url(context.state.get('cutaway'));";
    await expect(preview()).rejects.toThrow("Unavailable");
    assetApi.getLibraryAsset.mockReset();
  });

  it("discards a late asset from a cancelled Scene before filling the preview cache", async () => {
    const graph = createNodeGraphFixture();
    const controller = new AbortController();
    const cache = new Map<string, Blob>();
    let finish!: (blob: Blob) => void;
    assetApi.getLibraryAsset.mockImplementationOnce(() => new Promise<Blob>((resolve) => { finish = resolve; }));

    const loading = loadPlayableAssets("project", graph, cache, ["theme"], controller.signal);
    expect(assetApi.getLibraryAsset).toHaveBeenLastCalledWith("library-theme", controller.signal);
    controller.abort();
    finish(new Blob(["stale theme"]));
    await expect(loading).rejects.toMatchObject({ name: "AbortError" });
    expect(cache.size).toBe(0);
  });

  it("loads the full graph when no asset subset is supplied", async () => {
    const graph = createNodeGraphFixture();
    assetApi.getWorkspaceAsset.mockResolvedValue(new Blob(["background"]));
    assetApi.getLibraryAsset.mockResolvedValue(new Blob(["theme"]));

    const assets = await loadPlayableAssets("project", graph);

    expect(Object.keys(assets).sort()).toEqual(["background", "theme"]);
  });
});
