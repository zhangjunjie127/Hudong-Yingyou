import type { PlayableAssetType } from "./playable-nodes.js";

/** The built-in film treatment copied into each project's shared stylesheet. */
export const DEFAULT_BACKDROP_OVERLAY = `.backdrop::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(ellipse at center, transparent 45%, rgb(0 0 0 / 0.75) 100%),
    url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)' opacity='0.35'/></svg>");
}`;

export type PlayableSceneAdvanceMode =
  | "auto"
  | "click"
  | "video-end"
  | "manual";

export interface PlayableSceneAdvanceRecommendation {
  mode: PlayableSceneAdvanceMode;
  reason:
    | "script-click"
    | "interactive-content"
    | "single-video"
    | "clickable-media";
}

/** Opening tags that mark the Node's background with `data-media="backdrop"`. */
const BACKDROP_TAG = /<[a-zA-Z][\w-]*\b[^>]*\sdata-media\s*=\s*(?:"backdrop"|'backdrop')[^>]*>/g;
const BACKDROP_ATTRIBUTE = /\sdata-(?:asset|type|loop)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>/]+)/g;
const ASSET_ID_ATTRIBUTE = /\sdata-asset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+))/;
const ASSET_TYPE_ATTRIBUTE = /\sdata-type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+))/;
const LOOP_ATTRIBUTE = /\sdata-loop\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+))/;
const SCENE_ADVANCE_ATTRIBUTE = "data-putenggame-scene-advance";
const SCENE_ADVANCE_VALUES = new Set<PlayableSceneAdvanceMode>([
  "auto",
  "click",
  "video-end",
  "manual",
]);
const SCRIPT_CLICK_HINT =
  /(?:点击|点按|单击|轻触|tap|click)[^\n。！？.!?]{0,18}(?:画面|屏幕|任意处|继续|下一|前进|next|continue)|(?:画面|屏幕|任意处)[^\n。！？.!?]{0,12}(?:点击|点按|单击|tap|click)|(?:点击继续|继续下一节点|点击进入下一|tap to continue|click to continue)/iu;
const SCRIPT_INTERACTION_HINT =
  /(?:选择|选项|操作|长按|滑动|点击按钮|按下按钮|按键|choice|option|hold|swipe)/iu;
