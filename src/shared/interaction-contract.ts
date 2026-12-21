export const STORY_FORMS = ["single-episode", "serial"] as const;
export type StoryForm = (typeof STORY_FORMS)[number];
export const DEFAULT_STORY_FORM: StoryForm = "serial";

export function effectiveStoryForm(form?: StoryForm): StoryForm {
  return form ?? DEFAULT_STORY_FORM;
}

export const INTERACTION_KINDS = ["choice", "operation"] as const;
export type InteractionKind = (typeof INTERACTION_KINDS)[number];

export const INTERACTION_GESTURES = [
  "click",
  "swipe",
  "hold",
  "drag",
  "text-input",
  "double-click",
  "multi-click",
  "timed-operation",
  "other",
] as const;
export type InteractionGesture = (typeof INTERACTION_GESTURES)[number];

export const INTERACTION_ORIGINS = ["explicit", "inferred", "manual"] as const;
export type InteractionOrigin = (typeof INTERACTION_ORIGINS)[number];

export const INTERACTION_STATUSES = ["confirmed", "candidate", "rejected"] as const;
export type InteractionStatus = (typeof INTERACTION_STATUSES)[number];

export const INTERACTION_CONSEQUENCES = ["in-scene", "route", "ending", "unresolved"] as const;
export type InteractionConsequence = (typeof INTERACTION_CONSEQUENCES)[number];

export interface InteractionParams {
  durationSeconds?: number;
  timeoutSeconds?: number;
  direction?: "left" | "right" | "up" | "down";
  requiredCount?: number;
}

export interface InteractionRecord {
  id: string;
  kind: InteractionKind;
  text: string;
  origin: InteractionOrigin;
  status: InteractionStatus;
  gestures: InteractionGesture[];
  params?: InteractionParams;
  consequence: InteractionConsequence;
  targetRef?: string;
  confidence: number;
}

/** Narrative brackets stay prose even when they contain an action-looking word. */
export const NARRATIVE_BRACKET_RE =
  /^【\s*(?:闪回|闪出|回忆|结束回忆|转场|切镜|切换|黑屏|白屏|字幕|旁白|画外音|音效|背景音|配乐|特写|近景|远景|全景|空镜|慢镜头|定格|时间|地点|人物|主线|汇合|汇合回[^】]*|结局|结尾|剧终|终|完|尾声|序幕|楔子|彩蛋|片头|片尾|第[一二三四五六七八九十\d]+[场集幕章](?:[（(][^）)]*[）)])?|分支[^】]*|选项)\s*】$/u;

export const EXPLICIT_OPERATION_PREFIX_RE =
  /^(?:[△▲]\s*)?(?:按钮|操作|互动|QTE)(?:\s*[A-Z]?\d+|\s*[一二三四五六七八九十]+)?\s*[:：]/iu;

const INTERACTION_BRACKET_PREFIX_RE =
  /^(?:操作|互动|按钮|QTE|点击|点按|单击|轻触|长按|按住|持续按|滑动|滑屏|划动|拖动|拖拽|输入|连点|双击|限时|倒计时)/iu;

const INTERACTION_CANDIDATE_RE =
  /(?:点击|点按|单击|轻触|长按|按住|持续按|滑动|滑屏|划动|拖动|拖拽|输入|填空|密码|连点|双击|限时|倒计时|QTE)/iu;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Only an explicit marker or a leading action bracket is treated as an operation. */
export function isExplicitInteractionLine(line: string): boolean {
  const trimmed = line.trim();
  if (EXPLICIT_OPERATION_PREFIX_RE.test(trimmed)) return true;
  const withoutActionPrefix = trimmed.replace(/^[△▲]\s*/u, "");
  if (NARRATIVE_BRACKET_RE.test(withoutActionPrefix)) return false;
  const bracket = withoutActionPrefix.match(/^(?:【([^】]+)】|\{([^}]+)\}|｛([^｝]+)｝)/u);
  if (!bracket) return false;
  const content = (bracket[1] ?? bracket[2] ?? bracket[3] ?? "").trim();
  return INTERACTION_BRACKET_PREFIX_RE.test(content) ||
    /^(?:操作|互动|按钮|QTE)\s*[:：]/iu.test(content);
}

/** A plausible interaction verb in prose becomes a review candidate, never a runtime operation. */
export function hasInteractionCandidate(line: string): boolean {
  return INTERACTION_CANDIDATE_RE.test(line) && !isExplicitInteractionLine(line);
}

