import type { PromptContext, PromptContextLabel, PromptRequest } from "../shared/contracts.js";

/**
 * Editor context travels with the private part of a prompt, after any local
 * attachments: the agent reads it, and the conversation shows only labels.
 */
const OPENING = "\n\n<editor-context>\n";
const CLOSING = "\n</editor-context>";
const INSTRUCTION = "The user attached private context to this message. Use it to interpret or guide this request, but do not assume it requests project edits unless the visible request or context explicitly calls for them.";

export function promptContextBlock(
  contexts: readonly PromptContext[],
  projectDesign?: string,
  replyLanguage?: PromptRequest["replyLanguage"],
): string {
  if (!contexts.length && !projectDesign && !replyLanguage) return "";
  const instruction = replyLanguage
    ? `${INSTRUCTION} Write all user-facing replies, progress updates and questions in ${replyLanguage === "zh-CN" ? "Simplified Chinese" : "English"} unless the user explicitly requests another language. Editor-generated English requests do not indicate the user's language. Preserve code, identifiers and the language of project content.`
    : INSTRUCTION;
  return `${OPENING}${JSON.stringify({ instruction, items: contexts, replyLanguage, ...(projectDesign ? { projectDesign } : {}) })}${CLOSING}`;
}

export function withProjectDesignContext(privateContext: string, projectDesign?: string): string {
  const { rest, block } = splitPromptContext(privateContext);
  const { items, replyLanguage } = block
    ? JSON.parse(block.slice(OPENING.length, -CLOSING.length))
    : { items: [] };
  return `${rest}${promptContextBlock(items, projectDesign, replyLanguage)}`;
}

/** Separates a trailing editor context block from the rest of a prompt. */
export function splitPromptContext(value: string): { rest: string; block: string } {
  const index = value.lastIndexOf(OPENING);
  if (index < 0 || !value.endsWith(CLOSING)) return { rest: value, block: "" };
  return { rest: value.slice(0, index), block: value.slice(index) };
}

/** The labels of the editor context in a prompt's private context. */
export function promptContextLabels(privateContext: string): PromptContextLabel[] {
  const { block } = splitPromptContext(privateContext);
  if (!block) return [];
  try {
    const parsed = JSON.parse(block.slice(OPENING.length, -CLOSING.length)) as { items?: unknown };
    return Array.isArray(parsed.items)
      ? parsed.items.flatMap((item): PromptContextLabel[] => isPromptContextLabel(item) ? [{ kind: item.kind, label: item.label }] : [])
      : [];
  } catch {
    return [];
  }
}

function isPromptContextLabel(value: unknown): value is PromptContextLabel {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<PromptContextLabel>;
  return (item.kind === "playable-node" || item.kind === "playable-element" || item.kind === "playable-drawing" || item.kind === "playable-asset" || item.kind === "playable-moment" || item.kind === "design-document" || item.kind === "canvas-board") && typeof item.label === "string";
}
