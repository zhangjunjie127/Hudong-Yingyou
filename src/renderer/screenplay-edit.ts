import {
  PLAYABLE_STORY_MAX_SECTIONS,
  fingerprint,
  isPlayableStoryTree,
  parseScreenplayText,
  playableStoryTreeSections,
  reconcilePlayableStoryTree,
  type PlayableStoryTree,
  type PlayableStoryTreeDiff,
  type PlayableStoryTreeWarning,
} from "../shared/playable-story-tree.js";

export type ScreenplayEditError = "no-scenes" | "scene-limit" | "invalid-tree";

export type ScreenplayEditPreview =
  | { ok: false; error: ScreenplayEditError }
  | { ok: true; tree: PlayableStoryTree; diff: PlayableStoryTreeDiff; warnings: PlayableStoryTreeWarning[] };

/** Builds a preview without mutating or saving the current project. */
export function previewScreenplayEdit(current: PlayableStoryTree, text: string): ScreenplayEditPreview {
  const parsed = parseScreenplayText(text.split(/\r?\n/u), current.source?.fileName ?? "screenplay.txt");
  if (parsed.warnings.includes("no-scenes")) return { ok: false, error: "no-scenes" };
  parsed.tree.source = {
    fileName: current.source?.fileName ?? "screenplay.txt",
    fingerprint: fingerprint(text),
    screenplayText: text,
  };
  if (playableStoryTreeSections(parsed.tree).length > PLAYABLE_STORY_MAX_SECTIONS) {
    return { ok: false, error: "scene-limit" };
  }
  const { tree, diff } = reconcilePlayableStoryTree(current, parsed.tree);
  if (playableStoryTreeSections(tree).length > PLAYABLE_STORY_MAX_SECTIONS) {
    return { ok: false, error: "scene-limit" };
  }
  if (!isPlayableStoryTree(tree)) return { ok: false, error: "invalid-tree" };
  return { ok: true, tree, diff, warnings: parsed.warnings };
}
