import type { ParseKeys } from "i18next";
import { t } from "./i18n.js";

export const WRITING_GUIDE_ANSWER_KEYS = [
  "genre",
  "premise",
  "protagonist",
  "tone",
  "scope",
  "branching",
] as const;

export type WritingGuideAnswerKey = (typeof WRITING_GUIDE_ANSWER_KEYS)[number];
type RemovedWritingGuideAnswerKey = "visualStyle" | "platform" | "aspectRatio" | "resolution";

export interface WritingGuideDraft {
  stage: "questions" | "review";
  step: number;
  answers: Partial<Record<WritingGuideAnswerKey, string>>;
  revision: string;
  refinedBrief?: string;
  submitted?: boolean;
  orderVersion?: 3;
}

interface PersistedWritingGuideDraft extends Omit<WritingGuideDraft, "answers" | "orderVersion"> {
  answers: Partial<Record<WritingGuideAnswerKey | RemovedWritingGuideAnswerKey, string>>;
  orderVersion?: 1 | 2 | 3;
}

export function createWritingGuideDraft(): WritingGuideDraft {
  return { stage: "questions", step: 0, answers: {}, revision: "", orderVersion: 3 };
}

export function isWritingGuideDraft(value: unknown): value is PersistedWritingGuideDraft {
  const legacy = isRecord(value) && value.orderVersion !== 3;
  const answerKeys: readonly string[] = legacy
    ? [...WRITING_GUIDE_ANSWER_KEYS, "visualStyle", "platform", "aspectRatio", "resolution"]
    : WRITING_GUIDE_ANSWER_KEYS;
  const maxSteps = legacy ? 10 : WRITING_GUIDE_ANSWER_KEYS.length;
  if (!isRecord(value) || (value.stage !== "questions" && value.stage !== "review")
    || !Number.isInteger(value.step) || (value.step as number) < 0
    || (value.step as number) >= maxSteps
    || !isRecord(value.answers) || typeof value.revision !== "string"
    || value.revision.length > 4_000
    || (value.orderVersion !== undefined && value.orderVersion !== 1 && value.orderVersion !== 2 && value.orderVersion !== 3)
    || (value.submitted !== undefined && typeof value.submitted !== "boolean")
    || (value.refinedBrief !== undefined && (typeof value.refinedBrief !== "string" || value.refinedBrief.length > 24_000))) return false;
  return Object.entries(value.answers).every(([key, answer]) => (
    answerKeys.includes(key)
      && typeof answer === "string"
      && answer.length <= 4_000
  ));
}

export function normalizeWritingGuideDraft(draft: PersistedWritingGuideDraft): WritingGuideDraft {
  if (draft.orderVersion === 3) {
    return { ...draft, answers: retainedAnswers(draft.answers), orderVersion: 3 };
  }
  const oldOrder: readonly (WritingGuideAnswerKey | RemovedWritingGuideAnswerKey)[] = draft.orderVersion === 2
    ? ["genre", "premise", "protagonist", "tone", "scope", "branching", "visualStyle", "platform", "aspectRatio", "resolution"]
    : ["genre", "premise", "protagonist", "tone", "scope", "branching", "platform", "aspectRatio", "resolution", "visualStyle"];
  const removedQuestion = draft.stage === "questions" && !WRITING_GUIDE_ANSWER_KEYS.includes(oldOrder[draft.step]! as WritingGuideAnswerKey);
  const refinedBrief = draft.refinedBrief === undefined ? undefined : removeRemovedBriefLines(draft.refinedBrief);
  return {
    ...draft,
    stage: draft.stage === "review" || removedQuestion ? "review" : "questions",
    step: draft.stage === "review" || removedQuestion ? WRITING_GUIDE_ANSWER_KEYS.length - 1 : draft.step,
    answers: retainedAnswers(draft.answers),
    ...(refinedBrief === undefined ? {} : { refinedBrief }),
    orderVersion: 3,
  };
}

