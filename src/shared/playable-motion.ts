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

export type PlayableMotionMode = "interactive" | "visual";
export type PlayableNoInputMode = "continue" | "wait";
export type PlayableSwipeBehavior = "one-way" | "two-way";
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

export const PLAYABLE_BUTTON_PRESS_EFFECTS = [
  {
    id: "green-particle-burst",
    labelKey: "playableWorkbench.greenParticleBurst",
    defaultColor: "#a2ff32",
  },
  {
    id: "click-ripple",
    labelKey: "playableWorkbench.clickRipple",
    defaultColor: "#ffffff",
  },
  {
    id: "star-twinkle",
    labelKey: "playableWorkbench.starTwinkle",
    defaultColor: "#fff2a6",
  },
  {
    id: "gold-star-burst",
    labelKey: "playableWorkbench.goldStarBurst",
    defaultColor: "#ffd166",
  },
  {
    id: "electric-spark",
    labelKey: "playableWorkbench.electricSpark",
    defaultColor: "#53b8ff",
  },
  {
    id: "soft-glow-ring",
    labelKey: "playableWorkbench.softGlowRing",
    defaultColor: "#a9dcff",
  },
  {
    id: "confetti-burst",
    labelKey: "playableWorkbench.confettiBurst",
    defaultColor: "#ff6f91",
  },
  {
    id: "heart-burst",
    labelKey: "playableWorkbench.heartBurst",
    defaultColor: "#ff6b9a",
  },
  {
    id: "magic-rune",
    labelKey: "playableWorkbench.magicRune",
    defaultColor: "#b99aff",
  },
] as const;
export type PlayableButtonPressEffect =
  (typeof PLAYABLE_BUTTON_PRESS_EFFECTS)[number]["id"];
export const PLAYABLE_BUTTON_PRESS_EFFECT_DEFAULT_COLOR = "#a2ff32";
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
  swipeAssetId?: string;
  swipeStyle?: "base" | "floating";
  swipeBehavior?: PlayableSwipeBehavior;
  disappearAfterSwipe?: boolean;
  ringFill?: "deplete" | "reveal";
  ringRotation?: "clockwise" | "counterclockwise" | "none";
  pressEffect?: PlayableButtonPressEffect;
  effectColor?: string;
  effectAnchorX?: number;
  effectAnchorY?: number;
  effectOffsetX?: number;
  effectOffsetY?: number;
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
  swipeStyle: "data-putenggame-motion-swipe-style",
  swipeBehavior: "data-putenggame-motion-swipe-behavior",
  disappearAfterSwipe: "data-putenggame-motion-disappear-after-swipe",
  ringFill: "data-putenggame-motion-ring-fill",
  ringRotation: "data-putenggame-motion-ring-rotation",
  pressEffect: "data-putenggame-motion-press-effect",
  effectColor: "data-putenggame-motion-effect-color",
  effectAnchorX: "data-putenggame-motion-effect-anchor-x",
  effectAnchorY: "data-putenggame-motion-effect-anchor-y",
  effectOffsetX: "data-putenggame-motion-effect-offset-x",
  effectOffsetY: "data-putenggame-motion-effect-offset-y",
  feedback: "data-putenggame-motion-feedback",
  buttonShape: "data-putenggame-button-shape",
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

const PLAYABLE_MOTION_PAUSE_EVENT = "putenggame:motion-pause";
const PLAYABLE_MOTION_RESUME_EVENT = "putenggame:motion-resume";
const PLAYABLE_MOTION_SUCCESS_EVENT = "putenggame:motion-success";
export const PLAYABLE_MOTION_TIMING_UPDATE_EVENT =
  "putenggame:motion-timing-update";
export const PLAYABLE_MOTION_HOLDING_ATTRIBUTE =
  "data-putenggame-motion-holding";
const PLAYABLE_MULTI_CLICK_GAP_MS = 600;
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

