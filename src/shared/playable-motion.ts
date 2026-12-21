import {
  offsetOf,
  parsePlayableSourceLocation,
  replacePlayableElementText,
  startTagEnd,
} from "./playable-text-edit.js";
import {
  PLAYABLE_SOURCE_ATTRIBUTE,
  annotatePlayableSourceLocations,
} from "./playable-source-locations.js";
import type { PlayableSourceLocation } from "./playable-text-edit.js";
import type { PlayableNodeContext } from "./playable-nodes.js";
import { playableButtonArt } from "./playable-button-art.js";
import { isButtonSound, type ButtonSound } from "./playable-button-sound.js";

export type PlayableMotionKind =
  | "countdown"
  | "progress-ring"
  | "progress-bar"
  | "hold-charge"
  | "swipe-button"
  | "button-feedback";
export type PlayableButtonAction =
  | "new-game"
  | "continue"
  | "story-map"
  | "back";

export function isPlayableMenuButtonAction(
  action: string | null | undefined,
): action is "new-game" | "continue" | "story-map" {
  return action === "new-game" || action === "continue" || action === "story-map";
}

export type PlayableMotionMode = "interactive" | "visual";
export type PlayableNoInputMode = "continue" | "wait";
export type PlayableSwipeBehavior = "one-way" | "two-way";
export const PLAYABLE_BUTTON_THEMES = [
  "system",
  "ancient",
  "modern",
  "industrial",
] as const;
export type PlayableButtonTheme = (typeof PLAYABLE_BUTTON_THEMES)[number];
export type PlayableButtonVariant = "option" | "prompt";
const LEGACY_BUTTON_THEMES = new Set(["scifi", "cartoon", "realistic"]);
export type PlayableMotionInteraction =
  | "click"
  | "quick-click"
  | "double-click"
  | "multi-click"
  | "swipe-left"
  | "swipe-right"
  | "swipe-up"
  | "swipe-down"
  | "swipe-any"
  | "hold";

const REMOVED_BUTTON_EFFECT_ATTRIBUTES = [
  "data-putenggame-motion-press-effect",
  "data-putenggame-motion-effect-color",
  "data-putenggame-motion-effect-anchor-x",
  "data-putenggame-motion-effect-anchor-y",
  "data-putenggame-motion-effect-offset-x",
  "data-putenggame-motion-effect-offset-y",
] as const;
export const PLAYABLE_BUTTON_FEEDBACKS = [
  "hover-press",
  "idle-pulse-hover-press",
  "bounce-hover-press",
  "ripple-hint",
  "idle-float",
  "idle-glow",
  "hover-lift",
  "success-check",
  "error-shake",
  "selected-toggle",
  "none",
] as const;
export type PlayableButtonFeedback =
  (typeof PLAYABLE_BUTTON_FEEDBACKS)[number];
const PLAYABLE_EXTENDED_BUTTON_FEEDBACKS = new Set<PlayableButtonFeedback>([
  "idle-float",
  "idle-glow",
  "hover-lift",
  "success-check",
  "error-shake",
  "selected-toggle",
]);

export interface PlayableMotionConfig {
  kind: PlayableMotionKind;
  mode: PlayableMotionMode;
  duration: number;
  buttonTheme?: PlayableButtonTheme;
  buttonVariant?: PlayableButtonVariant;
  buttonSound?: ButtonSound;
  buttonShape?: "rectangle" | "circle";
  interaction?: PlayableMotionInteraction;
  requiredCount?: number;
  timeoutDuration?: number;
  signal?: string;
  timeoutSignal?: string;
  ringAssetId?: string;
  ringAssetScale?: number;
  barAssetId?: string;
  barAssetScale?: number;
  barAssetOffsetX?: number;
  barAssetOffsetY?: number;
  barLayer?: "bottom" | "top";
  /** Image used for the draggable rail in a swipe-button preset. */
  swipeAssetId?: string;
  /** Image used for the draggable thumb in a swipe-button preset. */
  swipeThumbAssetId?: string;
  swipeStyle?: "base" | "floating";
  swipeBehavior?: PlayableSwipeBehavior;
  disappearAfterSwipe?: boolean;
  ringFill?: "deplete" | "reveal";
  ringRotation?: "clockwise" | "counterclockwise" | "none";
  feedback?: PlayableButtonFeedback;
}

export const PLAYABLE_MOTION_ATTRIBUTES = {
  kind: "data-putenggame-motion",
  mode: "data-putenggame-motion-mode",
  duration: "data-putenggame-motion-duration",
  timeoutDuration: "data-putenggame-motion-timeout-duration",
  signal: "data-putenggame-motion-signal",
  timeoutSignal: "data-putenggame-motion-timeout",
  interaction: "data-putenggame-motion-interaction",
  requiredCount: "data-putenggame-motion-required-count",
  ringAsset: "data-putenggame-motion-ring-asset",
  ringAssetScale: "data-putenggame-motion-ring-asset-scale",
  barAsset: "data-putenggame-motion-bar-asset",
  barAssetScale: "data-putenggame-motion-bar-asset-scale",
  barAssetOffsetX: "data-putenggame-motion-bar-asset-x",
  barAssetOffsetY: "data-putenggame-motion-bar-asset-y",
  barLayer: "data-putenggame-motion-bar-layer",
  swipeAsset: "data-putenggame-motion-swipe-asset",
  swipeThumbAsset: "data-putenggame-motion-swipe-thumb-asset",
  swipeStyle: "data-putenggame-motion-swipe-style",
  swipeBehavior: "data-putenggame-motion-swipe-behavior",
  disappearAfterSwipe: "data-putenggame-motion-disappear-after-swipe",
  ringFill: "data-putenggame-motion-ring-fill",
  ringRotation: "data-putenggame-motion-ring-rotation",
  feedback: "data-putenggame-motion-feedback",
  buttonShape: "data-putenggame-button-shape",
  buttonTheme: "data-putenggame-button-theme",
  buttonVariant: "data-putenggame-button-variant",
  buttonSound: "data-putenggame-button-sound",
  continueWithoutInput: "data-putenggame-continue-without-input",
  noInputMode: "data-putenggame-no-input-mode",
  asset: "data-putenggame-button-asset",
  pressedAsset: "data-putenggame-button-pressed-asset",
  assetScale: "data-putenggame-button-asset-scale",
  assetScaleX: "data-putenggame-button-asset-scale-x",
  assetScaleY: "data-putenggame-button-asset-scale-y",
  labelTranslate: "data-putenggame-button-label-translate",
  buttonAction: "data-putenggame-button-action",
  showAfterVideoEnd: "data-putenggame-show-after-video-end",
} as const;

export function clearRemovedButtonEffectAttributes(
  element: Pick<Element, "removeAttribute">,
): void {
  for (const attribute of REMOVED_BUTTON_EFFECT_ATTRIBUTES)
    element.removeAttribute(attribute);
}

export function stripRemovedButtonEffectAttributesFromTag(tag: string): string {
  return REMOVED_BUTTON_EFFECT_ATTRIBUTES.reduce((result, attribute) => {
    const escaped = attribute.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return result.replace(
      new RegExp(`\\s${escaped}(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?`, "gi"),
      "",
    );
  }, tag);
}

const PLAYABLE_MOTION_PAUSE_EVENT = "putenggame:motion-pause";
const PLAYABLE_MOTION_RESUME_EVENT = "putenggame:motion-resume";
const PLAYABLE_MOTION_SUCCESS_EVENT = "putenggame:motion-success";
export const PLAYABLE_MOTION_TIMING_UPDATE_EVENT =
  "putenggame:motion-timing-update";
export const PLAYABLE_MOTION_WINDOW_EVENT = "putenggame:motion-window";
export const PLAYABLE_MOTION_HOLDING_ATTRIBUTE =
  "data-putenggame-motion-holding";
const PLAYABLE_MULTI_CLICK_GAP_MS = 600;
// Only the isolated, offline walkthrough drives a hold from its frame clock.
export const demoHoldProgress = new WeakMap<HTMLElement, (progress: number) => void>();
let playableMotionMaskSequence = 0;
export const PLAYABLE_EDITOR_FEEDBACK_ANIMATION_ID =
  "putenggame-editor-feedback";

export const PLAYABLE_BUTTON_PRESET_STYLE = {
  border: "1px solid rgba(226, 242, 255, .9)",
  borderRadius: "6px",
  background:
    "linear-gradient(135deg, rgba(52, 85, 106, .96), rgba(24, 42, 61, .96))",
  color: "#fff",
  font: "inherit",
  cursor: "pointer",
} as const;

// The chevrons end at x=94 in the 766px idle image. Keep the same inset
// when pressed (no chevrons) and when scaling down a multi-line label.
const INDUSTRIAL_OPTION_INSET = 0.155;
const INDUSTRIAL_OPTION_WIDTH = 0.785;
export const INDUSTRIAL_OPTION_LABEL_STYLE = {
  // Align the glyphs with the visible frame (center y=65 of 134).
  position: "relative",
  top: "calc(-1.5% - 0.04em)",
  marginLeft: `${INDUSTRIAL_OPTION_INSET * 100}%`,
  marginRight: "auto",
  maxWidth: `${INDUSTRIAL_OPTION_WIDTH * 100}%`,
  textAlign: "left",
  transformOrigin: "left center",
} as const;

// Keep the 262 x 269 frame centered over the 274 x 275 button at any scale.
export const INDUSTRIAL_PROMPT_FRAME_STYLE = {
  position: "absolute",
  inset: "0",
  margin: "auto",
  width: `${(262 / 274) * 100}%`,
  height: `${(269 / 275) * 100}%`,
  objectFit: "contain",
  pointerEvents: "none",
  zIndex: "1",
} as const;

export function isIndustrialPrompt(config?: PlayableMotionConfig): boolean {
  return config?.buttonTheme === "industrial" && config.buttonVariant === "prompt";
}

/** Newly added buttons remain visible above earlier scene content. */
export const PLAYABLE_BUTTON_PRESET_Z_INDEX = "2147483646";

export function setPlayableContinueWithoutInput(
  html: string,
  enabled: boolean,
): string | undefined {
  const root = /<[a-z][\w-]*\b[^>]*>/i.exec(html);
  if (!root) return undefined;
  const attribute = PLAYABLE_MOTION_ATTRIBUTES.continueWithoutInput;
  const escaped = attribute.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const expression = new RegExp(
    `\\s${escaped}(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?`,
    "i",
  );
  let opening = root[0].replace(expression, "");
  if (enabled) {
    const close = opening.endsWith("/>") ? "/>" : ">";
    opening = `${opening.slice(0, -close.length).trimEnd()} ${attribute}="true"${close}`;
  }
  return `${html.slice(0, root.index)}${opening}${html.slice(root.index + root[0].length)}`;
}

export function playableContinueWithoutInput(html: string): boolean {
  const root = /<[a-z][\w-]*\b[^>]*>/i.exec(html)?.[0];
  if (!root) return false;
  const attribute = PLAYABLE_MOTION_ATTRIBUTES.continueWithoutInput;
  const match = new RegExp(
    `\\s${attribute.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=\\s*(?:"true"|'true'|true)(?:\\s|\\/?>)`,
    "i",
  ).exec(root);
  return Boolean(match);
}

export function playableNoInputMode(
  html: string,
): PlayableNoInputMode | undefined {
  const root = /<[a-z][\w-]*\b[^>]*>/i.exec(html)?.[0];
  if (!root) return undefined;
  const attribute = PLAYABLE_MOTION_ATTRIBUTES.noInputMode;
  const match = new RegExp(
    `\\s${attribute}\\s*=\\s*(?:"(continue|wait)"|'(continue|wait)'|(continue|wait))(?=\\s|\\/?>)`,
    "i",
  ).exec(root);
  const explicit = (match?.[1] ?? match?.[2] ?? match?.[3])?.toLowerCase();
  if (explicit === "continue" || explicit === "wait") return explicit;
  return playableContinueWithoutInput(html) ? "continue" : undefined;
}

export function setPlayableNoInputMode(
  html: string,
  mode: PlayableNoInputMode | undefined,
): string | undefined {
  const root = /<[a-z][\w-]*\b[^>]*>/i.exec(html);
  if (!root) return undefined;
  const attributes = [
    PLAYABLE_MOTION_ATTRIBUTES.noInputMode,
    PLAYABLE_MOTION_ATTRIBUTES.continueWithoutInput,
  ];
  let opening = root[0];
  for (const attribute of attributes) {
    const escaped = attribute.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    opening = opening.replace(
      new RegExp(`\\s${escaped}(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?`, "i"),
      "",
    );
  }
  if (mode) {
    const close = opening.endsWith("/>") ? "/>" : ">";
    const value = mode === "continue"
      ? ` ${PLAYABLE_MOTION_ATTRIBUTES.continueWithoutInput}="true" ${PLAYABLE_MOTION_ATTRIBUTES.noInputMode}="continue"`
      : ` ${PLAYABLE_MOTION_ATTRIBUTES.noInputMode}="wait"`;
    opening = `${opening.slice(0, -close.length).trimEnd()}${value}${close}`;
  }
  return `${html.slice(0, root.index)}${opening}${html.slice(root.index + root[0].length)}`;
}

export const PLAYABLE_BUTTON_ASSET_SCALE_MIN = 10;
export const PLAYABLE_BUTTON_ASSET_SCALE_MAX = 500;

const MOTION_KINDS = new Set<PlayableMotionKind>([
  "countdown",
  "progress-ring",
  "progress-bar",
  "hold-charge",
  "swipe-button",
  "button-feedback",
]);
const MOTION_INTERACTIONS = new Set<PlayableMotionInteraction>([
  "click",
  "quick-click",
  "double-click",
  "multi-click",
  "swipe-left",
  "swipe-right",
  "swipe-up",
  "swipe-down",
  "swipe-any",
  "hold",
]);
const BUTTON_THEMES = new Set<PlayableButtonTheme>(PLAYABLE_BUTTON_THEMES);

const PLAYABLE_BUTTON_THEME_STYLES: Record<
  Exclude<PlayableButtonTheme, "system">,
  Pick<CSSStyleDeclaration, "border" | "borderRadius" | "background" | "color" | "fontFamily">
> = {
  ancient: {
    border: "1px solid rgba(194, 151, 73, 1)",
    borderRadius: "3px",
    background: "#f0eeeb",
    color: "#4b3828",
    fontFamily: "serif",
  },
  modern: {
    border: "1px solid rgba(226, 237, 235, 0.62)",
    borderRadius: "8px",
    background: "linear-gradient(135deg, rgba(83, 104, 102, 0.22), rgba(28, 43, 44, 0.28))",
    color: "#f7faf9",
    fontFamily: "inherit",
  },
  industrial: {
    border: "0",
    borderRadius: "0",
    background: "transparent",
    color: "#fff",
    fontFamily: "inherit",
  },
};

export function playableButtonThemeStyle(
  theme: PlayableButtonTheme | undefined,
): (typeof PLAYABLE_BUTTON_THEME_STYLES)[Exclude<PlayableButtonTheme, "system">] | undefined {
  return theme && theme !== "system"
    ? PLAYABLE_BUTTON_THEME_STYLES[theme]
    : undefined;
}

