import { describe, expect, it } from "vitest";
import {
  PLAYABLE_EMBEDDED_FONTS,
  playableEmbeddedFontCss,
} from "../src/shared/playable-embedded-fonts.js";

describe("playable embedded fonts", () => {
  it("uses reserved Asset IDs and bundled CSS families", () => {
    expect(PLAYABLE_EMBEDDED_FONTS.map((font) => font.id)).toEqual([
      "__putenggame_font_sans_sc",
      "__putenggame_font_serif_sc",
      "__putenggame_font_kai_sc",
    ]);
    expect(PLAYABLE_EMBEDDED_FONTS.map((font) => font.family)).toEqual([
      "Puteng Sans SC",
      "Puteng Serif SC",
      "Puteng Kai SC",
    ]);
    expect(PLAYABLE_EMBEDDED_FONTS.every((font) => font.contentType === "font/woff2")).toBe(true);
  });

  it("emits one WOFF2 face for each font Blob transferred to the sandbox", () => {
    const urls = new Map(
      PLAYABLE_EMBEDDED_FONTS.map((font, index) => [font.id, `blob:font-${index}`]),
    );
    const css = playableEmbeddedFontCss((id) => urls.get(id));
    expect(css.match(/@font-face/g)).toHaveLength(3);
    for (const font of PLAYABLE_EMBEDDED_FONTS) {
      expect(css).toContain(`font-family: "${font.family}"`);
      expect(css).toContain(`url("${urls.get(font.id)}") format("woff2")`);
    }
    expect(playableEmbeddedFontCss(() => undefined)).toBe("");
  });
});
