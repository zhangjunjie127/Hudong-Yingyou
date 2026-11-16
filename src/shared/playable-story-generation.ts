import type { PlayableStoryTree } from "./playable-story-tree.js";

export const PLAYABLE_STORY_SOURCE_MAX_BYTES = 1_000_000;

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
    originalNovel?: string;
  };
}

export type PlayableStoryCreationMaterialsReview = Pick<
  PlayableStoryCreationResult,
  "materials" | "savedFiles"
>;

export type PlayableStoryCreationSource =
  | { kind: "brief"; instruction: string }
  | { kind: "novel"; text: string; fileName: string };
