import { describe, expect, it } from "vitest";
import { PLAYABLE_PRESETS } from "../src/daemon/playable-presets.js";
import {
  clearPlayableBackdrop,
  clearPlayableBackdropLoopSetting,
  playableBackdrop,
  playableBackdropAsset,
  playableHtmlHasInteractiveContent,
  playableSceneAdvanceMode,
  recommendPlayableSceneAdvance,
  setPlayableBackdrop,
  setPlayableSceneAdvanceMode,
} from "../src/shared/playable-backdrop.js";

describe("setPlayableBackdrop", () => {
  it("sets the background of every Template", () => {
    for (const { id } of PLAYABLE_PRESETS) {
      const { html } = PLAYABLE_PRESETS.find((preset) => preset.id === id)!.source("Opening");
      expect(playableBackdrop(html)).toBe("missing");
      const edited = setPlayableBackdrop(html, "opening", "video")!;
      expect(edited).toMatch(/<div class="backdrop[^"]*" data-media="backdrop" data-asset="opening" data-type="video">/);
      expect(playableBackdrop(edited)).toBe("set");
      // Everything but the background tag stays as it was.
      expect(edited.replace(/<div class="backdrop[^>]*>/, "")).toBe(html.replace(/<div class="backdrop[^>]*>/, ""));
    }
  });

  it("replaces the Asset it showed before", () => {
    const html = `<main><div data-type='video' class="backdrop" data-asset="old" data-media='backdrop'/></main>`;
    expect(setPlayableBackdrop(html, "still", "image")).toBe(
      `<main><div class="backdrop" data-media='backdrop' data-asset="still" data-type="image"/></main>`,
    );
  });

  it("leaves HTML without a single background alone", () => {
    expect(playableBackdrop("<main><h1>Title</h1></main>")).toBeUndefined();
    expect(setPlayableBackdrop("<main></main>", "a", "image")).toBeUndefined();
    const two = '<div data-media="backdrop"></div><div data-media="backdrop"></div>';
    expect(setPlayableBackdrop(two, "a", "image")).toBeUndefined();
  });
});

describe("clearPlayableBackdrop", () => {
  it("takes the Asset off every Template's background", () => {
    for (const { source } of PLAYABLE_PRESETS) {
      const { html } = source("Opening");
      const cleared = clearPlayableBackdrop(setPlayableBackdrop(html, "opening", "video")!)!;
      expect(cleared).toBe(html);
      expect(playableBackdrop(cleared)).toBe("missing");
    }
  });

  it("keeps the background tag's other attributes", () => {
    const html = `<main><div data-type='video' class="backdrop" data-asset="old" data-media='backdrop'/></main>`;
    expect(clearPlayableBackdrop(html)).toBe(`<main><div class="backdrop" data-media='backdrop'/></main>`);
  });

  it("leaves HTML without a single background alone", () => {
    expect(clearPlayableBackdrop("<main></main>")).toBeUndefined();
    expect(clearPlayableBackdrop('<div data-media="backdrop"></div><div data-media="backdrop"></div>')).toBeUndefined();
  });
});

describe("playableBackdropAsset", () => {
  it("reads the exact media asset used by the runtime background", () => {
    expect(playableBackdropAsset('<main><div class="backdrop" data-media="backdrop" data-asset="opening" data-type="video"></div></main>')).toEqual({ assetId: "opening", type: "video" });
    expect(playableBackdropAsset('<main><div data-media="backdrop" data-asset="still" data-type="image"></div></main>')).toEqual({ assetId: "still", type: "image" });
  });

  it("ignores missing or unsupported background metadata", () => {
    expect(playableBackdropAsset('<main><div data-media="backdrop" data-asset="opening"></div></main>')).toBeUndefined();
    expect(playableBackdropAsset('<main><div data-media="backdrop" data-asset="model" data-type="model"></div></main>')).toBeUndefined();
  });
});

describe("retired background loop setting", () => {
  it("removes old loop markers without changing other backdrop attributes", () => {
    const html =
      '<main><div class="backdrop" data-media="backdrop" data-asset="opening" data-type="video" data-loop="true" data-theme="night"></div></main>';
    expect(clearPlayableBackdropLoopSetting(html)).toBe(
      '<main><div class="backdrop" data-media="backdrop" data-asset="opening" data-type="video" data-theme="night"></div></main>',
    );
  });

  it("clears loop markers from consecutive scenes", () => {
    const html =
      '<main><div class="backdrop" data-media="backdrop" data-asset="opening" data-type="video" data-loop="true"></div></main>';
    const expected =
      '<main><div class="backdrop" data-media="backdrop" data-asset="opening" data-type="video"></div></main>';
    expect([
      clearPlayableBackdropLoopSetting(html),
      clearPlayableBackdropLoopSetting(html),
    ]).toEqual([expected, expected]);
  });

  it("removes legacy loop markers when a background is changed or cleared", () => {
    const html =
      '<main><div class="backdrop" data-media="backdrop" data-asset="opening" data-type="video" data-loop="true"></div></main>';
    expect(setPlayableBackdrop(html, "next", "video")).not.toContain(
      "data-loop",
    );
    expect(clearPlayableBackdrop(html)).not.toContain("data-loop");
  });

  it("does not alter HTML without one background", () => {
    const html = "<main><p>Story</p></main>";
    expect(clearPlayableBackdropLoopSetting(html)).toBeUndefined();
  });
});

describe("scene advance mode", () => {
  it("stores an explicit node-level mode and removes it for automatic behavior", () => {
    const html = '<main class="scene"><div data-media="backdrop"></div></main>';
    const click = setPlayableSceneAdvanceMode(html, "click")!;
    expect(playableSceneAdvanceMode(click)).toBe("click");
    expect(setPlayableSceneAdvanceMode(click, "auto")).toBe(html);
  });

  it("prefers an explicit script click instruction over media heuristics", () => {
    const html = '<main><p>点击画面继续</p><div data-media="backdrop"></div></main>';
    expect(recommendPlayableSceneAdvance(html)).toEqual({
      mode: "click",
      reason: "script-click",
    });
  });

  it("does not recommend background advance when the scene has controls", () => {
    const html = '<main><button data-signal="answer">选择</button><div data-media="backdrop"></div></main>';
    expect(recommendPlayableSceneAdvance(html)).toEqual({
      mode: "manual",
      reason: "interactive-content",
    });
  });
});

describe("automatic scene interaction detection", () => {
  it("only treats controls and explicit interactive elements as blocking background advance", () => {
    expect(
      playableHtmlHasInteractiveContent(
        '<main><div data-media="backdrop"></div><button data-signal="choice">A</button></main>',
      ),
    ).toBe(true);
    expect(
      playableHtmlHasInteractiveContent(
        '<main><div data-media="backdrop"></div><p>剧情内容</p></main>',
      ),
    ).toBe(false);
  });
});