export function parsePlayableMotionConfig(
  element: Pick<HTMLElement, "getAttribute">,
): PlayableMotionConfig | undefined {
  const authoredKind = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind);
  const buttonTheme = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme);
  // A menu template can receive a theme via Apply Appearance before any motion is authored.
  const themedMenu = authoredKind === null && buttonTheme !== null &&
    isPlayableMenuButtonAction(element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction));
  const kind = themedMenu ? "button-feedback" : authoredKind;
  const mode = themedMenu ? "visual" : element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.mode);
  const duration = themedMenu ? 0.1 : Number(
    element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.duration),
  );
  const timeoutDuration = Number(
    element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.timeoutDuration),
  );
  if (
    !MOTION_KINDS.has(kind as PlayableMotionKind) ||
    (mode !== "interactive" && mode !== "visual") ||
    !Number.isFinite(duration) ||
    duration < 0.1 ||
    duration > 3600
  )
    return undefined;
  const signal =
    element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.signal) || undefined;
  const timeoutSignal =
    element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.timeoutSignal) || undefined;
  const interaction = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.interaction,
  ) as PlayableMotionInteraction | null;
  const requiredCountValue = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.requiredCount,
  );
  const requiredCount =
    requiredCountValue === null ? undefined : Number(requiredCountValue);
  const ringFill = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.ringFill,
  );
  const ringRotation = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.ringRotation,
  );
  const feedback = themedMenu ? "hover-press" : element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.feedback,
  );
  const buttonShape = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.buttonShape,
  );
  const buttonVariant = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.buttonVariant,
  );
  const buttonSound = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonSound);
  const ringAssetId = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.ringAsset,
  );
  const ringAssetScaleValue = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.ringAssetScale,
  );
  const ringAssetScale =
    ringAssetScaleValue === null ? undefined : Number(ringAssetScaleValue);
  const barAssetId = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.barAsset);
  const barAssetScaleValue = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.barAssetScale,
  );
  const barAssetScale =
    barAssetScaleValue === null ? undefined : Number(barAssetScaleValue);
  const barAssetOffsetXValue = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.barAssetOffsetX,
  );
  const barAssetOffsetX =
    barAssetOffsetXValue === null ? undefined : Number(barAssetOffsetXValue);
  const barAssetOffsetYValue = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.barAssetOffsetY,
  );
  const barAssetOffsetY =
    barAssetOffsetYValue === null ? undefined : Number(barAssetOffsetYValue);
  const barLayer = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.barLayer);
  const swipeAssetId = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.swipeAsset,
  );
  const swipeThumbAssetId = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.swipeThumbAsset,
  );
  const swipeStyle = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.swipeStyle,
  );
  const swipeBehavior = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.swipeBehavior,
  );
  const disappearAfterSwipe = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.disappearAfterSwipe,
  );
  if (
    (interaction !== null && !MOTION_INTERACTIONS.has(interaction)) ||
    (requiredCountValue !== null &&
      (!Number.isInteger(requiredCount) ||
        requiredCount! < 2 ||
        requiredCount! > 20)) ||
    (ringFill !== null && ringFill !== "deplete" && ringFill !== "reveal") ||
    (ringRotation !== null &&
      ringRotation !== "clockwise" &&
      ringRotation !== "counterclockwise" &&
      ringRotation !== "none") ||
    (feedback !== null &&
      !PLAYABLE_BUTTON_FEEDBACKS.includes(
        feedback as PlayableButtonFeedback,
      )) ||
    (buttonShape !== null &&
      buttonShape !== "rectangle" &&
      buttonShape !== "circle") ||
    (buttonTheme !== null &&
      !BUTTON_THEMES.has(buttonTheme as PlayableButtonTheme) &&
      !LEGACY_BUTTON_THEMES.has(buttonTheme)) ||
    (buttonVariant !== null &&
      buttonVariant !== "option" &&
      buttonVariant !== "prompt") ||
    (kind === "button-feedback" &&
      !PLAYABLE_BUTTON_FEEDBACKS.includes(
        feedback as PlayableButtonFeedback,
      )) ||
    (ringAssetId !== null && !/^[a-z0-9._-]{1,120}$/i.test(ringAssetId)) ||
    (ringAssetScaleValue !== null &&
      (!Number.isInteger(ringAssetScale) ||
        ringAssetScale! < 25 ||
        ringAssetScale! > 300)) ||
    (barAssetId !== null && !/^[a-z0-9._-]{1,120}$/i.test(barAssetId)) ||
    (barAssetScaleValue !== null &&
      (!Number.isInteger(barAssetScale) ||
        barAssetScale! < 25 ||
        barAssetScale! > 300)) ||
    (barAssetOffsetXValue !== null &&
      (!Number.isInteger(barAssetOffsetX) ||
        barAssetOffsetX! < -100 ||
        barAssetOffsetX! > 100)) ||
    (barAssetOffsetYValue !== null &&
      (!Number.isInteger(barAssetOffsetY) ||
        barAssetOffsetY! < -100 ||
        barAssetOffsetY! > 100)) ||
    (barLayer !== null && barLayer !== "bottom" && barLayer !== "top") ||
    (swipeAssetId !== null &&
      !/^[a-z0-9._-]{1,120}$/i.test(swipeAssetId)) ||
    (swipeThumbAssetId !== null &&
      !/^[a-z0-9._-]{1,120}$/i.test(swipeThumbAssetId)) ||
    (swipeStyle !== null &&
      swipeStyle !== "base" &&
      swipeStyle !== "floating") ||
    (swipeBehavior !== null &&
      swipeBehavior !== "one-way" &&
      swipeBehavior !== "two-way") ||
    (disappearAfterSwipe !== null && disappearAfterSwipe !== "true")
  )
    return undefined;
  return {
    kind: kind as PlayableMotionKind,
    mode,
    duration,
    ...(interaction ? { interaction } : {}),
    ...(requiredCount === undefined ? {} : { requiredCount }),
    ...(Number.isFinite(timeoutDuration) && timeoutDuration >= duration
      ? { timeoutDuration }
      : {}),
    ...(signal ? { signal } : {}),
    ...(timeoutSignal ? { timeoutSignal } : {}),
    ...(ringAssetId ? { ringAssetId } : {}),
    ...(ringAssetScale === undefined ? {} : { ringAssetScale }),
    ...(barAssetId ? { barAssetId } : {}),
    ...(barAssetScale === undefined ? {} : { barAssetScale }),
    ...(barAssetOffsetX === undefined ? {} : { barAssetOffsetX }),
    ...(barAssetOffsetY === undefined ? {} : { barAssetOffsetY }),
    ...(barLayer ? { barLayer: barLayer as "bottom" | "top" } : {}),
    ...(swipeAssetId ? { swipeAssetId } : {}),
    ...(swipeThumbAssetId ? { swipeThumbAssetId } : {}),
    ...(swipeStyle
      ? { swipeStyle: swipeStyle as "base" | "floating" }
      : {}),
    ...(swipeBehavior
      ? { swipeBehavior: swipeBehavior as PlayableSwipeBehavior }
      : {}),
    ...(disappearAfterSwipe === "true" ? { disappearAfterSwipe: true } : {}),
    ...(ringFill ? { ringFill: ringFill as "deplete" | "reveal" } : {}),
    ...(ringRotation
      ? {
          ringRotation: ringRotation as
            | "clockwise"
            | "counterclockwise"
            | "none",
        }
      : {}),
    ...(feedback
      ? {
          feedback: feedback as PlayableButtonFeedback,
        }
      : {}),
    ...(buttonShape
      ? { buttonShape: buttonShape as "rectangle" | "circle" }
      : {}),
    ...(buttonTheme
      ? { buttonTheme: LEGACY_BUTTON_THEMES.has(buttonTheme) ? "system" as const : buttonTheme as PlayableButtonTheme }
      : {}),
    ...(buttonVariant
      ? { buttonVariant: buttonVariant as PlayableButtonVariant }
      : {}),
    ...(isButtonSound(buttonSound) ? { buttonSound } : {}),
  };
}

export function playableButtonAssetScale(value: string | null): number {
  const scale = value === null ? 100 : Number(value);
  return Number.isFinite(scale) &&
    scale >= PLAYABLE_BUTTON_ASSET_SCALE_MIN &&
    scale <= PLAYABLE_BUTTON_ASSET_SCALE_MAX
    ? Math.round(scale)
    : 100;
}

export function playableButtonAssetScales(
  element: Pick<HTMLElement, "getAttribute">,
): { x: number; y: number } {
  const legacy = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.assetScale);
  return {
    x:
      element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.assetScaleX) === null
        ? playableButtonAssetScale(legacy)
        : playableButtonAssetScale(
            element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.assetScaleX),
          ),
    y:
      element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.assetScaleY) === null
        ? playableButtonAssetScale(legacy)
        : playableButtonAssetScale(
            element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.assetScaleY),
          ),
  };
}

export function playableElementTransformScale(
  element: Pick<HTMLElement, "getAttribute">,
  value: string,
): number {
  const scale = Number.parseFloat(value.trim());
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  if (!element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset)) return scale;
  return scale / (playableButtonAssetScales(element).x / 100);
}

export function playableElementRuntimeScale(
  element: Pick<HTMLElement, "getAttribute">,
  scale: number,
  scaleY = scale,
): string {
  if (!element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset))
    return scale === scaleY ? String(scale) : formatScaleAxes(scale, scaleY);
  const assetScale = playableButtonAssetScales(element);
  return formatScaleAxes(
    scale * (assetScale.x / 100),
    scaleY * (assetScale.y / 100),
  );
}

function parseScaleAxes(value: string): [number, number] {
  if (!value.trim() || value.trim() === "none") return [1, 1];
  const [x, y = x] = value.trim().split(/\s+/).map(Number);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : [1, 1];
}

function formatScaleAxes(x: number, y: number): string {
  return `${Number(x.toFixed(4))} ${Number(y.toFixed(4))}`;
}

export function setPlayableElementAttributes(
  html: string,
  location: Pick<PlayableSourceLocation, "line" | "column">,
  tag: string,
  updates: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const start = offsetOf(html, location.line, location.column);
  if (start === undefined || html[start] !== "<") return undefined;
  const name = /^<([A-Za-z][\w-]*)/.exec(html.slice(start))?.[1];
  if (!name || name.toLowerCase() !== tag.toLowerCase()) return undefined;
  const end = startTagEnd(html, start);
  if (end === undefined) return undefined;

  let next = html.slice(start, end);
  const removeOrSetAttribute = (attribute: string, value: string | undefined) => {
    if (!/^data-[a-z0-9-]+$/.test(attribute)) return undefined;
    const escapedName = attribute.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const expression = new RegExp(
      `\\s${escapedName}(?=[\\s=/>])(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?`,
      "i",
    );
    const existing = expression.exec(next);
    if (existing)
      next = `${next.slice(0, existing.index)}${next.slice(existing.index + existing[0].length)}`;
    if (value !== undefined) {
      const insertAt = /\/\s*>$/.test(next)
        ? next.lastIndexOf("/")
        : next.length - 1;
      next = `${next.slice(0, insertAt)} ${attribute}="${escapeAttribute(value)}"${next.slice(insertAt)}`;
    }
    return true;
  };
  for (const [attribute, value] of Object.entries(updates)) {
    if (!removeOrSetAttribute(attribute, value)) return undefined;
  }
  next = stripRemovedButtonEffectAttributesFromTag(next);
  return `${html.slice(0, start)}${next}${html.slice(end)}`;
}

/** Removes only the selected button's custom normal/pressed image references. */
export function clearPlayableButtonImages(
  html: string,
  location: Pick<PlayableSourceLocation, "line" | "column">,
): string | undefined {
  const start = offsetOf(html, location.line, location.column);
  if (start === undefined) return undefined;
  const opening = /^<button(?=[\s/>])/i.exec(html.slice(start));
  const end = opening ? startTagEnd(html, start) : undefined;
  if (!opening || end === undefined) return undefined;
  const tag = html.slice(start, end);
  const removed = new Set<string>([
    PLAYABLE_MOTION_ATTRIBUTES.asset,
    PLAYABLE_MOTION_ATTRIBUTES.pressedAsset,
  ]);
  const ranges: Array<{ start: number; end: number }> = [];
  let index = opening[0].length;
  while (index < tag.length - 1) {
    const whitespace = index;
    while (/\s/.test(tag[index] ?? "")) index++;
    if (tag[index] === ">" || (tag[index] === "/" && tag[index + 1] === ">")) break;
    const nameStart = index;
    while (index < tag.length && !/[\s=/>]/.test(tag[index]!)) index++;
    if (index === nameStart) return undefined;
    const name = tag.slice(nameStart, index).toLowerCase();
    const afterName = index;
    while (/\s/.test(tag[index] ?? "")) index++;
    if (tag[index] === "=") {
      index++;
      while (/\s/.test(tag[index] ?? "")) index++;
      const quote = tag[index];
      if (quote === "\"" || quote === "'") {
        const close = tag.indexOf(quote, index + 1);
        if (close < 0) return undefined;
        index = close + 1;
      } else {
        while (
          index < tag.length &&
          !/[\s>]/.test(tag[index]!) &&
          !(tag[index] === "/" && tag[index + 1] === ">")
        ) index++;
      }
    } else {
      index = afterName;
    }
    if (removed.has(name)) ranges.push({ start: whitespace, end: index });
  }
  let next = tag;
  for (const range of ranges.reverse())
    next = `${next.slice(0, range.start)}${next.slice(range.end)}`;
  return `${html.slice(0, start)}${next}${html.slice(end)}`;
}

function playableTagEnd(html: string, from: number): number | undefined {
  let quote: string | undefined;
  for (let index = from; index < html.length; index += 1) {
    const character = html[index];
    if (quote) {
      if (character === quote) quote = undefined;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === ">") {
      return index + 1;
    }
  }
  return undefined;
}

export function stripRemovedButtonEffectAttributesFromHtml(
  html: string,
): string {
  let output = "";
  let copied = 0;
  let index = 0;
  while (index < html.length) {
    const open = html.indexOf("<", index);
    if (open === -1) break;
    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      index = end === -1 ? html.length : end + 3;
      continue;
    }
    if (/^<\/|^<!|^<\?/.test(html.slice(open, open + 3))) {
      const end = playableTagEnd(html, open);
      index = end ?? html.length;
      continue;
    }
    if (!/[A-Za-z]/.test(html[open + 1] ?? "")) {
      index = open + 1;
      continue;
    }

    const end = playableTagEnd(html, open);
    if (end === undefined) break;
    const tag = html.slice(open, end);
    const cleaned = stripRemovedButtonEffectAttributesFromTag(tag);
    if (cleaned !== tag) {
      output += html.slice(copied, open) + cleaned;
      copied = end;
    }
    index = end;
    const tagName = /^<[A-Za-z][\w-]*/.exec(tag)?.[0].slice(1).toLowerCase();
    if (
      tagName === "script" ||
      tagName === "style" ||
      tagName === "textarea" ||
      tagName === "title"
    ) {
      const close = html.toLowerCase().indexOf(`</${tagName}`, index);
      index = close === -1 ? html.length : close;
    }
  }
  return copied ? output + html.slice(copied) : html;
}

export function removePlayableSignalAttributes(
  html: string,
  signalIds: ReadonlySet<string>,
): string {
  if (!signalIds.size) return html;

  let output = "";
  let copied = 0;
  let index = 0;
  while (index < html.length) {
    const open = html.indexOf("<", index);
    if (open === -1) break;
    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      index = end === -1 ? html.length : end + 3;
      continue;
    }
    if (/^<\/|^<!|^<\?/.test(html.slice(open, open + 3))) {
      const end = playableTagEnd(html, open);
      index = end ?? html.length;
      continue;
    }
    if (!/[A-Za-z]/.test(html[open + 1] ?? "")) {
      index = open + 1;
      continue;
    }

    const end = playableTagEnd(html, open);
    if (end === undefined) break;
    const tag = html.slice(open, end);
    const withoutSignal = tag.replace(
      /\s(data-signal|data-putenggame-motion-signal|data-putenggame-motion-timeout)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/gi,
      (attribute, _name: string, double: string, single: string, bare: string) =>
        signalIds.has(double ?? single ?? bare) ? "" : attribute,
    );
    if (withoutSignal !== tag) {
      output += html.slice(copied, open) + withoutSignal;
      copied = end;
    }
    index = end;
    const tagName = /^<[A-Za-z][\w-]*/.exec(tag)?.[0].slice(1).toLowerCase();
    if (
      tagName === "script" ||
      tagName === "style" ||
      tagName === "textarea" ||
      tagName === "title"
    ) {
      const close = html.toLowerCase().indexOf(`</${tagName}`, index);
      index = close === -1 ? html.length : close;
    }
  }
  return copied ? output + html.slice(copied) : html;
}

export function insertPlayableButtonPreset(
  html: string,
  file: string,
  id: string,
  signal: string | undefined,
  label: string,
  config?: PlayableMotionConfig,
  assetId?: string,
  pressedAssetId?: string,
  buttonText = label,
  fontFamily?: string,
  buttonAction?: PlayableButtonAction,
  position?: { x: number; y: number },
): { html: string; source: string } | undefined {
  const isRippleHint = config?.feedback === "ripple-hint";
  const useSystemArt =
    config?.buttonTheme === "modern" ||
    config?.buttonTheme === "system" ||
    config?.buttonTheme === "industrial";
  if (
    !/^putenggame-button-[\w-]+$/.test(id) ||
    new RegExp(`\\sid\\s*=\\s*(["'])${escapeRegExp(id)}\\1`, "i").test(html) ||
    (signal !== undefined && !/^[a-z][a-z0-9-]*$/.test(signal)) ||
    !label.trim() ||
    label.length > 120 ||
    (!buttonText.trim() && !isRippleHint) ||
    buttonText.length > 120 ||
    (fontFamily !== undefined &&
      (!fontFamily.trim() || fontFamily.length > 120)) ||
    (position !== undefined &&
      (!Number.isFinite(position.x) ||
        !Number.isFinite(position.y) ||
        position.x < 0 ||
        position.x > 100 ||
        position.y < 0 ||
        position.y > 100))
  )
    return undefined;
  const root = /<([A-Za-z][\w-]*)\b[^>]*>/i.exec(html);
  if (!root) return undefined;
  const closingPattern = new RegExp(`<\\/\\s*${root[1]}\\s*>`, "gi");
  let closing: RegExpExecArray | null;
  let lastClosing: RegExpExecArray | null = null;
  while ((closing = closingPattern.exec(html))) lastClosing = closing;
  if (!lastClosing) return undefined;
  const presetConfig = config
    ? {
        ...config,
        buttonShape: buttonAction === "back" ? undefined : "rectangle" as const,
      }
    : undefined;
  const shape =
    isRippleHint && !useSystemArt
      ? "width:2.2cqw;height:1.2375cqw;min-width:0;min-height:0;padding:0;border-radius:3px;aspect-ratio:auto;"
      : `min-width:14cqw;min-height:2.8125cqw;box-sizing:border-box;white-space:pre;overflow:visible;padding:0.5625cqw 2cqw;border-radius:${PLAYABLE_BUTTON_PRESET_STYLE.borderRadius};`;
  const presetStyle = isRippleHint
    ? "border:0.14cqw solid rgba(226,242,255,.9);background:rgba(255,255,255,.14);color:rgba(255,255,255,.9);"
    : `border:${PLAYABLE_BUTTON_PRESET_STYLE.border};background:${PLAYABLE_BUTTON_PRESET_STYLE.background};color:${PLAYABLE_BUTTON_PRESET_STYLE.color};`;
  const safeFontFamily = fontFamily?.replace(/[;"']/g, "").trim();
  const actionAttribute = buttonAction
    ? ` ${PLAYABLE_MOTION_ATTRIBUTES.buttonAction}="${buttonAction}"`
    : "";
  const returnVisibilityAttribute =
    buttonAction === "back"
      ? ` ${PLAYABLE_MOTION_ATTRIBUTES.showAfterVideoEnd}`
      : "";
  const returnShape = buttonAction === "back" && (!useSystemArt || assetId)
    ? "width:14cqw;height:auto;min-width:0;min-height:0;padding:0;border-radius:0;aspect-ratio:auto;"
    : shape;
  const positionStyle = position
    ? `left:${roundButtonPosition(position.x)}cqw;top:${roundButtonPosition(position.y)}cqh;`
    : "left:50cqw;top:50cqh;";
  const element = `<button id="${id}" type="button" aria-label="${escapeAttribute(buttonText.trim() || label)}"${signal ? ` data-signal="${signal}"` : ""} data-putenggame-button-preset${useSystemArt ? " data-putenggame-system-art" : ""}${actionAttribute}${returnVisibilityAttribute}${assetId ? ` ${PLAYABLE_MOTION_ATTRIBUTES.asset}="${escapeAttribute(assetId)}"` : ""}${pressedAssetId ? ` ${PLAYABLE_MOTION_ATTRIBUTES.pressedAsset}="${escapeAttribute(pressedAssetId)}"` : ""}${presetConfig ? ` ${motionAttributes(presetConfig)}` : ""} style="position:absolute;z-index:${PLAYABLE_BUTTON_PRESET_Z_INDEX};${positionStyle}transform:translate(-50%,-50%);${returnShape}${presetStyle}font:inherit;${safeFontFamily ? `font-family:${escapeAttribute(safeFontFamily)};` : ""}cursor:pointer">${escapeAttribute(buttonText)}</button>`;
  const offset = lastClosing.index;
  const updated = `${html.slice(0, offset)}${element}${html.slice(offset)}`;
  const annotated = annotatePlayableSourceLocations(updated, file);
  const idOffset = annotated.indexOf(`id="${id}"`);
  const start = annotated.lastIndexOf("<", idOffset);
  const end = startTagEnd(annotated, start);
  if (idOffset < 0 || start < 0 || end === undefined) return undefined;
  const source = /\sdata-putenggame-source="([^"]+)"/i.exec(
    annotated.slice(start, end),
  )?.[1];
  return source ? { html: updated, source } : undefined;
}