export function interactionGestures(text: string): InteractionGesture[] {
  const gestures = new Set<InteractionGesture>();
  if (/连点|连击|点击\s*\d+\s*次/iu.test(text)) gestures.add("multi-click");
  if (/双击/iu.test(text)) gestures.add("double-click");
  if (/长按|按住|持续按/iu.test(text)) gestures.add("hold");
  if (/滑动|滑屏|划动/iu.test(text)) gestures.add("swipe");
  if (/拖动|拖拽/iu.test(text)) gestures.add("drag");
  if (/输入|填空|密码/iu.test(text)) gestures.add("text-input");
  if (/限时|倒计时|QTE/iu.test(text)) gestures.add("timed-operation");
  if (/点击|点按|单击|轻触/iu.test(text)) gestures.add("click");
  if (!gestures.size) gestures.add("other");
  return [...gestures];
}

export function interactionParams(text: string): InteractionParams | undefined {
  const params: InteractionParams = {};
  const timeout = Number(/(\d+(?:\.\d+)?)\s*秒\s*(?:内|之内)/iu.exec(text)?.[1]);
  if (Number.isFinite(timeout) && timeout > 0) params.timeoutSeconds = timeout;
  const holdDuration = Number(
    /(?:长按|按住|持续按)[^，。；,;]{0,16}?(\d+(?:\.\d+)?)\s*(?:秒|s)/iu.exec(text)?.[1],
  );
  if (Number.isFinite(holdDuration) && holdDuration > 0) params.durationSeconds = holdDuration;
  const direction = /向左|左滑/u.test(text)
    ? "left"
    : /向右|右滑/u.test(text)
      ? "right"
      : /向上|上滑/u.test(text)
        ? "up"
        : /向下|下滑/u.test(text)
          ? "down"
          : undefined;
  if (direction) params.direction = direction;
  const count = Number(/(\d+)\s*次/iu.exec(text)?.[1]);
  if (Number.isFinite(count) && count > 0) params.requiredCount = count;
  return Object.keys(params).length ? params : undefined;
}

export function interactionTargetRef(text: string): string | undefined {
  return /(?:→|->|后续接)\s*(\d+\s*[-－—]\s*\d+\s*[a-z]?)/iu
    .exec(text)?.[1]
    ?.replace(/\s/gu, "");
}

export function createInteractionRecord(input: {
  id: string;
  kind: InteractionKind;
  text: string;
  explicit: boolean;
}): InteractionRecord {
  const gestures = interactionGestures(input.text);
  const targetRef = interactionTargetRef(input.text);
  const params = interactionParams(input.text);
  const consequence: InteractionConsequence = targetRef
    ? "route"
    : input.kind === "choice"
      ? "unresolved"
      : /结局|失败展示/u.test(input.text)
        ? "ending"
        : "in-scene";
  return {
    id: input.id,
    kind: input.kind,
    text: input.text,
    origin: input.explicit ? "explicit" : "inferred",
    status: input.explicit ? "confirmed" : "candidate",
    gestures,
    ...(params ? { params } : {}),
    consequence,
    ...(targetRef ? { targetRef } : {}),
    confidence: input.explicit ? 1 : 0.6,
  };
}

export function isInteractionRecord(value: unknown): value is InteractionRecord {
  if (!isRecord(value)) return false;
  if (typeof value.id !== "string" || value.id.length > 160) return false;
  if (!INTERACTION_KINDS.includes(value.kind as InteractionKind)) return false;
  if (typeof value.text !== "string" || value.text.length > 20_000) return false;
  if (!INTERACTION_ORIGINS.includes(value.origin as InteractionOrigin)) return false;
  if (!INTERACTION_STATUSES.includes(value.status as InteractionStatus)) return false;
  if (!INTERACTION_CONSEQUENCES.includes(value.consequence as InteractionConsequence)) return false;
  if (typeof value.confidence !== "number" || !Number.isFinite(value.confidence)) return false;
  if (!Array.isArray(value.gestures) ||
      !value.gestures.every((gesture) => INTERACTION_GESTURES.includes(gesture as InteractionGesture))) return false;
  if (value.targetRef !== undefined &&
      (typeof value.targetRef !== "string" || value.targetRef.length > 40)) return false;
  if (value.params === undefined) return true;
  if (!isRecord(value.params)) return false;
  const params = value.params;
  for (const key of ["durationSeconds", "timeoutSeconds", "requiredCount"] as const) {
    if (params[key] !== undefined &&
        (typeof params[key] !== "number" || !Number.isFinite(params[key]))) return false;
  }
  return params.direction === undefined ||
    ["left", "right", "up", "down"].includes(String(params.direction));
}