export function parsePlayableMotionConfig(
  element: Pick<HTMLElement, "getAttribute">,
): PlayableMotionConfig | undefined {
  const kind = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind);
  const mode = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.mode);
  const duration = Number(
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
  const pressEffect = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.pressEffect,
  );
  const effectColor = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.effectColor,
  );
  const effectAnchorXValue = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.effectAnchorX,
  );
  const effectAnchorYValue = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.effectAnchorY,
  );
  const effectAnchorX =
    effectAnchorXValue === null ? undefined : Number(effectAnchorXValue);
  const effectAnchorY =
    effectAnchorYValue === null ? undefined : Number(effectAnchorYValue);
  const effectOffsetXValue = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.effectOffsetX,
  );
  const effectOffsetYValue = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.effectOffsetY,
  );
  const effectOffsetX =
    effectOffsetXValue === null ? undefined : Number(effectOffsetXValue);
  const effectOffsetY =
    effectOffsetYValue === null ? undefined : Number(effectOffsetYValue);
  const feedback = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.feedback,
  );
  const buttonShape = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.buttonShape,
  );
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
    (pressEffect !== null &&
      !PLAYABLE_BUTTON_PRESS_EFFECTS.some(
        (effect) => effect.id === pressEffect,
      )) ||
    (effectColor !== null && !/^#[\da-f]{6}$/i.test(effectColor)) ||
    (effectAnchorXValue !== null &&
      (!Number.isInteger(effectAnchorX) ||
        effectAnchorX! < 0 ||
        effectAnchorX! > 100)) ||
    (effectAnchorYValue !== null &&
      (!Number.isInteger(effectAnchorY) ||
        effectAnchorY! < 0 ||
        effectAnchorY! > 100)) ||
    (effectOffsetXValue !== null &&
      (!Number.isInteger(effectOffsetX) ||
        effectOffsetX! < -500 ||
        effectOffsetX! > 500)) ||
    (effectOffsetYValue !== null &&
      (!Number.isInteger(effectOffsetY) ||
        effectOffsetY! < -500 ||
        effectOffsetY! > 500)) ||
    (feedback !== null &&
      !PLAYABLE_BUTTON_FEEDBACKS.includes(
        feedback as PlayableButtonFeedback,
      )) ||
    (buttonShape !== null &&
      buttonShape !== "rectangle" &&
      buttonShape !== "circle") ||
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
    ...(pressEffect
      ? { pressEffect: pressEffect as PlayableButtonPressEffect }
      : {}),
    ...(effectColor ? { effectColor: effectColor.toLowerCase() } : {}),
    ...(effectAnchorX === undefined ? {} : { effectAnchorX }),
    ...(effectAnchorY === undefined ? {} : { effectAnchorY }),
    ...(effectOffsetX === undefined ? {} : { effectOffsetX }),
    ...(effectOffsetY === undefined ? {} : { effectOffsetY }),
    ...(feedback
      ? {
          feedback: feedback as PlayableButtonFeedback,
        }
      : {}),
    ...(buttonShape
      ? { buttonShape: buttonShape as "rectangle" | "circle" }
      : {}),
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
): string {
  if (!element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset))
    return String(scale);
  const assetScale = playableButtonAssetScales(element);
  return formatScaleAxes(
    scale * (assetScale.x / 100),
    scale * (assetScale.y / 100),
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
  for (const [attribute, value] of Object.entries(updates)) {
    if (!/^data-[a-z0-9-]+$/.test(attribute)) return undefined;
    const escapedName = attribute.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const expression = new RegExp(
      `\\s${escapedName}(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?`,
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
  }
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
  const buttonShape =
    config?.buttonShape ??
    (config?.kind === "progress-ring" ||
    config?.kind === "swipe-button" ||
    config?.feedback === "bounce-hover-press"
      ? "circle"
      : "rectangle");
  const shape =
    isRippleHint
      ? "width:2.2cqw;height:2.2cqw;min-width:0;min-height:0;padding:0;border-radius:50%;aspect-ratio:1;"
      : buttonShape === "circle"
      ? "width:5em;height:5em;min-width:0;min-height:0;padding:0;border-radius:50%;aspect-ratio:1;"
      : `min-width:14cqw;padding:1cqh 2cqw;border-radius:${PLAYABLE_BUTTON_PRESET_STYLE.borderRadius};`;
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
  const returnShape = buttonAction === "back"
    ? "width:14cqw;height:auto;min-width:0;min-height:0;padding:0;border-radius:0;aspect-ratio:auto;"
    : shape;
  const positionStyle = position
    ? `left:${roundButtonPosition(position.x)}cqw;top:${roundButtonPosition(position.y)}cqh;`
    : "left:50cqw;top:50cqh;";
  const element = `<button id="${id}" type="button" aria-label="${escapeAttribute(buttonText.trim() || label)}"${signal ? ` data-signal="${signal}"` : ""} data-putenggame-button-preset${actionAttribute}${returnVisibilityAttribute}${assetId ? ` ${PLAYABLE_MOTION_ATTRIBUTES.asset}="${escapeAttribute(assetId)}"` : ""}${pressedAssetId ? ` ${PLAYABLE_MOTION_ATTRIBUTES.pressedAsset}="${escapeAttribute(pressedAssetId)}"` : ""}${config ? ` ${motionAttributes(config)}` : ""} style="position:absolute;${positionStyle}transform:translate(-50%,-50%);${returnShape}${presetStyle}font:inherit;${safeFontFamily ? `font-family:${escapeAttribute(safeFontFamily)};` : ""}cursor:pointer">${escapeAttribute(buttonText)}</button>`;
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

export function mountPlayableMotionElement(
  element: HTMLElement,
  context: PlayableNodeContext,
  assetUrl?: string,
  pressedAssetUrl?: string,
  ringAssetUrl?: string,
  barAssetUrl?: string,
  _swipeAssetUrl?: string,
): () => void {
  const cleanups: (() => void)[] = [];
  const config = parsePlayableMotionConfig(element);
  if (config?.buttonShape && config.feedback !== "ripple-hint") {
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
            width: "",
            height: "",
            minWidth: "14cqw",
            minHeight: "",
            padding: "1cqh 2cqw",
            borderRadius: PLAYABLE_BUTTON_PRESET_STYLE.borderRadius,
            aspectRatio: "",
          },
    );
  }
  const assetId = element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset);
  const pressedAssetId = element.getAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.pressedAsset,
  );
  const holdChargePrompt = config?.kind === "hold-charge";
  const idleClickPrompt =
    config?.kind === "button-feedback" &&
    config.feedback === "idle-pulse-hover-press";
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
  if (config) {
    if (config.pressEffect && element.tagName.toLowerCase() === "button")
      cleanups.push(mountPlayableButtonPressEffect(element, config));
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
        ),
      );
    } else if (floatingSwipePrompt || holdChargePrompt || idleClickPrompt) {
      cleanups.push(
        mountPlayableFeedback(
          element,
          false,
          true,
          idleClickPrompt,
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
        ),
      );
  }
  return () => cleanups.reverse().forEach((cleanup) => cleanup());
}