/** Updates a Signal button's direct text without replacing nested icons or keys. */
export function replacePlayableSignalButtonText(
  html: string,
  file: string,
  signal: string,
  text: string,
): string | undefined {
  if (!/^[a-z][a-z0-9-]*$/.test(signal) || !text.trim() || text.length > 120)
    return undefined;
  const annotated = annotatePlayableSourceLocations(html, file);
  const opening = new RegExp(
    `<button\\b(?=[^>]*\\bdata-signal=(["'])${escapeRegExp(signal)}\\1)[^>]*\\b${PLAYABLE_SOURCE_ATTRIBUTE}=(["'])([^"']+)\\2[^>]*>`,
    "i",
  ).exec(annotated);
  const location = opening && parsePlayableSourceLocation(opening[3]!);
  if (!location) return undefined;
  const start = offsetOf(html, location.line, location.column);
  if (start === undefined) return undefined;
  const end = startTagEnd(html, start);
  if (end === undefined) return undefined;
  const close = html.indexOf("</button", end);
  if (close < 0) return undefined;
  const before = html
    .slice(end, close)
    .replace(/<([A-Za-z][\w-]*)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<[^>]*>/g, "")
    .trim();
  if (!before) return undefined;
  return replacePlayableElementText(html, location, before, text.trim());
}

function isDisabledContinue(element: HTMLElement): boolean {
  return element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction) === "continue" &&
    element.getAttribute("aria-disabled") === "true";
}

export function mountPlayableMotionElement(
  element: HTMLElement,
  context: PlayableNodeContext,
  assetUrl?: string,
  pressedAssetUrl?: string,
  ringAssetUrl?: string,
  barAssetUrl?: string,
  swipeAssetUrl?: string,
  swipeThumbAssetUrl?: string,
  previewFeedback = false,
): () => void {
  const cleanups: (() => void)[] = [];
  clearRemovedButtonEffectAttributes(element);
  const config = parsePlayableMotionConfig(element);
  const previousThemeStyle = {
    border: element.style.border,
    borderRadius: element.style.borderRadius,
    background: element.style.background,
    color: element.style.color,
    fontFamily: element.style.fontFamily,
    backdropFilter: element.style.backdropFilter,
  };
  const themeStyle = playableButtonThemeStyle(config?.buttonTheme);
  if (themeStyle) {
    const hasCustomBackground =
      /url\s*\(/i.test(element.style.backgroundImage) ||
      Boolean(element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset));
    Object.assign(
      element.style,
      hasCustomBackground
        ? {
            border: themeStyle.border,
            borderRadius: themeStyle.borderRadius,
            color: themeStyle.color,
            fontFamily: themeStyle.fontFamily,
          }
        : themeStyle,
    );
    cleanups.push(() => Object.assign(element.style, previousThemeStyle));
  }
  const assetId = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset);
  const pressedAssetId = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.pressedAsset);
  const art = playableSystemButtonArt(element);
  const backgroundUrl = element.tagName === "BUTTON"
    ? /^url\((["']?)(.*?)\1\)$/i.exec(element.style.backgroundImage)?.[2]
    : undefined;
  const hasArtwork = Boolean(art || assetId || pressedAssetId || backgroundUrl);
  const preset = element.hasAttribute("data-putenggame-button-preset");
  if (!hasArtwork && (config?.buttonShape || preset)) {
    const original = buttonFrameStyle(element);
    cleanups.push(() => Object.assign(element.style, original));
  }
  if (!hasArtwork && config?.buttonShape && config.feedback !== "ripple-hint") {
    Object.assign(
      element.style,
      config.buttonShape === "circle"
        ? {
            width: "5em",
            height: "5em",
            minWidth: "0",
            minHeight: "0",
            padding: "0",
            borderRadius: "50%",
            aspectRatio: "1",
          }
        : {
            minWidth: preset ? "0" : "14cqw",
            minHeight: "",
            padding: "0.5625cqw 2cqw",
            borderRadius: PLAYABLE_BUTTON_PRESET_STYLE.borderRadius,
            aspectRatio: "",
          },
    );
  }
  if (
    !hasArtwork && preset &&
    config?.feedback !== "ripple-hint" &&
    element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction) !== "back"
  ) {
    if (!element.style.width || element.style.width === "auto")
      element.style.width = "14cqw";
    if (!element.style.height || element.style.height === "auto")
      element.style.height = "5cqh";
    if (!element.style.minWidth || element.style.minWidth === "14cqw")
      element.style.minWidth = "0";
    element.style.boxSizing = "border-box";
    element.style.overflow = "visible";
    element.style.overflowWrap = "normal";
    element.style.whiteSpace = "pre";
  }
  if (art) {
    cleanups.push(
      mountSystemButtonArt(
        element,
        art,
        config?.kind === "swipe-button" ||
          config?.buttonTheme === "industrial",
      ),
    );
  }
  const modernPrompt = config?.buttonTheme === "modern" && config.buttonVariant === "prompt";
  const industrialPrompt = art?.default === playableButtonArt().industrial.promptIndicator || isIndustrialPrompt(config) || modernPrompt;
  if (industrialPrompt)
    cleanups.push(mountIndustrialPromptLayer(element, modernPrompt));
  const holdChargePrompt = config?.kind === "hold-charge";
  const idleClickPrompt =
    config?.kind === "button-feedback" &&
    config.feedback === "idle-pulse-hover-press" &&
    !industrialPrompt;
  const floatingSwipePrompt =
    config?.kind === "swipe-button" &&
    (config.swipeStyle === "floating" ||
      (!config.swipeStyle && config.buttonShape === "circle"));
  if (assetId || pressedAssetId) {
    try {
      cleanups.push(
        mountPlayableButtonAsset(
          element,
          assetId ? (assetUrl ?? context.assets.url(assetId)) : undefined,
          pressedAssetUrl ??
            (pressedAssetId ? context.assets.url(pressedAssetId) : undefined),
          holdChargePrompt ||
            floatingSwipePrompt ||
            config?.feedback === "hover-press" ||
            idleClickPrompt ||
            config?.feedback === "bounce-hover-press",
        ),
      );
    } catch {
      // An undeclared button asset should not prevent the scene from mounting.
    }
  }
  if (hasArtwork) {
    const frameImage = art?.default ??
      element.querySelector<HTMLImageElement>("[data-putenggame-button-asset-image] img") ??
      backgroundUrl ??
      element.querySelector<HTMLImageElement>("[data-putenggame-button-pressed-image] img");
    if (frameImage)
      cleanups.push(mountButtonImageFrame(element, frameImage));
  }
  if (config && !isDisabledContinue(element)) {
    if (
      config.kind === "button-feedback" &&
      PLAYABLE_EXTENDED_BUTTON_FEEDBACKS.has(
        config.feedback as PlayableButtonFeedback,
      )
    ) {
      cleanups.push(
        mountPlayableExtendedFeedback(
          element,
          config.feedback as Exclude<
            PlayableButtonFeedback,
            | "hover-press"
            | "idle-pulse-hover-press"
            | "bounce-hover-press"
            | "ripple-hint"
            | "none"
          >,
          previewFeedback,
        ),
      );
    } else if (floatingSwipePrompt || holdChargePrompt || idleClickPrompt) {
      cleanups.push(
        mountPlayableFeedback(
          element,
          false,
          true,
          floatingSwipePrompt,
          holdChargePrompt || floatingSwipePrompt,
        ),
      );
    } else if (
      config.feedback === "hover-press" ||
      config.feedback === "bounce-hover-press"
    )
      cleanups.push(
        mountPlayableFeedback(
          element,
          config.feedback === "bounce-hover-press",
          false,
          false,
          false,
          !hasArtwork,
          previewFeedback,
        ),
      );
    if (
      config.kind === "button-feedback" &&
      config.feedback === "bounce-hover-press" &&
      config.interaction === "multi-click"
    )
      cleanups.push(mountPlayableMultiClick(element, config, context));
    if (config.feedback === "ripple-hint")
      cleanups.push(mountPlayableRippleHint(element));
    if (config.kind !== "button-feedback")
      cleanups.push(
        mountMotion(
          element,
          config,
          context,
          ringAssetUrl,
          barAssetUrl,
          swipeAssetUrl,
          swipeThumbAssetUrl,
        ),
      );
  }
  return () => cleanups.reverse().forEach((cleanup) => cleanup());
}

export function playableSystemButtonArt(element: HTMLElement): { default: string; focus: string; pressed: string } | undefined {
  const theme = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme);
  if (theme === "modern" && /url\s*\(/i.test(element.style.backgroundImage)) return undefined;
  if (
    (theme === "industrial" || theme === "modern") &&
    !element.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset) &&
    !element.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.pressedAsset)
  ) {
    const kind = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind);
    const variant = element.getAttribute(
      PLAYABLE_MOTION_ATTRIBUTES.buttonVariant,
    );
    const art = playableButtonArt()[theme];
    if (kind === "swipe-button")
      return { default: art.swipeBase, focus: art.swipeBase, pressed: art.swipeBase };
    if (theme === "modern") {
      const modern = playableButtonArt().modern;
      const states = (normal: string, pressed = normal) => ({ default: normal, focus: normal, pressed });
      const circle = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonShape) === "circle";
      if (kind === "progress-ring" || (circle && (kind === "countdown" || kind === "hold-charge")))
        return states(modern.ringBase);
      if (kind === "progress-bar") return states(modern.barBase);
      if (kind === "countdown") return states(modern.clockDefault, modern.clockPressed);
      if (kind === "hold-charge") return states(modern.holdDefault, modern.holdPressed);
      if (element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.feedback) === "ripple-hint")
        return states(modern.rippleDefault, modern.ripplePressed);
    }
    if (variant === "option")
      return { default: art.optionDefault, focus: art.optionDefault, pressed: art.optionPressed };
    if (variant === "prompt")
      return { default: art.promptIndicator, focus: art.promptIndicator, pressed: art.promptPressed };
    if (theme === "modern")
      return { default: art.clickDefault, focus: art.clickDefault, pressed: art.clickPressed };
    const interaction = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.interaction);
    const feedback = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.feedback);
    const plainClick =
      kind === "button-feedback" &&
      !variant &&
      !element.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction) &&
      (!interaction || interaction === "click") &&
      feedback !== "ripple-hint" &&
      feedback !== "idle-pulse-hover-press";
    const defaultImage = plainClick ? art.clickDefault : playableButtonArt().industrial.sharedDefault;
    return {
      default: defaultImage,
      focus: defaultImage,
      pressed: plainClick ? art.clickPressed : playableButtonArt().industrial.sharedPressed,
    };
  }
  const legacyTheme = theme !== null && LEGACY_BUTTON_THEMES.has(theme);
  if (
    element.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset) ||
    element.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.pressedAsset)
  ) return undefined;
  if (legacyTheme && /url\s*\(/i.test(element.style.backgroundImage))
    return undefined;
  if (theme === "ancient")
    return /url\s*\(/i.test(element.style.backgroundImage)
      ? undefined
      : playableButtonArt().ancient;
  if (theme && theme !== "system" && !legacyTheme) return undefined;
  const defaultStyle = element.ownerDocument.createElement("button").style;
  defaultStyle.background = PLAYABLE_BUTTON_PRESET_STYLE.background;
  const isLegacyDefault =
    element.tagName.toLowerCase() === "button" &&
    element.hasAttribute("data-signal") &&
    Boolean(element.style.background) &&
    element.style.background === defaultStyle.background;
  const action = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction);
  // Older Main menu templates marked the action and preset but omitted the artwork.
  const defaultMenu = isPlayableMenuButtonAction(action) &&
    element.hasAttribute("data-putenggame-button-preset") &&
    !element.style.background && !element.style.backgroundImage && !element.style.backgroundColor;
  if (!legacyTheme && !element.hasAttribute("data-putenggame-system-art") && !isLegacyDefault && !defaultMenu)
    return undefined;
  const kind = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind);
  const feedback = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.feedback);
  if (element.getAttribute("data-putenggame-button-preset") === "script") {
    if (element.hasAttribute("data-back")) return playableButtonArt().system.back;
    if (element.hasAttribute("data-restart")) return playableButtonArt().system["new-game"];
    if (element.classList.contains("hotspot")) return playableButtonArt().system.ripple;
  }
  const name = isPlayableMenuButtonAction(action) || action === "back"
    ? action
    : feedback === "ripple-hint"
      ? "ripple"
      : kind === "countdown" || kind === "hold-charge"
        ? kind
        : kind === "swipe-button" ? "swipe" : "click";
  return playableButtonArt().system[name];
}

function allowsModernMotion(element: HTMLElement): boolean {
  return !element.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

// Clip the light to the PNG, leaving the label, transparent corners and hit area alone.
function modernHighlight(parent: HTMLElement, source: string, size = "contain") {
  const light = parent.ownerDocument.createElement("span");
  light.setAttribute("aria-hidden", "true");
  light.dataset.putenggameHighlight = "";
  Object.assign(light.style, {
    position: "absolute", inset: "0", pointerEvents: "none", opacity: "0",
    mask: `url("${source}") center / ${size} no-repeat`,
    background: "linear-gradient(108deg, transparent 43%, #ffe1a966 48%, #fff9e8 50%, #ffe1a966 52%, transparent 57%) center / 260% 100% no-repeat",
  });
  parent.append(light);
  return light;
}

function mountIndustrialPromptLayer(element: HTMLElement, modern: boolean): () => void {
  const previousPosition = element.style.position;
  if (element.ownerDocument.defaultView?.getComputedStyle(element).position === "static")
    element.style.position = "relative";
  const frame = element.ownerDocument.createElement("img");
  frame.dataset.putenggameIndustrialPrompt = "";
  frame.setAttribute("aria-hidden", "true");
  frame.alt = "";
  frame.draggable = false;
  frame.src = playableButtonArt()[modern ? "modern" : "industrial"].promptFrame;
  Object.assign(frame.style, INDUSTRIAL_PROMPT_FRAME_STYLE);
  element.append(frame);
  const animation = modern && !allowsModernMotion(element) ? undefined : frame.animate?.(
    modern
      ? [{ opacity: 0.18, filter: "brightness(0.9)" }, { opacity: 1, filter: "brightness(1.18)" }]
      : [{ opacity: 0.25 }, { opacity: 1 }],
    { duration: modern ? 1150 : 900, iterations: Infinity, direction: "alternate", easing: "ease-in-out" },
  );
  if (animation) void animation.finished.catch(() => {});
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === " " || event.key === "Enter") stopPrompt();
  };
  const stopPrompt = () => {
    animation?.cancel();
    frame.remove();
    element.removeEventListener("pointerdown", stopPrompt);
    element.removeEventListener("click", stopPrompt);
    element.removeEventListener("keydown", onKeyDown);
  };
  element.addEventListener("pointerdown", stopPrompt);
  element.addEventListener("click", stopPrompt);
  element.addEventListener("keydown", onKeyDown);
  return () => {
    stopPrompt();
    element.style.position = previousPosition;
  };
}

function buttonFrameStyle({ style }: HTMLElement) {
  return {
    width: style.width,
    height: style.height,
    minWidth: style.minWidth,
    minHeight: style.minHeight,
    maxWidth: style.maxWidth,
    maxHeight: style.maxHeight,
    padding: style.padding,
    boxSizing: style.boxSizing,
    borderRadius: style.borderRadius,
    aspectRatio: style.aspectRatio,
    contain: style.contain,
    flex: style.flex,
    whiteSpace: style.whiteSpace,
    overflow: style.overflow,
    overflowWrap: style.overflowWrap,
    backgroundSize: style.backgroundSize,
    backgroundPosition: style.backgroundPosition,
    backgroundRepeat: style.backgroundRepeat,
  };
}

const mountedButtonFrames = new WeakMap<HTMLElement, {
  original: ReturnType<typeof buttonFrameStyle>;
  fitLabel: () => void;
}>();

// A pasted button must not mistake the measured PNG size for an authored size.
export function restoreCopiedButtonFrame(source: HTMLElement, copy: HTMLElement): void {
  const frame = mountedButtonFrames.get(source);
  if (frame) Object.assign(copy.style, frame.original);
}

