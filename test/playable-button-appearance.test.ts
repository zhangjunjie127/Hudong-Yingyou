import { describe, expect, it } from "vitest";
import { playablePreset } from "../src/daemon/playable-presets.js";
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
  it.each(["new-game", "continue", "story-map"])(
    "shares %s artwork across menu actions without changing exits, text or position",
    (action) => {
      const menu = playablePreset("main-menu")!;
      const original = menu.source("Story").html;
      const selected = `data-putenggame-button-theme="system" data-putenggame-button-action="${action}"`;
      const html = original.replace(
        selected,
        `data-putenggame-button-theme="industrial" data-putenggame-button-action="${action}" data-putenggame-button-asset="normal" data-putenggame-button-pressed-asset="pressed"`,
      );
      const before = html.slice(0, html.lastIndexOf("<button", html.indexOf(`data-putenggame-button-action="${action}"`)));
      const lines = before.split("\n");
      const other = [
        '<button data-putenggame-button-action="continue" data-continue data-putenggame-system-art-opaque data-putenggame-system-art data-putenggame-button-theme="system" style="translate: 37cqw -0.67cqh; background-color: black">Resume</button>',
        '<button data-signal="choice-b">Choice</button>',
        "<button>Tap</button>",
        '<button data-putenggame-button-action="back">Back</button>',
      ];
      const result = applyPlayableButtonAppearance(
        {
          ...graph,
          nodes: [{ ...graph.nodes[0]!, signals: menu.signals }, graph.nodes[1]!],
        },
        "one",
        "one.html",
        `one.html:${lines.length}:${lines.at(-1)!.length + 1}`,
        { "one.html": html, "two.html": other.join("\n") },
      );

      expect(result?.updatedButtons).toBe(3);
      const first = result!.sources["one.html"]!;
      expect(first.match(/data-putenggame-button-theme="industrial"/g)).toHaveLength(3);
      expect(first).toContain('data-signal="start"');
      expect(first).toContain('data-signal="story-map"');
      expect(first).toContain("Continue <small>No save yet</small>");
      const second = result!.sources["two.html"]!.split("\n");
      expect(second.slice(1)).toEqual(other.slice(1));
      expect(second[0]).toContain('data-putenggame-button-action="continue" data-continue');
      expect(second[0]).not.toContain("data-signal");
      expect(second[0]).toContain("translate: 37cqw -0.67cqh");
      expect(second[0]).toContain('data-putenggame-button-theme="industrial"');
      expect(second[0]).not.toContain("-opaque");
      expect(second[0]).not.toContain("background-color");
      expect(second[0]).toContain('data-putenggame-button-asset="normal"');
      expect(second[0]).toContain('data-putenggame-button-pressed-asset="pressed"');
      expect(result!.graph.nodes[1]!.assets).toEqual(["normal", "pressed"]);
    },
  );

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

  it("syncs text effects and scale, including clearing overrides, without copying placement or behavior", () => {
    const styles = [
      "--putenggame-text-color: #cccccc",
      "--putenggame-text-stroke: 2px",
      "--putenggame-text-stroke-color: #111111",
      "--putenggame-text-glow: #000000 87 0",
      "--putenggame-text-shadow: #000000 82 84 1 0",
      "--putenggame-text-gradient: #ffffff #705920 180",
      "scale: 0.85",
    ];
    const source = `<button data-signal="choice-a" style="${styles.join("; ")}; translate: 9px 3px">A</button>`;
    const target = '<button data-signal="choice-b" data-putenggame-button-sound="pop" style="translate: 1px 2px; rotate: 30deg; scale: 2">B</button>';
    const sync = (from: string, to: string) => applyPlayableButtonAppearance(
      graph, "one", "one.html", "one.html:1:1", { "one.html": from, "two.html": to },
    )!;
    const copied = sync(source, target).sources["two.html"]!;
    for (const style of styles) expect(copied).toContain(style);
    expect(copied).toContain("translate: 1px 2px; rotate: 30deg");
    expect(copied).toContain('data-signal="choice-b" data-putenggame-button-sound="pop"');
    expect(copied).toContain(">B</button>");
    expect(sync(source, copied).updatedButtons).toBe(0);
    const reset = sync('<button data-signal="choice-a">A</button>', copied);
    expect(reset.sources["two.html"]).toBe(target.replace("; scale: 2", ""));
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
