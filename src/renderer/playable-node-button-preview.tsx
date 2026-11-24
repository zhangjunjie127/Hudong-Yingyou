import type { CSSProperties } from "react";
import type { PlayableAssetDefinition } from "../shared/playable-nodes.js";
import {
  PLAYABLE_BUTTON_PRESET_STYLE,
  PLAYABLE_MOTION_ATTRIBUTES,
  playableButtonThemeStyle,
  playableSystemButtonArt,
} from "../shared/playable-motion.js";
import { useWorkspaceAssetUrl } from "./use-workspace-asset-url.js";

export interface PlayableNodeButtonPreview {
  id: string;
  label: string;
  asset?: PlayableAssetDefinition;
  style: CSSProperties;
}

export function getPlayableNodeButtonPreviews(
  html: string,
  assets: Readonly<Record<string, PlayableAssetDefinition>>,
): PlayableNodeButtonPreview[] {
  const document = new DOMParser().parseFromString(html, "text/html");
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>("button[data-signal]"),
  ).flatMap((button, index) => {
    const signal = button.getAttribute("data-signal")?.trim();
    if (!signal) return [];

    const label =
      (
        button.querySelector("[data-putenggame-button-label]")?.textContent ??
        button.textContent ??
        button.getAttribute("aria-label") ??
        ""
      )
        .replace(/\s+/gu, " ")
        .trim() ||
      button.getAttribute("aria-label")?.trim() ||
      signal;
    const assetId = button.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset);
    const asset = assetId ? assets[assetId] : undefined;
    const previewAsset = asset?.type === "image" ? asset : undefined;
    const style = buttonStyle(button);
    if (
      button.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme) === "modern" &&
      !assetId &&
      !/url\s*\(/i.test(button.style.backgroundImage)
    ) {
      Object.assign(style, playableButtonThemeStyle("modern"));
    }

    if (previewAsset) {
      style.background = "transparent";
      style.border ||= PLAYABLE_BUTTON_PRESET_STYLE.border;
      style.color ||= PLAYABLE_BUTTON_PRESET_STYLE.color;
      style.borderRadius ||= PLAYABLE_BUTTON_PRESET_STYLE.borderRadius;
    } else {
      const systemArt = playableSystemButtonArt(button);
      if (systemArt) {
        style.background = "transparent";
        style.backgroundImage = `url("${systemArt.default}")`;
        style.backgroundSize = "100% 100%";
        style.backgroundRepeat = "no-repeat";
        style.border = "0";
        style.color = button.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme) === "ancient"
          ? "#4b3828"
          : style.color || PLAYABLE_BUTTON_PRESET_STYLE.color;
      }
    }

    return [
      {
        id: `${signal}-${index}`,
        label,
        ...(previewAsset ? { asset: previewAsset } : {}),
        style,
      },
    ];
  });
}

export function PlayableNodeButtonPreviews({
  projectId,
  previews,
}: {
  projectId?: string;
  previews: readonly PlayableNodeButtonPreview[];
}) {
  if (!previews.length) return null;
  return (
    <div className="playable-node-button-previews" role="list">
      {previews.map((preview) => (
        <PlayableNodeButtonPreviewItem
          key={preview.id}
          projectId={projectId}
          preview={preview}
        />
      ))}
    </div>
  );
}

function PlayableNodeButtonPreviewItem({
  projectId,
  preview,
}: {
  projectId?: string;
  preview: PlayableNodeButtonPreview;
}) {
  const source = preview.asset?.source;
  const image = useWorkspaceAssetUrl(
    source?.kind === "workspace" ? projectId : undefined,
    source?.kind === "workspace" ? source.path : "",
    0,
    source?.kind === "library" ? source.assetId : undefined,
  );
  return (
    <span
      className="playable-node-button-preview"
      role="listitem"
      aria-label={preview.label}
      title={preview.label}
      style={preview.style}
    >
      {image.url ? <img src={image.url} alt="" draggable={false} /> : null}
      <span>{preview.label}</span>
    </span>
  );
}

function buttonStyle(button: HTMLButtonElement): CSSProperties {
  const style: CSSProperties = {};
  if (button.style.background) style.background = button.style.background;
  if (button.style.border) style.border = button.style.border;
  if (button.style.borderRadius) style.borderRadius = button.style.borderRadius;
  if (button.style.color) style.color = button.style.color;
  if (button.style.fontFamily) style.fontFamily = button.style.fontFamily;
  if (button.style.fontSize) style.fontSize = button.style.fontSize;
  if (button.style.fontStyle)
    style.fontStyle = button.style.fontStyle as CSSProperties["fontStyle"];
  if (button.style.fontWeight)
    style.fontWeight = button.style.fontWeight as CSSProperties["fontWeight"];
  if (button.style.lineHeight)
    style.lineHeight = button.style.lineHeight as CSSProperties["lineHeight"];
  if (button.style.padding) style.padding = button.style.padding;
  if (button.style.textAlign)
    style.textAlign = button.style.textAlign as CSSProperties["textAlign"];
  if (button.style.textShadow) style.textShadow = button.style.textShadow;
  return style;
}
