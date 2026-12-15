import {
  PLAYABLE_EMBEDDED_FONTS,
  type PlayableEmbeddedFont,
} from "../shared/playable-embedded-fonts.js";
import type { PlayableRuntimeAsset } from "../shared/playable-player-protocol.js";
import sansUrl from "./assets/fonts/noto-sans-sc.woff2?url";
import serifUrl from "./assets/fonts/noto-serif-sc.woff2?url";
import kaiUrl from "./assets/fonts/lxgw-wen-kai.woff2?url";

const FONT_URLS: Readonly<Record<string, string>> = {
  __putenggame_font_sans_sc: sansUrl,
  __putenggame_font_serif_sc: serifUrl,
  __putenggame_font_kai_sc: kaiUrl,
};

let cached: Promise<Record<string, PlayableRuntimeAsset>> | undefined;

async function loadFont(font: PlayableEmbeddedFont): Promise<PlayableRuntimeAsset> {
  const url = FONT_URLS[font.id];
  if (!url) throw new Error(`Embedded font "${font.id}" is missing.`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load embedded font "${font.id}".`);
  const source = await response.blob();
  return {
    contentType: font.contentType,
    blob: new Blob([source], { type: font.contentType }),
  };
}

/** Loads the bundled fonts once and returns them as sandbox-transferable Assets. */
export function loadPlayableEmbeddedFontAssets(): Promise<
  Record<string, PlayableRuntimeAsset>
> {
  cached ??= Promise.all(
    PLAYABLE_EMBEDDED_FONTS.map(async (font) => [font.id, await loadFont(font)] as const),
  )
    .then((entries) => Object.fromEntries(entries))
    .catch((cause: unknown) => {
      cached = undefined;
      throw cause;
    });
  return cached;
}
