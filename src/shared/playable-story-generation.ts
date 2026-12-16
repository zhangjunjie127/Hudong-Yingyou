import { fingerprint, formatPlayableScreenplayText, type PlayableStoryTree } from "./playable-story-tree.js";

export const PLAYABLE_STORY_SOURCE_MAX_BYTES = 1_000_000;
export const SCREENPLAY_CONTINUATION_REQUEST = "I want to continue the interactive screenplay in this project";

function legacyScreenplayOverviewFingerprint(tree: PlayableStoryTree): string {
  const sectionIds = tree.chapters.flatMap((chapter) =>
    chapter.episodes.flatMap((episode) =>
      episode.sections.filter((section) => !section.sourceRemoved).map((section) => section.id),
    ),
  );
  return `v2-${fingerprint(JSON.stringify([formatPlayableScreenplayText(tree), sectionIds]))}`;
}

export function screenplayOverviewFingerprint(tree: PlayableStoryTree): string {
  // Tree normalization can change node presentation without changing the imported source.
  if (tree.source?.screenplayText?.trim()) return `v4-${fingerprint(tree.source.screenplayText)}`;
  return legacyScreenplayOverviewFingerprint(tree);
}

export function screenplayOverviewMatchesCurrentSource(tree: PlayableStoryTree): boolean {
  const savedFingerprint = tree.overview?.sourceFingerprint;
  if (!savedFingerprint) return false;
  return savedFingerprint === screenplayOverviewFingerprint(tree) ||
    (Boolean(tree.source?.screenplayText?.trim()) && savedFingerprint === legacyScreenplayOverviewFingerprint(tree));
}

export interface PlayableStoryCharacter {
  name: string;
  role: string;
  description: string;
}

export interface PlayableNovelBranchPlan {
  branchOptionCounts: number[];
  convergenceCount: number;
}

export interface PlayableStoryMaterials {
  sourceNovel: string;
  outline: string;
  characters: PlayableStoryCharacter[];
  sourceFileName: string;
  branchPointCount: number;
  branchCount: number;
}

export interface PlayableStoryCreationResult {
  tree: PlayableStoryTree;
  revision: string;
  creationId: string;
  materials: PlayableStoryMaterials;
  savedFiles: {
    novel: string;
    storyBible: string;
  };
}

export type PlayableStoryCreationMaterialsReview = Pick<
  PlayableStoryCreationResult,
  "materials" | "savedFiles"
>;

export type PlayableStoryCreationSource = { kind: "brief"; instruction: string };
