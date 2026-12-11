import { describe, expect, it } from "vitest";
import { applyPlayableButtonAppearance } from "../src/shared/playable-button-appearance.js";
import type { NodeGraph } from "../src/shared/playable-nodes.js";

const graph: NodeGraph = {
  version: 1,
  title: "Button appearance",
  viewport: { width: 1280, height: 720 },
  entryNodeId: "one",
  initialState: {},
  assets: {
    normal: { type: "image", source: { kind: "library", assetId: "normal" } },
    pressed: { type: "image", source: { kind: "library", assetId: "pressed" } },
  },
  nodes: [
    {
      id: "one",
      title: "One",
      source: { html: "one.html", css: "one.css", javascript: "one.js" },
      assets: [],
      signals: [{ id: "choice-a", label: "A" }],
    },
    {
      id: "two",
      title: "Two",
      source: { html: "two.html", css: "two.css", javascript: "two.js" },
      assets: [],
      signals: [{ id: "choice-b", label: "B" }],
    },
  ],
  edges: [],
};

describe("applyPlayableButtonAppearance", () => {
  it("copies appearance to options while preserving text, exits, and click buttons", () => {
    const source = [
      '<main><button data-signal="choice-a" data-putenggame-button-theme="ancient"',
      ' data-putenggame-button-shape="rectangle" data-putenggame-button-asset="normal"',
      ' data-putenggame-button-pressed-asset="pressed" data-putenggame-button-asset-scale="125"',
      ' style="background: red; color: white; font-family: &quot;A Font&quot;; font-weight: 700">Option A</button>',
      '<button data-putenggame-motion-interaction="click">Tap</button></main>',
    ].join("");
    const target = [
      '<main><button data-signal="choice-b" style="background: blue; color: black">Option B</button>',
      '<button>Tap target</button></main>',
    ].join("");
    const result = applyPlayableButtonAppearance(
      graph,
      "one",
      "one.html",
      "one.html:1:7",
      { "one.html": source, "two.html": target },
    );

    expect(result).toBeDefined();
    expect(result?.updatedButtons).toBe(1);
    expect(result?.sources["two.html"]).toContain('data-signal="choice-b"');
    expect(result?.sources["two.html"]).toContain(">Option B</button>");
    expect(result?.sources["two.html"]).toContain('font-weight: 700');
    expect(result?.sources["two.html"]).toContain(
      'font-family: &quot;A Font&quot;; font-weight: 700',
    );
    expect(result?.sources["two.html"]).toContain("data-putenggame-button-theme");
    expect(result?.sources["two.html"]).toContain(">Tap target</button>");
    expect(result?.sources["two.html"]).toContain('<button>Tap target</button>');
    expect(result?.graph.nodes.find((node) => node.id === "two")?.assets).toEqual([
      "normal",
      "pressed",
    ]);
  });

  it("copies click appearance only to other click buttons", () => {
    const source = '<main><button style="color: red">Tap</button></main>';
    const target =
      '<main><button data-signal="choice-b">Option</button><button style="color: blue">Other tap</button></main>';
    const result = applyPlayableButtonAppearance(
      graph,
      "one",
      "one.html",
      "one.html:1:7",
      { "one.html": source, "two.html": target },
    );

    expect(result?.updatedButtons).toBe(1);
    expect(result?.sources["two.html"]).toContain('data-signal="choice-b"');
    expect(result?.sources["two.html"]).toContain(">Option</button>");
    expect(result?.sources["two.html"]).toContain('style="color: red"');
    expect(result?.sources["two.html"]).toContain(">Other tap</button>");
  });
  it("copies rail and thumb artwork between matching swipe buttons only and is idempotent", () => {
    const g = structuredClone(graph);
    const source = '<button data-signal="choice-a" data-putenggame-motion="swipe-button" data-putenggame-motion-swipe-asset="normal" data-putenggame-motion-swipe-thumb-asset="pressed">A</button>';
    const target = '<button data-signal="choice-b" data-putenggame-motion="swipe-button" data-putenggame-motion-interaction="swipe-left">B</button><button data-signal="choice-b">C</button>';
    const files = { "one.html": source, "two.html": target };
    const applied = applyPlayableButtonAppearance(g, "one", "one.html", "one.html:1:1", files)!;
    expect(applied).toMatchObject({ matchedButtons: 2, updatedButtons: 1 });
    expect(applied.graph.nodes[1]!.assets).toEqual(["normal", "pressed"]);
    expect(applied.sources["two.html"]).toContain('data-putenggame-motion-interaction="swipe-left"');
    expect(applied.sources["two.html"]).toContain('data-putenggame-motion-swipe-thumb-asset="pressed"');
    expect(applied.sources["two.html"]).toContain('<button data-signal="choice-b">C</button>');
    const again = applyPlayableButtonAppearance(applied.graph, "one", "one.html", "one.html:1:1", { ...files, ...applied.sources });
    expect(again).toMatchObject({ matchedButtons: 2, updatedButtons: 0, sources: {} });
  });

});