const INTERACTIVE_CONTENT =
  /<(?:button|a|input|select|textarea)\b|<[^>]+(?:data-signal|data-putenggame-button-preset)\b|data-putenggame-motion-mode\s*=\s*["']interactive["']|data-kind\s*=\s*["'](?:operation|choice)["']/i;

/** The Node's one background tag, or undefined when there is none or more than one. */
function backdropTag(html: string): RegExpExecArray | undefined {
  const tags = [...html.matchAll(BACKDROP_TAG)];
  return tags.length === 1 ? tags[0] : undefined;
}

function rootTag(html: string): RegExpExecArray | undefined {
  return /<[a-zA-Z][\w:-]*\b[^>]*>/.exec(html) ?? undefined;
}

/** Reads the optional node-level rule for advancing from the scene. */
export function playableSceneAdvanceMode(
  html: string,
): PlayableSceneAdvanceMode | undefined {
  const root = rootTag(html);
  const value = root?.[0].match(
    new RegExp(
      `\\s${SCENE_ADVANCE_ATTRIBUTE}=\\s*(?:"(auto|click|video-end|manual)"|'(auto|click|video-end|manual)'|(auto|click|video-end|manual))(?=\\s|/?>)`,
      "i",
    ),
  );
  const mode = (value?.[1] ?? value?.[2] ?? value?.[3])?.toLowerCase() as
    | PlayableSceneAdvanceMode
    | undefined;
  return mode && SCENE_ADVANCE_VALUES.has(mode) ? mode : undefined;
}

/** Stores or clears a node-level scene-advance rule without changing other markup. */
export function setPlayableSceneAdvanceMode(
  html: string,
  mode: PlayableSceneAdvanceMode | undefined,
): string | undefined {
  const root = rootTag(html);
  if (!root) return undefined;
  const escaped = SCENE_ADVANCE_ATTRIBUTE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const expression = new RegExp(
    `\\s${escaped}(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?`,
    "i",
  );
  let opening = root[0].replace(expression, "");
  if (mode && mode !== "auto") {
    const close = opening.endsWith("/>") ? "/>" : ">";
    opening = `${opening.slice(0, -close.length).trimEnd()} ${SCENE_ADVANCE_ATTRIBUTE}="${mode}"${close}`;
  }
  return `${html.slice(0, root.index)}${opening}${html.slice(root.index + root[0].length)}`;
}

/**
 * Gives the editor a deterministic suggestion. Script wording wins over media
 * heuristics, and scenes with their own controls are left to those controls.
 */
export function recommendPlayableSceneAdvance(
  html: string,
): PlayableSceneAdvanceRecommendation {
  const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  if (SCRIPT_CLICK_HINT.test(text))
    return { mode: "click", reason: "script-click" };
  if (SCRIPT_INTERACTION_HINT.test(text) || INTERACTIVE_CONTENT.test(html))
    return { mode: "manual", reason: "interactive-content" };
  const backdrop = playableBackdropAsset(html);
  if (backdrop?.type === "video")
    return { mode: "video-end", reason: "single-video" };
  return { mode: "click", reason: "clickable-media" };
}

/** Whether a Scene already contains a control or explicit interactive element. */
export function playableHtmlHasInteractiveContent(html: string): boolean {
  return INTERACTIVE_CONTENT.test(html);
}

/**
 * Whether the Node has a background the editor can set, and whether it shows
 * anything yet; undefined when its HTML has no single `.backdrop`.
 */
export function playableBackdrop(html: string): "missing" | "set" | undefined {
  const tag = backdropTag(html);
  if (!tag) return undefined;
  return /\sdata-asset\s*=\s*(?:"[^"]+"|'[^']+'|[^\s"'>/]+)/.test(tag[0]) ? "set" : "missing";
}

/** Returns the exact media Asset the runtime shows in the Node background. */
export function playableBackdropAsset(html: string): { assetId: string; type: Extract<PlayableAssetType, "image" | "video"> } | undefined {
  const tag = backdropTag(html);
  if (!tag) return undefined;
  const assetMatch = ASSET_ID_ATTRIBUTE.exec(tag[0]);
  const typeMatch = ASSET_TYPE_ATTRIBUTE.exec(tag[0]);
  const assetId = assetMatch?.[1] ?? assetMatch?.[2] ?? assetMatch?.[3];
  const type = typeMatch?.[1] ?? typeMatch?.[2] ?? typeMatch?.[3];
  if (!assetId || (type !== "image" && type !== "video")) return undefined;
  return { assetId, type };
}

/** Removes the retired loop marker from this Node's background tag. */
export function clearPlayableBackdropLoopSetting(
  html: string,
): string | undefined {
  const tag = backdropTag(html);
  if (!tag) return undefined;
  const current = LOOP_ATTRIBUTE.exec(tag[0]);
  if (!current) return html;
  const opening = `${tag[0].slice(0, current.index)}${tag[0].slice(current.index + current[0].length)}`;
  return `${html.slice(0, tag.index)}${opening}${html.slice(tag.index + tag[0].length)}`;
}

/**
 * Points the Node's background at another Asset by setting `data-asset` and
 * `data-type` on its `.backdrop`, which `showBackdrop()` in the Project Style
 * shows. Undefined when the HTML has no single background to set.
 */
export function setPlayableBackdrop(
  html: string,
  assetId: string,
  type: Extract<PlayableAssetType, "image" | "video">,
): string | undefined {
  const tag = backdropTag(html);
  if (!tag) return undefined;
  const bare = tag[0].replace(BACKDROP_ATTRIBUTE, "");
  const close = bare.endsWith("/>") ? "/>" : ">";
  const opening = `${bare.slice(0, -close.length).trimEnd()} data-asset="${escapeAttribute(assetId)}" data-type="${type}"${close}`;
  return `${html.slice(0, tag.index)}${opening}${html.slice(tag.index + tag[0].length)}`;
}

/**
 * Takes the Asset off the Node's background by removing `data-asset` and
 * `data-type` from its `.backdrop`, which stays for the next one. Undefined
 * when the HTML has no single background.
 */
export function clearPlayableBackdrop(html: string): string | undefined {
  const tag = backdropTag(html);
  if (!tag) return undefined;
  return `${html.slice(0, tag.index)}${tag[0].replace(BACKDROP_ATTRIBUTE, "")}${html.slice(tag.index + tag[0].length)}`;
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
