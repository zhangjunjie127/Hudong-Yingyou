import { readPlayableAffectionConfig } from "../shared/playable-affection.js";
import type { CSSProperties } from "react";
import type { PlayableAssetDefinition } from "../shared/playable-nodes.js";
import {
  INDUSTRIAL_OPTION_LABEL_STYLE,
  INDUSTRIAL_PROMPT_FRAME_STYLE,
  isPlayableMenuButtonAction,
  PLAYABLE_BUTTON_PRESET_STYLE,
  type PlayableButtonTheme,
  PLAYABLE_MOTION_ATTRIBUTES,
  playableButtonThemeStyle,
  playableSystemButtonArt,
} from "../shared/playable-motion.js";
import { INDUSTRIAL_BUTTON_ART } from "../shared/industrial-button-art.generated.js";
import { MODERN_BUTTON_ART } from "../shared/modern-button-art.generated.js";
import { language, t, type UiLanguage } from "./i18n.js";
import { useWorkspaceAssetUrl } from "./use-workspace-asset-url.js";

export interface PlayableNodeButtonPreview {
  id: string;
  label: string;
  asset?: PlayableAssetDefinition;
  theme?: PlayableButtonTheme;
  promptFrame?: string;
  industrialOption?: boolean;
  style: CSSProperties;
}

// The canvas reads saved HTML, before the player translates template text.
function menuPreviewLabel(button: HTMLButtonElement, action: string | null, label: string, lng: UiLanguage) {
  if (lng === "en") return label;
  if (action === "new-game" && label === "Start") return t("sceneCard.menuStart", { lng });
  if (action === "new-game" && label === "Start game") return t("playableWorkbench.newGameButtonText", { lng });
  if (action === "story-map" && label === "Story map") return t("playableWorkbench.storyMapButtonText", { lng });
  if (action !== "continue") return label;

  const hint = button.querySelector("small")?.textContent?.trim();
  const hasHint = hint === "No save yet" && label.endsWith(hint);
  const name = hasHint ? label.slice(0, -hint.length).trim() : label;
  const title = name === "Continue" ? t("playableWorkbench.continueButtonText", { lng }) : name;
  return hasHint ? t("sceneCard.menuWithoutSave", { lng, title }) : title;
}

