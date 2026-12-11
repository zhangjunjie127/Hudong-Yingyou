// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { playableNodeCoverAsset } from "../src/renderer/playable-node-cover.js";
import type { PlayableAssetDefinition } from "../src/shared/playable-nodes.js";

const asset = (type: "image" | "video", assetId: string): PlayableAssetDefinition => ({
  type, source: { kind: "library", assetId },
});
const assets = {
  normal: asset("image", "normal"), pressed: asset("image", "pressed"),
  ring: asset("image", "ring"), bar: asset("image", "bar"), swipe: asset("image", "swipe"), thumb: asset("image", "thumb"),
  nested: asset("image", "nested"), scene: asset("video", "scene"),
};
const buttons = `<main><div data-media="backdrop"></div>
  <button data-putenggame-button-asset="normal" data-putenggame-button-pressed-asset="pressed"
    data-putenggame-motion-ring-asset="ring" data-putenggame-motion-bar-asset="bar"
    data-putenggame-motion-swipe-asset="swipe" data-putenggame-motion-swipe-thumb-asset="thumb">
    <img data-putenggame-asset="nested"></button></main>`;

describe("Scene card cover selection", () => {
  it("does not promote button normal, pressed, or interaction artwork into a scene cover", () => {
    expect(playableNodeCoverAsset(buttons, ["normal", "pressed", "ring", "bar", "swipe", "nested"], assets)).toBeUndefined();
  });
  it("keeps an explicitly configured background, even when shared with a button", () => {
    const html = buttons.replace('data-media="backdrop"', 'data-media="backdrop" data-asset="normal" data-type="image"');
    expect(playableNodeCoverAsset(html, ["normal", "pressed"], assets)).toEqual(assets.normal);
  });
  it("still finds non-button scene media when no explicit backdrop is set", () => {
    const html = buttons.replace('<div data-media="backdrop"></div>', "");
    expect(playableNodeCoverAsset(html, ["normal", "pressed", "scene"], assets)).toEqual(assets.scene);
  });
  it("does not use a swipe thumb as the scene cover", () => {
    const html = buttons.replace('<div data-media="backdrop"></div>', "");
    expect(playableNodeCoverAsset(html, ["thumb", "scene"], assets)).toEqual(assets.scene);
    expect(playableNodeCoverAsset(html, ["thumb"], assets)).toBeUndefined();
  });
  it("does not display retained button assets after their image references are cleared", () => {
    const html = '<main><div data-media="backdrop"></div><button>Choice</button></main>';
    expect(playableNodeCoverAsset(html, ["normal", "pressed"], assets)).toBeUndefined();
  });
  it("does not guess from unvalidated or missing scene markup", () => {
    expect(playableNodeCoverAsset(undefined, ["normal", "scene"], assets)).toBeUndefined();
    expect(playableNodeCoverAsset("", ["normal", "scene"], assets)).toBeUndefined();
  });
});