function fitCenteredButtonLabel(label: HTMLElement, width: number, height: number): number {
  label.style.maxWidth = `${width}px`;
  const wrappedHeight = label.offsetHeight;
  if (wrappedHeight <= height) return 1;

  // CSS wraps before applying transforms. Give the fitted text its full visual
  // width, but don't shrink a long paragraph into a single line.
  label.style.maxWidth = "none";
  const twoLineFit = height / Math.min(wrappedHeight, 2 * label.offsetHeight);
  label.style.maxWidth = `${width / twoLineFit}px`;
  const factor = Math.min(twoLineFit, height / label.offsetHeight);
  if (factor < twoLineFit) label.style.maxWidth = `${width / factor}px`;
  return factor;
}

// The player scales the whole project viewport. One image pixel is one layout
// pixel here; user transforms and image scale controls remain separate.
function mountButtonImageFrame(element: HTMLElement, source: string | HTMLImageElement): () => void {
  const original = buttonFrameStyle(element);
  const image = typeof source === "string" ? element.ownerDocument.createElement("img") : source;
  const legacyFrame =
    (element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction) === "back" &&
      original.width === "14cqw" && original.height === "auto") ||
    (element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.feedback) === "ripple-hint" &&
      original.width === "2.2cqw" && original.height === "1.2375cqw");
  const fixed = (value: string) => !!value && !/^(auto|max-content|min-content|fit-content)$/.test(value);
  const action = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction);
  const menuFrame = isPlayableMenuButtonAction(action) &&
    source === playableButtonArt().system[action]?.default && element.closest(".menu");
  const keepWidth = !legacyFrame && fixed(original.width);
  const keepHeight = !legacyFrame && fixed(original.height);
  Object.assign(element.style, {
    boxSizing: "border-box",
    contain: "size",
    flex: "none",
    minWidth: "0",
    minHeight: "0",
    maxWidth: "none",
    maxHeight: "none",
    padding: "0",
    borderRadius: "0",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    overflow: "visible",
    backgroundSize: element.getAttribute("data-putenggame-button-preset") === "script" ? "100% 100%" : "contain",
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
  });
  const existingLabel = element.querySelector<HTMLElement>("[data-putenggame-button-label]");
  const label = existingLabel ?? wrapButtonLabel(element);
  const previousTransform = label?.style.transform ?? "";
  const industrialOption = source === playableButtonArt().industrial.optionDefault;
  const modern = playableButtonArt().modern;
  const industrialPrompt = source === playableButtonArt().industrial.promptIndicator ||
    source === modern.promptIndicator || source === modern.ringBase;
  const labelWidth = source === modern.clickDefault || source === modern.clockDefault || source === modern.holdDefault
    ? 0.64 : source === modern.optionDefault || source === modern.barBase ? 0.76 : 0.95;
  const centered = element.hasAttribute("data-putenggame-button-preset") &&
    !industrialOption && !industrialPrompt &&
    element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonShape) !== "circle";
  const previousLayout = existingLabel ? {
    position: existingLabel.style.position,
    top: existingLabel.style.top,
    marginLeft: existingLabel.style.marginLeft,
    marginRight: existingLabel.style.marginRight,
    maxWidth: existingLabel.style.maxWidth,
    flexShrink: existingLabel.style.flexShrink,
    textAlign: existingLabel.style.textAlign,
    transformOrigin: existingLabel.style.transformOrigin,
  } : undefined;
  if (industrialOption && label)
    Object.assign(label.style, INDUSTRIAL_OPTION_LABEL_STYLE);
  if (centered && label)
    Object.assign(label.style, { flexShrink: "0", textAlign: "center" });
  const view = element.ownerDocument.defaultView;
  const fitLabel = () => {
    if (!label?.offsetHeight || !element.clientHeight || !element.clientWidth) return;
    const scale = playableButtonAssetScales(element);
    let maxHeight = element.clientHeight * 0.76;
    if (centered) {
      const custom = element.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset);
      const factor = fitCenteredButtonLabel(
        label,
        element.clientWidth * labelWidth * (custom ? scale.x / 100 : 1),
        maxHeight * (custom ? scale.y / 100 : 1),
      );
      label.style.transform = factor < 1 ? `scale(${factor})` : previousTransform;
      return;
    }
    let maxWidth = element.clientWidth * 0.86;
    if (industrialOption && image.naturalWidth && image.naturalHeight) {
      // Follow the contained image, not empty space in a resized frame.
      const fit = Math.min(element.clientWidth / image.naturalWidth, element.clientHeight / image.naturalHeight);
      const width = image.naturalWidth * fit;
      const gutter = (element.clientWidth - width) / 2;
      maxWidth = width * INDUSTRIAL_OPTION_WIDTH;
      maxHeight = image.naturalHeight * fit * 0.56;
      label.style.marginLeft = gutter > 0
        ? `${gutter + width * INDUSTRIAL_OPTION_INSET}px`
        : INDUSTRIAL_OPTION_LABEL_STYLE.marginLeft;
      label.style.maxWidth = gutter > 0 ? `${maxWidth}px` : INDUSTRIAL_OPTION_LABEL_STYLE.maxWidth;
    }
    // Fit the label's diagonal inside the dark center, clear of the bright ring.
    const circleLimit = industrialPrompt
      ? (Math.min(element.clientWidth, element.clientHeight) * 0.49) /
        Math.hypot(label.offsetWidth, label.offsetHeight)
      : 1;
    const factor = Math.min(
      1, circleLimit,
      (maxHeight * scale.y) / (label.offsetHeight * 100),
      (maxWidth * scale.x) / (label.offsetWidth * 100),
    );
    label.style.transform = factor < 1 ? `scale(${factor})` : previousTransform;
  };
  mountedButtonFrames.set(element, { original, fitLabel });
  // Fit before paint. A new wrap width can resize the label itself, so resume
  // observing it next frame instead of feeding that change back into this pass.
  let resumeObservation: number | undefined;
  const observer = label && view?.ResizeObserver ? new view.ResizeObserver((_, resize) => {
    const previousWidth = label.style.maxWidth;
    fitLabel();
    if (centered && label.style.maxWidth !== previousWidth) {
      resize.unobserve(label);
      resumeObservation ??= view.requestAnimationFrame(() => {
        resumeObservation = undefined;
        resize.observe(label);
      });
    }
  }) : undefined;
  if (label && observer) {
    observer.observe(element);
    observer.observe(label);
  }
  const size = () => {
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height) return;
    element.style.aspectRatio = `${width} / ${height}`;
    // Three stacked menu entries must fit below the title at smaller viewports.
    if (!keepWidth) element.style.width = keepHeight ? "auto" : menuFrame ? "22cqw" : `${width}px`;
    if (!keepHeight) element.style.height = keepWidth || menuFrame ? "auto" : `${height}px`;
    if (centered || industrialOption || industrialPrompt) fitLabel();
    if (view && element.isConnected)
      element.dispatchEvent(new view.Event("putenggame:button-sized", { bubbles: true, composed: true }));
  };
  image.addEventListener("load", size);
  if (typeof source === "string") image.src = source;
  if (image.complete) size();
  return () => {
    image.removeEventListener("load", size);
    observer?.disconnect();
    if (resumeObservation !== undefined) view?.cancelAnimationFrame(resumeObservation);
    if (existingLabel) Object.assign(existingLabel.style, previousLayout, { transform: previousTransform });
    else unwrapButtonLabel(label);
    mountedButtonFrames.delete(element);
    Object.assign(element.style, original);
  };
}

function mountSystemButtonArt(
  element: HTMLElement,
  art: NonNullable<ReturnType<typeof playableSystemButtonArt>>,
  disableHover = false,
): () => void {
  const ancient = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme) === "ancient";
  const industrialFrame = art.default === playableButtonArt().industrial.sharedDefault;
  const modern = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme) === "modern";
  const clickLight = modern && allowsModernMotion(element) &&
    element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind) === "button-feedback" &&
    element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.feedback) !== "ripple-hint"
    ? modernHighlight(element, art.pressed) : undefined;
  let flash: Animation | undefined;
  const previous = {
    background: element.style.background,
    backgroundColor: element.style.backgroundColor,
    border: element.style.border,
    borderImage: element.style.borderImage,
    color: element.style.color,
  };
  let hovered = false;
  let pressed = false;
  let focused = false;
  const update = () => {
    const state = isDisabledContinue(element)
      ? "default"
      : pressed
      ? "pressed"
      : (!disableHover && hovered) || focused
        ? "focus"
        : "default";
    element.style.backgroundImage = `url("${art[state]}")`;
    if (industrialFrame)
      element.dataset.playableIndustrialFrame = state === "pressed" ? "pressed" : "default";
  };
  Object.assign(element.style, {
    border: "0",
    backgroundColor: element.hasAttribute("data-putenggame-system-art-opaque")
      ? element.style.backgroundColor || "rgb(24, 42, 61)"
      : "transparent",
    borderImage: "none",
    color: ancient ? "#4b3828" : "#fff",
  });
  const onEnter = () => { hovered = true; update(); };
  const onLeave = () => { hovered = false; pressed = false; update(); };
  const onDown = () => {
    if (pressed || isDisabledContinue(element)) return;
    pressed = true;
    update();
    if (!clickLight) return;
    flash?.cancel();
    flash = clickLight.animate?.([
      { backgroundPosition: "100% 50%", opacity: 0 },
      { backgroundPosition: "74% 50%", opacity: 0.85, offset: 0.23 },
      { backgroundPosition: "0% 50%", opacity: 0 },
    ], { duration: 360, easing: "ease-out" });
  };
  const syncHold = () => {
    pressed = element.hasAttribute(PLAYABLE_MOTION_HOLDING_ATTRIBUTE);
    update();
  };
  const onUp = () => { pressed = false; update(); };
  const onFocus = () => { focused = true; update(); };
  const onBlur = () => { focused = false; pressed = false; update(); };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === " " || event.key === "Enter") onDown();
  };
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key === " " || event.key === "Enter") onUp();
  };
  if (!disableHover) {
    element.addEventListener("pointerenter", onEnter);
    element.addEventListener("pointerleave", onLeave);
  }
  element.addEventListener("pointerdown", onDown);
  if (modern && element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind) === "hold-charge")
    element.addEventListener(PLAYABLE_MOTION_TIMING_UPDATE_EVENT, syncHold);
  element.addEventListener("pointerup", onUp);
  element.addEventListener("pointercancel", onUp);
  element.addEventListener("focus", onFocus);
  element.addEventListener("blur", onBlur);
  element.addEventListener("keydown", onKeyDown);
  element.addEventListener("keyup", onKeyUp);
  update();
  return () => {
    if (!disableHover) {
      element.removeEventListener("pointerenter", onEnter);
      element.removeEventListener("pointerleave", onLeave);
    }
    element.removeEventListener("pointerdown", onDown);
    element.removeEventListener(PLAYABLE_MOTION_TIMING_UPDATE_EVENT, syncHold);
    flash?.cancel();
    clickLight?.remove();
    element.removeEventListener("pointerup", onUp);
    element.removeEventListener("pointercancel", onUp);
    element.removeEventListener("focus", onFocus);
    element.removeEventListener("blur", onBlur);
    element.removeEventListener("keydown", onKeyDown);
    element.removeEventListener("keyup", onKeyUp);
    if (industrialFrame) delete element.dataset.playableIndustrialFrame;
    Object.assign(element.style, previous);
  };
}

function mountPlayableRippleHint(element: HTMLElement): () => void {
  const modern = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme) === "modern";
  const previousPosition = element.style.position;
  if (element.ownerDocument.defaultView?.getComputedStyle(element).position === "static")
    element.style.position = "relative";

  const animations: Animation[] = [];
  for (let index = 0; index < 2; index += 1) {
    const ring = element.ownerDocument.createElement("span");
    ring.dataset.putenggameRippleHint = "";
    Object.assign(ring.style, {
      position: "absolute",
      inset: "-0.14cqw",
      boxSizing: "border-box",
      ...(modern
        ? { background: `center / contain no-repeat url("${playableButtonArt().modern.rippleWave}")` }
        : { border: "0.14cqw solid currentColor" }),
      borderRadius: "50%",
      pointerEvents: "none",
      zIndex: "1",
    });
    element.append(ring);
    animations.push(
      ring.animate(
        [
          { opacity: 0.8, transform: "scale(1)" },
          { opacity: 0, transform: "scale(2.4)" },
        ],
        {
          duration: 1800,
          iterations: Infinity,
          easing: "ease-out",
          delay: index * 900,
        },
      ),
    );
  }
  return () => {
    animations.forEach((animation) => animation.cancel());
    element.querySelectorAll("[data-putenggame-ripple-hint]").forEach((ring) => ring.remove());
    element.style.position = previousPosition;
  };
}

function mountPlayableButtonAsset(
  element: HTMLElement,
  assetUrl?: string,
  pressedAssetUrl?: string,
  hasMotionFeedback = false,
): () => void {
  const view = element.ownerDocument.defaultView;
  const previous = {
    background: element.style.background,
    backgroundColor: element.style.backgroundColor,
    border: element.style.border,
    backgroundImage: element.style.backgroundImage,
    isolation: element.style.isolation,
    position: element.style.position,
    scale: element.style.scale,
    transition: element.style.transition,
  };
  if (pressedAssetUrl) {
    if (view?.getComputedStyle(element).position === "static")
      element.style.position = "relative";
    element.style.isolation = "isolate";
  }
  const layer = assetUrl
    ? element.ownerDocument.createElement("span")
    : undefined;
  if (layer) {
    layer.dataset.putenggameButtonAssetImage = "";
    Object.assign(layer.style, {
      position: "absolute",
      inset: "0",
      zIndex: "-1",
      overflow: "visible",
      pointerEvents: "none",
      ...(pressedAssetUrl ? { visibility: "visible" } : {}),
    });
  }
  const image = assetUrl
    ? element.ownerDocument.createElement("img")
    : undefined;
  if (image) {
    image.src = assetUrl!;
    image.alt = "";
    image.draggable = false;
  }
  const { x, y } = playableButtonAssetScales(element);
  const [authoredScaleX, authoredScaleY] = parseScaleAxes(previous.scale);
  const baseScale = assetUrl
    ? formatScaleAxes(
        authoredScaleX * (x / 100),
        authoredScaleY * (y / 100),
      )
    : previous.scale;
  if (image) {
    Object.assign(image.style, {
      display: "block",
      width: "100%",
      height: "100%",
      objectFit: "contain",
    });
    layer?.append(image);
  }
  let pressedLayer: HTMLSpanElement | undefined;
  if (pressedAssetUrl) {
    pressedLayer = element.ownerDocument.createElement("span");
    pressedLayer.dataset.putenggameButtonPressedImage = "";
    Object.assign(pressedLayer.style, {
      position: "absolute",
      inset: "0",
      zIndex: "-1",
      overflow: "visible",
      pointerEvents: "none",
      visibility: "hidden",
    });
    const pressedImage = element.ownerDocument.createElement("img");
    pressedImage.src = pressedAssetUrl;
    pressedImage.alt = "";
    pressedImage.draggable = false;
    Object.assign(pressedImage.style, {
      display: "block",
      width: "100%",
      height: "100%",
      objectFit: "contain",
    });
    pressedLayer.append(pressedImage);
    element.append(pressedLayer);
  }
  let pointerHeld = false;
  let keyboardHeld = false;
  let scaleHeld = false;
  let scaleBeforePress = "";
  const updatePressedState = () => {
    if (!pressedLayer) return;
    const showPressed = pointerHeld || keyboardHeld;
    pressedLayer.style.visibility = showPressed ? "visible" : "hidden";
    if (layer) layer.style.visibility = showPressed ? "hidden" : "visible";
    else
      element.style.backgroundImage = showPressed
        ? "none"
        : previous.backgroundImage;
    const shouldScale =
      !hasMotionFeedback && (pointerHeld || keyboardHeld);
    if (shouldScale && !scaleHeld) {
      scaleBeforePress = element.style.scale;
      const [scaleX, scaleY] = parseScaleAxes(scaleBeforePress);
      element.style.scale = formatScaleAxes(scaleX * 1.08, scaleY * 1.08);
    } else if (!shouldScale && scaleHeld) {
      element.style.scale = scaleBeforePress;
    }
    scaleHeld = shouldScale;
  };
  const onPointerDown = (event: PointerEvent) => {
    if (typeof event.button === "number" && event.button !== 0) return;
    pointerHeld = true;
    updatePressedState();
  };
  const onPointerUp = () => {
    pointerHeld = false;
    updatePressedState();
  };
  const onBlur = () => {
    pointerHeld = false;
    keyboardHeld = false;
    updatePressedState();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    keyboardHeld = true;
    updatePressedState();
  };
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    keyboardHeld = false;
    updatePressedState();
  };
  if (pressedLayer && !isDisabledContinue(element)) {
    const existingTransition =
      previous.transition || view?.getComputedStyle(element).transition || "";
    if (existingTransition && !existingTransition.includes("scale"))
      element.style.transition = `${existingTransition}, scale 120ms ease`;
    else if (!existingTransition)
      element.style.transition = "scale 120ms ease";
    element.addEventListener("pointerdown", onPointerDown, true);
    view?.addEventListener("pointerup", onPointerUp, true);
    view?.addEventListener("pointercancel", onPointerUp, true);
    view?.addEventListener("blur", onBlur);
    element.addEventListener("blur", onBlur);
    element.addEventListener("keydown", onKeyDown);
    element.addEventListener("keyup", onKeyUp);
  }
  const label = assetUrl ? wrapButtonLabel(element) : undefined;
  const labelTranslate =
    element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.labelTranslate) ?? "";
  if (label) {
    label.style.scale = `${100 / x} ${100 / y}`;
    label.style.translate = labelTranslate;
  }
  if (layer) element.prepend(layer);
  if (assetUrl) {
    element.style.background = "transparent";
    if (element.hasAttribute("data-putenggame-button-preset"))
      element.style.border = "0";
    else element.style.borderColor = "transparent";
    element.style.backgroundImage = "none";
    element.style.isolation = "isolate";
    element.style.scale = baseScale || formatScaleAxes(x / 100, y / 100);
  }
  if (view?.getComputedStyle(element).position === "static")
    element.style.position = "relative";
  return () => {
    layer?.remove();
    pressedLayer?.remove();
    element.removeEventListener("pointerdown", onPointerDown, true);
    view?.removeEventListener("pointerup", onPointerUp, true);
    view?.removeEventListener("pointercancel", onPointerUp, true);
    view?.removeEventListener("blur", onBlur);
    element.removeEventListener("blur", onBlur);
    element.removeEventListener("keydown", onKeyDown);
    element.removeEventListener("keyup", onKeyUp);
    unwrapButtonLabel(label);
    if (assetUrl || pressedAssetUrl) {
      element.style.background = previous.background;
      element.style.backgroundColor = previous.backgroundColor;
      element.style.border = previous.border;
      element.style.backgroundImage = previous.backgroundImage;
    }
    if (assetUrl) {
      element.style.isolation = previous.isolation;
      element.style.position = previous.position;
      element.style.scale = previous.scale;
    }
    if (pressedAssetUrl) element.style.transition = previous.transition;
    if (pressedAssetUrl && !assetUrl) {
      element.style.position = previous.position;
      element.style.isolation = previous.isolation;
      element.style.scale = previous.scale;
    }
  };
}

