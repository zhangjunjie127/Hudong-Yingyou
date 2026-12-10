import { describe, expect, it, vi } from "vitest";
import path from "node:path";
import { createNodeGraphFixture } from "./playable-fixture.js";

const assetApi = vi.hoisted(() => ({
  getLibraryAsset: vi.fn(),
  getWorkspaceAsset: vi.fn(),
}));

vi.doMock(path.resolve("src/renderer/api.ts"), () => ({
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
