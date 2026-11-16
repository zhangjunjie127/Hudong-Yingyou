import { describe, expect, it } from "vitest";
import { createAssetCanvasDocument, isAssetCanvasDocument, migrateLegacyModelCanvasNodes } from "../src/shared/asset-canvas.js";

describe("Asset Canvas document", () => {
  it("creates an empty valid canvas", () => {
    const canvas = createAssetCanvasDocument();
    expect(canvas).toMatchObject({ nodes: [], edges: [] });
    expect(isAssetCanvasDocument(canvas)).toBe(true);
  });

  it("accepts imported model Asset nodes", () => {
    const canvas = createAssetCanvasDocument();
    canvas.nodes = [{ id: "model-asset", type: "asset", position: { x: 560, y: 120 }, data: { assetId: "library-model", mediaType: "model" } }];
    canvas.editorLayout.nodes = { "model-asset": { x: 560, y: 120 } };
    expect(isAssetCanvasDocument(canvas)).toBe(true);
  });

  it("migrates retired model generation and animation nodes to model Asset nodes", () => {
    const migrated = migrateLegacyModelCanvasNodes({
      ...createAssetCanvasDocument(),
      nodes: [
        { id: "model", type: "model-3d", position: { x: 80, y: 120 }, data: { assetId: "generated-model", targetPolycount: 4_000 } },
        { id: "animation", type: "animate-3d", position: { x: 560, y: 120 }, data: { source: { type: "node", nodeId: "model" }, actionIds: [0] } },
      ],
    }) as { nodes: Array<{ id: string; type: string; position: { x: number; y: number }; data: object }> };

    expect(migrated.nodes).toEqual([
      { id: "model", type: "asset", position: { x: 80, y: 120 }, data: { assetId: "generated-model", mediaType: "model" } },
      { id: "animation", type: "asset", position: { x: 560, y: 120 }, data: { assetId: "generated-model", mediaType: "model" } },
    ]);
  });
});
