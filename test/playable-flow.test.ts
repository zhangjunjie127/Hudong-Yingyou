import { expect, it } from "vitest";
import { createFlowNode, shouldHidePlayableCanvasEdge, toFlowEdge } from "../src/renderer/playable-flow.js";
import type { PlayableNode } from "../src/shared/playable-nodes.js";

function node(id: string, signals: PlayableNode["signals"]) {
  return createFlowNode({
    id,
    title: id,
    source: {
      html: `nodes/${id}/index.html`,
      css: `nodes/${id}/style.css`,
      javascript: `nodes/${id}/node.js`,
    },
    assets: [],
    signals,
  }, { x: 0, y: 0 });
}

it("draws the Story Map navigation connection but keeps other navigation connections hidden", () => {
  const source = node("menu", [
    { id: "story-map", label: "故事地图", role: "navigation" },
    { id: "settings", label: "设置", role: "navigation" },
    { id: "start", label: "开始" },
  ]);
  const nodes = [source];
  const storyMapEdge = toFlowEdge({
    id: "menu-story-map",
    source: { nodeId: "menu", signal: "story-map" },
    targetNodeId: "map",
    mode: "push",
  });
  const settingsEdge = toFlowEdge({
    id: "menu-settings",
    source: { nodeId: "menu", signal: "settings" },
    targetNodeId: "settings",
    mode: "push",
  });
  const startEdge = toFlowEdge({
    id: "menu-start",
    source: { nodeId: "menu", signal: "start" },
    targetNodeId: "opening",
    mode: "replace",
  });

  expect(shouldHidePlayableCanvasEdge(storyMapEdge, nodes)).toBe(false);
  expect(shouldHidePlayableCanvasEdge(settingsEdge, nodes)).toBe(true);
  expect(shouldHidePlayableCanvasEdge(startEdge, nodes)).toBe(false);
});