function mountPlayableRippleHint(element: HTMLElement): () => void {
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
      border: "0.14cqw solid currentColor",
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

function mountPlayableButtonPressEffect(
  element: HTMLElement,
  config: PlayableMotionConfig,
): () => void {
  const view = element.ownerDocument.defaultView;
  const host = element.ownerDocument.body;
  if (!view || !host || !config.pressEffect) return () => {};

  const bursts = new Set<HTMLElement>();
  const animations = new Set<Animation>();
  const timers = new Set<number>();
  let currentBurstAnimations: Animation[] | undefined;
  const now = () => view.performance.now();
  let lastPointerAt = Number.NEGATIVE_INFINITY;
  let lastKeyboardAt = Number.NEGATIVE_INFINITY;

  const animate = (
    target: HTMLElement,
    frames: Keyframe[],
    options: KeyframeAnimationOptions,
  ) => {
    const animation = target.animate(frames, options);
    animations.add(animation);
    currentBurstAnimations?.push(animation);
  };

  const play = () => {
    if (
      view.matchMedia?.("(prefers-reduced-motion: reduce)").matches ||
      (element instanceof view.HTMLButtonElement && element.disabled) ||
      element.getAttribute("aria-disabled") === "true"
    )
      return;

    const anchorX = config.effectAnchorX ?? 50;
    const anchorY = config.effectAnchorY ?? 50;
    const effectColor =
      config.effectColor ??
      PLAYABLE_BUTTON_PRESS_EFFECTS.find(
        (effect) => effect.id === config.pressEffect,
      )?.defaultColor ??
      PLAYABLE_BUTTON_PRESS_EFFECT_DEFAULT_COLOR;
    const colorWithAlpha = (alpha: number) => {
      const red = Number.parseInt(effectColor.slice(1, 3), 16);
      const green = Number.parseInt(effectColor.slice(3, 5), 16);
      const blue = Number.parseInt(effectColor.slice(5, 7), 16);
      return `rgba(${red},${green},${blue},${alpha})`;
    };
    const rect = element.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height, 48);
    const radius = Math.min(Math.max(size * 1.3, 58), 320);
    const particleCount = Math.min(
      64,
      Math.max(16, Math.round((16 * size) / 48)),
    );
    const burst = element.ownerDocument.createElement("span");
    burst.dataset.putenggameParticleBurst = config.pressEffect!;
    burst.setAttribute("aria-hidden", "true");
    Object.assign(burst.style, {
      position: "fixed",
      left: `${rect.left + (rect.width * anchorX) / 100 + (config.effectOffsetX ?? 0)}px`,
      top: `${rect.top + (rect.height * anchorY) / 100 + (config.effectOffsetY ?? 0)}px`,
      width: "0",
      height: "0",
      overflow: "visible",
      pointerEvents: "none",
      zIndex: "2147483647",
      contain: "layout style",
    });
    host.append(burst);
    bursts.add(burst);
    const burstAnimations: Animation[] = [];
    currentBurstAnimations = burstAnimations;

    const addPart = (styles: Partial<CSSStyleDeclaration>) => {
      const part = element.ownerDocument.createElement("span");
      Object.assign(part.style, {
        position: "absolute",
        left: "0",
        top: "0",
        display: "block",
        pointerEvents: "none",
        ...styles,
      });
      burst.append(part);
      return part;
    };

    const makeRing = (delay: number, color: string, width: number) => {
      const ringSize = 24;
      const ring = addPart({
        width: `${ringSize}px`,
        height: `${ringSize}px`,
        marginLeft: `${-ringSize / 2}px`,
        marginTop: `${-ringSize / 2}px`,
        boxSizing: "border-box",
        border: `${width}px solid ${color}`,
        borderRadius: "50%",
        boxShadow: `0 0 ${width * 5}px ${color}`,
        opacity: "0",
      });
      animate(
        ring,
        [
          { opacity: 0, transform: "scale(.18)" },
          { opacity: 0.92, offset: 0.14, transform: "scale(.46)" },
          { opacity: 0.48, offset: 0.46, transform: "scale(1.55)" },
          { opacity: 0, transform: "scale(3.2)" },
        ],
        {
          duration: 690,
          delay,
          easing: "cubic-bezier(.12,.72,.24,1)",
          fill: "both",
        },
      );
    };

    const scheduleCleanup = (duration: number) => {
      currentBurstAnimations = undefined;
      const timer = view.setTimeout(() => {
        burst.remove();
        bursts.delete(burst);
        timers.delete(timer);
        for (const animation of burstAnimations) animations.delete(animation);
      }, duration);
      timers.add(timer);
    };
    const starClip =
      "polygon(50% 0,61% 36%,100% 50%,61% 64%,50% 100%,39% 64%,0 50%,39% 36%)";

    if (config.pressEffect !== "green-particle-burst") {
      if (config.pressEffect === "click-ripple") {
        makeRing(0, effectColor, 2);
        makeRing(90, colorWithAlpha(0.55), 1);
      } else if (
        config.pressEffect === "star-twinkle" ||
        config.pressEffect === "gold-star-burst"
      ) {
        const count = config.pressEffect === "star-twinkle" ? 8 : 12;
        for (let index = 0; index < count; index += 1) {
          const angle = (Math.PI * 2 * index) / count;
          const distance =
            config.pressEffect === "star-twinkle"
              ? radius * 0.58
              : radius * (0.68 + (index % 3) * 0.12);
          const star = addPart({
            width: `${config.pressEffect === "star-twinkle" ? 8 : 11}px`,
            height: `${config.pressEffect === "star-twinkle" ? 8 : 11}px`,
            marginLeft: "-5px",
            marginTop: "-5px",
            background: effectColor,
            clipPath: starClip,
            filter: `drop-shadow(0 0 5px ${colorWithAlpha(0.9)})`,
            opacity: "0",
          });
          animate(
            star,
            config.pressEffect === "star-twinkle"
              ? [
                  {
                    opacity: 0,
                    transform: `translate(${Math.cos(angle) * distance}px,${Math.sin(angle) * distance}px) scale(.2) rotate(-25deg)`,
                  },
                  {
                    opacity: 1,
                    offset: 0.38,
                    transform: `translate(${Math.cos(angle) * distance}px,${Math.sin(angle) * distance}px) scale(1) rotate(0deg)`,
                  },
                  {
                    opacity: 0,
                    transform: `translate(${Math.cos(angle) * distance}px,${Math.sin(angle) * distance}px) scale(.2) rotate(25deg)`,
                  },
                ]
              : [
                  { opacity: 0, transform: "translate(0,0) scale(.2)" },
                  {
                    opacity: 1,
                    offset: 0.18,
                    transform: `translate(${Math.cos(angle) * distance * 0.24}px,${Math.sin(angle) * distance * 0.24}px) scale(1.25)`,
                  },
                  {
                    opacity: 0,
                    transform: `translate(${Math.cos(angle) * distance}px,${Math.sin(angle) * distance}px) scale(.15) rotate(45deg)`,
                  },
                ],
            {
              duration: config.pressEffect === "star-twinkle" ? 620 : 690,
              delay: (index % 4) * 35,
              easing: "cubic-bezier(.16,.78,.24,1)",
              fill: "both",
            },
          );
        }
      } else if (config.pressEffect === "electric-spark") {
        for (let index = 0; index < 12; index += 1) {
          const angle = (Math.PI * 2 * index) / 12;
          const length = 14 + (index % 3) * 5;
          const spark = addPart({
            width: `${length}px`,
            height: "2px",
            marginTop: "-1px",
            borderRadius: "2px",
            background: effectColor,
            boxShadow: `0 0 7px 2px ${colorWithAlpha(0.85)}`,
            transformOrigin: "left center",
            opacity: "0",
          });
          animate(
            spark,
            [
              { opacity: 0, transform: `rotate(${angle}rad) scaleX(.1)` },
              {
                opacity: 1,
                offset: 0.2,
                transform: `rotate(${angle}rad) translateX(5px) scaleX(1)`,
              },
              {
                opacity: 0,
                transform: `rotate(${angle}rad) translateX(${radius * 0.62}px) scaleX(.35)`,
              },
            ],
            {
              duration: 450 + (index % 4) * 40,
              delay: (index % 5) * 12,
              easing: "cubic-bezier(.15,.72,.22,1)",
              fill: "both",
            },
          );
        }
      } else if (config.pressEffect === "soft-glow-ring") {
        makeRing(0, colorWithAlpha(0.8), 3);
        const glow = addPart({
          width: "64px",
          height: "64px",
          marginLeft: "-32px",
          marginTop: "-32px",
          borderRadius: "50%",
          background: `radial-gradient(circle, ${colorWithAlpha(0.32)} 0%, ${colorWithAlpha(0.13)} 42%, transparent 72%)`,
          filter: "blur(3px)",
          opacity: "0",
        });
        animate(
          glow,
          [
            { opacity: 0, transform: "scale(.3)" },
            { opacity: 0.9, offset: 0.25, transform: "scale(1)" },
            { opacity: 0, transform: "scale(2.3)" },
          ],
          { duration: 760, easing: "ease-out", fill: "both" },
        );
      } else if (config.pressEffect === "confetti-burst") {
        for (let index = 0; index < 18; index += 1) {
          const angle = (Math.PI * 2 * index) / 18;
          const distance = radius * (0.55 + (index % 4) * 0.12);
          const size = 4 + (index % 3) * 2;
          const confetti = addPart({
            width: `${size}px`,
            height: `${size * 1.55}px`,
            marginLeft: `${-size / 2}px`,
            marginTop: `${-size / 2}px`,
            borderRadius: "1px",
            background: index % 4 === 0 ? "#fff" : effectColor,
            boxShadow: `0 0 4px ${colorWithAlpha(0.65)}`,
            opacity: "0",
          });
          animate(
            confetti,
            [
              {
                opacity: 0,
                transform: "translate(0,0) rotate(0deg) scale(.3)",
              },
              {
                opacity: 1,
                offset: 0.18,
                transform: `translate(${Math.cos(angle) * distance * 0.3}px,${Math.sin(angle) * distance * 0.25}px) rotate(100deg) scale(1)`,
              },
              {
                opacity: 0,
                transform: `translate(${Math.cos(angle) * distance}px,${Math.sin(angle) * distance + 28}px) rotate(${250 + index * 17}deg) scale(.6)`,
              },
            ],
            {
              duration: 760 + (index % 4) * 35,
              delay: (index % 6) * 15,
              easing: "cubic-bezier(.15,.72,.22,1)",
              fill: "both",
            },
          );
        }
      } else if (config.pressEffect === "heart-burst") {
        const heartClip =
          "polygon(50% 92%,43% 86%,15% 61%,5% 48%,3% 35%,8% 22%,19% 15%,31% 16%,40% 24%,50% 35%,60% 24%,69% 16%,81% 15%,92% 22%,97% 35%,95% 48%,85% 61%,57% 86%)";
        for (let index = 0; index < 9; index += 1) {
          const angle = (Math.PI * 2 * index) / 9 - Math.PI / 2;
          const distance = radius * (0.62 + (index % 3) * 0.1);
          const heart = addPart({
            width: `${9 + (index % 3) * 2}px`,
            height: `${10 + (index % 3) * 2}px`,
            marginLeft: "-5px",
            marginTop: "-5px",
            background: effectColor,
            clipPath: heartClip,
            filter: `drop-shadow(0 0 4px ${colorWithAlpha(0.8)})`,
            opacity: "0",
          });
          animate(
            heart,
            [
              { opacity: 0, transform: "translate(0,0) scale(.3)" },
              {
                opacity: 1,
                offset: 0.2,
                transform: `translate(${Math.cos(angle) * 8}px,${Math.sin(angle) * 8}px) scale(1)`,
              },
              {
                opacity: 0,
                transform: `translate(${Math.cos(angle) * distance}px,${Math.sin(angle) * distance}px) scale(.35) rotate(${(index % 2 ? 1 : -1) * 35}deg)`,
              },
            ],
            {
              duration: 680 + (index % 3) * 40,
              delay: (index % 3) * 22,
              easing: "cubic-bezier(.14,.76,.22,1)",
              fill: "both",
            },
          );
        }
      } else if (config.pressEffect === "magic-rune") {
        const rune = addPart({
          width: "48px",
          height: "48px",
          marginLeft: "-24px",
          marginTop: "-24px",
          border: `1px solid ${effectColor}`,
          borderRadius: "50%",
          boxShadow: `0 0 9px ${colorWithAlpha(0.7)}, inset 0 0 8px ${colorWithAlpha(0.45)}`,
          opacity: "0",
        });
        animate(
          rune,
          [
            { opacity: 0, transform: "scale(.4) rotate(-30deg)" },
            { opacity: 0.95, offset: 0.2, transform: "scale(1) rotate(0deg)" },
            { opacity: 0, transform: "scale(1.8) rotate(80deg)" },
          ],
          { duration: 760, easing: "ease-out", fill: "both" },
        );
        for (let index = 0; index < 8; index += 1) {
          const tick = addPart({
            width: "2px",
            height: `${8 + (index % 2) * 3}px`,
            marginLeft: "-1px",
            marginTop: "-23px",
            background: effectColor,
            boxShadow: `0 0 5px ${colorWithAlpha(0.8)}`,
            transformOrigin: "center 23px",
            opacity: "0",
          });
          const angle = (360 / 8) * index;
          animate(
            tick,
            [
              { opacity: 0, transform: `rotate(${angle}deg) scale(.3)` },
              {
                opacity: 1,
                offset: 0.22,
                transform: `rotate(${angle}deg) scale(1)`,
              },
              {
                opacity: 0,
                transform: `rotate(${angle + 25}deg) scale(.4)`,
              },
            ],
            {
              duration: 690,
              delay: index * 12,
              easing: "ease-out",
              fill: "both",
            },
          );
        }
      }
      scheduleCleanup(1100);
      return;
    }

    makeRing(0, effectColor, 2);
    makeRing(75, colorWithAlpha(0.92), 1.5);

    const hazeSize = 52;
    const haze = addPart({
      width: `${hazeSize}px`,
      height: `${hazeSize}px`,
      marginLeft: `${-hazeSize / 2}px`,
      marginTop: `${-hazeSize / 2}px`,
      borderRadius: "50%",
      background: `radial-gradient(circle, rgba(255,255,255,.9) 0%, ${colorWithAlpha(0.48)} 22%, ${colorWithAlpha(0.12)} 48%, transparent 72%)`,
      filter: "blur(2px)",
      opacity: "0",
    });
    animate(
      haze,
      [
        { opacity: 0, transform: "scale(.24)" },
        { opacity: 0.86, offset: 0.13, transform: "scale(.7)" },
        { opacity: 0, transform: "scale(2.65)" },
      ],
      { duration: 570, easing: "ease-out", fill: "both" },
    );

    for (let index = 0; index < particleCount; index += 1) {
      const angle =
        (Math.PI * 2 * index) / particleCount + (index % 3) * 0.045;
      const distance = radius * (0.75 + ((index * 11) % 17) / 22);
      const particleSize = 2 + (index % 4) * 1.2;
      const particle = addPart({
        width: `${particleSize}px`,
        height: `${particleSize}px`,
        marginLeft: `${-particleSize / 2}px`,
        marginTop: `${-particleSize / 2}px`,
        borderRadius: index % 5 === 0 ? "1px" : "50%",
        background: index % 4 === 0 ? "#fff" : effectColor,
        boxShadow: `0 0 7px 2px ${colorWithAlpha(0.72)}`,
      });
      const travelX = Math.cos(angle) * distance;
      const travelY = Math.sin(angle) * distance;
      animate(
        particle,
        [
          {
            opacity: 0,
            transform: `translate(0,0) scale(.25) rotate(0deg)`,
          },
          {
            opacity: 1,
            offset: 0.16,
            transform: `translate(${travelX * 0.18}px,${travelY * 0.18}px) scale(1) rotate(45deg)`,
          },
          {
            opacity: 0,
            transform: `translate(${travelX}px,${travelY}px) scale(.08) rotate(190deg)`,
          },
        ],
        {
          duration: 520 + (index % 6) * 55,
          delay: (index % 7) * 8,
          easing: "cubic-bezier(.12,.76,.21,1)",
          fill: "both",
        },
      );
    }

    const coreSize = 16;
    const core = addPart({
      width: `${coreSize}px`,
      height: `${coreSize}px`,
      marginLeft: `${-coreSize / 2}px`,
      marginTop: `${-coreSize / 2}px`,
      background: `radial-gradient(circle, #fff 0%, ${colorWithAlpha(0.85)} 34%, ${colorWithAlpha(0.95)} 62%, transparent 76%)`,
      filter: `drop-shadow(0 0 7px ${effectColor}) drop-shadow(0 0 18px ${colorWithAlpha(0.8)})`,
      clipPath:
        "polygon(50% 0,61% 38%,100% 50%,61% 62%,50% 100%,39% 62%,0 50%,39% 38%)",
    });
    animate(
      core,
      [
        { opacity: 0, transform: "scale(.15) rotate(-20deg)" },
        { opacity: 1, offset: 0.18, transform: "scale(1.25) rotate(0deg)" },
        { opacity: 0, transform: "scale(2.2) rotate(28deg)" },
      ],
      { duration: 390, easing: "cubic-bezier(.16,.8,.24,1)", fill: "both" },
    );

    scheduleCleanup(900);
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.isPrimary === false || event.button !== 0) return;
    lastPointerAt = now();
    play();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.repeat || (event.key !== "Enter" && event.key !== " ")) return;
    lastKeyboardAt = now();
    play();
  };
  const onClick = (event: MouseEvent) => {
    if (
      event.detail !== 0 ||
      now() - lastPointerAt < 1000 ||
      now() - lastKeyboardAt < 300
    )
      return;
    play();
  };
  element.addEventListener("pointerdown", onPointerDown, true);
  element.addEventListener("keydown", onKeyDown, true);
  element.addEventListener("click", onClick, true);

  return () => {
    element.removeEventListener("pointerdown", onPointerDown, true);
    element.removeEventListener("keydown", onKeyDown, true);
    element.removeEventListener("click", onClick, true);
    for (const timer of timers) view.clearTimeout(timer);
    for (const animation of animations) animation.cancel();
    for (const burst of bursts) burst.remove();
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
      overflow: "hidden",
      borderRadius: "inherit",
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
  const matchReturnImageAspectRatio = () => {
    if (
      element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction) ===
        "back" &&
      image?.naturalWidth &&
      image.naturalHeight
    )
      element.style.aspectRatio = `${image.naturalWidth} / ${image.naturalHeight}`;
  };
  image?.addEventListener("load", matchReturnImageAspectRatio);
  if (image?.complete) matchReturnImageAspectRatio();
  let pressedLayer: HTMLSpanElement | undefined;
  if (pressedAssetUrl) {
    pressedLayer = element.ownerDocument.createElement("span");
    pressedLayer.dataset.putenggameButtonPressedImage = "";
    Object.assign(pressedLayer.style, {
      position: "absolute",
      inset: "0",
      zIndex: "-1",
      overflow: "hidden",
      borderRadius: "inherit",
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
  let hovered = false;
  let pointerHeld = false;
  let keyboardHeld = false;
  let scaleHeld = false;
  let scaleBeforePress = "";
  const updatePressedState = () => {
    if (!pressedLayer) return;
    const showPressed = hovered || pointerHeld || keyboardHeld;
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
  const onPointerEnter = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    hovered = true;
    updatePressedState();
  };
  const onPointerLeave = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    hovered = false;
    updatePressedState();
  };
  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    const target = event.target;
    const isOver =
      event.composedPath().includes(element) ||
      target === element ||
      (target instanceof view!.Node && element.contains(target));
    if (hovered === isOver) return;
    hovered = isOver;
    updatePressedState();
  };
  const onPointerDown = () => {
    pointerHeld = true;
    updatePressedState();
  };
  const onPointerUp = () => {
    pointerHeld = false;
    updatePressedState();
  };
  const onBlur = () => {
    hovered = false;
    pointerHeld = false;
    keyboardHeld = false;
    updatePressedState();
  };
  const onKeyDown = () => {
    keyboardHeld = true;
    updatePressedState();
  };
  const onKeyUp = () => {
    keyboardHeld = false;
    updatePressedState();
  };
  if (pressedLayer) {
    const existingTransition =
      previous.transition || view?.getComputedStyle(element).transition || "";
    if (existingTransition && !existingTransition.includes("scale"))
      element.style.transition = `${existingTransition}, scale 120ms ease`;
    else if (!existingTransition)
      element.style.transition = "scale 120ms ease";
    element.addEventListener("pointerenter", onPointerEnter);
    element.addEventListener("pointerleave", onPointerLeave);
    element.addEventListener("pointermove", onPointerMove);
    element.addEventListener("pointerdown", onPointerDown, true);
    view?.addEventListener("pointerup", onPointerUp, true);
    view?.addEventListener("pointercancel", onPointerUp, true);
    view?.addEventListener("blur", onBlur);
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
    element.style.borderColor = "transparent";
    element.style.backgroundImage = "none";
    element.style.isolation = "isolate";
    element.style.scale = baseScale || formatScaleAxes(x / 100, y / 100);
  }
  if (view?.getComputedStyle(element).position === "static")
    element.style.position = "relative";
  return () => {
    layer?.remove();
    pressedLayer?.remove();
    image?.removeEventListener("load", matchReturnImageAspectRatio);
    element.removeEventListener("pointerenter", onPointerEnter);
    element.removeEventListener("pointerleave", onPointerLeave);
    element.removeEventListener("pointermove", onPointerMove);
    element.removeEventListener("pointerdown", onPointerDown, true);
    view?.removeEventListener("pointerup", onPointerUp, true);
    view?.removeEventListener("pointercancel", onPointerUp, true);
    view?.removeEventListener("blur", onBlur);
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
  stopOnClick = false,
  idleGlow = false,
  suppressPressScale = false,
): () => void {
  const view = element.ownerDocument.defaultView;
  if (!view) return () => {};
  const previousTransform = element.style.transform;
  const previousTransition = element.style.transition;
  const previousBoxShadow = element.style.boxShadow;
  const previousShape = bounce
    ? {
        width: element.style.width,
        height: element.style.height,
        minWidth: element.style.minWidth,
        padding: element.style.padding,
        borderRadius: element.style.borderRadius,
        aspectRatio: element.style.aspectRatio,
      }
    : undefined;
  if (bounce) {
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
  if (stopOnClick)
    element.addEventListener("click", onClick, true);
  return () => {
    idlePromptDisposed = true;
    element.removeEventListener("pointerenter", enter);
    element.removeEventListener("pointerleave", leave);
    element.removeEventListener("pointermove", move);
    element.removeEventListener("pointerdown", down, true);
    if (stopOnClick) element.removeEventListener("click", onClick, true);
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
  const previousRingShape =
    config.kind === "progress-ring"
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
  if (
    config.kind === "progress-ring" ||
    circularCountdown ||
    circularHoldCharge
  ) {
    if (config.kind === "progress-ring" && resolvedRingAssetUrl) {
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
    const swipeDirection =
      config.interaction === "swipe-right" ||
      config.interaction === "swipe-up" ||
      config.interaction === "swipe-down"
        ? config.interaction
        : "swipe-left";
    const verticalSwipe =
      swipeDirection === "swipe-up" || swipeDirection === "swipe-down";
    const startsAtHighPosition =
      swipeDirection === "swipe-left" || swipeDirection === "swipe-up";
    const twoWaySwipe = config.swipeBehavior === "two-way";
    const rail = element.ownerDocument.createElement("span");
    rail.dataset.putenggameSwipeRail = "";
    Object.assign(rail.style, {
      position: "absolute",
      inset: verticalSwipe ? "4% 12%" : "12% 4%",
      display: "flex",
      alignItems: "center",
      justifyContent: "flex-end",
      borderRadius: "999px",
      background: "color-mix(in srgb, currentColor 12%, transparent)",
      boxSizing: "border-box",
      overflow: "hidden",
      visibility: floatingSwipe ? "hidden" : "visible",
    });
    const thumb = element.ownerDocument.createElement("span");
    thumb.dataset.putenggameSwipeThumb = "";
    Object.assign(thumb.style, {
      position: "absolute",
      left: verticalSwipe
        ? "50%"
        : `${twoWaySwipe ? 50 : startsAtHighPosition ? 88 : 12}%`,
      top: verticalSwipe
        ? `${twoWaySwipe ? 50 : startsAtHighPosition ? 88 : 12}%`
        : "50%",
      width: "22%",
      aspectRatio: "1",
      display: "grid",
      placeItems: "center",
      borderRadius: "50%",
      background: "color-mix(in srgb, currentColor 90%, white)",
      color: "currentColor",
      boxShadow: "0 0.15em 0.45em rgba(0, 0, 0, .28)",
      transform: "translate(-50%, -50%)",
      transition: "left 140ms ease-out, top 140ms ease-out",
      boxSizing: "border-box",
      visibility: floatingSwipe ? "hidden" : "visible",
    });
    rail.append(thumb);
    track.append(rail);
  } else {
    const rail = element.ownerDocument.createElement("span");
    Object.assign(rail.style, {
      position: "absolute",
      left: "8%",
      right: "8%",
      bottom: "0.2em",
      height: config.kind === "countdown" ? "8%" : "0.18em",
      borderRadius: "999px",
      background: resolvedBarAssetUrl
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
      background: resolvedBarAssetUrl ? "transparent" : "currentColor",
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
  let pausedAt = element.closest("[data-putenggame-awaiting-input]")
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
  const swipeDirection =
    config.interaction === "swipe-right" ||
    config.interaction === "swipe-up" ||
    config.interaction === "swipe-down"
      ? config.interaction
      : "swipe-left";
  const verticalSwipe =
    swipeDirection === "swipe-up" || swipeDirection === "swipe-down";
  const twoWaySwipe = config.swipeBehavior === "two-way";
  const swipePositionProperty = verticalSwipe ? "top" : "left";
  const swipeStartPosition =
    twoWaySwipe
      ? 50
      : swipeDirection === "swipe-left" || swipeDirection === "swipe-up"
        ? 88
        : 12;
  let swipeStartPositionValue = swipeStartPosition;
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
  const setRingProgress = (progress: number) => {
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
    if (signal && context.navigation.connected(signal))
      void context.navigation.emit(signal).catch(() => {});
  };
  const finish = () => {
    if (finished) return;
    finished = true;
    setHolding(false);
    if (config.mode === "visual") emit(config.signal);
    else if (config.timeoutSignal && context.navigation.connected(config.timeoutSignal))
      void context.navigation.fail(config.timeoutSignal).catch(() => {});
  };
  const succeed = () => {
    if (finished) return;
    finished = true;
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
    const stage = element.closest<HTMLElement>(
      "[data-putenggame-awaiting-input]",
    );
    if (stage || element.hasAttribute("data-playable-timing-hidden")) {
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
    if (
      pausedAt !== undefined &&
      !element.closest("[data-putenggame-awaiting-input]") &&
      !element.hasAttribute("data-playable-timing-hidden")
    ) {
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
    const railRect = swipeRail?.getBoundingClientRect();
    const railSize = verticalSwipe ? railRect?.height ?? 0 : railRect?.width ?? 0;
    const progress = Math.min(
      1,
      distance / (config.interaction === "swipe-any" ? swipeTravelDistance() : 40),
    );
    if (swipeThumb) {
      const movement =
        railSize > 0 ? (distance / railSize) * 100 : progress * 76;
      const sign = twoWaySwipe
        ? (verticalSwipe ? dy : dx) >= 0
          ? 1
          : -1
        : swipeDirection === "swipe-right" || swipeDirection === "swipe-down"
          ? 1
          : -1;
      swipeThumb.style[swipePositionProperty] = `${Math.min(
        88,
        Math.max(12, swipeStartPositionValue + sign * movement),
      )}%`;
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
    if (
      canComplete &&
      swipeDistance >=
        (expected === "swipe-any"
          ? swipeTravelDistance()
          : endpoint?.distance ?? 40)
    ) {
      succeed();
    }
    floatingPointerStartCenter = undefined;
  };
  const pointerCancel = () => {
    if (floatingSwipe)
      setFloatingSwipeOffset(
        floatingPointerStartOffsetX,
        floatingPointerStartOffsetY,
      );
    pointerStart = undefined;
    pointerPressedAt = undefined;
    floatingPointerStartCenter = undefined;
  };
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
  }

  return () => {
    view.cancelAnimationFrame(frame);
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
    ...(config.pressEffect
      ? [
          `${PLAYABLE_MOTION_ATTRIBUTES.pressEffect}="${config.pressEffect}"`,
        ]
      : []),
    ...(config.effectColor
      ? [
          `${PLAYABLE_MOTION_ATTRIBUTES.effectColor}="${config.effectColor}"`,
        ]
      : []),
    ...(config.effectAnchorX === undefined
      ? []
      : [
          `${PLAYABLE_MOTION_ATTRIBUTES.effectAnchorX}="${config.effectAnchorX}"`,
        ]),
    ...(config.effectAnchorY === undefined
      ? []
      : [
          `${PLAYABLE_MOTION_ATTRIBUTES.effectAnchorY}="${config.effectAnchorY}"`,
        ]),
    ...(config.effectOffsetX
      ? [
          `${PLAYABLE_MOTION_ATTRIBUTES.effectOffsetX}="${config.effectOffsetX}"`,
        ]
      : []),
    ...(config.effectOffsetY
      ? [
          `${PLAYABLE_MOTION_ATTRIBUTES.effectOffsetY}="${config.effectOffsetY}"`,
        ]
      : []),
    ...(config.feedback
      ? [`${PLAYABLE_MOTION_ATTRIBUTES.feedback}="${config.feedback}"`]
      : []),
    ...(config.buttonShape
      ? [`${PLAYABLE_MOTION_ATTRIBUTES.buttonShape}="${config.buttonShape}"`]
      : []),
  ].join(" ");
}
