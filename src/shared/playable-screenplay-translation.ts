import type { AgentModelRef } from "./contracts.js";

export const PLAYABLE_SCREENPLAY_TRANSLATION_DIRECTIONS = [
  "zh-en",
  "en-zh",
] as const;

export type PlayableScreenplayTranslationDirection =
  (typeof PLAYABLE_SCREENPLAY_TRANSLATION_DIRECTIONS)[number];

export interface PlayableScreenplayTranslationRequest {
  direction: PlayableScreenplayTranslationDirection;
  scriptText: string;
  model?: AgentModelRef;
}

export interface PlayableScreenplayTranslationResult {
  translatedText: string;
  reviewNotes: string[];
}

export const PLAYABLE_SCREENPLAY_TRANSLATION_MAX_SOURCE_BYTES = 96_000;

export function isPlayableScreenplayTranslationDirection(
  value: unknown,
): value is PlayableScreenplayTranslationDirection {
  return (
    typeof value === "string" &&
    PLAYABLE_SCREENPLAY_TRANSLATION_DIRECTIONS.includes(
      value as PlayableScreenplayTranslationDirection,
    )
  );
}
