/** Font files bundled with the renderer and injected into the playable sandbox. */
export interface PlayableEmbeddedFont {
  /** Reserved runtime Asset ID used to pass the font Blob into the sandbox. */
  id: string;
  /** CSS family name used by scene styles and the authoring toolbar. */
  family: string;
  /** MIME type reported to the sandbox when the Blob is transferred. */
  contentType: string;
  weight: string;
}

export const PLAYABLE_EMBEDDED_FONTS: readonly PlayableEmbeddedFont[] = [
  {
    id: "__putenggame_font_sans_sc",
    family: "Puteng Sans SC",
    contentType: "font/woff2",
    weight: "100 900",
  },
  {
    id: "__putenggame_font_serif_sc",
    family: "Puteng Serif SC",
    contentType: "font/woff2",
    weight: "200 900",
  },
  {
    id: "__putenggame_font_kai_sc",
    family: "Puteng Kai SC",
    contentType: "font/woff2",
    weight: "400",
  },
] as const;

export function playableEmbeddedFontCss(
  resolveUrl: (id: string) => string | undefined,
): string {
  return PLAYABLE_EMBEDDED_FONTS.flatMap((font) => {
    const url = resolveUrl(font.id);
    if (!url) return [];
    return [
      "@font-face {" +
        `font-family: "${font.family}";` +
        `src: url("${url}") format("woff2");` +
        `font-weight: ${font.weight};` +
        "font-style: normal;" +
        "font-display: block;" +
        "}",
    ];
  }).join("\n");
}
