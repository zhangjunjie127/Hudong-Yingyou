// @vitest-environment happy-dom
import path from "node:path";
import { act, createElement, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { PlayableFlowNode } from "../src/renderer/playable-flow.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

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

it("shows the configured video instead of a cached screenshot", async () => {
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
