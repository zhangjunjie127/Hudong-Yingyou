// @vitest-environment happy-dom
import path from "node:path";
import { act, createElement, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PlayableFlowNode } from "../src/renderer/playable-flow.js";

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });

const getPlayableThumbnail = vi.fn(async () => new Blob(["cached screenshot"]));
const useWorkspaceAssetUrl = vi.fn(
  (
    _projectId: string | undefined,
    filePath: string,
    _revision: number,
    libraryAssetId?: string,
  ) => ({
    url: libraryAssetId
      ? `library:${libraryAssetId}`
      : filePath
        ? `workspace:${filePath}`
        : undefined,
  }),
);

vi.doMock(path.resolve("src/renderer/api.ts"), () => ({
  getPlayableThumbnail,
}));
vi.doMock(path.resolve("src/renderer/use-workspace-asset-url.ts"), () => ({
  useWorkspaceAssetUrl,
}));
vi.doMock("@xyflow/react", () => ({
  Handle: () => null,
  Position: { Left: "left", Right: "right" },
}));

const { PLAYABLE_NODE_TYPES, PlayableCanvasContext } =
  await import("../src/renderer/playable-node-card.js");
const { playableNodeCoverAsset } = await import("../src/renderer/playable-node-cover.js");
const { getPlayableNodeButtonPreviews } = await import("../src/renderer/playable-node-button-preview.js");

const renderNode = PLAYABLE_NODE_TYPES.playable as ComponentType<any>;
let root: ReturnType<typeof createRoot> | undefined;
let container: HTMLDivElement | undefined;

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  getPlayableThumbnail.mockClear();
  useWorkspaceAssetUrl.mockClear();
  vi.unstubAllGlobals();
});

function nodeData(coverAsset?: {
  type: "image" | "video";
  source: { kind: "workspace"; path: string };
}): PlayableFlowNode["data"] {
  return {
    node: {
      id: "scene",
      title: "Scene",
      source: {
        html: "nodes/scene/index.html",
        css: "nodes/scene/style.css",
        javascript: "nodes/scene/node.js",
      },
      assets: [],
      signals: [{ id: "continue", label: "Continue" }],
    },
    entry: false,
    ending: false,
    issues: [],
    connected: {},
    failed: false,
    thumbnail: { capturedAt: "2026-11-17T00:00:00.000Z", stale: false },
    coverAsset: coverAsset
      ? {
          ...coverAsset,
          source: coverAsset.source,
        }
      : undefined,
    buttonPreviews: [{ id: "continue-0", label: "Continue", style: {} }],
  } as PlayableFlowNode["data"];
}

async function mountNode(data: PlayableFlowNode["data"]) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      createElement(
        PlayableCanvasContext.Provider,
        {
          value: {
            projectId: "project",
            onRenameNode: vi.fn(),
            onSelectEdge: vi.fn(),
            onOpenNode: vi.fn(),
          },
        },
        createElement(renderNode, {
          id: "scene",
          data,
          selected: false,
        }),
      ),
    );
  });
}

it("shows the configured image and keeps the button preview below the node picture", async () => {
  await mountNode(
    nodeData({
      type: "image",
      source: { kind: "workspace", path: "assets/scene.png" },
    }),
  );

  expect(
    container?.querySelector(".playable-node-stage img")?.getAttribute("src"),
  ).toBe("workspace:assets/scene.png");
  const stage = container?.querySelector(".playable-node-stage");
  const previews = container?.querySelector(".playable-node-button-previews");
  expect(stage?.nextElementSibling).toBe(previews);
  expect(previews?.textContent).toContain("Continue");
  expect(getPlayableThumbnail).not.toHaveBeenCalled();
});

it("keeps button images beneath the card instead of using them as the scene picture", async () => {
  const assets = {
    normal: { type: "image" as const, source: { kind: "workspace" as const, path: "assets/normal.png" } },
    pressed: { type: "image" as const, source: { kind: "workspace" as const, path: "assets/pressed.png" } },
  };
  const html = `<main><div data-media="backdrop"></div>
    <button data-signal="continue" data-putenggame-button-asset="normal"
      data-putenggame-button-pressed-asset="pressed">Continue</button></main>`;
  const cover = playableNodeCoverAsset(html, ["normal", "pressed"], assets);
  await mountNode({
    ...nodeData(cover as Parameters<typeof nodeData>[0]),
    buttonPreviews: getPlayableNodeButtonPreviews(html, assets),
  });
  expect(container?.querySelector(".playable-node-stage img")).toBeNull();
  expect(container?.querySelector(".playable-node-stage video")).toBeNull();
  expect(container?.querySelector(".playable-node-summary")?.textContent).toContain("Scene");
  expect(container?.querySelector(".playable-node-button-previews img")?.getAttribute("src"))
    .toBe("workspace:assets/normal.png");
});

it("shows the configured video instead of a cached screenshot", async () => {
  vi.stubGlobal("IntersectionObserver", undefined);
  await mountNode(
    nodeData({
      type: "video",
      source: { kind: "workspace", path: "assets/scene.mp4" },
    }),
  );

  expect(
    container?.querySelector(".playable-node-stage video")?.getAttribute("src"),
  ).toBe("workspace:assets/scene.mp4");
  expect(container?.querySelector(".playable-node-stage img")).toBeNull();
  expect(getPlayableThumbnail).not.toHaveBeenCalled();
});

it("streams a card only on hover and releases the video when the canvas is hidden", async () => {
  let show!: (visible: boolean) => void;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      show = (isIntersecting) => callback([{ isIntersecting }]);
    }
    observe() {}
    disconnect() {}
  });
  await mountNode(nodeData({ type: "video", source: { kind: "workspace", path: "scene.mp4" } }));
  expect(container!.querySelector("video")).toBeNull();
  await act(async () => show(true));
  const video = container!.querySelector("video")!;
  expect(video.autoplay).toBe(false);
  const play = vi.spyOn(video, "play").mockResolvedValue();
  const pause = vi.spyOn(video, "pause").mockImplementation(() => {});
  const stage = video.parentElement!;
  stage.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
  expect(play).toHaveBeenCalledOnce();
  stage.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
  expect(pause).toHaveBeenCalledOnce();
  await act(async () => show(false));
  expect(video.hasAttribute("src")).toBe(false);
  expect(container!.querySelector("video")).toBeNull();
  await act(async () => show(true));
  expect(container!.querySelector("video")?.getAttribute("src")).toBe("workspace:scene.mp4");
});

it("does not fall back to a cached screenshot when no image or video is configured", async () => {
  await mountNode(nodeData());

  expect(container?.querySelector(".playable-node-stage img")).toBeNull();
  expect(container?.querySelector(".playable-node-stage video")).toBeNull();
  expect(
    container?.querySelector(".playable-node-summary")?.textContent,
  ).toContain("Scene");
  expect(
    container?.querySelector(".playable-node-button-previews")?.textContent,
  ).toContain("Continue");
  expect(getPlayableThumbnail).not.toHaveBeenCalled();
});