export function writingGuideAnswerLabel(key: WritingGuideAnswerKey, answer: string): string {
  if (answer === "__ai__") return t("composer.writingGuide.aiChoice");
  if (answer.startsWith("custom:")) return answer.slice("custom:".length).trim();
  return writingGuideText(`composer.writingGuide.options.${key}.${answer}`, answer);
}

export function writingGuideBrief(answers: WritingGuideDraft["answers"]): string {
  return WRITING_GUIDE_ANSWER_KEYS
    .filter((key) => answers[key])
    .map((key) => `${writingGuideText(`composer.writingGuide.fields.${key}`, key)}：${writingGuideAnswerLabel(key, answers[key]!)}`)
    .join("\n");
}

/** Start the guide in the normal conversation, carrying forward an unfinished form. */
export function writingGuideChatPrompt(draft?: WritingGuideDraft): string {
  const brief = draft && !draft.submitted
    ? (draft.refinedBrief ?? writingGuideBrief(draft.answers)).trim()
    : "";
  const revision = draft && !draft.submitted ? draft.revision.trim() : "";
  return [
    t("composer.writingGuide.chatStart"),
    ...(brief ? [`${t("composer.writingGuide.previousBrief")}：\n${brief}`] : []),
    ...(revision ? [`${t("composer.writingGuide.previousRevision")}：\n${revision}`] : []),
  ].join("\n\n");
}

export function writingGuideText(key: string, fallback = key): string {
  return String(t(key as ParseKeys, { defaultValue: fallback }));
}

export function writingGuideErrorMessage(cause: unknown): string {
  const detail = cause instanceof Error ? cause.message : String(cause);
  if (detail === "Failed to fetch") return t("composer.writingGuide.requestFailed");
  if (detail === "No language model is configured") return t("composer.writingGuide.modelUnavailable");
  return detail;
}

export function writingGuideRefinementInstruction(currentBrief: string, revision: string): string {
  return [
    "Revise only the creative brief below. Apply the user's requested changes, preserve every other confirmed requirement, and do not begin writing the novel or screenplay, create files, or modify the project.",
    "Return the complete updated brief in the same language as the brief. Do not add unsupported story facts. If a request conflicts with a confirmed requirement, preserve the requirement and state the conflict briefly in the brief.",
    "<confirmed-brief>",
    currentBrief.trim(),
    "</confirmed-brief>",
    "<requested-change>",
    revision.trim(),
    "</requested-change>",
  ].join("\n\n");
}

export function confirmedWritingPrompt(brief: string, additionalPrompt = ""): string {
  return [
    writingGuideText("composer.writingGuide.confirmedRequest"),
    `${writingGuideText("composer.writingGuide.confirmedBrief")}：\n${brief.trim()}`,
    ...(additionalPrompt.trim()
      ? [`${writingGuideText("composer.writingGuide.additionalRequirements")}：\n${additionalPrompt.trim()}`]
      : []),
  ].join("\n\n");
}

export function writingGuideDisplayMessage(message: string): string {
  const brief = /<approved-creative-brief>\s*([\s\S]*?)\s*<\/approved-creative-brief>/u.exec(message);
  if (!brief) return message;
  const additional = /<additional-user-requirements>\s*([\s\S]*?)\s*<\/additional-user-requirements>/u.exec(message);
  return confirmedWritingPrompt(brief[1] ?? "", additional?.[1] ?? "");
}

function removeRemovedBriefLines(brief: string): string {
  return brief
    .split(/\r?\n/u)
    .filter((line) => !/^\s*(?:[-*]\s*)?(?:视频风格|目标平台|画面比例|清晰度|visual style|target platform|aspect ratio|resolution)\s*[:：]/iu.test(line))
    .join("\n")
    .trim();
}

function retainedAnswers(
  answers: PersistedWritingGuideDraft["answers"],
): WritingGuideDraft["answers"] {
  return Object.fromEntries(WRITING_GUIDE_ANSWER_KEYS
    .filter((key) => typeof answers[key] === "string")
    .map((key) => [key, answers[key]])) as WritingGuideDraft["answers"];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