function mountPlayableFeedback(
  element: HTMLElement,
  bounce = false,
  idlePrompt = false,
  idleGlow = false,
  suppressPressScale = false,
  allowShapeChange = true,
  previewPress = false,
): () => void {
  const view = element.ownerDocument.defaultView;
  if (!view) return () => {};
  const previousTransform = element.style.transform;
  const previousTransition = element.style.transition;
  const previousBoxShadow = element.style.boxShadow;
  const previousShape = bounce && allowShapeChange
    ? {
        width: element.style.width,
        height: element.style.height,
        minWidth: element.style.minWidth,
        padding: element.style.padding,
        borderRadius: element.style.borderRadius,
        aspectRatio: element.style.aspectRatio,
      }
    : undefined;
  if (bounce && allowShapeChange) {
    Object.assign(element.style, {
      width: "5em",
      height: "5em",
      minWidth: "0",
      padding: "0",
      borderRadius: "50%",
      aspectRatio: "1",
    });
  }
  let animation: Animation | undefined;
  let idlePromptStopped = false;
  let idlePromptDisposed = false;
  let hovered = false;
  let pressed = false;
  let feedbackCenter: { x: number; y: number } | undefined;
  const baseTransform =
    previousTransform || view.getComputedStyle(element).transform;
  const centeredTransform = (
    transform: string,
    center: { x: number; y: number },
  ) => {
    const currentTransform = element.style.getPropertyValue("transform");
    const currentTransformPriority =
      element.style.getPropertyPriority("transform");
    const currentTransition = element.style.getPropertyValue("transition");
    const currentTransitionPriority =
      element.style.getPropertyPriority("transition");
    element.style.setProperty("transition", "none", "important");
    element.style.setProperty(
      "transform",
      transform,
      currentTransformPriority,
    );
    let rect: DOMRect;
    try {
      rect = element.getBoundingClientRect();
    } finally {
      element.style.setProperty(
        "transform",
        currentTransform,
        currentTransformPriority,
      );
      element.style.setProperty(
        "transition",
        currentTransition,
        currentTransitionPriority,
      );
    }
    const offsetX = center.x - (rect.left + rect.width / 2);
    const offsetY = center.y - (rect.top + rect.height / 2);
    return Math.abs(offsetX) < 0.01 && Math.abs(offsetY) < 0.01
      ? transform
      : `translate(${offsetX}px, ${offsetY}px) ${transform}`.trim();
  };
  const playIdlePrompt = () => {
    if (
      !idlePrompt ||
      idlePromptStopped ||
      idlePromptDisposed ||
      view.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const idleRect = element.getBoundingClientRect();
    const idleCenter = {
      x: idleRect.left + idleRect.width / 2,
      y: idleRect.top + idleRect.height / 2,
    };
    const idleScale = centeredTransform(
      `${baseTransform === "none" ? "" : baseTransform} scale(1.06)`.trim(),
      idleCenter,
    );
    animation = element.animate(
      [
        {
          transform: `${baseTransform} scale(1)`.trim(),
          ...(idleGlow ? { boxShadow: previousBoxShadow } : {}),
        },
        {
          transform: idleScale,
          ...(idleGlow
            ? { boxShadow: "0 0 0.45em 0.16em currentColor" }
            : {}),
        },
        {
          transform: `${baseTransform} scale(1)`.trim(),
          ...(idleGlow ? { boxShadow: previousBoxShadow } : {}),
        },
      ],
      {
        duration: 1200,
        iterations: Infinity,
        easing: "ease-in-out",
        composite: "replace",
      },
    );
    void animation.finished.catch(() => {});
    animation.id = PLAYABLE_EDITOR_FEEDBACK_ANIMATION_ID;
  };
  if (idlePrompt) {
    playIdlePrompt();
  } else if (bounce) {
    animation = element.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.08)" },
        { transform: "scale(1)" },
      ],
      {
        duration: 850,
        iterations: Infinity,
        easing: "ease-in-out",
        composite: "add",
      },
    );
  }
  if (animation) animation.id = PLAYABLE_EDITOR_FEEDBACK_ANIMATION_ID;
  const stopIdlePrompt = (permanent = false) => {
    if (!idlePrompt) return;
    if (permanent) idlePromptStopped = true;
    if (animation && animation.playState !== "idle") animation.cancel();
    animation = undefined;
    element.style.transform = previousTransform;
    element.style.boxShadow = previousBoxShadow;
    feedbackCenter = undefined;
  };
  const update = () => {
    if (idlePrompt) {
      if (idlePromptDisposed) return;
      if (!idlePromptStopped && !pressed && !hovered) {
        if (!animation || animation.playState === "idle") playIdlePrompt();
        return;
      }
      if (!idlePromptStopped) stopIdlePrompt();
    }
    const factor = pressed && !suppressPressScale ? 0.92 : hovered ? 1.08 : 1;
    if (factor === 1) {
      element.style.transform = previousTransform;
      feedbackCenter = undefined;
    } else {
      if (!feedbackCenter) {
        const rect = element.getBoundingClientRect();
        feedbackCenter = {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        };
      }
      const scaledTransform =
        `${baseTransform === "none" ? "" : baseTransform} scale(${factor})`.trim();
      element.style.transform = centeredTransform(scaledTransform, feedbackCenter);
    }
    if (animation) {
      if (hovered || pressed) animation.pause();
      else animation.play();
    }
  };
  const enter = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    hovered = true;
    update();
  };
  const leave = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    hovered = false;
    update();
  };
  const move = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    const target = event.target;
    const isOver =
      event.composedPath().includes(element) ||
      target === element ||
      (target instanceof view.Node && element.contains(target));
    if (hovered === isOver) return;
    hovered = isOver;
    update();
  };
  const down = () => {
    pressed = true;
    update();
  };
  const up = () => {
    pressed = false;
    if (idlePrompt) queueMicrotask(update);
    else update();
  };
  const keyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") down();
  };
  const keyUp = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") up();
  };
  const onClick = () => stopIdlePrompt(true);
  const onMotionSuccess = () => stopIdlePrompt(true);
  const transition =
    previousTransition || view.getComputedStyle(element).transition || "";
  element.style.transition = transition.includes("transform")
    ? transition
    : transition
      ? `${transition}, transform 120ms ease`
      : "transform 120ms ease";
  element.addEventListener("pointerenter", enter);
  element.addEventListener("pointerleave", leave);
  element.addEventListener("pointermove", move);
  element.addEventListener("pointerdown", down, true);
  element.addEventListener("click", onClick, true);
  view.addEventListener("pointerup", up, idlePrompt);
  view.addEventListener("pointercancel", up, idlePrompt);
  element.addEventListener("keydown", keyDown);
  element.addEventListener("keyup", keyUp);
  if (idlePrompt)
    element.addEventListener(PLAYABLE_MOTION_SUCCESS_EVENT, onMotionSuccess);
  const previewTimer = previewPress && !view.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ? view.setTimeout(() => { down(); }, 60) : undefined;
  const releaseTimer = previewTimer === undefined ? undefined : view.setTimeout(up, 260);
  return () => {
    if (previewTimer !== undefined) view.clearTimeout(previewTimer);
    if (releaseTimer !== undefined) view.clearTimeout(releaseTimer);
    idlePromptDisposed = true;
    element.removeEventListener("pointerenter", enter);
    element.removeEventListener("pointerleave", leave);
    element.removeEventListener("pointermove", move);
    element.removeEventListener("pointerdown", down, true);
    element.removeEventListener("click", onClick, true);
    view.removeEventListener("pointerup", up, idlePrompt);
    view.removeEventListener("pointercancel", up, idlePrompt);
    element.removeEventListener("keydown", keyDown);
    element.removeEventListener("keyup", keyUp);
    if (idlePrompt)
      element.removeEventListener(
        PLAYABLE_MOTION_SUCCESS_EVENT,
        onMotionSuccess,
      );
    element.style.transform = previousTransform;
    element.style.boxShadow = previousBoxShadow;
    element.style.transition = previousTransition;
    animation?.cancel();
    if (previousShape) Object.assign(element.style, previousShape);
  };
}

function mountPlayableExtendedFeedback(
  element: HTMLElement,
  feedback: Exclude<
    PlayableButtonFeedback,
    | "hover-press"
    | "idle-pulse-hover-press"
    | "bounce-hover-press"
    | "ripple-hint"
    | "none"
  >,
  preview: boolean,
): () => void {
  const view = element.ownerDocument.defaultView;
  const host = element.ownerDocument.body;
  if (!view || !host) return () => {};

  const previous = {
    translate: element.style.getPropertyValue("translate"),
    scale: element.style.getPropertyValue("scale"),
    filter: element.style.filter,
    outline: element.style.outline,
    outlineOffset: element.style.outlineOffset,
    ariaPressed: element.getAttribute("aria-pressed"),
    selected: element.getAttribute("data-putenggame-motion-selected"),
  };
  const animations = new Set<Animation>();
  const overlays = new Set<HTMLElement>();
  const timers = new Set<number>();
  let animation: Animation | undefined;

  const prefersReducedMotion = view.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const playAnimation = (
    target: HTMLElement,
    frames: Keyframe[],
    options: KeyframeAnimationOptions,
  ) => {
    if (prefersReducedMotion) return undefined;
    const next = target.animate(frames, options);
    animations.add(next);
    return next;
  };
  const removeAfter = (target: HTMLElement, duration: number) => {
    overlays.add(target);
    const timer = view.setTimeout(() => {
      target.remove();
      overlays.delete(target);
      timers.delete(timer);
    }, duration);
    timers.add(timer);
  };
  const addOverlay = (
    rect: DOMRect,
    styles: Partial<CSSStyleDeclaration>,
  ) => {
    const overlay = element.ownerDocument.createElement("span");
    overlay.setAttribute("aria-hidden", "true");
    Object.assign(overlay.style, {
      position: "fixed",
      left: `${rect.left + rect.width / 2}px`,
      top: `${rect.top + rect.height / 2}px`,
      pointerEvents: "none",
      zIndex: "2147483647",
      ...styles,
    });
    host.append(overlay);
    return overlay;
  };

  if (feedback === "idle-float" || feedback === "idle-glow") {
    const property = feedback === "idle-float" ? "translate" : "filter";
    const from =
      feedback === "idle-float"
        ? "0 0"
        : "drop-shadow(0 0 0 transparent)";
    const peak =
      feedback === "idle-float"
        ? "0 -5px"
        : "drop-shadow(0 0 7px currentColor)";
    animation = playAnimation(
      element,
      [{ [property]: from }, { [property]: peak }, { [property]: from }],
      {
        duration: feedback === "idle-float" ? 1700 : 1450,
        iterations: Infinity,
        easing: "ease-in-out",
      },
    );
    if (animation) animation.id = PLAYABLE_EDITOR_FEEDBACK_ANIMATION_ID;
  }

  if (feedback === "hover-lift") {
    let hovered = false;
    let focused = false;
    let pressed = false;
    const transition = element.style.transition;
    const hasTransition = (property: string) =>
      transition
        .split(",")
        .some((item) => item.trim().startsWith(property));
    element.style.transition = [
      transition,
      ...["translate", "scale", "filter"]
        .filter((property) => !hasTransition(property))
        .map((property) => `${property} 140ms ease-out`),
    ]
      .filter(Boolean)
      .join(", ");
    const updateLift = () => {
      const elevated = hovered || focused;
      element.style.setProperty(
        "translate",
        !pressed && elevated ? "0 -4px" : previous.translate,
      );
      element.style.setProperty(
        "scale",
        pressed ? "0.96" : previous.scale,
      );
      element.style.filter = elevated
        ? "drop-shadow(0 5px 4px rgba(0, 0, 0, .28))"
        : previous.filter;
    };
    const onPointerEnter = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      hovered = true;
      updateLift();
    };
    const onPointerLeave = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      hovered = false;
      updateLift();
    };
    const onFocus = () => {
      focused = true;
      updateLift();
    };
    const onBlur = () => {
      focused = false;
      updateLift();
    };
    const onDown = () => {
      pressed = true;
      updateLift();
    };
    const onUp = () => {
      pressed = false;
      updateLift();
    };
    if (preview) onFocus();
    element.addEventListener("pointerenter", onPointerEnter);
    element.addEventListener("pointerleave", onPointerLeave);
    element.addEventListener("focus", onFocus);
    element.addEventListener("blur", onBlur);
    element.addEventListener("pointerdown", onDown);
    element.addEventListener("keydown", onDown);
    view.addEventListener("pointerup", onUp);
    view.addEventListener("pointercancel", onUp);
    element.addEventListener("keyup", onUp);
    return () => {
      element.removeEventListener("pointerenter", onPointerEnter);
      element.removeEventListener("pointerleave", onPointerLeave);
      element.removeEventListener("focus", onFocus);
      element.removeEventListener("blur", onBlur);
      element.removeEventListener("pointerdown", onDown);
      element.removeEventListener("keydown", onDown);
      view.removeEventListener("pointerup", onUp);
      view.removeEventListener("pointercancel", onUp);
      element.removeEventListener("keyup", onUp);
      element.style.setProperty("translate", previous.translate);
      element.style.setProperty("scale", previous.scale);
      element.style.filter = previous.filter;
      element.style.transition = transition;
    };
  }

  if (feedback === "success-check" || feedback === "error-shake") {
    const onClick = () => {
      const rect = element.getBoundingClientRect();
      const radius = view.getComputedStyle(element).borderRadius || "6px";
      if (feedback === "success-check") {
        const badge = addOverlay(rect, {
          width: "30px",
          height: "30px",
          marginLeft: "-15px",
          marginTop: "-15px",
          borderRadius: "50%",
          background: "#20a96b",
          boxShadow: "0 2px 10px rgba(0, 0, 0, .28)",
          opacity: "0",
          transform: "scale(.3)",
        });
        badge.dataset.putenggameButtonFeedback = feedback;
        const check = element.ownerDocument.createElement("span");
        Object.assign(check.style, {
          position: "absolute",
          left: "9px",
          top: "7px",
          width: "7px",
          height: "12px",
          borderRight: "3px solid #fff",
          borderBottom: "3px solid #fff",
          transform: "rotate(42deg)",
        });
        badge.append(check);
        playAnimation(
          badge,
          [
            { opacity: 0, transform: "scale(.3) translateY(6px)" },
            { opacity: 1, offset: 0.28, transform: "scale(1.18)" },
            { opacity: 0, transform: "scale(.85) translateY(-8px)" },
          ],
          { duration: 620, easing: "cubic-bezier(.16,.8,.24,1)" },
        );
        removeAfter(badge, 700);
      } else {
        const outline = addOverlay(rect, {
          width: `${Math.max(rect.width, 24)}px`,
          height: `${Math.max(rect.height, 24)}px`,
          marginLeft: `${-Math.max(rect.width, 24) / 2}px`,
          marginTop: `${-Math.max(rect.height, 24) / 2}px`,
          boxSizing: "border-box",
          border: "2px solid #ff5364",
          borderRadius: radius,
          boxShadow: "0 0 12px rgba(255, 83, 100, .72)",
          opacity: "0",
        });
        outline.dataset.putenggameButtonFeedback = feedback;
        playAnimation(
          outline,
          [
            { opacity: 0, translate: "0 0" },
            { opacity: 1, offset: 0.15, translate: "-5px 0" },
            { opacity: 1, offset: 0.3, translate: "5px 0" },
            { opacity: 1, offset: 0.45, translate: "-4px 0" },
            { opacity: 0, translate: "0 0" },
          ],
          { duration: 440, easing: "ease-out" },
        );
        removeAfter(outline, 500);
      }
    };
    // Play the visual directly: dispatching a click would also invoke the scene script.
    if (preview) timers.add(view.setTimeout(onClick, 60));
    element.addEventListener("click", onClick, true);
    return () => {
      element.removeEventListener("click", onClick, true);
      for (const timer of timers) view.clearTimeout(timer);
      for (const overlay of overlays) overlay.remove();
      for (const current of animations) current.cancel();
    };
  }

  if (feedback === "selected-toggle") {
    let selected =
      element.getAttribute("aria-pressed") === "true" ||
      element.getAttribute("data-putenggame-motion-selected") === "true";
    const applySelected = () => {
      element.setAttribute("aria-pressed", String(selected));
      element.setAttribute(
        "data-putenggame-motion-selected",
        String(selected),
      );
      element.style.outline = selected ? "2px solid #fff" : previous.outline;
      element.style.outlineOffset = selected ? "3px" : previous.outlineOffset;
      element.style.filter = selected
        ? "drop-shadow(0 0 8px rgba(105, 196, 255, .9))"
        : previous.filter;
    };
    const onClick = () => {
      selected = !selected;
      applySelected();
    };
    if (preview) selected = true;
    applySelected();
    element.addEventListener("click", onClick);
    return () => {
      element.removeEventListener("click", onClick);
      element.style.outline = previous.outline;
      element.style.outlineOffset = previous.outlineOffset;
      element.style.filter = previous.filter;
      if (previous.ariaPressed === null)
        element.removeAttribute("aria-pressed");
      else element.setAttribute("aria-pressed", previous.ariaPressed);
      if (previous.selected === null)
        element.removeAttribute("data-putenggame-motion-selected");
      else
        element.setAttribute(
          "data-putenggame-motion-selected",
          previous.selected,
        );
    };
  }

  const engaged = { hovered: false, focused: false, pressed: false };
  const updateIdleAnimation = () => {
    if (!animation) return;
    if (engaged.hovered || engaged.focused || engaged.pressed)
      animation.pause();
    else animation.play();
  };
  const onPointerEnter = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    engaged.hovered = true;
    updateIdleAnimation();
  };
  const onPointerLeave = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    engaged.hovered = false;
    updateIdleAnimation();
  };
  const onFocus = () => {
    engaged.focused = true;
    updateIdleAnimation();
  };
  const onBlur = () => {
    engaged.focused = false;
    updateIdleAnimation();
  };
  const onDown = () => {
    engaged.pressed = true;
    updateIdleAnimation();
  };
  const onUp = () => {
    engaged.pressed = false;
    updateIdleAnimation();
  };
  element.addEventListener("pointerenter", onPointerEnter);
  element.addEventListener("pointerleave", onPointerLeave);
  element.addEventListener("focus", onFocus);
  element.addEventListener("blur", onBlur);
  element.addEventListener("pointerdown", onDown);
  element.addEventListener("keydown", onDown);
  view.addEventListener("pointerup", onUp);
  view.addEventListener("pointercancel", onUp);
  element.addEventListener("keyup", onUp);

  return () => {
    element.removeEventListener("pointerenter", onPointerEnter);
    element.removeEventListener("pointerleave", onPointerLeave);
    element.removeEventListener("focus", onFocus);
    element.removeEventListener("blur", onBlur);
    element.removeEventListener("pointerdown", onDown);
    element.removeEventListener("keydown", onDown);
    view.removeEventListener("pointerup", onUp);
    view.removeEventListener("pointercancel", onUp);
    element.removeEventListener("keyup", onUp);
    animation?.cancel();
    for (const current of animations) current.cancel();
  };
}

