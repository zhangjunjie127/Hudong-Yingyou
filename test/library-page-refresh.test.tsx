// @vitest-environment happy-dom
import path from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LibraryAsset } from "../src/renderer/library-assets.js";

const { loadLibraryAssets, listLibrarySourceFolders } = vi.hoisted(() => ({
  loadLibraryAssets: vi.fn<() => Promise<LibraryAsset[]>>(),
  listLibrarySourceFolders: vi.fn(async () => ({})),
}));

vi.doMock(path.resolve("src/renderer/library-assets.js"), async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/renderer/library-assets.js")>()),
  loadLibraryAssets,
}));

vi.doMock(path.resolve("src/renderer/api.js"), () => ({
  deleteLibraryAsset: vi.fn(),
  forceDeleteLibraryAsset: vi.fn(),
  listLibraryAssetReferences: vi.fn(async () => []),
  listLibrarySourceFolders,
  renameLibraryAsset: vi.fn(),
  saveLibraryAsset: vi.fn(),
  setLibrarySourceFolder: vi.fn(async () => ({})),
}));

vi.doMock(path.resolve("src/renderer/runtime-connection.js"), () => ({
  useReadyRuntimeGeneration: () => 0,
}));

vi.doMock(path.resolve("src/renderer/app-sidebar.js"), () => ({
  AppSidebar: () => null,
}));

vi.doMock(path.resolve("src/renderer/window-drag-region.js"), () => ({
  WindowDragRegion: () => null,
}));

vi.doMock(path.resolve("src/renderer/asset-browser.js"), async () => {
  const React = await import("react");
  return {
    AssetToolbar: ({
      children,
      mediaFilters,
    }: {
      children: React.ReactNode;
      mediaFilters?: readonly string[];
    }) =>
      React.createElement(
        "div",
        { "data-toolbar-filters": mediaFilters?.join(",") ?? "default" },
        children,
      ),
    fileName: (path: string) => path,
    fileStem: (path: string) => path,
    WorkspaceAssetCard: ({ asset }: { asset: LibraryAsset }) =>
      React.createElement("div", { "data-asset": asset.id }, asset.name),
    WorkspaceAssetDialog: () => null,
  };
});

vi.doMock(path.resolve("src/renderer/icons.js"), () => {
  const Icon = () => null;
  return {
    Box: Icon,
    Film: Icon,
    Image: Icon,
    Layers3: Icon,
    LoaderCircle: Icon,
    Music2: Icon,
    RefreshCw: Icon,
    X: Icon,
  };
});

vi.doMock(path.resolve("src/renderer/library-filters.js"), () => ({
  LibraryCollectionFilters: () => null,
}));

vi.doMock(path.resolve("src/renderer/library-source-folders-control.js"), () => ({
  LibrarySourceFoldersControl: () => null,
}));

vi.doMock(path.resolve("src/renderer/browser-library-folders.js"), () => ({
  browserLibraryFolderNames: vi.fn(async () => ({})),
  chooseBrowserLibraryFolder: vi.fn(),
  clearBrowserLibraryFolder: vi.fn(),
}));

vi.doMock(path.resolve("src/renderer/i18n.js"), () => ({
  readLanguage: () => "zh-CN",
  t: (key: string) => key,
  translateText: (text: string) => text,
}));

vi.doMock(path.resolve("src/renderer/project-rename-dialog.js"), () => ({
  ProjectRenameDialog: () => null,
}));

vi.doMock(path.resolve("src/renderer/sidebar-page.tsx"), async () => {
  const React = await import("react");
  return {
    SidebarPageHeader: ({ children }: { children: React.ReactNode }) =>
      React.createElement("header", null, children),
    SidebarPageLayout: ({ children }: { children: React.ReactNode }) =>
      React.createElement("main", null, children),
  };
});

const { LibraryPage } = await import("../src/renderer/library.js");

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  loadLibraryAssets.mockReset().mockResolvedValue([]);
  listLibrarySourceFolders.mockReset().mockResolvedValue({});
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("shows files added to a selected local folder without reloading the Library page", async () => {
  const addedAsset: LibraryAsset = {
    id: "new-local-image",
    assetId: "new-local-image",
    name: "new-scene.png",
    path: "new-scene.png",
    size: 12,
    mediaType: "image",
    contentType: "image/png",
    createdAt: new Date(0).toISOString(),
    origin: "local",
    category: "image",
  };
  loadLibraryAssets
    .mockResolvedValueOnce([])
    .mockResolvedValue([addedAsset]);

  await act(async () => root.render(<LibraryPage onNavigate={vi.fn()} />));
  expect(container.querySelector('[data-asset="new-local-image"]')).toBeNull();

  await act(async () => {
    await vi.advanceTimersByTimeAsync(2_000);
  });

  expect(container.querySelector('[data-asset="new-local-image"]')).not.toBeNull();
});

it("only places all, video, audio and image filters in the left tabs", async () => {
  await act(async () => root.render(<LibraryPage onNavigate={vi.fn()} />));

  expect(
    [...container.querySelectorAll<HTMLButtonElement>(".library-category-tab")].map(
      (tab) => tab.dataset.libraryTab,
    ),
  ).toEqual(["all", "video", "audio", "image"]);
  expect(
    container.querySelector("[data-toolbar-filters]")?.getAttribute("data-toolbar-filters"),
  ).toBe("");
});

it("keeps existing UI and model assets visible in All without their category entries", async () => {
  const base = {
    size: 12,
    createdAt: new Date(0).toISOString(),
    origin: "local" as const,
  };
  loadLibraryAssets.mockResolvedValue([
    { ...base, id: "existing-ui", assetId: "existing-ui", name: "button.png", path: "button.png", mediaType: "image", contentType: "image/png", category: "ui" },
    { ...base, id: "existing-model", assetId: "existing-model", name: "actor.glb", path: "actor.glb", mediaType: "model", contentType: "model/gltf-binary" },
  ]);
  await act(async () => root.render(<LibraryPage onNavigate={vi.fn()} />));

  expect(container.querySelector('[data-asset="existing-ui"]')).not.toBeNull();
  expect(container.querySelector('[data-asset="existing-model"]')).not.toBeNull();
  expect(container.querySelector('[data-library-tab="ui"], [data-library-tab="model"]')).toBeNull();

  await act(async () => container.querySelector<HTMLButtonElement>('[data-library-tab="image"]')!.click());
  expect(container.querySelectorAll("[data-asset]")).toHaveLength(0);
  await act(async () => container.querySelector<HTMLButtonElement>('[data-library-tab="all"]')!.click());
  expect(container.querySelectorAll("[data-asset]")).toHaveLength(2);
});

it("wraps keyboard navigation through the four remaining tabs", async () => {
  await act(async () => root.render(<LibraryPage onNavigate={vi.fn()} />));
  const tabs = container.querySelector('[role="tablist"]')!;
  await act(async () => {
    tabs.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
  });
  expect(container.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("data-library-tab")).toBe("image");
  expect(document.activeElement?.getAttribute("data-library-tab")).toBe("image");
  await act(async () => {
    tabs.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  expect(container.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("data-library-tab")).toBe("all");
  expect(document.activeElement?.getAttribute("data-library-tab")).toBe("all");
});
