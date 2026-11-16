import { fingerprint } from "./playable-story-tree.js";
import type {
  PlayableStoryTreeCanvasSnapshot,
  PlayableStoryTreeSection,
} from "./playable-story-tree.js";

export interface PlayableStoryTreeContentSync {
  html: string;
  beats: NonNullable<PlayableStoryTreeCanvasSnapshot["beats"]>;
  changed: boolean;
  editedBeatIds: string[];
}

export function removePlayableStoryTreeContent(
  html: string,
  sectionId: string,
  previousSection: PlayableStoryTreeSection | undefined,
  previousSnapshots: NonNullable<PlayableStoryTreeCanvasSnapshot["beats"]> = [],
  confirmEditedBeats = false,
): PlayableStoryTreeContentSync {
  let nextHtml = html;
  let changed = false;
  const editedBeatIds: string[] = [];
  const snapshots = new Map(previousSnapshots.map((item) => [item.id, item]));
  const retainedSnapshots = new Map<string, string>();

  for (const beat of previousSection?.beats ?? []) {
    const live = findBeat(nextHtml, beat.id);
    const baseline = snapshots.get(beat.id);
    if (!live) continue;
    if (baseline && fingerprint(live.markup) !== baseline.signature) {
      editedBeatIds.push(beat.id);
      if (!confirmEditedBeats) {
        retainedSnapshots.set(beat.id, baseline.signature);
        continue;
      }
    }
    nextHtml = replaceRange(nextHtml, live.start, live.end, "");
    changed = true;
  }

  const panel = findPanel(nextHtml, sectionId);
  if (
    panel &&
    !nextHtml.slice(panel.contentStart, panel.closeStart).trim()
  ) {
    nextHtml = replaceRange(nextHtml, panel.start, panel.end, "");
    changed = true;
  }

  return {
    html: nextHtml,
    beats: [...retainedSnapshots].map(([id, signature]) => ({ id, signature })),
    changed,
    editedBeatIds: [...new Set(editedBeatIds)],
  };
}

function findBeat(
  html: string,
  id: string,
): { start: number; end: number; markup: string } | undefined {
  const marker = escapeAttribute(id);
  const expression = new RegExp(
    `<p\\b(?=[^>]*\\bdata-putenggame-story-tree-beat-id=(["'])${escapeRegExp(marker)}\\1)[^>]*>[\\s\\S]*?<\\/p\\s*>`,
    "i",
  );
  const match = expression.exec(html);
  if (!match || match.index === undefined) return undefined;
  return {
    start: match.index,
    end: match.index + match[0].length,
    markup: match[0],
  };
}

function findPanel(
  html: string,
  sectionId: string,
): { start: number; contentStart: number; closeStart: number; end: number } | undefined {
  const marker = escapeRegExp(escapeAttribute(sectionId));
  const opening = new RegExp(
    `<section\\b(?=[^>]*\\bdata-putenggame-story-tree-content=(["'])${marker}\\1)[^>]*>`,
    "i",
  ).exec(html);
  if (!opening || opening.index === undefined) return undefined;
  const closeStart = html.indexOf("</section", opening.index + opening[0].length);
  if (closeStart < 0) return undefined;
  const closing = /<\/section\s*>/i.exec(html.slice(closeStart));
  if (!closing || closing.index === undefined) return undefined;
  return {
    start: opening.index,
    contentStart: opening.index + opening[0].length,
    closeStart,
    end: closeStart + closing.index + closing[0].length,
  };
}

function replaceRange(html: string, start: number, end: number, value: string): string {
  return `${html.slice(0, start)}${value}${html.slice(end)}`;
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