function mountPlayableMultiClick(
  element: HTMLElement,
  config: PlayableMotionConfig,
  context: PlayableNodeContext,
): () => void {
  const view = element.ownerDocument.defaultView;
  if (!view) return () => {};
  const requiredCount = config.requiredCount ?? 3;
  const signal = config.signal || element.getAttribute("data-signal") || undefined;
  let clickCount = 0;
  let lastClickAt = Number.NEGATIVE_INFINITY;
  let dispatchingSuccessClick = false;
  const onClick = (event: MouseEvent) => {
    if (dispatchingSuccessClick) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const now = view.performance.now();
    clickCount =
      now - lastClickAt <= PLAYABLE_MULTI_CLICK_GAP_MS ? clickCount + 1 : 1;
    lastClickAt = now;
    if (clickCount < requiredCount) return;
    clickCount = 0;
    if (!signal) return;
    if (element.getAttribute("data-signal") === signal) {
      dispatchingSuccessClick = true;
      element.dispatchEvent(
        new view.MouseEvent("click", { bubbles: true, cancelable: true }),
      );
      dispatchingSuccessClick = false;
    } else if (context.navigation.connected(signal)) {
      void context.navigation.emit(signal).catch(() => {});
    }
  };
  element.addEventListener("click", onClick, true);
  return () => element.removeEventListener("click", onClick, true);
}

function isTwoWaySwipe(config: PlayableMotionConfig, element: HTMLElement): boolean {
  return config.swipeBehavior === "two-way" || (config.swipeBehavior === undefined &&
    config.interaction === "swipe-any" && element.hasAttribute("data-putenggame-story-tree-generated"));
}

// The 1026 x 71 rail includes a glow beyond the contained 1017 x 58 base.
// A 114px thumb fits at either end with its center 6% into the rail.
const INDUSTRIAL_SWIPE_RAIL_STYLE = {
  left: "50%",
  top: "50%",
  transform: "translate(-50%, -50%)",
  width: "min(calc(100cqw * 1026 / 1017), calc(100cqh * 1026 / 58))",
  aspectRatio: "1026 / 71",
} as const;

function wrapButtonLabel(button: HTMLElement): HTMLSpanElement | undefined {
  const textNodes = Array.from(button.childNodes).filter(
    (child): child is Text =>
      child.nodeType === 3 && Boolean(child.textContent?.trim()),
  );
  const first = textNodes[0];
  if (!first) return undefined;
  const label = button.ownerDocument.createElement("span");
  label.dataset.putenggameButtonLabel = "";
  Object.assign(label.style, {
    display: "inline-block",
    transformOrigin: "center",
    verticalAlign: "inherit",
  });
  first.replaceWith(label);
  for (const node of textNodes) label.append(node);
  return label;
}

function unwrapButtonLabel(label: HTMLSpanElement | undefined): void {
  if (!label) return;
  label.replaceWith(...Array.from(label.childNodes));
}

export function updatePlayableButtonLabelScale(button: HTMLElement): void {
  const label = button.querySelector<HTMLElement>(
    "[data-putenggame-button-label]",
  );
  if (!label) return;
  const { x, y } = playableButtonAssetScales(button);
  label.style.scale = `${100 / x} ${100 / y}`;
  mountedButtonFrames.get(button)?.fitLabel();
}

function circularProgressMaskPath(progress: number): string {
  if (progress <= 0) return "";
  if (progress >= 1)
    return "M 50 50 L 50 -50 A 100 100 0 0 1 50 150 A 100 100 0 0 1 50 -50 Z";
  const angle = progress * Math.PI * 2;
  const coordinate = (value: number) => String(Number(value.toFixed(3)));
  const outerX = coordinate(50 + 100 * Math.sin(angle));
  const outerY = coordinate(50 - 100 * Math.cos(angle));
  const largeArc = progress > 0.5 ? 1 : 0;
  return `M 50 50 L 50 -50 A 100 100 0 ${largeArc} 1 ${outerX} ${outerY} Z`;
}

function circularHoldChargeAssetOffset(
  axis: "x" | "y",
  offset: number | undefined,
): number {
  if (!offset) return 0;
  // Preserve the old offset units: percentages of the bottom progress rail,
  // not percentages of the full circular button.
  return offset * (axis === "x" ? 0.84 : 0.036);
}

export function circularHoldChargeAssetFrame({
  scale,
  offsetX,
  offsetY,
}: {
  scale: number;
  offsetX?: number;
  offsetY?: number;
}): { x: number; y: number; width: number; height: number } {
  const width = 100 * (scale / 100);
  const height = width;
  return {
    x: Number(
      ((100 - width) / 2 +
        circularHoldChargeAssetOffset("x", offsetX)).toFixed(3),
    ),
    y: Number(
      ((100 - height) / 2 +
        circularHoldChargeAssetOffset("y", offsetY)).toFixed(3),
    ),
    width,
    height,
  };
}