export function getPlayableNodeButtonPreviews(
  html: string,
  assets: Readonly<Record<string, PlayableAssetDefinition>>,
  lng: UiLanguage = language,
): PlayableNodeButtonPreview[] {
  const document = new DOMParser().parseFromString(html, "text/html");
  // Affection choices are created by the template at mount time.
  const choices = document.querySelector("[data-system-choices]");
  if (choices) {
    for (const choice of readPlayableAffectionConfig(html)?.choices ?? []) {
      const button = document.createElement("button");
      button.dataset.putenggameButtonPreset = "script";
      button.dataset.putenggameSystemArt = "";
      button.dataset.putenggameButtonTheme = "system";
      button.textContent = choice.label;
      choices.append(button);
    }
  }
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>(
      `button[data-signal], button[${PLAYABLE_MOTION_ATTRIBUTES.buttonAction}], button[data-putenggame-button-preset="script"], button[data-continue]`,
    ),
  ).flatMap((button, index) => {
    const signal = button.getAttribute("data-signal")?.trim();
    const menu = button.closest('.menu, [data-putenggame-scene-preset="main-menu"]');
    const action = button.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction) ??
      (button.hasAttribute("data-continue") ? "continue"
        : menu && signal === "start" ? "new-game"
        : menu && signal === "story-map" ? "story-map" : null);
    const key = signal ||
      (isPlayableMenuButtonAction(action) ? action : undefined) ||
      (button.dataset.putenggameButtonPreset === "script" ? "script" : undefined);
    if (!key) return [];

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
      key;
    const assetId = button.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset);
    const asset = assetId ? assets[assetId] : undefined;
    const previewAsset = asset?.type === "image" ? asset : undefined;
    const style = buttonStyle(button);
    const buttonTheme = button.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme);
    const buttonVariant = button.getAttribute(
      PLAYABLE_MOTION_ATTRIBUTES.buttonVariant,
    );
    const hasCustomBackgroundImage = /url\s*\(/i.test(button.style.backgroundImage);
    if (
      buttonTheme === "modern" &&
      !assetId &&
      !hasCustomBackgroundImage
    ) {
      Object.assign(style, playableButtonThemeStyle("modern"));
    }
    if (
      buttonTheme === "industrial" &&
      !assetId &&
      !hasCustomBackgroundImage
    )
      Object.assign(style, playableButtonThemeStyle("industrial"));

    let previewTheme: PlayableButtonTheme | undefined;
    const systemArt = previewAsset ? undefined : playableSystemButtonArt(button);
    if (previewAsset) {
      style.background = "transparent";
      style.border = "0";
      style.color ||= PLAYABLE_BUTTON_PRESET_STYLE.color;
      style.borderRadius = "0";
    } else {
      if (systemArt) {
        previewTheme = (buttonTheme ?? "system") as PlayableButtonTheme;
        delete style.background;
        style.backgroundColor = button.hasAttribute(
          "data-putenggame-system-art-opaque",
        )
          ? button.style.backgroundColor || "rgb(24, 42, 61)"
          : "transparent";
        style.backgroundImage = `url("${systemArt.default}")`;
        style.backgroundSize = "contain";
        style.backgroundPosition = "center";
        style.backgroundRepeat = "no-repeat";
        style.border = "0";
        style.borderRadius = "0";
        style.color = buttonTheme === "ancient"
          ? "#4b3828"
          : style.color || PLAYABLE_BUTTON_PRESET_STYLE.color;
      } else if (hasCustomBackgroundImage) {
        delete style.background;
        style.backgroundColor = button.style.backgroundColor || "transparent";
        style.backgroundImage = button.style.backgroundImage;
        style.backgroundSize = "contain";
        style.backgroundPosition = "center";
        style.backgroundRepeat = "no-repeat";
        style.borderRadius = "0";
      }
    }

    return [
      {
        id: `${key}-${index}`,
        label: menuPreviewLabel(button, action, label, lng),
        ...(previewAsset ? { asset: previewAsset } : {}),
        ...(previewTheme ? { theme: previewTheme } : {}),
        ...(systemArt?.default === INDUSTRIAL_BUTTON_ART.optionDefault
          ? { industrialOption: true }
          : {}),
        ...((buttonTheme === "industrial" || buttonTheme === "modern") && buttonVariant === "prompt"
          ? { promptFrame: (buttonTheme === "modern" ? MODERN_BUTTON_ART : INDUSTRIAL_BUTTON_ART).promptFrame }
          : {}),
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
      className={`playable-node-button-preview${preview.theme === "ancient" ? " is-ancient" : ""}${preview.theme === "industrial" ? " is-industrial" : ""}`}
      role="listitem"
      data-industrial-option={preview.industrialOption ? "" : undefined}
      aria-label={preview.label}
      title={preview.label}
      style={preview.style}
    >
      {image.url ? <img src={image.url} alt="" draggable={false} /> : null}
      {preview.promptFrame ? (
        <img
          className="playable-node-button-preview-prompt"
          data-modern={preview.theme === "modern" ? "" : undefined}
          aria-hidden="true"
          style={INDUSTRIAL_PROMPT_FRAME_STYLE}
          src={preview.promptFrame}
          alt=""
          draggable={false}
        />
      ) : null}
      <span style={preview.industrialOption ? INDUSTRIAL_OPTION_LABEL_STYLE : undefined}>
        {preview.label}
      </span>
    </span>
  );
}

function buttonStyle(button: HTMLButtonElement): CSSProperties {
  const style: CSSProperties = {};
  if (button.style.background) style.background = button.style.background;
  else if (button.style.backgroundImage)
    style.backgroundImage = button.style.backgroundImage;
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