function mountMotion(
  element: HTMLElement,
  config: PlayableMotionConfig,
  context: PlayableNodeContext,
  ringAssetUrl?: string,
  barAssetUrl?: string,
  swipeAssetUrl?: string,
  swipeThumbAssetUrl?: string,
): () => void {
  if (config.kind === "button-feedback") return () => {};
  const view = element.ownerDocument.defaultView!;
  const computedStyle = view.getComputedStyle(element);
  let resolvedRingAssetUrl = ringAssetUrl;
  if (config.ringAssetId && !resolvedRingAssetUrl) {
    try {
      resolvedRingAssetUrl = context.assets.url(config.ringAssetId);
    } catch {
      // A missing optional ring image falls back to the built-in ring.
    }
  }
  let resolvedBarAssetUrl = barAssetUrl;
  if (config.barAssetId && !resolvedBarAssetUrl) {
    try {
      resolvedBarAssetUrl = context.assets.url(config.barAssetId);
    } catch {
      // A missing optional progress image falls back to the built-in fill.
    }
  }
  let resolvedSwipeAssetUrl = swipeAssetUrl;
  if (config.swipeAssetId && !resolvedSwipeAssetUrl) {
    try {
      resolvedSwipeAssetUrl = context.assets.url(config.swipeAssetId);
    } catch {
      // A missing optional swipe rail image leaves the rail transparent.
    }
  }
  let resolvedSwipeThumbAssetUrl = swipeThumbAssetUrl;
  if (config.swipeThumbAssetId && !resolvedSwipeThumbAssetUrl) {
    try {
      resolvedSwipeThumbAssetUrl = context.assets.url(config.swipeThumbAssetId);
    } catch {
      // A missing optional swipe thumb image leaves the thumb transparent.
    }
  }
  if (config.kind === "swipe-button" && (config.buttonTheme === "industrial" || config.buttonTheme === "modern")) {
    resolvedSwipeAssetUrl ??= playableButtonArt()[config.buttonTheme].swipeRail;
    resolvedSwipeThumbAssetUrl ??= playableButtonArt()[config.buttonTheme].swipeThumb;
  }
  const previousPosition = element.style.position;
  const previousCursor = element.style.cursor;
  const previousTouchAction = element.style.touchAction;
  const previousUserSelect = element.style.userSelect;
  const previousIsolation = element.style.isolation;
  const previousVisibility = element.style.visibility;
  const previousLeft = element.style.left;
  const previousTop = element.style.top;
  const existingBottomLayerLabel = element.querySelector<HTMLElement>(
    "[data-putenggame-button-label]",
  );
  const bottomLayerLabel =
    config.barLayer === "bottom"
      ? existingBottomLayerLabel ?? wrapButtonLabel(element)
      : undefined;
  const previousBottomLayerLabelStyle = bottomLayerLabel
    ? {
        position: bottomLayerLabel.style.position,
        zIndex: bottomLayerLabel.style.zIndex,
      }
    : undefined;
  if (bottomLayerLabel) {
    bottomLayerLabel.style.position = "relative";
    bottomLayerLabel.style.zIndex = "1";
  }
  const hasButtonBaseAsset = Boolean(
    element.querySelector("[data-putenggame-button-asset-image]"),
  );
  if (hasButtonBaseAsset && config.barLayer)
    element.style.isolation = "isolate";
  const floatingSwipe =
    config.kind === "swipe-button" &&
    (config.swipeStyle === "floating" ||
      (!config.swipeStyle && config.buttonShape === "circle"));
  const swipeDirection =
    config.interaction === "swipe-right" ||
    config.interaction === "swipe-up" ||
    config.interaction === "swipe-down"
      ? config.interaction
      : "swipe-left";
  const verticalSwipe =
    swipeDirection === "swipe-up" || swipeDirection === "swipe-down";
  const twoWaySwipe = isTwoWaySwipe(config, element);
  const layeredSwipe = config.kind === "swipe-button" &&
    (config.buttonTheme === "industrial" || config.buttonTheme === "modern") && !floatingSwipe && !verticalSwipe;
  const industrialSwipe = layeredSwipe && config.buttonTheme === "industrial";
  const industrialTrack = layeredSwipe && !hasButtonBaseAsset;
  const swipeInset = industrialTrack ? 6 : 12;
  const swipeStartPosition = twoWaySwipe
    ? verticalSwipe ? 50 : swipeInset
    : swipeDirection === "swipe-left" || swipeDirection === "swipe-up"
      ? 100 - swipeInset : swipeInset;
  const previousRingShape =
    config.kind === "progress-ring" && !mountedButtonFrames.has(element)
      ? {
          width: element.style.width,
          height: element.style.height,
          minWidth: element.style.minWidth,
          padding: element.style.padding,
          borderRadius: element.style.borderRadius,
          aspectRatio: element.style.aspectRatio,
        }
      : undefined;
  if (computedStyle.position === "static") element.style.position = "relative";
  if (config.mode === "interactive") element.style.cursor = "pointer";
  if (config.kind === "swipe-button") {
    element.style.touchAction = "none";
    element.style.userSelect = "none";
  }
  if (previousRingShape)
    Object.assign(element.style, {
      width: "5em",
      height: "5em",
      minWidth: "0",
      padding: "0",
      borderRadius: "50%",
      aspectRatio: "1",
    });
  const overlay = element.ownerDocument.createElement("span");
  overlay.dataset.putenggameMotionUi = "";
  Object.assign(overlay.style, {
    position: "absolute",
    inset: "0",
    display: "grid",
    placeItems: "center",
    pointerEvents: "none",
    zIndex:
      config.barLayer === "bottom"
        ? "-2"
        : config.barLayer === "top"
          ? "2"
          : "1",
    font: "inherit",
  });
  const fillsFromLeft =
    config.mode === "interactive" &&
    (config.kind === "hold-charge" || config.interaction === "hold");
  const circularCountdown =
    config.kind === "countdown" && config.buttonShape === "circle";
  const circularHoldCharge =
    config.kind === "hold-charge" && config.buttonShape === "circle";
  const modernRing = config.buttonTheme === "modern" && !resolvedRingAssetUrl && !resolvedBarAssetUrl &&
    (config.kind === "progress-ring" || circularCountdown || circularHoldCharge);
  if (modernRing) resolvedRingAssetUrl = playableButtonArt().modern.ringFill;
  const track = element.ownerDocument.createElement("span");
  Object.assign(track.style, {
    position: "relative",
    display: "grid",
    placeItems: "center",
    width:
      config.kind === "progress-ring" && !resolvedRingAssetUrl ? "2.8em" : "100%",
    height:
      config.kind === "progress-ring" && !resolvedRingAssetUrl ? "2.8em" : "100%",
    boxSizing: "border-box",
  });
  overlay.append(track);
  let ring: SVGCircleElement | undefined;
  let ringImage: HTMLImageElement | undefined;
  let ringMaskPath: SVGPathElement | undefined;
  let swipeFill: HTMLSpanElement | undefined;
  const modernMotion = config.buttonTheme === "modern" && allowsModernMotion(element);
  let swipeLight: HTMLElement | undefined;
  let swipeFlow: Animation | undefined;
  if (
    config.kind === "progress-ring" ||
    circularCountdown ||
    circularHoldCharge
  ) {
    if ((config.kind === "progress-ring" || modernRing) && resolvedRingAssetUrl) {
      ringImage = element.ownerDocument.createElement("img");
      ringImage.dataset.putenggameMotionRing = "";
      ringImage.src = resolvedRingAssetUrl;
      ringImage.alt = "";
      ringImage.draggable = false;
      Object.assign(ringImage.style, {
        width: "100%",
        height: "100%",
        objectFit: "contain",
        transform: `scale(${(config.ringAssetScale ?? 100) / 100})`,
        transformOrigin: "center",
        maskImage: "conic-gradient(from 0deg, #000 0deg, transparent 0deg)",
        WebkitMaskImage:
          "conic-gradient(from 0deg, #000 0deg, transparent 0deg)",
      });
      track.append(ringImage);
    } else if (circularHoldCharge && resolvedBarAssetUrl) {
      const svg = element.ownerDocument.createElementNS(
        "http://www.w3.org/2000/svg",
        "svg",
      );
      svg.setAttribute("viewBox", "0 0 100 100");
      Object.assign(svg.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
      });
      const maskId = `putenggame-motion-mask-${++playableMotionMaskSequence}`;
      const defs = element.ownerDocument.createElementNS(
        "http://www.w3.org/2000/svg",
        "defs",
      );
      const mask = element.ownerDocument.createElementNS(
        "http://www.w3.org/2000/svg",
        "mask",
      );
      mask.id = maskId;
      mask.setAttribute("maskUnits", "userSpaceOnUse");
      mask.setAttribute("x", "0");
      mask.setAttribute("y", "0");
      mask.setAttribute("width", "100");
      mask.setAttribute("height", "100");
      ringMaskPath = element.ownerDocument.createElementNS(
        "http://www.w3.org/2000/svg",
        "path",
      );
      ringMaskPath.dataset.putenggameMotionProgressMask = "";
      ringMaskPath.setAttribute("fill", "white");
      ringMaskPath.setAttribute("fill-rule", "evenodd");
      ringMaskPath.style.visibility = "hidden";
      mask.append(ringMaskPath);
      defs.append(mask);
      const image = element.ownerDocument.createElementNS(
        "http://www.w3.org/2000/svg",
        "image",
      );
      image.setAttribute("data-putenggame-motion-bar", "");
      image.setAttribute("href", resolvedBarAssetUrl);
      const frame = circularHoldChargeAssetFrame({
        scale: config.barAssetScale ?? 100,
        offsetX: config.barAssetOffsetX,
        offsetY: config.barAssetOffsetY,
      });
      image.setAttribute(
        "x",
        String(frame.x),
      );
      image.setAttribute("y", String(frame.y));
      image.setAttribute("width", String(frame.width));
      image.setAttribute("height", String(frame.height));
      image.setAttribute("preserveAspectRatio", "xMidYMid meet");
      image.setAttribute("mask", `url(#${maskId})`);
      svg.append(defs, image);
      track.append(svg);
    } else if (
      circularCountdown ||
      circularHoldCharge ||
      !element.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset)
    ) {
      const svg = element.ownerDocument.createElementNS(
        "http://www.w3.org/2000/svg",
        "svg",
      );
      svg.setAttribute("viewBox", "0 0 100 100");
      Object.assign(svg.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
        transform: "rotate(-90deg)",
      });
      const background = element.ownerDocument.createElementNS(
        "http://www.w3.org/2000/svg",
        "circle",
      );
      background.setAttribute("cx", "50");
      background.setAttribute("cy", "50");
      background.setAttribute("r", "44");
      background.setAttribute("fill", "none");
      background.setAttribute("stroke", "currentColor");
      background.setAttribute("stroke-opacity", "0.24");
      background.setAttribute("stroke-width", "8");
      ring = element.ownerDocument.createElementNS(
        "http://www.w3.org/2000/svg",
        "circle",
      );
      ring.setAttribute("cx", "50");
      ring.setAttribute("cy", "50");
      ring.setAttribute("r", "44");
      ring.setAttribute("fill", "none");
      ring.setAttribute("stroke", "currentColor");
      ring.setAttribute("stroke-width", "8");
      ring.setAttribute("stroke-dasharray", String(2 * Math.PI * 44));
      ring.setAttribute("stroke-dashoffset", "0");
      ring.setAttribute("stroke-linecap", "round");
      svg.append(background, ring);
      track.append(svg);
    }
  } else if (config.kind === "swipe-button") {
    if (industrialTrack) track.style.containerType = "size";
    const rail = element.ownerDocument.createElement("span");
    rail.dataset.putenggameSwipeRail = "";
    const railBackground = resolvedSwipeAssetUrl
      ? `center / 100% 100% no-repeat url("${resolvedSwipeAssetUrl}")`
      : "color-mix(in srgb, currentColor 12%, transparent)";
    Object.assign(rail.style, {
      position: "absolute",
      ...(industrialTrack
        ? INDUSTRIAL_SWIPE_RAIL_STYLE
        : { inset: verticalSwipe ? "4% 12%" : "12% 4%" }),
      display: "flex",
      alignItems: "center",
      justifyContent: "flex-end",
      borderRadius: resolvedSwipeAssetUrl ? "0" : "999px",
      background: layeredSwipe ? "transparent" : railBackground,
      boxSizing: "border-box",
      overflow: "visible",
      visibility: floatingSwipe ? "hidden" : "inherit",
    });
    if (layeredSwipe) {
      // The base contains the empty groove. Clip only the fill, not the handle.
      swipeFill = element.ownerDocument.createElement("span");
      swipeFill.dataset.putenggameSwipeFill = "";
      Object.assign(swipeFill.style, {
        position: "absolute",
        inset: "0",
        background: railBackground,
      });
      rail.append(swipeFill);
      if (modernMotion && resolvedSwipeAssetUrl === playableButtonArt().modern.swipeRail) {
        swipeLight = modernHighlight(swipeFill, resolvedSwipeAssetUrl, "100% 100%");
        swipeLight.style.backgroundImage =
          "linear-gradient(105deg, transparent 40%, #a24b1266 45%, #fff 49%, #fff 51%, #a24b1266 55%, transparent 60%)";
      }
    }
    const thumb = element.ownerDocument.createElement("span");
    thumb.dataset.putenggameSwipeThumb = "";
    Object.assign(thumb.style, {
      position: "absolute",
      [verticalSwipe ? "left" : "top"]: "50%",
      width: industrialTrack ? `${114 / 1026 * 100}%` : "22%",
      aspectRatio: "1",
      display: "grid",
      placeItems: "center",
      borderRadius: resolvedSwipeThumbAssetUrl ? "0" : "50%",
      background: resolvedSwipeThumbAssetUrl
        ? `center / 100% 100% no-repeat url("${resolvedSwipeThumbAssetUrl}")`
        : "color-mix(in srgb, currentColor 90%, white)",
      color: "currentColor",
      boxShadow: resolvedSwipeThumbAssetUrl ? "none" : "0 0.15em 0.45em rgba(0, 0, 0, .28)",
      transform: "translate(-50%, -50%)",
      transition: "left 140ms ease-out, top 140ms ease-out",
      boxSizing: "border-box",
      visibility: floatingSwipe ? "hidden" : "inherit",
    });
    rail.append(thumb);
    track.append(rail);
  } else {
    const modernProgress = config.buttonTheme === "modern" && !resolvedBarAssetUrl;
    const progressArt = modernProgress ? playableButtonArt().modern : playableButtonArt().progress;
    const systemProgress = modernProgress ||
      (element.hasAttribute("data-putenggame-system-art") ||
        LEGACY_BUTTON_THEMES.has(element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme) ?? "")) &&
      (!config.buttonTheme || config.buttonTheme === "system") &&
      !resolvedBarAssetUrl &&
      (config.kind === "countdown" || config.kind === "hold-charge");
    const rail = element.ownerDocument.createElement("span");
    Object.assign(rail.style, {
      position: "absolute",
      left: modernProgress ? "17%" : "8%",
      right: modernProgress ? "17%" : "8%",
      bottom: modernProgress ? "17%" : "0.2em",
      height: modernProgress ? "6%" : config.kind === "countdown" ? "8%" : "0.18em",
      borderRadius: "999px",
      background: systemProgress
        ? `center / 100% 100% no-repeat url("${progressArt.track}")`
        : resolvedBarAssetUrl
        ? "transparent"
        : "color-mix(in srgb, currentColor 28%, transparent)",
      overflow: "hidden",
    });
    const fill = element.ownerDocument.createElement("span");
    fill.dataset.putenggameMotionFill = "";
    Object.assign(fill.style, {
      display: "block",
      width: "100%",
      height: "100%",
      background: systemProgress
        ? `center / 100% 100% no-repeat url("${progressArt.fill}")`
        : resolvedBarAssetUrl ? "transparent" : "currentColor",
      transformOrigin: fillsFromLeft ? "left center" : "right center",
      transform: `scaleX(${fillsFromLeft ? 0 : 1})`,
    });
    if (resolvedBarAssetUrl) {
      const image = element.ownerDocument.createElement("img");
      image.dataset.putenggameMotionBar = "";
      image.src = resolvedBarAssetUrl;
      image.alt = "";
      image.draggable = false;
      Object.assign(image.style, {
        display: "block",
        width: "100%",
        height: "100%",
        objectFit: "fill",
        transform:
          config.barAssetOffsetX || config.barAssetOffsetY
            ? `translate(${config.barAssetOffsetX ?? 0}%, ${config.barAssetOffsetY ?? 0}%) scale(${(config.barAssetScale ?? 100) / 100})`
            : `scale(${(config.barAssetScale ?? 100) / 100})`,
        transformOrigin: "center",
      });
      fill.append(image);
    }
    rail.append(fill);
    track.append(rail);
  }
  element.append(overlay);

  let started = view.performance.now();
  const durationMs = config.duration * 1000;
  const timeoutMs =
    config.mode === "interactive"
      ? (config.timeoutDuration ??
          Math.min(
            3600,
            config.interaction || config.kind === "hold-charge"
              ? config.duration * 2
              : config.duration,
          )) * 1000
      : durationMs;
  let frame = 0;
  let finished = false;
  // An in-scene gesture without an authored failure exit can complete while
  // its background waits; timed controls with connected failure exits pause with
  // the waiting scene so they do not fail before player input arrives.
  const waitsForInput = () =>
    !(
      context.navigation.inScene?.(element.getAttribute("data-signal") ?? "") &&
      (!config.timeoutSignal || !context.navigation.connected(config.timeoutSignal))
    ) && Boolean(element.closest("[data-putenggame-awaiting-input]"));
  const hiddenByTiming = () =>
    context.root.host.hasAttribute("data-demo-surface") ||
    element.hasAttribute("data-playable-timing-hidden") ||
    element.hasAttribute("data-playable-step-hidden") ||
    context.root.host.hasAttribute("data-playable-editing") ||
    (config.kind === "swipe-button" &&
      context.root.host.hasAttribute("data-playable-timing-paused") &&
      Boolean(element.style.getPropertyValue("--putenggame-disappear-at")));
  let pausedAt = waitsForInput() || hiddenByTiming()
    ? view.performance.now()
    : undefined;
  let holding = false;
  let holdStarted = 0;
  let pointerStart: { x: number; y: number } | undefined;
  let pointerPressedAt: number | undefined;
  let clickCount = 0;
  let dispatchingSuccessClick = false;
  const onPause = (event: Event) => {
    const time = (event as CustomEvent<number>).detail;
    pausedAt ??= Number.isFinite(time) ? time : view.performance.now();
  };
  const onResume = (event: Event) => {
    if (pausedAt === undefined) return;
    const time = (event as CustomEvent<number>).detail;
    const resumedAt = Number.isFinite(time) ? time : view.performance.now();
    const pausedFor = resumedAt - pausedAt;
    started += pausedFor;
    if (holding) holdStarted += pausedFor;
    pausedAt = undefined;
  };
  context.root.addEventListener(PLAYABLE_MOTION_PAUSE_EVENT, onPause, true);
  context.root.addEventListener(PLAYABLE_MOTION_RESUME_EVENT, onResume, true);
  const swipeThumb =
    config.kind === "swipe-button"
      ? track.querySelector<HTMLElement>("[data-putenggame-swipe-thumb]")
      : undefined;
  const swipeRail =
    config.kind === "swipe-button"
      ? track.querySelector<HTMLElement>("[data-putenggame-swipe-rail]")
      : undefined;
  const swipePositionProperty = verticalSwipe ? "top" : "left";
  let swipeStartPositionValue = swipeStartPosition;
  let swipeAtEnd = false;
  const setSwipePosition = (position: number) => {
    if (!swipeThumb) return;
    swipeThumb.style[swipePositionProperty] = `${position}%`;
    if (!swipeFill) return;
    const fromRight = swipeStartPosition > 50;
    // Include the inset under the handle only after it leaves the starting end.
    const remaining = fromRight ? position : 100 - position;
    const clipped = position === swipeStartPosition ? 100 : remaining <= swipeInset ? 0 : remaining;
    swipeFill.style.clipPath = fromRight
      ? `inset(0 0 0 ${clipped}%)`
      : `inset(0 ${clipped}% 0 0)`;
    if (clipped === 100) {
      swipeFlow?.cancel();
      swipeFlow = undefined;
    } else if (swipeLight && !swipeFlow) {
      swipeFlow = swipeLight.animate?.([
        { backgroundPosition: "100% 50%", opacity: 0.85 },
        { backgroundPosition: "0% 50%", opacity: 0.85 },
      ], { duration: 950, iterations: Infinity, direction: fromRight ? "reverse" : "normal" });
    }
  };
  setSwipePosition(swipeStartPosition);
  const floatingBaseLeft = previousLeft || computedStyle.left || "50%";
  const floatingBaseTop = previousTop || computedStyle.top || "50%";
  let floatingOffsetX = 0;
  let floatingOffsetY = 0;
  let floatingPointerStartOffsetX = 0;
  let floatingPointerStartOffsetY = 0;
  let floatingPointerStartCenter: { x: number; y: number } | undefined;
  const setFloatingSwipeOffset = (x: number, y: number) => {
    floatingOffsetX = x;
    floatingOffsetY = y;
    const xOffset = Math.abs(x);
    const yOffset = Math.abs(y);
    element.style.left =
      x === 0
        ? floatingBaseLeft
        : `calc(${floatingBaseLeft} ${x < 0 ? "-" : "+"} ${xOffset}px)`;
    element.style.top =
      y === 0
        ? floatingBaseTop
        : `calc(${floatingBaseTop} ${y < 0 ? "-" : "+"} ${yOffset}px)`;
  };
  const clientToElementScale = () => {
    const rect = element.getBoundingClientRect();
    return {
      x: rect.width > 0 && element.offsetWidth > 0
        ? rect.width / element.offsetWidth
        : 1,
      y: rect.height > 0 && element.offsetHeight > 0
        ? rect.height / element.offsetHeight
        : 1,
    };
  };
  const floatingSwipeEndpoint = (direction: string) => {
    const center = floatingPointerStartCenter;
    if (!center) return undefined;
    const bounds = element.getBoundingClientRect();
    const arrowLength = Math.max(bounds.width, bounds.height) * 1.2;
    if (!arrowLength) return undefined;
    const scale = clientToElementScale();
    const delta =
      direction === "swipe-left"
        ? { x: -arrowLength, y: 0 }
        : direction === "swipe-right"
          ? { x: arrowLength, y: 0 }
          : direction === "swipe-up"
            ? { x: 0, y: -arrowLength }
            : { x: 0, y: arrowLength };
    return {
      distance: arrowLength,
      x: floatingPointerStartOffsetX + delta.x / scale.x,
      y: floatingPointerStartOffsetY + delta.y / scale.y,
    };
  };
  const swipeTravelDistance = () => {
    const railRect = swipeRail?.getBoundingClientRect();
    const railSize = verticalSwipe ? railRect?.height ?? 0 : railRect?.width ?? 0;
    const travelRatio = twoWaySwipe ? 0.38 : 0.76;
    return railSize > 0 ? railSize * travelRatio : twoWaySwipe ? 48 : 96;
  };
  const fill = track.querySelector<HTMLElement>(
    "[data-putenggame-motion-fill]",
  );
  const label = track.querySelector<HTMLElement>(
    "[data-putenggame-motion-label]",
  );
  const ringReveals =
    config.ringFill === "reveal" || fillsFromLeft;
  const ringCircumference = 2 * Math.PI * 44;
  const chargeLayer = modernMotion && config.kind === "hold-charge" && !resolvedBarAssetUrl
    ? (modernRing ? ringImage : fill) : undefined;
  const setRingProgress = (progress: number) => {
    if (chargeLayer)
      chargeLayer.style.filter = progress > 0
        ? `brightness(${1 + progress * 0.35}) drop-shadow(0 0 ${progress * 4}px #ffcd75)`
        : "";
    if (ringMaskPath) {
      ringMaskPath.setAttribute("d", circularProgressMaskPath(progress));
      ringMaskPath.style.visibility = progress > 0 ? "visible" : "hidden";
    }
    if (ring) {
      if (circularHoldCharge)
        ring.style.visibility = progress > 0 ? "visible" : "hidden";
      ring.setAttribute(
        "stroke-dasharray",
        ringReveals
          ? `${ringCircumference * progress} ${ringCircumference}`
          : String(ringCircumference),
      );
      ring.setAttribute(
        "stroke-dashoffset",
        ringReveals ? "0" : String(ringCircumference * progress),
      );
    }
    if (ringImage) {
      const sweep = (ringReveals ? progress : 1 - progress) * 360;
      const startAngle = ringReveals ? -progress * 360 : 0;
      ringImage.style.maskImage = `conic-gradient(from ${startAngle}deg, #000 0deg ${sweep}deg, transparent ${sweep}deg 360deg)`;
      ringImage.style.webkitMaskImage = ringImage.style.maskImage;
      ringImage.style.transform = `rotate(${progress * 360}deg) scale(${(config.ringAssetScale ?? 100) / 100})`;
    }
  };
  setRingProgress(0);
  const update = (now: number) => {
    if (finished) return;
    const elapsed =
      config.mode === "interactive" &&
      (config.kind === "hold-charge" || config.interaction === "hold")
        ? holding
          ? now - holdStarted
          : 0
        : now - started;
    const progress = Math.min(1, Math.max(0, elapsed / durationMs));
    setRingProgress(progress);
    if (label)
      label.textContent = String(
        Math.max(0, Math.ceil(config.duration * (1 - progress))),
      );
    if (fill)
      fill.style.transform = `scaleX(${fillsFromLeft ? progress : 1 - progress})`;
  };
  const emit = (signal: string | undefined) => {
    if (signal && (context.navigation.connected(signal) || context.navigation.inScene?.(signal)))
      void context.navigation.emit(signal).catch(() => {});
  };
  const finish = () => {
    if (finished) return;
    finished = true;
    if (layeredSwipe) setSwipePosition(swipeStartPosition);
    setHolding(false);
    if (config.mode === "visual") emit(config.signal);
    else if (config.timeoutSignal && context.navigation.connected(config.timeoutSignal))
      void context.navigation.fail(config.timeoutSignal).catch(() => {});
    else if (config.signal && context.navigation.inScene?.(config.signal))
      emit(config.signal);
  };
  const fail = () => {
    if (finished) return;
    finished = true;
    if (layeredSwipe) setSwipePosition(swipeStartPosition);
    setHolding(false);
    if (config.timeoutSignal && context.navigation.connected(config.timeoutSignal))
      void context.navigation.fail(config.timeoutSignal).catch(() => {});
  };
  const succeed = () => {
    if (finished) return;
    finished = true;
    swipeFlow?.cancel();
    swipeFlow = undefined;
    setHolding(false);
    element.dispatchEvent(new view.Event(PLAYABLE_MOTION_SUCCESS_EVENT));
    if (config.kind === "swipe-button" && config.disappearAfterSwipe)
      element.style.visibility = "hidden";
    if (
      config.signal &&
      element.getAttribute("data-signal") === config.signal
    ) {
      dispatchingSuccessClick = true;
      element.dispatchEvent(
        new view.MouseEvent("click", { bubbles: true, cancelable: true }),
      );
      dispatchingSuccessClick = false;
    } else {
      emit(config.signal);
    }
  };
  const tick = (now: number) => {
    if (finished) return;
    if ((waitsForInput() && !holding) || hiddenByTiming()) {
      pausedAt ??= now;
      frame = view.requestAnimationFrame(tick);
      return;
    }
    if (pausedAt !== undefined) {
      const pausedFor = now - pausedAt;
      started += pausedFor;
      if (holding) holdStarted += pausedFor;
      pausedAt = undefined;
    }
    update(now);
    if (finished) return;
    const elapsed =
      config.mode === "interactive" &&
      (config.kind === "hold-charge" || config.interaction === "hold")
        ? holding
          ? now - holdStarted
          : 0
        : now - started;
    const progress = Math.min(1, Math.max(0, elapsed / durationMs));
    if (
      config.mode === "interactive" &&
      (config.kind === "hold-charge" || config.interaction === "hold") &&
      holding &&
      progress >= 1
    ) {
      succeed();
      return;
    }
    if (config.mode === "interactive" && now - started >= timeoutMs) {
      finish();
      return;
    }
    if (config.mode === "visual" && progress >= 1) {
      finish();
      return;
    }
    frame = view.requestAnimationFrame(tick);
  };
  frame = view.requestAnimationFrame(tick);

  const setProgress = (progress: number) => {
    setRingProgress(progress);
    if (fill)
      fill.style.transform = `scaleX(${fillsFromLeft ? progress : 1 - progress})`;
    if (label)
      label.textContent = String(
        Math.max(0, Math.ceil(config.duration * (1 - progress))),
      );
  };
  const setHolding = (next: boolean) => {
    if (holding === next) return;
    holding = next;
    if (next)
      element.setAttribute(PLAYABLE_MOTION_HOLDING_ATTRIBUTE, "");
    else element.removeAttribute(PLAYABLE_MOTION_HOLDING_ATTRIBUTE);
    element.dispatchEvent(
      new view.Event(PLAYABLE_MOTION_TIMING_UPDATE_EVENT, {
        bubbles: true,
        composed: true,
      }),
    );
  };
  const pressStart = (event: Event) => {
    if (
      config.mode !== "interactive" ||
      (config.kind !== "hold-charge" && config.interaction !== "hold")
    )
      return;
    const now = view.performance.now();
    if (pausedAt !== undefined && !hiddenByTiming()) {
      started += now - pausedAt;
      pausedAt = undefined;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    setHolding(true);
    holdStarted = now;
    if (typeof PointerEvent !== "undefined" && event instanceof PointerEvent) {
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // Capturing is not available for all embedded preview elements.
      }
    }
    setProgress(0);
    view.cancelAnimationFrame(frame);
    context.root.removeEventListener(
      PLAYABLE_MOTION_PAUSE_EVENT,
      onPause,
      true,
    );
    context.root.removeEventListener(
      PLAYABLE_MOTION_RESUME_EVENT,
      onResume,
      true,
    );
    frame = view.requestAnimationFrame(tick);
  };
  const pressEnd = (event: Event) => {
    if (
      config.mode !== "interactive" ||
      (config.kind !== "hold-charge" && config.interaction !== "hold")
    )
      return;
    if (dispatchingSuccessClick) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!holding || finished) return;
    const holdElapsed = Math.min(
      durationMs,
      view.performance.now() - holdStarted,
    );
    setHolding(false);
    if (!finished && waitsForInput() && !hiddenByTiming()) {
      pausedAt ??= view.performance.now();
    }
    if (holdElapsed >= durationMs) succeed();
    else if (config.kind === "hold-charge") {
      setProgress(0);
    }
  };
  const pointerDown = (event: PointerEvent) => {
    pointerStart = { x: event.clientX, y: event.clientY };
    pointerPressedAt = view.performance.now();
    floatingPointerStartOffsetX = floatingOffsetX;
    floatingPointerStartOffsetY = floatingOffsetY;
    if (floatingSwipe) {
      const bounds = element.getBoundingClientRect();
      floatingPointerStartCenter = {
        x: bounds.left + bounds.width / 2,
        y: bounds.top + bounds.height / 2,
      };
    }
    if (swipeThumb) {
      const currentPosition = Number.parseFloat(
        swipeThumb.style[swipePositionProperty],
      );
      swipeStartPositionValue = Number.isFinite(currentPosition)
        ? currentPosition
        : swipeStartPosition;
      swipeThumb.style.transition = "none";
    }
    if (config.interaction?.startsWith("swipe-")) {
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is not available in every embedded preview.
      }
    }
  };
  const pointerMove = (event: PointerEvent) => {
    if (
      !pointerStart ||
      finished ||
      config.mode !== "interactive" ||
      config.kind !== "swipe-button"
    )
      return;
    event.preventDefault();
    const dx = event.clientX - pointerStart.x;
    const dy = event.clientY - pointerStart.y;
    const direction =
      Math.abs(dx) > Math.abs(dy)
        ? dx < 0
          ? "swipe-left"
          : "swipe-right"
        : dy < 0
          ? "swipe-up"
          : "swipe-down";
    const canMove = twoWaySwipe
      ? verticalSwipe
        ? direction === "swipe-up" || direction === "swipe-down"
        : direction === "swipe-left" || direction === "swipe-right"
      : direction === swipeDirection;
    const distance = canMove
      ? verticalSwipe
        ? Math.abs(dy)
        : Math.abs(dx)
      : 0;
    if (floatingSwipe) {
      if (!canMove) return;
      const scale = clientToElementScale();
      const endpoint = floatingSwipeEndpoint(direction);
      const nextX =
        floatingPointerStartOffsetX + (verticalSwipe ? 0 : dx / scale.x);
      const nextY =
        floatingPointerStartOffsetY + (verticalSwipe ? dy / scale.y : 0);
      const clampToEndpoint = (value: number, start: number, end: number) =>
        end < start
          ? Math.max(end, Math.min(start, value))
          : Math.min(end, Math.max(start, value));
      setFloatingSwipeOffset(
        endpoint && !verticalSwipe
          ? clampToEndpoint(nextX, floatingPointerStartOffsetX, endpoint.x)
          : nextX,
        endpoint && verticalSwipe
          ? clampToEndpoint(nextY, floatingPointerStartOffsetY, endpoint.y)
          : nextY,
      );
    }
    if (swipeThumb) {
      const railRect = swipeRail?.getBoundingClientRect();
      const railSize = verticalSwipe ? railRect?.height ?? 0 : railRect?.width ?? 0;
      const movement = railSize > 0
        ? (distance / railSize) * 100
        : Math.min(1, distance / (config.interaction === "swipe-any" ? swipeTravelDistance() : 40)) *
          (100 - 2 * swipeInset);
      const sign = twoWaySwipe
        ? (verticalSwipe ? dy : dx) >= 0
          ? 1
          : -1
        : swipeDirection === "swipe-right" || swipeDirection === "swipe-down"
          ? 1
          : -1;
      let position = Math.min(
        100 - swipeInset,
        Math.max(swipeInset, swipeStartPositionValue + sign * movement),
      );
      if (industrialSwipe) {
        const target = 100 - swipeStartPosition;
        // Pointer coordinates may round to a whole CSS pixel on release.
        swipeAtEnd = distance > 0 && Math.abs(position - target) <= (railSize > 0 ? 100 / railSize : 0);
        if (swipeAtEnd) position = target;
      }
      setSwipePosition(position);
    }
  };
  const pointerUp = (event: PointerEvent) => {
    if (!pointerStart || config.mode !== "interactive") return;
    const dx = event.clientX - pointerStart.x;
    const dy = event.clientY - pointerStart.y;
    pointerMove(event);
    pointerStart = undefined;
    const expected = config.interaction;
    if (!expected?.startsWith("swipe-")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const direction =
      Math.abs(dx) > Math.abs(dy)
        ? dx < 0
          ? "swipe-left"
          : "swipe-right"
        : dy < 0
          ? "swipe-up"
          : "swipe-down";
    const endpoint = floatingSwipe
      ? floatingSwipeEndpoint(direction)
      : undefined;
    const canComplete = twoWaySwipe
      ? verticalSwipe
        ? direction === "swipe-up" || direction === "swipe-down"
        : direction === "swipe-left" || direction === "swipe-right"
      : direction === swipeDirection;
    const swipeDistance = floatingSwipe
      ? verticalSwipe
        ? Math.abs(dy)
        : Math.abs(dx)
      : Math.hypot(dx, dy);
    const reachedEndpoint = canComplete && (industrialSwipe
      ? swipeAtEnd
      : swipeDistance >= (floatingSwipe
          ? endpoint?.distance ?? 40
          : twoWaySwipe || expected === "swipe-any" ? swipeTravelDistance() : 40));
    if (reachedEndpoint) {
      succeed();
    } else {
      fail();
    }
    floatingPointerStartCenter = undefined;
  };
  const pointerCancel = () => {
    if (layeredSwipe && pointerStart && !finished)
      setSwipePosition(swipeStartPosition);
    if (floatingSwipe)
      setFloatingSwipeOffset(
        floatingPointerStartOffsetX,
        floatingPointerStartOffsetY,
      );
    pointerStart = undefined;
    pointerPressedAt = undefined;
    floatingPointerStartCenter = undefined;
  };
  const onSwipeWindow = () => {
    // The video can reach the deadline before the last timeout frame.
    if (element.hasAttribute("data-playable-timing-hidden")) {
      finish();
      return;
    }
    // Seeking back into the window starts a fresh attempt, even after success.
    view.cancelAnimationFrame(frame);
    pointerCancel();
    finished = false;
    swipeAtEnd = false;
    if (floatingSwipe) setFloatingSwipeOffset(0, 0);
    setSwipePosition(swipeStartPosition);
    if (config.disappearAfterSwipe) element.style.visibility = previousVisibility;
    started = view.performance.now();
    pausedAt = waitsForInput() || hiddenByTiming() ? started : undefined;
    frame = view.requestAnimationFrame(tick);
  };
  if (config.kind === "swipe-button" && config.mode === "interactive")
    element.addEventListener(PLAYABLE_MOTION_WINDOW_EVENT, onSwipeWindow);
  const click = (event: Event) => {
    if (config.mode !== "interactive" || config.kind === "hold-charge") return;
    if (dispatchingSuccessClick) return;
    if (config.kind === "swipe-button") {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (config.interaction) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (config.interaction === "click") succeed();
      else if (config.interaction === "quick-click") {
        const elapsed =
          pointerPressedAt === undefined
            ? Infinity
            : view.performance.now() - pointerPressedAt;
        pointerPressedAt = undefined;
        if (elapsed <= 250) succeed();
      } else if (config.interaction === "multi-click") {
        clickCount += 1;
        if (clickCount >= (config.requiredCount ?? 3)) succeed();
      }
      return;
    }
    if (finished) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (
      config.signal &&
      element.getAttribute("data-signal") === config.signal
    ) {
      finished = true;
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    finished = true;
    emit(config.signal);
  };
  const doubleClick = (event: MouseEvent) => {
    if (
      config.mode !== "interactive" ||
      config.interaction !== "double-click"
    )
      return;
    event.preventDefault();
    event.stopImmediatePropagation();
    succeed();
  };
  element.addEventListener("click", click, true);
  element.addEventListener("dblclick", doubleClick, true);
  if (config.mode === "interactive") {
    element.addEventListener("pointerdown", pointerDown, true);
    element.addEventListener("pointermove", pointerMove, true);
    element.addEventListener("pointerup", pointerUp, true);
    element.addEventListener("pointercancel", pointerCancel, true);
    view.addEventListener("pointermove", pointerMove, true);
    view.addEventListener("pointerup", pointerUp, true);
    view.addEventListener("pointercancel", pointerCancel, true);
  }
  if (
    config.mode === "interactive" &&
    (config.kind === "hold-charge" || config.interaction === "hold")
  ) {
    element.addEventListener("pointerdown", pressStart, true);
    element.addEventListener("pointerup", pressEnd, true);
    element.addEventListener("pointercancel", pressEnd, true);
    element.addEventListener("click", pressEnd, true);
    if (context.root.host.hasAttribute("data-demo-surface")) {
      demoHoldProgress.set(element, (progress) => {
        setProgress(progress);
        holdStarted = view.performance.now() - durationMs * progress;
      });
    }
  }

  return () => {
    view.cancelAnimationFrame(frame);
    element.removeEventListener(PLAYABLE_MOTION_WINDOW_EVENT, onSwipeWindow);
    setHolding(false);
    element.removeEventListener("click", click, true);
    element.removeEventListener("dblclick", doubleClick, true);
    element.removeEventListener("pointerdown", pointerDown, true);
    element.removeEventListener("pointermove", pointerMove, true);
    element.removeEventListener("pointerup", pointerUp, true);
    element.removeEventListener("pointercancel", pointerCancel, true);
    view.removeEventListener("pointermove", pointerMove, true);
    view.removeEventListener("pointerup", pointerUp, true);
    view.removeEventListener("pointercancel", pointerCancel, true);
    element.removeEventListener("pointerdown", pressStart, true);
    element.removeEventListener("pointerup", pressEnd, true);
    element.removeEventListener("pointercancel", pressEnd, true);
    element.removeEventListener("click", pressEnd, true);
    demoHoldProgress.delete(element);
    swipeFlow?.cancel();
    overlay.remove();
    if (bottomLayerLabel && previousBottomLayerLabelStyle) {
      bottomLayerLabel.style.position = previousBottomLayerLabelStyle.position;
      bottomLayerLabel.style.zIndex = previousBottomLayerLabelStyle.zIndex;
      if (!existingBottomLayerLabel)
        unwrapButtonLabel(bottomLayerLabel);
    }
    element.style.position = previousPosition;
    element.style.cursor = previousCursor;
    element.style.touchAction = previousTouchAction;
    element.style.userSelect = previousUserSelect;
    element.style.isolation = previousIsolation;
    element.style.visibility = previousVisibility;
    if (floatingSwipe) {
      element.style.left = previousLeft;
      element.style.top = previousTop;
    }
    if (previousRingShape) Object.assign(element.style, previousRingShape);
  };
}

function escapeAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function roundButtonPosition(value: number): number {
  return Math.round(value * 100) / 100;
}

export function motionAttributes(config: PlayableMotionConfig): string {
  return [
    `${PLAYABLE_MOTION_ATTRIBUTES.kind}="${config.kind}"`,
    `${PLAYABLE_MOTION_ATTRIBUTES.mode}="${config.mode}"`,
    `${PLAYABLE_MOTION_ATTRIBUTES.duration}="${config.duration}"`,
    ...(config.interaction
      ? [
          `${PLAYABLE_MOTION_ATTRIBUTES.interaction}="${config.interaction}"`,
        ]
      : []),
    ...(config.requiredCount === undefined
      ? []
      : [
          `${PLAYABLE_MOTION_ATTRIBUTES.requiredCount}="${config.requiredCount}"`,
        ]),
    ...(config.timeoutDuration === undefined
      ? []
      : [
          `${PLAYABLE_MOTION_ATTRIBUTES.timeoutDuration}="${config.timeoutDuration}"`,
        ]),
    ...(config.signal
      ? [
          `${PLAYABLE_MOTION_ATTRIBUTES.signal}="${escapeAttribute(config.signal)}"`,
        ]
      : []),
    ...(config.timeoutSignal
      ? [
          `${PLAYABLE_MOTION_ATTRIBUTES.timeoutSignal}="${escapeAttribute(config.timeoutSignal)}"`,
        ]
      : []),
    ...(config.ringAssetId
      ? [
          `${PLAYABLE_MOTION_ATTRIBUTES.ringAsset}="${escapeAttribute(config.ringAssetId)}"`,
        ]
      : []),
    ...(config.ringAssetScale === undefined
      ? []
      : [`${PLAYABLE_MOTION_ATTRIBUTES.ringAssetScale}="${config.ringAssetScale}"`]),
    ...(config.barAssetId
      ? [
          `${PLAYABLE_MOTION_ATTRIBUTES.barAsset}="${escapeAttribute(config.barAssetId)}"`,
        ]
      : []),
    ...(config.barAssetScale === undefined
      ? []
      : [`${PLAYABLE_MOTION_ATTRIBUTES.barAssetScale}="${config.barAssetScale}"`]),
    ...(config.barAssetOffsetX === undefined
      ? []
      : [`${PLAYABLE_MOTION_ATTRIBUTES.barAssetOffsetX}="${config.barAssetOffsetX}"`]),
    ...(config.barAssetOffsetY === undefined
      ? []
      : [`${PLAYABLE_MOTION_ATTRIBUTES.barAssetOffsetY}="${config.barAssetOffsetY}"`]),
    ...(config.barLayer
      ? [`${PLAYABLE_MOTION_ATTRIBUTES.barLayer}="${config.barLayer}"`]
      : []),
    ...(config.swipeAssetId
      ? [
          `${PLAYABLE_MOTION_ATTRIBUTES.swipeAsset}="${escapeAttribute(config.swipeAssetId)}"`,
        ]
      : []),
    ...(config.swipeThumbAssetId
      ? [
          `${PLAYABLE_MOTION_ATTRIBUTES.swipeThumbAsset}="${escapeAttribute(config.swipeThumbAssetId)}"`,
        ]
      : []),
    ...(config.swipeStyle
      ? [`${PLAYABLE_MOTION_ATTRIBUTES.swipeStyle}="${config.swipeStyle}"`]
      : []),
    ...(config.swipeBehavior
      ? [
          `${PLAYABLE_MOTION_ATTRIBUTES.swipeBehavior}="${config.swipeBehavior}"`,
        ]
      : []),
    ...(config.disappearAfterSwipe
      ? [`${PLAYABLE_MOTION_ATTRIBUTES.disappearAfterSwipe}="true"`]
      : []),
    ...(config.ringFill
      ? [`${PLAYABLE_MOTION_ATTRIBUTES.ringFill}="${config.ringFill}"`]
      : []),
    ...(config.ringRotation
      ? [
          `${PLAYABLE_MOTION_ATTRIBUTES.ringRotation}="${config.ringRotation}"`,
        ]
      : []),
    ...(config.feedback
      ? [`${PLAYABLE_MOTION_ATTRIBUTES.feedback}="${config.feedback}"`]
      : []),
    ...(config.buttonShape
      ? [`${PLAYABLE_MOTION_ATTRIBUTES.buttonShape}="${config.buttonShape}"`]
      : []),
    ...(config.buttonTheme
      ? [`${PLAYABLE_MOTION_ATTRIBUTES.buttonTheme}="${config.buttonTheme}"`]
      : []),
    ...(config.buttonVariant
      ? [
          `${PLAYABLE_MOTION_ATTRIBUTES.buttonVariant}="${config.buttonVariant}"`,
        ]
      : []),
    ...(isButtonSound(config.buttonSound)
      ? [`${PLAYABLE_MOTION_ATTRIBUTES.buttonSound}="${config.buttonSound}"`]
      : []),
  ].join(" ");
}
