import { playableStoryTreeExitLabel, resolveExplicitScreenplayRoutes } from "./playable-story-tree-routes.js";
import { affectionCharacterId } from "./playable-affection.js";
import {
  createInteractionRecord,
  hasInteractionCandidate,
  isExplicitInteractionLine,
  isInteractionRecord,
  type InteractionRecord,
  type InteractionKind,
} from "./interaction-contract.js";

export type PlayableStoryTreeBeatKind =
  | "plot"
  | "operation"
  | "state"
  | "choice";

export type PlayableScreenplayDraftMode = "draft" | "continue" | "revise";

export interface PlayableScreenplayDraft {
  sectionId: string;
  baseScriptText: string;
  scriptText: string;
  beats: PlayableStoryTreeBeat[];
  detectedChoices: number;
  detectedOperations: number;
}

export type PlayableStoryTreeAffectionTrigger =
  | "choice"
  | "scene-enter"
  | "scene-end";

export interface PlayableStoryTreeAffectionChange {
  characterId: string;
  characterName: string;
  delta: number;
  trigger: PlayableStoryTreeAffectionTrigger;
  sourceText: string;
  threshold?: number;
}

export interface PlayableStoryTreeAffectionCondition {
  characterId: string;
  characterName: string;
  operator: ">=" | ">" | "=" | "<" | "<=";
  value: number;
  sourceText: string;
}

export interface PlayableStoryTreeBeat {
  id: string;
  kind: PlayableStoryTreeBeatKind;
  text: string;
  affection?: PlayableStoryTreeAffectionChange;
  interaction?: InteractionRecord;
}

export interface PlayableStoryTreeBeatGroup {
  kind: PlayableStoryTreeBeatKind;
  beats: PlayableStoryTreeBeat[];
}

export interface PlayableStoryTreeSourceSnapshot {
  heading: string;
  body: string;
  title: string;
  beats: PlayableStoryTreeBeat[];
}

export interface PlayableStoryTreePendingSource {
  heading: string;
  body: string;
  title: string;
  autoTitleBase?: string;
  beats: PlayableStoryTreeBeat[];
}

export interface PlayableStoryTreeCanvasSnapshot {
  title: string;
  affectionConfigSignature?: string;
  exits: Array<{
    id: string;
    label: string;
    targetSectionId: string;
  }>;
  removedExitTargetIds?: string[];
  beats?: Array<{
    id: string;
    signature: string;
  }>;
  storyButtons?: Array<{
    signal: string;
    beatId?: string;
    signature: string;
  }>;
}

export interface PlayableStoryTreeSection {
  id: string;
  episodeNumber: number;
  sceneNumber: number;
  sceneSuffix?: string;
  title: string;
  autoTitleBase?: string;
  kind: "scene" | "branch" | "merge" | "ending";
  objective: string;
  prerequisite: string;
  beats: PlayableStoryTreeBeat[];
  affectionChanges?: PlayableStoryTreeAffectionChange[];
  scriptText: string;
  sourceManaged?: boolean;
  sourceSnapshot: PlayableStoryTreeSourceSnapshot;
  analysisFingerprint?: string;
  sourcePending?: PlayableStoryTreePendingSource;
  sourceRemoved?: boolean;
  canvasNodeId?: string;
  canvasSnapshot?: PlayableStoryTreeCanvasSnapshot;
}

export interface PlayableStoryTreeEpisode {
  id: string;
  number: number;
  title: string;
  sourceTitle?: string;
  sourceHeading?: string;
  sections: PlayableStoryTreeSection[];
}

export interface PlayableStoryTreeChapter {
  id: string;
  title: string;
  sourceTitle?: string;
  sourceHeading?: string;
  episodes: PlayableStoryTreeEpisode[];
}

export interface PlayableStoryTreeLink {
  id: string;
  fromSectionId: string;
  toSectionId: string;
  label: string;
  status: "confirmed" | "suggested";
  affectionConditions?: PlayableStoryTreeAffectionCondition[];
  sourceSnapshot?: {
    fromSectionId: string;
    toSectionId: string;
    label: string;
    status?: "confirmed" | "suggested";
    affectionConditions?: PlayableStoryTreeAffectionCondition[];
  };
}

export interface PlayableStoryTreeWorldProfile {
  timeAndPlace: string;
  socialOrder: string;
  rules: string[];
  stakes: string[];
}

export interface PlayableStoryTreeNarrativeProfile {
  perspective: string;
  timeStructure: string;
  informationRelease: string;
  rhythmTone: string;
}

export interface PlayableStoryTreeCoreElements {
  characters: string[];
  scenes: string[];
  props: string[];
  characterLooks: Array<{ characterName: string; outfit: string }>;
}

export interface PlayableStoryTreeCoreElementOccurrences {
  characters: Array<{ name: string; appearances: number }>;
  scenes: Array<{ name: string; appearances: number }>;
  props: Array<{ name: string; appearances: number }>;
  characterLooks: Array<{ characterName: string; outfit: string }>;
}

export interface PlayableStoryTreeRemovedCoreElements {
  characters: string[];
  scenes: string[];
  props: string[];
  characterLooks: Array<{ characterName: string; outfit: string }>;
}

export interface PlayableStoryTreeOverview {
  sourceFingerprint: string;
  wholeStorySummaryVersion?: number;
  goalSummaryVersion?: number;
  world: string;
  worldSummary?: string;
  worldProfile?: PlayableStoryTreeWorldProfile;
  outline: string;
  plotSummary?: string;
  characters: Array<{ name: string; role: string; description: string }>;
  characterGroups?: Array<{
    name: string;
    category: "protagonist" | "supporting" | "extra" | "unknown";
  }>;
  props: string[];
  scenes?: string[];
  sceneGroups?: Array<{ name: string; location: string }>;
  coreElements?: PlayableStoryTreeCoreElements;
  coreElementOccurrences?: PlayableStoryTreeCoreElementOccurrences;
  conflicts?: string[];
  conflictSummary?: string[];
  clueSummary?: string[];
  narrativeRuleSummary?: string[];
  endingSummary?: string[];
  clues?: string[];
  narrativeRules?: string[];
  endings?: string[];
  genres?: string[];
  narrativeStyle?: string;
  narrativeSummary?: string;
  narrativeProfile?: PlayableStoryTreeNarrativeProfile;
  interactionExperience?: string[];
  coreGoal?: string;
  sideGoals?: string[];
  evidence?: Array<{
    sectionId: string;
    label: string;
    claim: string;
    quote: string;
    matched: boolean;
    theme?: "world" | "characters" | "conflicts" | "plot" | "turning" | "clues" | "other";
    kind?: "source" | "inference";
  }>;
  characterReview?: {
    totalPairs: number;
    comparisons: Array<{
      name: string;
      leftSectionId: string;
      rightSectionId: string;
      leftLabel: string;
      rightLabel: string;
      status: "possible" | "inconclusive" | "no-obvious-conflict";
      reason: string;
    }>;
  };
}

export interface PlayableStoryTreeOverviewDraft {
  sourceFingerprint: string;
  model?: { provider: string; id: string };
  status: "running" | "failed";
  error?: string;
  failedChunkLabel?: string;
  parts: Array<{
    id: string;
    label: string;
    overview: PlayableStoryTreeOverview;
    evidence: NonNullable<PlayableStoryTreeOverview["evidence"]>;
  }>;
}

export interface PlayableStoryTree {
  version: 1;
  overview?: PlayableStoryTreeOverview;
  overviewDraft?: PlayableStoryTreeOverviewDraft;
  removedCoreElements?: PlayableStoryTreeRemovedCoreElements;
  source?: {
    fileName: string;
    fingerprint: string;
    screenplayText?: string;
  };
  chapters: PlayableStoryTreeChapter[];
  links: PlayableStoryTreeLink[];
}

export interface ParsedPlayableStoryTree {
  tree: PlayableStoryTree;
  warnings: PlayableStoryTreeWarning[];
}

export type PlayableStoryTreeWarning =
  | "no-scenes"
  | "unnamed-chapter";

export interface PlayableStoryTreeDiff {
  added: string[];
  changed: string[];
  unchanged: string[];
  removed: string[];
  changedLinks: string[];
}

export interface PlayableStoryTreeCanvasStatus {
  pendingRemovalNodeIds: string[];
  pendingGenerationCount: number;
}

export interface PlayableStoryTreeCanvasEdge {
  sourceNodeId: string;
  sourceSignalId: string;
  targetNodeId: string;
}

const MAX_CHAPTERS = 100;
const MAX_EPISODES = 1_000;
const MAX_SECTIONS = 500;
const MAX_LINKS = 2_000;
const MAX_SCRIPT_TEXT = 1_000_000;
const MAX_SCENE_TITLE_LENGTH = 120;
export const PLAYABLE_STORY_MAX_SECTIONS = MAX_SECTIONS;

export function playableStoryTreeSections(
  tree: PlayableStoryTree,
): PlayableStoryTreeSection[] {
  return tree.chapters.flatMap((chapter) =>
    chapter.episodes.flatMap((episode) => episode.sections),
  );
}

export function playableStoryTreeSectionIsEnding(
  section: PlayableStoryTreeSection,
  canvasEndingNodeIds?: ReadonlySet<string>,
  finalActiveSectionId?: string,
): boolean {
  return (
    section.kind === "ending" ||
    (!section.sourceRemoved && section.id === finalActiveSectionId) ||
    Boolean(
      section.canvasNodeId &&
        canvasEndingNodeIds?.has(section.canvasNodeId),
    )
  );
}

/**
 * Puts each chapter's episodes in the order of their numbers, keeping the relative order of episodes that share
 * one, so a screenplay whose headings arrived out of sequence still reads as numbered episodes.
 */
export function sortPlayableStoryTreeEpisodes(tree: PlayableStoryTree): PlayableStoryTree {
  let moved = false;
  const chapters = tree.chapters.map((chapter) => {
    const episodes = [...chapter.episodes].sort((left, right) => left.number - right.number);
    if (episodes.every((episode, index) => episode === chapter.episodes[index])) return chapter;
    moved = true;
    return { ...chapter, episodes };
  });
  return moved ? { ...tree, chapters } : tree;
}

export function disambiguatePlayableStoryTreeEpisodeTitles(
  episode: PlayableStoryTreeEpisode,
): PlayableStoryTreeEpisode {
  const groups = new Map<string, number[]>();
  const reservedTitles = new Set<string>();
  for (const [index, section] of episode.sections.entries()) {
    if (section.sourceRemoved) continue;
    const base = section.autoTitleBase ?? section.title;
    const key = normalizeSceneTitle(base);
    groups.set(key, [...(groups.get(key) ?? []), index]);
    reservedTitles.add(key);
  }

  const assignedTitles = new Set<string>();
  const sections = episode.sections.map((section, index) => {
    if (section.sourceRemoved) return section;
    const base = section.autoTitleBase ?? section.title;
    const group = groups.get(normalizeSceneTitle(base)) ?? [];
    if (group.length > 1) {
      let suffix = 1;
      let title = suffixedSceneTitle(base, suffix);
      while (
        reservedTitles.has(normalizeSceneTitle(title)) ||
        assignedTitles.has(normalizeSceneTitle(title))
      ) {
        suffix += 1;
        title = suffixedSceneTitle(base, suffix);
      }
      assignedTitles.add(normalizeSceneTitle(title));
      if (section.title === title && section.autoTitleBase === base) {
        return section;
      }
      return {
        ...section,
        title,
        autoTitleBase: base,
      };
    }
    if (section.autoTitleBase) {
      const normalized = { ...section, title: base };
      delete normalized.autoTitleBase;
      return normalized;
    }
    assignedTitles.add(normalizeSceneTitle(section.title));
    return section;
  });

  return sections.some((section, index) => section !== episode.sections[index])
    ? { ...episode, sections }
    : episode;
}

function suffixedSceneTitle(base: string, suffix: number): string {
  const marker = `_${suffix}`;
  const prefix = Array.from(base)
    .slice(0, Math.max(1, MAX_SCENE_TITLE_LENGTH - marker.length))
    .join("");
  return `${prefix}${marker}`;
}

export function normalizePlayableStoryTreeSceneTitles(
  tree: PlayableStoryTree,
): { tree: PlayableStoryTree; changed: boolean } {
  let changed = false;
  const chapters = tree.chapters.map((chapter) => {
    const episodes = chapter.episodes.map((episode) => {
      const normalized = disambiguatePlayableStoryTreeEpisodeTitles(episode);
      if (normalized !== episode) changed = true;
      return normalized;
    });
    return episodes.some((episode, index) => episode !== chapter.episodes[index])
      ? { ...chapter, episodes }
      : chapter;
  });

  return {
    tree: changed ? { ...tree, chapters } : tree,
    changed,
  };
}

function normalizeSceneTitle(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase();
}

function hasAutomaticSceneTitleSuffix(
  section: PlayableStoryTreeSection,
): boolean {
  if (
    !section.autoTitleBase ||
    section.autoTitleBase !== section.sourceSnapshot.title
  ) return false;
  const prefix = `${section.autoTitleBase}_`;
  const suffix = section.title.startsWith(prefix)
    ? section.title.slice(prefix.length)
    : "";
  return /^\d+$/u.test(suffix);
}

export function recommendedPlayableStoryTreeNodePreset(
  section: PlayableStoryTreeSection,
): "blank" | "choice" | "ending" | "affection" {
  if (section.affectionChanges?.length || section.beats.some((beat) => beat.affection)) return "affection";
  if (section.kind === "ending") return "ending";
  if (section.beats.some((beat) => beat.kind === "choice")) return "choice";
  return "blank";
}

export function playableStoryTreeAnalysisFingerprint(
  chapter: PlayableStoryTreeChapter,
  episode: PlayableStoryTreeEpisode,
  section: PlayableStoryTreeSection,
): string {
  const index = episode.sections.findIndex((item) => item.id === section.id);
  const source = section.sourcePending ?? {
    heading: section.sourceSnapshot.heading,
    body: section.scriptText,
    title: section.title,
    beats: section.beats,
  };
  return fingerprint(JSON.stringify({
    chapter: { id: chapter.id, title: chapter.title },
    episode: { id: episode.id, number: episode.number, title: episode.title },
    section: {
      id: section.id,
      title: section.title,
      kind: section.kind,
      heading: source.heading,
      body: source.body,
      previous: episode.sections[index - 1]?.id,
      next: episode.sections[index + 1]?.id,
      sourceBeats: source.beats,
    },
  }));
}

export function playableStoryTreeCanvasStatus(
  tree: PlayableStoryTree,
  existingCanvasNodeIds?: ReadonlySet<string>,
): PlayableStoryTreeCanvasStatus {
  const sections = playableStoryTreeSections(tree);
  return {
    pendingRemovalNodeIds: [...new Set(sections
      .filter((section) =>
        section.sourceRemoved &&
        section.canvasNodeId &&
        (!existingCanvasNodeIds || existingCanvasNodeIds.has(section.canvasNodeId)),
      )
      .map((section) => section.canvasNodeId!))],
    pendingGenerationCount: sections.filter(
      (section) =>
        !section.sourceRemoved &&
        (!section.canvasNodeId ||
          (existingCanvasNodeIds && !existingCanvasNodeIds.has(section.canvasNodeId))),
    ).length,
  };
}

/** Marks linked Scenes for detaching while discarding additions that never reached the canvas. */
export function removePlayableStoryTreeChapter(
  tree: PlayableStoryTree,
  chapterId: string,
): PlayableStoryTree {
  const chapter = tree.chapters.find((item) => item.id === chapterId);
  if (!chapter) return tree;
  const removedIds = new Set(
    chapter.episodes.flatMap((episode) =>
      episode.sections.map((section) => section.id),
    ),
  );
  const chapters = tree.chapters.flatMap((item) => {
    const episodes = item.episodes.flatMap((episode) => {
      const sections = episode.sections.flatMap((section) => {
        if (item.id !== chapterId) return [section];
        return section.canvasNodeId
          ? [{ ...section, sourceRemoved: true }]
          : [];
      });
      return sections.length ? [{ ...episode, sections }] : [];
    });
    return episodes.length ? [{ ...item, episodes }] : [];
  });
  return {
    ...tree,
    chapters,
    links: tree.links.filter(
      (link) => !removedIds.has(link.fromSectionId) && !removedIds.has(link.toSectionId),
    ),
  };
}

/** Removes an Episode from the tree while retaining linked Scenes for detaching. */
export function removePlayableStoryTreeEpisode(
  tree: PlayableStoryTree,
  chapterId: string,
  episodeId: string,
): PlayableStoryTree {
  const chapter = tree.chapters.find((item) => item.id === chapterId);
  const episode = chapter?.episodes.find((item) => item.id === episodeId);
  if (!chapter || !episode) return tree;

  const removedIds = new Set(episode.sections.map((section) => section.id));
  const chapters = tree.chapters.map((item) =>
    item.id !== chapterId
      ? item
      : {
          ...item,
          episodes: item.episodes.flatMap((current) => {
            if (current.id !== episodeId) return [current];
            const sections = current.sections.flatMap((section) =>
              section.canvasNodeId
                ? [{ ...section, sourceRemoved: true }]
                : [],
            );
            return sections.length ? [{ ...current, sections }] : [];
          }),
        },
  );
  return {
    ...tree,
    chapters,
    links: tree.links.filter(
      (link) =>
        !removedIds.has(link.fromSectionId) &&
        !removedIds.has(link.toSectionId),
    ),
  };
}

/** Removes a Scene from the tree while retaining linked canvas Nodes for detaching. */
export function removePlayableStoryTreeSection(
  tree: PlayableStoryTree,
  chapterId: string,
  episodeId: string,
  sectionId: string,
): PlayableStoryTree {
  const chapter = tree.chapters.find((item) => item.id === chapterId);
  const episode = chapter?.episodes.find((item) => item.id === episodeId);
  const section = episode?.sections.find((item) => item.id === sectionId);
  if (!chapter || !episode || !section) return tree;

  const chapters = tree.chapters.map((item) =>
    item.id !== chapterId
      ? item
      : {
          ...item,
          episodes: item.episodes.map((current) =>
            current.id !== episodeId
              ? current
              : {
                  ...current,
                  sections: current.sections.flatMap((currentSection) => {
                    if (currentSection.id !== sectionId) return [currentSection];
                    return currentSection.canvasNodeId
                      ? [{ ...currentSection, sourceRemoved: true }]
                      : [];
                  }),
                },
          ),
        },
  );
  return {
    ...tree,
    chapters,
    links: tree.links.filter(
      (link) =>
        link.fromSectionId !== sectionId && link.toSectionId !== sectionId,
    ),
  };
}

/** Removes detached Scene records after sync; their ordinary canvas Nodes remain. */
export function finalizePlayableStoryTreeRemovals(
  tree: PlayableStoryTree,
): PlayableStoryTree {
  const removedIds = new Set(
    playableStoryTreeSections(tree)
      .filter((section) => section.sourceRemoved)
      .map((section) => section.id),
  );
  if (!removedIds.size) return tree;
  const chapters = tree.chapters.flatMap((chapter) => {
    const episodes = chapter.episodes.flatMap((episode) => {
      const sections = episode.sections.filter((section) => !section.sourceRemoved);
      return sections.length ? [{ ...episode, sections }] : [];
    });
    return episodes.length ? [{ ...chapter, episodes }] : [];
  });
  return {
    ...tree,
    chapters,
    links: tree.links.filter(
      (link) => !removedIds.has(link.fromSectionId) && !removedIds.has(link.toSectionId),
    ),
  };
}

function isPlayableStoryTreeOverview(value: unknown): value is PlayableStoryTreeOverview {
  if (!isRecord(value) ||
    !validText(value.sourceFingerprint, 128) ||
    !validText(value.world, 500_000) ||
    !validText(value.outline, 500_000) ||
    !Array.isArray(value.characters) ||
    value.characters.length > 10_000 ||
    !value.characters.every((item) =>
      isRecord(item) &&
      validText(item.name, 120) &&
      validText(item.role, 240) &&
      validText(item.description, 4_000)) ||
    !Array.isArray(value.props) ||
    !isOptionalStringList(value.props, 10_000, 240)) return false;

  for (const key of ["wholeStorySummaryVersion", "goalSummaryVersion"] as const) {
    const version = value[key];
    if (version !== undefined &&
      (!Number.isInteger(version) || (version as number) < 1 || (version as number) > 1_000)) return false;
  }
  for (const key of [
    "worldSummary", "plotSummary", "narrativeStyle", "narrativeSummary", "coreGoal",
  ] as const) {
    if (value[key] !== undefined && !validText(value[key], 500_000)) return false;
  }
  for (const key of [
    "scenes", "conflicts", "conflictSummary", "clueSummary", "narrativeRuleSummary",
    "endingSummary", "clues", "narrativeRules", "endings", "genres",
    "interactionExperience", "sideGoals",
  ] as const) {
    if (value[key] !== undefined &&
      !isOptionalStringList(value[key], 10_000, 4_000)) return false;
  }
  if (value.worldProfile !== undefined &&
    (!isRecord(value.worldProfile) ||
      !validText(value.worldProfile.timeAndPlace, 500_000) ||
      !validText(value.worldProfile.socialOrder, 500_000) ||
      !isOptionalStringList(value.worldProfile.rules, 10_000, 1_000) ||
      !isOptionalStringList(value.worldProfile.stakes, 10_000, 1_000))) return false;
  if (value.narrativeProfile !== undefined &&
    (!isRecord(value.narrativeProfile) ||
      !validText(value.narrativeProfile.perspective, 500_000) ||
      !validText(value.narrativeProfile.timeStructure, 500_000) ||
      !validText(value.narrativeProfile.informationRelease, 500_000) ||
      !validText(value.narrativeProfile.rhythmTone, 500_000))) return false;
  if (value.characterGroups !== undefined &&
    (!Array.isArray(value.characterGroups) || value.characterGroups.length > 10_000 ||
      !value.characterGroups.every((item) =>
        isRecord(item) && validText(item.name, 120) &&
        ["protagonist", "supporting", "extra", "unknown"].includes(String(item.category))))) return false;
  if (value.sceneGroups !== undefined &&
    (!Array.isArray(value.sceneGroups) || value.sceneGroups.length > 10_000 ||
      !value.sceneGroups.every((item) =>
        isRecord(item) && validText(item.name, 240) && validText(item.location, 120)))) return false;
  if (value.coreElements !== undefined && !isPlayableStoryTreeCoreElements(value.coreElements)) return false;
  if (value.coreElementOccurrences !== undefined &&
    !isPlayableStoryTreeCoreElementOccurrences(value.coreElementOccurrences)) return false;
  if (value.evidence !== undefined &&
    (!Array.isArray(value.evidence) || value.evidence.length > 10_000 ||
      !value.evidence.every((item) =>
        isRecord(item) && validText(item.sectionId, 120) &&
        validText(item.label, 1_000) && validText(item.claim, 1_000) &&
        validText(item.quote, 1_000) && typeof item.matched === "boolean" &&
        (item.theme === undefined || ["world", "characters", "conflicts", "plot", "turning", "clues", "other"].includes(String(item.theme))) &&
        (item.kind === undefined || item.kind === "source" || item.kind === "inference")))) return false;
  if (value.characterReview !== undefined &&
    (!isRecord(value.characterReview) ||
      !Number.isInteger(value.characterReview.totalPairs) ||
      (value.characterReview.totalPairs as number) < 0 ||
      !Array.isArray(value.characterReview.comparisons) ||
      value.characterReview.comparisons.length > 2_000 ||
      !value.characterReview.comparisons.every((item) =>
        isRecord(item) && validText(item.name, 120) &&
        validText(item.leftSectionId, 120) && validText(item.rightSectionId, 120) &&
        validText(item.leftLabel, 1_000) && validText(item.rightLabel, 1_000) &&
        validText(item.reason, 1_000) &&
        ["possible", "inconclusive", "no-obvious-conflict"].includes(String(item.status))))) return false;
  return true;
}

function isPlayableStoryTreeOverviewDraft(value: unknown): value is PlayableStoryTreeOverviewDraft {
  if (!isRecord(value) ||
    !validText(value.sourceFingerprint, 128) ||
    (value.status !== "running" && value.status !== "failed") ||
    (value.error !== undefined && !validText(value.error, 2_000)) ||
    (value.failedChunkLabel !== undefined && !validText(value.failedChunkLabel, 1_000)) ||
    (value.model !== undefined &&
      (!isRecord(value.model) || !validText(value.model.provider, 100) ||
        !validText(value.model.id, 200))) ||
    !Array.isArray(value.parts) || value.parts.length > 1_000) return false;
  const ids = new Set<string>();
  return value.parts.every((part) => {
    if (!isRecord(part) || !validText(part.id, 256) || ids.has(part.id) ||
      !validText(part.label, 1_000) ||
      !isPlayableStoryTreeOverview(part.overview) ||
      !Array.isArray(part.evidence) || part.evidence.length > 30 ||
      !part.evidence.every((item) =>
        isRecord(item) && validText(item.sectionId, 120) &&
        validText(item.label, 1_000) && validText(item.claim, 1_000) &&
        validText(item.quote, 1_000) && typeof item.matched === "boolean" &&
        (item.theme === undefined || ["world", "characters", "conflicts", "plot", "turning", "clues", "other"].includes(String(item.theme))) &&
        (item.kind === undefined || item.kind === "source" || item.kind === "inference"))) return false;
    ids.add(part.id);
    return true;
  });
}

function isPlayableStoryTreeCoreElements(value: unknown): value is PlayableStoryTreeCoreElements {
  return isRecord(value) &&
    isOptionalStringList(value.characters, 10_000, 240) &&
    isOptionalStringList(value.scenes, 10_000, 240) &&
    isOptionalStringList(value.props, 10_000, 240) &&
    Array.isArray(value.characterLooks) && value.characterLooks.length <= 10_000 &&
    value.characterLooks.every((item) =>
      isRecord(item) && validText(item.characterName, 120) && validText(item.outfit, 240));
}

function isPlayableStoryTreeCoreElementOccurrences(
  value: unknown,
): value is PlayableStoryTreeCoreElementOccurrences {
  return isRecord(value) &&
    (["characters", "scenes", "props"] as const).every((field) =>
      Array.isArray(value[field]) && value[field].length <= 10_000 &&
      value[field].every((item) =>
        isRecord(item) && validText(item.name, 240) &&
        Number.isInteger(item.appearances) && (item.appearances as number) >= 0 &&
        (item.appearances as number) <= 10_000)) &&
    Array.isArray(value.characterLooks) && value.characterLooks.length <= 10_000 &&
    value.characterLooks.every((item) =>
      isRecord(item) && validText(item.characterName, 120) && validText(item.outfit, 240));
}

function isPlayableStoryTreeRemovedCoreElements(
  value: unknown,
): value is PlayableStoryTreeRemovedCoreElements {
  return isRecord(value) &&
    isOptionalStringList(value.characters, 10_000, 240) &&
    isOptionalStringList(value.scenes, 10_000, 240) &&
    isOptionalStringList(value.props, 10_000, 240) &&
    Array.isArray(value.characterLooks) && value.characterLooks.length <= 10_000 &&
    value.characterLooks.every((item) =>
      isRecord(item) && validText(item.characterName, 120) && validText(item.outfit, 240));
}

function isOptionalStringList(
  value: unknown,
  maxItems: number,
  maxLength: number,
): value is string[] {
  return Array.isArray(value) && value.length <= maxItems &&
    value.every((item) => validText(item, maxLength));
}

export function isPlayableStoryTree(value: unknown): value is PlayableStoryTree {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.chapters) || !Array.isArray(value.links)) {
    return false;
  }
  if (value.chapters.length > MAX_CHAPTERS || value.links.length > MAX_LINKS) return false;
  if (value.overview !== undefined && !isPlayableStoryTreeOverview(value.overview)) return false;
  if (value.overviewDraft !== undefined && !isPlayableStoryTreeOverviewDraft(value.overviewDraft)) return false;
  if (
    value.removedCoreElements !== undefined &&
    !isPlayableStoryTreeRemovedCoreElements(value.removedCoreElements)
  ) return false;
  if (
    value.source !== undefined &&
    (!isRecord(value.source) ||
      typeof value.source.fileName !== "string" ||
      value.source.fileName.length > 240 ||
      typeof value.source.fingerprint !== "string" ||
      value.source.fingerprint.length > 128 ||
      (value.source.screenplayText !== undefined &&
        !validText(value.source.screenplayText, 25_000_000)))
  ) return false;

  let episodeCount = 0;
  let sectionCount = 0;
  const sectionIds = new Set<string>();
  const chapterIds = new Set<string>();
  const episodeIds = new Set<string>();
  for (const chapter of value.chapters) {
    if (
      !isRecord(chapter) ||
      !validText(chapter.id, 120) ||
      chapterIds.has(chapter.id) ||
      !validText(chapter.title, 240) ||
      (chapter.sourceTitle !== undefined && !validText(chapter.sourceTitle, 240)) ||
      (chapter.sourceHeading !== undefined && !validText(chapter.sourceHeading, 2_000)) ||
      !Array.isArray(chapter.episodes)
    ) return false;
    chapterIds.add(chapter.id);
    episodeCount += chapter.episodes.length;
    if (episodeCount > MAX_EPISODES) return false;
    for (const episode of chapter.episodes) {
      if (
        !isRecord(episode) ||
        !validText(episode.id, 120) ||
        episodeIds.has(episode.id) ||
        !Number.isInteger(episode.number) ||
        (episode.number as number) < 0 ||
        !validText(episode.title, 240) ||
        (episode.sourceTitle !== undefined && !validText(episode.sourceTitle, 240)) ||
        (episode.sourceHeading !== undefined && !validText(episode.sourceHeading, 2_000)) ||
        !Array.isArray(episode.sections)
      ) return false;
      episodeIds.add(episode.id);
      sectionCount += episode.sections.length;
      if (sectionCount > MAX_SECTIONS) return false;
      for (const section of episode.sections) {
        if (
          !isStorySection(section) ||
          section.episodeNumber !== episode.number ||
          section.episodeNumber < 0 ||
          section.sceneNumber < 0 ||
          sectionIds.has(section.id)
        ) return false;
        sectionIds.add(section.id);
      }
    }
  }

  const linkIds = new Set<string>();
  for (const link of value.links) {
    if (
      !isRecord(link) ||
      !validText(link.id, 240) ||
      linkIds.has(link.id) ||
      !validText(link.fromSectionId, 120) ||
      !validText(link.toSectionId, 120) ||
      !validText(link.label, 240) ||
      (link.status !== "confirmed" && link.status !== "suggested") ||
      (link.sourceSnapshot !== undefined &&
        (!isRecord(link.sourceSnapshot) ||
          !validText(link.sourceSnapshot.fromSectionId, 120) ||
          !validText(link.sourceSnapshot.toSectionId, 120) ||
          !validText(link.sourceSnapshot.label, 240) ||
          (link.sourceSnapshot.status !== undefined &&
            link.sourceSnapshot.status !== "confirmed" &&
            link.sourceSnapshot.status !== "suggested") ||
          (link.sourceSnapshot.affectionConditions !== undefined &&
            !isAffectionConditionList(link.sourceSnapshot.affectionConditions))))
      || (link.affectionConditions !== undefined && !isAffectionConditionList(link.affectionConditions))
    ) return false;
    linkIds.add(link.id);
    if (!sectionIds.has(link.fromSectionId) || !sectionIds.has(link.toSectionId)) return false;
  }
  return true;
}

function isStorySection(value: unknown): value is PlayableStoryTreeSection {
  if (
    !isRecord(value) ||
    !validText(value.id, 120) ||
    !Number.isInteger(value.episodeNumber) ||
    !Number.isInteger(value.sceneNumber) ||
    (value.sceneSuffix !== undefined && !validText(value.sceneSuffix, 4)) ||
    !validText(value.title, 240) ||
    (value.autoTitleBase !== undefined && !validText(value.autoTitleBase, 240)) ||
    !["scene", "branch", "merge", "ending"].includes(String(value.kind)) ||
    !validText(value.objective, 2_000) ||
    !validText(value.prerequisite, 2_000) ||
    !isBeatList(value.beats) ||
    !validText(value.scriptText, MAX_SCRIPT_TEXT) ||
    !isSourceSnapshot(value.sourceSnapshot)
  ) return false;
  if (value.canvasNodeId !== undefined && !validText(value.canvasNodeId, 120)) return false;
  if (value.analysisFingerprint !== undefined && !validText(value.analysisFingerprint, 128)) return false;
  if (value.sourceManaged !== undefined && typeof value.sourceManaged !== "boolean") return false;
  if (value.affectionChanges !== undefined && !isAffectionChangeList(value.affectionChanges)) return false;
  if (value.canvasSnapshot !== undefined && !isCanvasSnapshot(value.canvasSnapshot)) return false;
  if (value.sourcePending !== undefined && !isPendingSource(value.sourcePending)) return false;
  if (value.sourceRemoved !== undefined && typeof value.sourceRemoved !== "boolean") return false;
  return true;
}

function isSourceSnapshot(value: unknown): value is PlayableStoryTreeSourceSnapshot {
  return isRecord(value) &&
    validText(value.heading, 2_000) &&
    validText(value.body, MAX_SCRIPT_TEXT) &&
    validText(value.title, 240) &&
    isBeatList(value.beats);
}

function isPendingSource(value: unknown): value is PlayableStoryTreePendingSource {
  return isRecord(value) &&
    validText(value.heading, 2_000) &&
    validText(value.body, MAX_SCRIPT_TEXT) &&
    validText(value.title, 240) &&
    (value.autoTitleBase === undefined || validText(value.autoTitleBase, 240)) &&
    isBeatList(value.beats);
}

function isCanvasSnapshot(value: unknown): value is PlayableStoryTreeCanvasSnapshot {
  return isRecord(value) &&
    validText(value.title, 240) &&
    (value.affectionConfigSignature === undefined || validText(value.affectionConfigSignature, 128)) &&
    Array.isArray(value.exits) &&
    value.exits.length <= MAX_LINKS &&
    value.exits.every((exit) => isRecord(exit) &&
      validText(exit.id, 120) &&
      validText(exit.label, 240) &&
      validText(exit.targetSectionId, 120)) &&
    (value.removedExitTargetIds === undefined ||
      (Array.isArray(value.removedExitTargetIds) &&
        value.removedExitTargetIds.length <= MAX_LINKS &&
        value.removedExitTargetIds.every((id) => validText(id, 120)))) &&
    (value.beats === undefined ||
      (Array.isArray(value.beats) &&
        value.beats.length <= 10_000 &&
        value.beats.every((beat) => isRecord(beat) &&
          validText(beat.id, 160) &&
          validText(beat.signature, 128)))) &&
    (value.storyButtons === undefined ||
      (Array.isArray(value.storyButtons) &&
        value.storyButtons.length <= 100 &&
        value.storyButtons.every((button) => isRecord(button) &&
          validText(button.signal, 120) &&
          (button.beatId === undefined || validText(button.beatId, 160)) &&
          validText(button.signature, 128))));
}

function isBeatList(value: unknown): value is PlayableStoryTreeBeat[] {
  return Array.isArray(value) &&
    value.length <= 10_000 &&
    value.every((beat) => isRecord(beat) &&
      validText(beat.id, 160) &&
      ["plot", "operation", "state", "choice"].includes(String(beat.kind)) &&
      validText(beat.text, 20_000) &&
      (beat.affection === undefined || isAffectionChange(beat.affection)) &&
      (beat.interaction === undefined || isInteractionRecord(beat.interaction))
  );
}

function isAffectionChange(value: unknown): value is PlayableStoryTreeAffectionChange {
  return isRecord(value) &&
    validText(value.characterId, 120) &&
    validText(value.characterName, 120) &&
    Number.isFinite(value.delta) &&
    ["choice", "scene-enter", "scene-end"].includes(String(value.trigger)) &&
    validText(value.sourceText, 20_000) &&
    (value.threshold === undefined || Number.isFinite(value.threshold));
}

function isAffectionChangeList(value: unknown): value is PlayableStoryTreeAffectionChange[] {
  return Array.isArray(value) && value.length <= 10_000 && value.every(isAffectionChange);
}

function isAffectionConditionList(value: unknown): value is PlayableStoryTreeAffectionCondition[] {
  return Array.isArray(value) && value.length <= 100 && value.every((condition) =>
    isRecord(condition) &&
    validText(condition.characterId, 120) &&
    validText(condition.characterName, 120) &&
    [">=", ">", "=", "<", "<="].includes(String(condition.operator)) &&
    Number.isFinite(condition.value) &&
    validText(condition.sourceText, 20_000),
  );
}

function validText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length <= maxLength;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function diffPlayableStoryTrees(
  previous: PlayableStoryTree,
  next: PlayableStoryTree,
): PlayableStoryTreeDiff {
  const before = new Map(playableStoryTreeSections(previous).map((section) => [section.id, section]));
  const after = new Map(playableStoryTreeSections(next).map((section) => [section.id, section]));
  const added: string[] = [];
  const changed: string[] = [];
  const unchanged: string[] = [];
  const removed: string[] = [];
  for (const [id, section] of after) {
    const old = before.get(id);
    if (section.sourceRemoved) {
      removed.push(id);
      continue;
    }
    if (!old) {
      added.push(id);
      continue;
    }
    if (section.sourcePending || !sameSectionContent(old, section)) changed.push(id);
    else unchanged.push(id);
  }
  for (const id of before.keys()) if (!after.has(id)) removed.push(id);
  const previousLinks = new Map(previous.links.map((link) => [link.id, link]));
  const nextLinks = new Map(next.links.map((link) => [link.id, link]));
  const changedLinkIds = new Set(
    next.links
      .filter((link) => !sameLink(previousLinks.get(link.id), link))
      .map((link) => link.id),
  );
  for (const id of previousLinks.keys()) {
    if (!nextLinks.has(id)) changedLinkIds.add(id);
  }
  const changedLinks = [...changedLinkIds];
  return { added, changed, unchanged, removed, changedLinks };
}

function sameSectionContent(
  left: PlayableStoryTreeSection,
  right: PlayableStoryTreeSection,
): boolean {
  return left.title === right.title &&
    left.kind === right.kind &&
    left.objective === right.objective &&
    left.prerequisite === right.prerequisite &&
    left.scriptText === right.scriptText &&
    JSON.stringify(left.beats) === JSON.stringify(right.beats) &&
    JSON.stringify(left.affectionChanges ?? []) === JSON.stringify(right.affectionChanges ?? []);
}

function sameLink(
  left: PlayableStoryTreeLink | undefined,
  right: PlayableStoryTreeLink,
): boolean {
  return Boolean(left) &&
    left!.fromSectionId === right.fromSectionId &&
    left!.toSectionId === right.toSectionId &&
    left!.label === right.label &&
    left!.status === right.status &&
    JSON.stringify(left!.affectionConditions ?? []) === JSON.stringify(right.affectionConditions ?? []);
}

const chapterHeading = /^第([零〇一二两三四五六七八九十百千\d]+)篇章(?:[，,、：:\s]+)?(.*)$/u;
const englishChapterHeading = /^Chapter\s+(\d+)\b[，,、：:\s-]*(.*)$/iu;

export function screenplayChapterNumber(heading?: string): number | undefined {
  const text = heading?.trim();
  const label = text && (chapterHeading.exec(text) ?? englishChapterHeading.exec(text))?.[1];
  if (!label) return undefined;
  return screenplayOrdinal(label);
}

export function screenplayOrdinal(label: string): number {
  if (/^\d+$/u.test(label)) return Number(label);
  const digits = "零一二三四五六七八九";
  let total = 0, group = 0;
  for (const char of label.replaceAll("〇", "零").replaceAll("两", "二")) {
    const unit = char === "十" ? 10 : char === "百" ? 100 : char === "千" ? 1000 : 0;
    if (unit) { total += (group || 1) * unit; group = 0; }
    else group = group * 10 + Number(/\d/u.test(char) ? char : digits.indexOf(char));
  }
  return total + group;
}

/** Adds independently imported episodes without treating missing old scenes as deletions. */
export function replaceEmptyPlayableStoryTree(
  previous: PlayableStoryTree,
  incoming: PlayableStoryTree,
): PlayableStoryTree {
  const tree = structuredClone(incoming);
  const detached = previous.chapters.flatMap((chapter) => {
    const episodes = chapter.episodes.flatMap((episode) => {
      const sections = episode.sections.filter((section) => section.sourceRemoved);
      return sections.length ? [{ ...episode, sections: structuredClone(sections) }] : [];
    });
    return episodes.length ? [{ ...chapter, episodes }] : [];
  });
  if (!detached.length) return tree;
  const chapterIds = new Set(detached.map((chapter) => chapter.id));
  const episodeIds = new Set(detached.flatMap((chapter) => chapter.episodes.map((episode) => episode.id)));
  const sectionIds = new Set(detached.flatMap((chapter) => chapter.episodes.flatMap((episode) => episode.sections.map((section) => section.id))));
  const sectionMap = new Map<string, string>();
  const allocate = (base: string, ids: Set<string>) => {
    let id = base;
    for (let suffix = 2; ids.has(id); suffix += 1) id = `${base.slice(0, 100)}-new-${suffix}`;
    ids.add(id);
    return id;
  };
  for (const chapter of tree.chapters) {
    chapter.id = allocate(chapter.id, chapterIds);
    for (const episode of chapter.episodes) {
      episode.id = allocate(episode.id, episodeIds);
      for (const section of episode.sections) {
        const oldId = section.id;
        section.id = allocate(oldId, sectionIds);
        sectionMap.set(oldId, section.id);
        const remap = (beat: PlayableStoryTreeBeat) => ({
          ...beat, id: beat.id.startsWith(`${oldId}-beat-`) ? `${section.id}${beat.id.slice(oldId.length)}` : beat.id,
        });
        section.beats = section.beats.map(remap);
        section.sourceSnapshot.beats = section.sourceSnapshot.beats.map(remap);
      }
    }
  }
  tree.links = tree.links.map((link) => {
    const fromSectionId = sectionMap.get(link.fromSectionId)!;
    const toSectionId = sectionMap.get(link.toSectionId)!;
    return { ...link, fromSectionId, toSectionId,
      ...(link.sourceSnapshot ? { sourceSnapshot: { ...link.sourceSnapshot, fromSectionId, toSectionId } } : {}) };
  });
  tree.chapters.push(...detached);
  if (!isPlayableStoryTree(tree)) throw new Error("The imported screenplay and detached scenes exceed the story tree limits.");
  return tree;
}

/** Adds independently imported episodes without treating missing old scenes as deletions. */
export function appendPlayableStoryTree(
  previous: PlayableStoryTree,
  incoming: PlayableStoryTree,
):
  | { ok: true; tree: PlayableStoryTree; diff: PlayableStoryTreeDiff }
  | { ok: false; error: "episode-conflict" | "chapter-order-conflict" | "episode-order-conflict" | "scene-limit" | "invalid-tree" } {
  const tree = structuredClone(previous);
  const chapterIds = new Set(tree.chapters.map((chapter) => chapter.id));
  const episodeIds = new Set(tree.chapters.flatMap((chapter) => chapter.episodes.map((episode) => episode.id)));
  const sectionIds = new Set(playableStoryTreeSections(tree).map((section) => section.id));
  const linkIds = new Set(tree.links.map((link) => link.id));
  const existingExits = new Set(previous.links.map((link) => link.fromSectionId));
  const incomingSectionIds = new Map<string, string>();
  const addedIds = new Set<string>();
  const allocate = (base: string, used: Set<string>): string => {
    let id = base;
    let suffix = 2;
    while (used.has(id)) id = `${base.slice(0, 90)}-import-${suffix++}`;
    used.add(id);
    return id;
  };
  const reusablePlaceholder = (episode: PlayableStoryTreeEpisode): PlayableStoryTreeSection | undefined => {
    const section = episode.sections.length === 1 ? episode.sections[0] : undefined;
    return section &&
      section.sourceManaged === false && section.kind === "scene" && !section.sourceRemoved &&
      ["新场景", "New scene"].includes(section.title) &&
      section.title === section.sourceSnapshot.title && section.title === section.sourceSnapshot.heading &&
      !section.sourceSnapshot.body && !section.sourceSnapshot.beats.length &&
      !section.scriptText && !section.beats.length && !section.affectionChanges?.length &&
      !section.objective && !section.prerequisite && !section.analysisFingerprint &&
      !section.canvasNodeId && !section.canvasSnapshot && !section.sourcePending &&
      !tree.links.some((link) => link.fromSectionId === section.id || link.toSectionId === section.id)
      ? section : undefined;
  };

  for (const chapter of incoming.chapters) {
    const chapterNumber = screenplayChapterNumber(chapter.sourceHeading);
    const matching = tree.chapters.filter((existing) =>
      chapterNumber !== undefined && screenplayChapterNumber(existing.sourceHeading) === chapterNumber,
    );
    const placeholderChapters = tree.chapters.filter((existing) =>
      existing.episodes.some((episode) =>
        chapter.episodes.some((item) => item.number === episode.number) &&
        (!episode.sections.length || reusablePlaceholder(episode)),
      ),
    );
    let target = !chapter.sourceHeading && chapter.title === "未分章"
      ? placeholderChapters.length === 1 ? placeholderChapters[0] : tree.chapters.at(-1)
      : matching.length === 1 ? matching[0] : undefined;
    if (target && target !== tree.chapters.at(-1)) {
      return { ok: false, error: "chapter-order-conflict" };
    }
    if (!target) {
      if (chapterNumber !== undefined && tree.chapters.some((item) =>
        (screenplayChapterNumber(item.sourceHeading) ?? -1) >= chapterNumber)) {
        return { ok: false, error: "chapter-order-conflict" };
      }
      target = { ...chapter, id: allocate(chapter.id, chapterIds), episodes: [] };
      tree.chapters.push(target);
    }
    for (const episode of chapter.episodes) {
      const existing = target.episodes.filter((item) => item.number === episode.number);
      const emptyPlaceholder = existing[0] && reusablePlaceholder(existing[0]);
      if (existing.length > 1 || (existing[0]?.sections.length && !emptyPlaceholder)) {
        return { ok: false, error: "episode-conflict" };
      }
      if ((existing[0] && existing[0] !== target.episodes.at(-1)) ||
          target.episodes.some((item) => item.number > episode.number)) {
        return { ok: false, error: "episode-order-conflict" };
      }
      let destination = existing[0];
      if (!destination) {
        destination = { ...episode, id: allocate(episode.id, episodeIds), sections: [] };
        target.episodes.push(destination);
      } else if (!destination.sourceTitle && destination.title === `第${episode.number}集`) {
        destination.title = episode.title;
        destination.sourceTitle = episode.sourceTitle;
        destination.sourceHeading = episode.sourceHeading;
      }
      for (const [index, section] of episode.sections.entries()) {
        const id = index === 0 && emptyPlaceholder
          ? emptyPlaceholder.id
          : allocate(section.id, sectionIds);
        const remapBeats = (beats: PlayableStoryTreeBeat[]) => beats.map((beat) => ({
          ...beat,
          id: beat.id.startsWith(`${section.id}-beat-`)
            ? `${id}${beat.id.slice(section.id.length)}`
            : beat.id,
        }));
        const importedSection = {
          ...structuredClone(section), id,
          beats: remapBeats(section.beats),
          sourceSnapshot: { ...section.sourceSnapshot, beats: remapBeats(section.sourceSnapshot.beats) },
        };
        if (index === 0 && emptyPlaceholder) destination.sections[0] = importedSection;
        else destination.sections.push(importedSection);
        incomingSectionIds.set(section.id, id);
        addedIds.add(id);
      }
    }
  }
  if (playableStoryTreeSections(tree).length > PLAYABLE_STORY_MAX_SECTIONS) {
    return { ok: false, error: "scene-limit" };
  }
  for (const link of incoming.links) {
    const fromSectionId = incomingSectionIds.get(link.fromSectionId);
    const toSectionId = incomingSectionIds.get(link.toSectionId);
    if (!fromSectionId || !toSectionId) continue;
    tree.links.push({
      ...structuredClone(link),
      id: allocate(`link-${fromSectionId}-to-${toSectionId}`, linkIds),
      fromSectionId, toSectionId,
      ...(link.sourceSnapshot ? { sourceSnapshot: {
        ...link.sourceSnapshot, fromSectionId, toSectionId,
      } } : {}),
    });
  }
  const activeChapters = tree.chapters.map((chapter) => ({
    ...chapter,
    episodes: chapter.episodes.map((episode) => ({
      ...episode, sections: episode.sections.filter((section) => !section.sourceRemoved),
    })).filter((episode) => episode.sections.length),
  }));
  const sections = new Map(playableStoryTreeSections(tree).map((section) => [section.id, section]));
  for (const link of suggestStoryTreeLinks(activeChapters)) {
    if (addedIds.has(link.fromSectionId) || !addedIds.has(link.toSectionId)) continue;
    if (sections.get(link.fromSectionId)?.kind === "ending") continue;
    if (existingExits.has(link.fromSectionId)) continue;
    tree.links.push({
      ...link, id: allocate(link.id, linkIds), status: "suggested",
      sourceSnapshot: { ...link.sourceSnapshot!, status: "suggested" },
    });
  }
  const oldText = previous.source?.screenplayText ?? formatPlayableScreenplayText(previous);
  const newText = incoming.source?.screenplayText ?? formatPlayableScreenplayText(incoming);
  const combined = [oldText, newText].filter(Boolean).join("\n");
  tree.source = {
    fileName: previous.source?.fileName ?? incoming.source?.fileName ?? "screenplay.txt",
    fingerprint: fingerprint(combined),
    screenplayText: combined,
  };
  delete tree.overview;
  delete tree.overviewDraft;
  if (!isPlayableStoryTree(tree)) return { ok: false, error: "invalid-tree" };
  return { ok: true, tree, diff: diffPlayableStoryTrees(previous, tree) };
}

export function reconcilePlayableStoryTree(
  previous: PlayableStoryTree,
  incoming: PlayableStoryTree,
): { tree: PlayableStoryTree; diff: PlayableStoryTreeDiff } {
  incoming = matchImportedStoryTreeIdentities(previous, incoming);
  const previousSections = new Map(playableStoryTreeSections(previous).map((section) => [section.id, section]));
  const incomingSections = playableStoryTreeSections(incoming);
  const incomingIds = new Set(incomingSections.map((section) => section.id));
  const mergedById = new Map<string, PlayableStoryTreeSection>();
  for (const section of incomingSections) {
    const old = previousSections.get(section.id);
    if (!old) {
      mergedById.set(section.id, section);
      continue;
    }
    const sourceUnchanged =
      old.sourceSnapshot.title === section.sourceSnapshot.title &&
      old.sourceSnapshot.body === section.sourceSnapshot.body;
    if (sourceUnchanged) {
      const autoTitle = hasAutomaticSceneTitleSuffix(old);
      mergedById.set(section.id, {
        ...old,
        episodeNumber: section.episodeNumber,
        sceneNumber: section.sceneNumber,
        sceneSuffix: section.sceneSuffix,
        title: autoTitle ? section.title : old.title,
        autoTitleBase: autoTitle ? section.autoTitleBase : old.autoTitleBase,
        sourceSnapshot: { ...old.sourceSnapshot, heading: section.sourceSnapshot.heading },
        ...(section.affectionChanges?.length
          ? { affectionChanges: section.affectionChanges }
          : {}),
        sourceRemoved: undefined,
        sourcePending: undefined,
      });
      continue;
    }
    const hasManualSourceEdits =
      (old.title !== old.sourceSnapshot.title &&
        !hasAutomaticSceneTitleSuffix(old)) ||
      old.scriptText !== old.sourceSnapshot.body ||
      JSON.stringify(old.beats) !== JSON.stringify(old.sourceSnapshot.beats);
    if (hasManualSourceEdits) {
      mergedById.set(section.id, {
        ...old,
        episodeNumber: section.episodeNumber,
        sceneNumber: section.sceneNumber,
        sceneSuffix: section.sceneSuffix,
        sourceRemoved: undefined,
        sourcePending: {
          heading: section.sourceSnapshot.heading,
          body: section.sourceSnapshot.body,
          title: section.title,
          ...(section.autoTitleBase ? { autoTitleBase: section.autoTitleBase } : {}),
          beats: section.sourceSnapshot.beats,
        },
      });
      continue;
    }
    mergedById.set(section.id, {
      ...section,
      objective: old.objective,
      prerequisite: old.prerequisite,
      ...(old.canvasNodeId ? { canvasNodeId: old.canvasNodeId } : {}),
      ...(old.canvasSnapshot ? { canvasSnapshot: old.canvasSnapshot } : {}),
    });
  }

  for (const [id, section] of previousSections) {
    if (!incomingIds.has(id)) {
      mergedById.set(
        id,
        section.sourceManaged === false
          ? section
          : { ...section, sourceRemoved: true },
      );
    }
  }

  const previousChapters = new Map(previous.chapters.map((chapter) => [chapter.id, chapter]));
  const previousEpisodes = new Map(
    previous.chapters.flatMap((chapter) =>
      chapter.episodes.map((episode) => [episode.id, { chapter, episode }] as const),
    ),
  );
  const incomingEpisodes = new Map(
    incoming.chapters.flatMap((chapter) =>
      chapter.episodes.map((episode) => [episode.id, { chapter, episode }] as const),
    ),
  );
  const episodeIds = new Set(incomingEpisodes.keys());
  const chapters: PlayableStoryTreeChapter[] = incoming.chapters.map((chapter) => {
    const old = previousChapters.get(chapter.id);
    const titleWasEdited = old && (
      old.sourceTitle === undefined || old.title !== old.sourceTitle
    );
    return {
      ...chapter,
      title: titleWasEdited ? old.title : chapter.title,
      sourceTitle: chapter.sourceTitle ?? chapter.title,
      episodes: [],
    };
  });

  for (const { chapter, episode } of incomingEpisodes.values()) {
    const oldRecord = previousEpisodes.get(episode.id);
    const old = oldRecord?.episode;
    const titleWasEdited = old && (
      old.sourceTitle === undefined || old.title !== old.sourceTitle
    );
    const targetChapter = chapters.find((item) => item.id === chapter.id);
    if (!targetChapter) continue;
    targetChapter.episodes.push({
      ...episode,
      title: titleWasEdited ? old.title : episode.title,
      sourceTitle: episode.sourceTitle ?? episode.title,
      sections: [
        ...episode.sections.map((section) => mergedById.get(section.id)!),
        ...[...(old?.sections ?? [])]
          .filter((section) => {
            const merged = mergedById.get(section.id);
            return (merged?.sourceRemoved || merged?.sourceManaged === false) &&
              !episode.sections.some((current) => current.id === section.id);
          })
          .map((section) => mergedById.get(section.id)!),
      ],
    });
  }

  for (const { chapter: oldChapter, episode } of previousEpisodes.values()) {
    if (episodeIds.has(episode.id)) continue;
    const retainedSections = episode.sections
      .filter((section) => !incomingIds.has(section.id))
      .map((section) => mergedById.get(section.id))
      .filter((section): section is PlayableStoryTreeSection => Boolean(section));
    if (!retainedSections.length) continue;
    let targetChapter = chapters.find((chapter) => chapter.id === oldChapter.id);
    if (!targetChapter) {
      targetChapter = { ...oldChapter, episodes: [] };
      chapters.push(targetChapter);
    }
    targetChapter.episodes.push({ ...episode, sections: retainedSections });
  }

  const incomingLinks = new Map(incoming.links.map((link) => [link.id, link]));
  const previousLinks = new Map(previous.links.map((link) => [link.id, link]));
  const links = incoming.links.map((link) => {
    const old = previousLinks.get(link.id);
    if (!old) return link;
    // Re-reading adjacency is not an author's approval of a pending exit.
    if (old.status === "suggested" && link.status === "confirmed" &&
        old.fromSectionId === link.fromSectionId && old.toSectionId === link.toSectionId) return old;
    return storyTreeLinkMatchesSource(old) ? link : old;
  });
  for (const old of previous.links) {
    if (incomingLinks.has(old.id) || !mergedById.has(old.fromSectionId) || !mergedById.has(old.toSectionId)) continue;
    if (old.sourceSnapshot && !incomingIds.has(old.fromSectionId)) continue;
    const prevSource = previousSections.get(old.fromSectionId);
    const nextSource = mergedById.get(old.fromSectionId);
    const sameSourceSection =
      Boolean(prevSource && nextSource) &&
      !nextSource!.sourcePending &&
      prevSource!.sourceSnapshot.body === nextSource!.sourceSnapshot.body;
    if (
      storyTreeLinkMatchesSource(old) &&
      !(old.id.startsWith("inferred-") && sameSourceSection)
    ) continue;
    links.push(old);
  }

  const tree: PlayableStoryTree = {
    version: 1,
    ...(previous.overview &&
      previous.source?.fingerprint === incoming.source?.fingerprint
      ? { overview: previous.overview }
      : {}),
    ...(previous.overviewDraft &&
      previous.source?.fingerprint === incoming.source?.fingerprint
      ? { overviewDraft: previous.overviewDraft }
      : {}),
    ...(incoming.source ? { source: incoming.source } : {}),
    chapters: chapters.filter((item) => item.episodes.length > 0),
    links,
  };
  tree.chapters = tree.chapters.map((chapter) => ({
    ...chapter,
    episodes: chapter.episodes.map(disambiguatePlayableStoryTreeEpisodeTitles),
  }));
  return { tree, diff: diffPlayableStoryTrees(previous, tree) };
}

function storyTreeLinkMatchesSource(link: PlayableStoryTreeLink): boolean {
  return link.sourceSnapshot?.status !== undefined &&
    link.fromSectionId === link.sourceSnapshot.fromSectionId &&
    link.toSectionId === link.sourceSnapshot.toSectionId &&
    link.label === link.sourceSnapshot.label &&
    link.status === link.sourceSnapshot.status;
}

/** Numbered headings locate source text; they are not stable scene identities. */
function matchImportedStoryTreeIdentities(
  previous: PlayableStoryTree,
  incoming: PlayableStoryTree,
): PlayableStoryTree {
  const oldSections = playableStoryTreeSections(previous);
  const sourceSections = oldSections.filter((section) => section.sourceManaged !== false);
  const newSections = playableStoryTreeSections(incoming);
  const matches = new Map<string, PlayableStoryTreeSection>();
  const matchedIds = new Set<string>();
  const matchUnique = (key: (section: PlayableStoryTreeSection) => string) => {
    const group = (sections: PlayableStoryTreeSection[]) => {
      const result = new Map<string, PlayableStoryTreeSection[]>();
      for (const section of sections) {
        const value = key(section);
        const entries = result.get(value) ?? [];
        entries.push(section);
        result.set(value, entries);
      }
      return result;
    };
    const oldGroups = group(sourceSections);
    for (const [value, sections] of group(newSections)) {
      const olds = oldGroups.get(value);
      if (sections.length !== 1 || olds?.length !== 1) continue;
      const section = sections[0]!;
      const old = olds[0]!;
      if (matches.has(section.id) || matchedIds.has(old.id)) continue;
      matches.set(section.id, old);
      matchedIds.add(old.id);
    }
  };
  matchUnique((section) => JSON.stringify([
    section.sourceSnapshot.title, section.sourceSnapshot.body,
  ]));
  matchUnique((section) => JSON.stringify([
    section.episodeNumber, section.sourceSnapshot.title,
  ]));

  // Identical repeated scenes can retain their positions on an unchanged import,
  // but positional guesses must not override evidence of renumbering.
  const renumbered = newSections.some((section) => {
    const old = matches.get(section.id);
    return old && (old.episodeNumber !== section.episodeNumber ||
      old.sceneNumber !== section.sceneNumber || old.sceneSuffix !== section.sceneSuffix);
  });
  for (const section of newSections) {
    if (matches.has(section.id)) continue;
    const old = sourceSections.find((candidate) => candidate.id === section.id);
    if (!old || matchedIds.has(old.id) || renumbered) continue;
    if (old.sourceSnapshot.body !== section.sourceSnapshot.body) continue;
    if (!old.sourceSnapshot.body && old.sourceSnapshot.heading !== section.sourceSnapshot.heading) continue;
    matches.set(section.id, old);
    matchedIds.add(old.id);
  }

  const reservedIds = new Set([...oldSections, ...newSections].map((section) => section.id));
  const oldIds = new Set(oldSections.map((section) => section.id));
  const ids = new Map<string, string>();
  for (const section of newSections) {
    let id = matches.get(section.id)?.id ?? section.id;
    if (!matches.has(section.id) && oldIds.has(id)) {
      let suffix = 1;
      while (reservedIds.has(`${section.id.slice(0, 100)}-import-${suffix}`)) suffix += 1;
      id = `${section.id.slice(0, 100)}-import-${suffix}`;
      reservedIds.add(id);
    }
    ids.set(section.id, id);
  }
  const remapSection = (section: PlayableStoryTreeSection): PlayableStoryTreeSection => {
    const id = ids.get(section.id)!;
    const remapBeats = (beats: PlayableStoryTreeBeat[]) => beats.map((beat) => ({
      ...beat,
      id: beat.id.startsWith(`${section.id}-beat-`)
        ? `${id}${beat.id.slice(section.id.length)}`
        : beat.id,
    }));
    return {
      ...section, id,
      beats: remapBeats(section.beats),
      sourceSnapshot: { ...section.sourceSnapshot, beats: remapBeats(section.sourceSnapshot.beats) },
    };
  };
  return {
    ...incoming,
    chapters: incoming.chapters.map((chapter) => ({
      ...chapter,
      episodes: chapter.episodes.map((episode) => ({
        ...episode, sections: episode.sections.map(remapSection),
      })),
    })),
    links: incoming.links.map((link) => {
      const fromSectionId = ids.get(link.fromSectionId)!;
      const toSectionId = ids.get(link.toSectionId)!;
      return {
        ...link,
        id: link.id === `link-${link.fromSectionId}-to-${link.toSectionId}`
          ? `link-${fromSectionId}-to-${toSectionId}`
          : link.id,
        fromSectionId, toSectionId,
        ...(link.sourceSnapshot ? { sourceSnapshot: {
          ...link.sourceSnapshot,
          fromSectionId: ids.get(link.sourceSnapshot.fromSectionId) ?? link.sourceSnapshot.fromSectionId,
          toSectionId: ids.get(link.sourceSnapshot.toSectionId) ?? link.sourceSnapshot.toSectionId,
        } } : {}),
      };
    }),
  };
}

export function acceptPlayableStoryTreeSource(
  section: PlayableStoryTreeSection,
): PlayableStoryTreeSection {
  if (!section.sourcePending) return section;
  const pending = section.sourcePending;
  return {
    ...section,
    title: pending.title,
    scriptText: pending.body,
    beats: pending.beats,
    ...(affectionChangesFromBeats(pending.beats).length
      ? { affectionChanges: affectionChangesFromBeats(pending.beats) }
      : { affectionChanges: undefined }),
    sourceSnapshot: {
      heading: pending.heading,
      body: pending.body,
      title: pending.autoTitleBase ?? pending.title,
      beats: pending.beats,
    },
    autoTitleBase: pending.autoTitleBase,
    sourceManaged: true,
    sourcePending: undefined,
  };
}

function affectionChangesFromBeats(
  beats: readonly PlayableStoryTreeBeat[],
): PlayableStoryTreeAffectionChange[] {
  return beats.flatMap((beat) =>
    beat.affection && beat.affection.trigger !== "choice"
      ? [beat.affection]
      : [],
  );
}

export function groupPlayableStoryTreeBeats(
  beats: readonly PlayableStoryTreeBeat[],
): PlayableStoryTreeBeatGroup[] {
  const groups: PlayableStoryTreeBeatGroup[] = [];
  for (const beat of beats) {
    const current = groups.at(-1);
    if (current?.kind === beat.kind) current.beats.push(beat);
    else groups.push({ kind: beat.kind, beats: [beat] });
  }
  return groups;
}

export function parseScreenplayText(
  paragraphs: readonly string[],
  fileName: string,
): ParsedPlayableStoryTree {
  const warnings: PlayableStoryTreeWarning[] = [];
  const chapters: PlayableStoryTreeChapter[] = [];
  let chapterNumber = 1;
  let currentChapter: PlayableStoryTreeChapter = {
    id: `chapter-${chapterNumber}`,
    title: "未分章",
    sourceTitle: "未分章",
    episodes: [],
  };
  let currentEpisode: PlayableStoryTreeEpisode | undefined;
  let currentSection: {
    heading: string;
    episodeNumber: number;
    sceneNumber: number;
    sceneSuffix?: string;
    sceneRef: string;
    title: string;
    kind: PlayableStoryTreeSection["kind"];
    branchLabel: string;
    lines: string[];
  } | undefined;
  const occurrences = new Map<string, number>();
  const episodeOccurrences = new Map<string, number>();
  let chapterEndPending = false;

  const flushSection = () => {
    if (!currentSection || !currentEpisode) return;
    const id = uniqueSectionId(
      currentSection.episodeNumber,
      currentSection.sceneNumber,
      currentSection.sceneSuffix,
      occurrences,
    );
    const scriptText = currentSection.lines.join("\n");
    const beats = parsePlayableStoryTreeBeats(
      id,
      currentSection.lines.join("\n"),
    );
    const affectionChanges = beats.flatMap((beat) =>
      beat.affection && beat.affection.trigger !== "choice"
        ? [beat.affection]
        : [],
    );
    const section: PlayableStoryTreeSection = {
      id,
      episodeNumber: currentSection.episodeNumber,
      sceneNumber: currentSection.sceneNumber,
      ...(currentSection.sceneSuffix ? { sceneSuffix: currentSection.sceneSuffix } : {}),
      title: currentSection.title || `场次 ${currentSection.sceneRef}`,
      kind: currentSection.kind,
      objective: "",
      prerequisite: "",
      beats,
      ...(affectionChanges.length ? { affectionChanges } : {}),
      scriptText,
      sourceManaged: true,
      sourceSnapshot: {
        heading: currentSection.heading,
        body: scriptText,
        title: currentSection.title || `场次 ${currentSection.sceneRef}`,
        beats: structuredClone(beats),
      },
    };
    if (currentSection.branchLabel) {
      section.title = currentSection.branchLabel;
      section.sourceSnapshot.title = currentSection.branchLabel;
    }
    currentEpisode.sections.push(section);
    currentSection = undefined;
  };

  const pushEpisode = () => {
    if (currentEpisode?.sections.length) {
      currentChapter.episodes.push(
        disambiguatePlayableStoryTreeEpisodeTitles(currentEpisode),
      );
    }
    currentEpisode = undefined;
  };

  const pushChapter = () => {
    pushEpisode();
    if (currentChapter.episodes.length) chapters.push(currentChapter);
  };

  const openFollowingChapter = (
    title = "待命名篇章",
    sourceHeading?: string,
  ) => {
    pushChapter();
    chapterNumber += 1;
    currentChapter = {
      id: `chapter-${chapterNumber}`,
      title,
      sourceTitle: title,
      ...(sourceHeading ? { sourceHeading } : {}),
      episodes: [],
    };
    chapterEndPending = false;
  };

  const startChapter = (title: string, sourceHeading: string) => {
    if (currentChapter.episodes.length) {
      pushChapter();
      chapterNumber += 1;
      currentChapter = {
        id: `chapter-${chapterNumber}`,
        title: title || "待命名篇章",
        sourceTitle: title || "待命名篇章",
        sourceHeading,
        episodes: [],
      };
      return;
    }
    currentChapter.title = title || currentChapter.title;
    currentChapter.sourceTitle = currentChapter.title;
    currentChapter.sourceHeading ??= sourceHeading;
  };

  const startEpisode = (
    number: number,
    title: string,
    sourceHeading?: string,
  ) => {
    const baseId = `${currentChapter.id}-episode-${number}`;
    const occurrence = episodeOccurrences.get(baseId) ?? 0;
    episodeOccurrences.set(baseId, occurrence + 1);
    currentEpisode = {
      id: occurrence ? `${baseId}-${occurrence + 1}` : baseId,
      number,
      title,
      sourceTitle: title,
      ...(sourceHeading ? { sourceHeading } : {}),
      sections: [],
    };
  };

  for (const paragraph of paragraphs) {
    for (const line of paragraph.split(/\r?\n/u)) {
      const text = line.trim();
      if (!text) {
        if (currentSection) currentSection.lines.push(line);
        continue;
      }
      const chapterMatch = chapterHeading.exec(text) ?? englishChapterHeading.exec(text);
      if (chapterMatch) {
        flushSection();
        const title = chapterMatch[2]!
          .replace(/[，,。；;]?\s*结束[。！!]?$/u, "")
          .replace(/^[，,、：:\s]+|[，,、：:\s]+$/gu, "")
          .trim();
        if (!chapterEndPending && !/结束/u.test(text) &&
          screenplayChapterNumber(currentChapter.sourceHeading) === screenplayChapterNumber(text) &&
          (!title || currentChapter.sourceTitle === title)) {
          continue;
        }
        if (/结束/u.test(text)) {
          currentChapter.title = title || `第${chapterMatch[1]}篇章`;
          currentChapter.sourceTitle = currentChapter.title;
          currentChapter.sourceHeading ??= line;
          chapterEndPending = true;
        } else if (chapterEndPending) {
          pushEpisode();
          openFollowingChapter(title, line);
        } else {
          pushEpisode();
          if (currentChapter.episodes.length) {
            startChapter(title, line);
          } else {
            currentChapter.title = title || `第${chapterMatch[1]}篇章`;
            currentChapter.sourceTitle = currentChapter.title;
            currentChapter.sourceHeading ??= line;
          }
        }
        continue;
      }
      const episodeMatch = text.match(/^第\s*(\d+)\s*集(?:\s*[:：|｜]\s*(.+))?/u)
        ?? text.match(/^Episode\s+(\d+)\b[\s:：|｜-]*(.*)$/iu);
      if (episodeMatch) {
        flushSection();
        pushEpisode();
        if (chapterEndPending) openFollowingChapter();
        const number = Number(episodeMatch[1]);
        startEpisode(number, episodeMatch[2]?.trim() || `第${number}集`, line);
        continue;
      }
      const sceneMatch = text.match(/^(\d+)[-－](\d+)([A-Z])?\s*(.*)$/u);
      if (sceneMatch) {
        flushSection();
        const episodeNumber = Number(sceneMatch[1]);
        const sceneNumber = Number(sceneMatch[2]);
        const suffix = sceneMatch[3]?.toUpperCase();
        const headingTitle = sceneMatch[4]?.trim() ?? "";
        if (!currentEpisode || currentEpisode.number !== episodeNumber) {
          pushEpisode();
          if (chapterEndPending) openFollowingChapter();
          startEpisode(episodeNumber, `第${episodeNumber}集`);
        }
        const branchLabel = extractBranchLabel(headingTitle, suffix);
        currentSection = {
          heading: line,
          episodeNumber,
          sceneNumber,
          ...(suffix ? { sceneSuffix: suffix } : {}),
          sceneRef: `${episodeNumber}-${sceneNumber}${suffix ?? ""}`,
          title: cleanSceneTitle(headingTitle),
          kind: /结局|失败展示/u.test(headingTitle)
            ? "ending"
            : suffix || /选项|分支|剧情分支/u.test(headingTitle)
              ? "branch"
              : /【汇合】/u.test(headingTitle)
                ? "merge"
                : "scene",
          branchLabel,
          lines: [],
        };
        continue;
      }
      if (currentSection) currentSection.lines.push(line);
    }
  }
  flushSection();
  pushEpisode();
  if (currentChapter.episodes.length) chapters.push(currentChapter);
  if (!chapters.length) {
    return {
      tree: { version: 1, source: { fileName, fingerprint: fingerprint(paragraphs.join("\n")) }, chapters: [], links: [] },
      warnings: ["no-scenes"],
    };
  }
  if (chapters.some((chapter) => chapter.title === "待命名篇章")) {
    warnings.push("unnamed-chapter");
  }
  // Headings can arrive out of sequence; the tree always reads episodes by number, and the suggested links follow it.
  for (const chapter of chapters) chapter.episodes.sort((left, right) => left.number - right.number);
  const links = suggestStoryTreeLinks(chapters);
  const tree: PlayableStoryTree = {
    version: 1,
    source: { fileName, fingerprint: fingerprint(paragraphs.join("\n")) },
    chapters,
    links,
  };
  return { tree: resolveExplicitScreenplayRoutes(tree), warnings };
}

const CHOICE_PREFIX_RE = /^(?:[△▲]\s*)?(?:选项\s*[A-ZＡ-Ｚ一二三四五六七八九十\d]+|选择\s*[A-Z]?\d+\s*[:：、.．)）])/iu;

// Only consume a contiguous choice preamble. A separate gesture earlier in
// the same scene (including a standalone QTE heading) must remain playable.
export function choicePreambleLines(lines: readonly string[]): Set<number> {
  const result = new Set<number>();
  let start = -1;
  let list = false;
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line) continue;
    if (/^[△▲]?\s*[【{｛]\s*(?:互动|交互)节点[^】}｝]*[】}｝]\s*[:：]?$/u.test(line)) {
      start = index;
      list = false;
      continue;
    }
    if (start < 0) continue;
    if (/^(?:交互形式|互动形式|操作说明|分支结果|选项说明|交互说明)\s*[:：]/u.test(line)) continue;
    const classified = classifyStoryTreeBeatLine(line, list);
    if (classified.nextInChoiceList && classified.kind !== "choice") {
      list = true;
      continue;
    }
    if (classified.kind === "choice") {
      for (let i = start; i < index; i++) result.add(i);
    }
    start = -1;
  }
  return result;
}

export function correctChoicePreambles(beats: PlayableStoryTreeBeat[]): void {
  for (const index of choicePreambleLines(beats.map(beat => beat.text))) {
    const beat = beats[index]!;
    if (beat.kind === "operation" || beat.kind === "plot") {
      beat.kind = "plot";
      delete beat.interaction;
    }
  }
}

/** Classify a single screenplay line and attach an interaction record when warranted. */
export function classifyStoryTreeBeatLine(
  line: string,
  inChoiceList = false,
  beatId = "",
): {
  kind: PlayableStoryTreeBeatKind;
  nextInChoiceList: boolean;
  interaction?: InteractionRecord;
} {
  const trimmed = line.trim();
  const choiceHeading = /^(?:【\s*选项\s*】|\[\s*选项\s*\]|选项\s*[:：])$/u.test(trimmed);
  const choiceListItem = inChoiceList && /^[A-ZＡ-Ｚ一二三四五六七八九\d]+[.、．)）:：]\s*\S/iu.test(trimmed);
  const nextInChoiceList = choiceHeading ? true : choiceListItem ? inChoiceList : false;
  const kind: PlayableStoryTreeBeatKind =
    choiceListItem || CHOICE_PREFIX_RE.test(trimmed)
      ? "choice"
      : isExplicitInteractionLine(trimmed)
        ? "operation"
        : /好感度|好感\s*[+\-＋－]\s*\d/u.test(line)
          ? "state"
          : "plot";
  let interaction: InteractionRecord | undefined;
  if (kind === "choice" || kind === "operation") {
    interaction = createInteractionRecord({
      id: beatId,
      kind: kind as InteractionKind,
      text: trimmed,
      explicit: true,
    });
  } else if (kind === "plot" && hasInteractionCandidate(trimmed)) {
    interaction = createInteractionRecord({
      id: beatId,
      kind: "operation",
      text: trimmed,
      explicit: false,
    });
  }
  return { kind, nextInChoiceList, ...(interaction ? { interaction } : {}) };
}

function classifyStoryTreeBeats(
  sectionId: string,
  lines: readonly string[],
): PlayableStoryTreeBeat[] {
  let inChoiceList = false;
  return lines.filter((line) => line.trim().length > 0).map((text, index) => {
    const id = `${sectionId}-beat-${index + 1}`;
    const classified = classifyStoryTreeBeatLine(text, inChoiceList, id);
    inChoiceList = classified.nextInChoiceList;
    const affection = parsePlayableStoryTreeAffectionChange(text, classified.kind);
    return {
      id,
      kind: classified.kind,
      text,
      ...(affection ? { affection } : {}),
      ...(classified.interaction ? { interaction: classified.interaction } : {}),
    };
  });
}

export function parsePlayableStoryTreeBeats(
  sectionId: string,
  scriptText: string,
  previousBeats: readonly PlayableStoryTreeBeat[] = [],
): PlayableStoryTreeBeat[] {
  const previousByContent = new Map<string, PlayableStoryTreeBeat[]>();
  for (const beat of previousBeats) {
    const key = `${beat.kind}\u0000${beat.text}`;
    previousByContent.set(key, [
      ...(previousByContent.get(key) ?? []),
      beat,
    ]);
  }
  const beats = classifyStoryTreeBeats(sectionId, scriptText.split(/\r?\n/u));
  correctChoicePreambles(beats);
  return beats.map(
    (beat) => {
      const previous = previousByContent
        .get(`${beat.kind}\u0000${beat.text}`)
        ?.shift();
      return {
        ...beat,
        ...(previous
          ? {
              id: previous.id,
              ...(previous.affection ? { affection: previous.affection } : {}),
              ...(previous.interaction ? { interaction: previous.interaction } : {}),
            }
          : {}),
      };
    },
  );
}

export function findNewPlayableScreenplayDuplicates(
  previousText: string,
  nextText: string,
): string[] {
  const countWording = (scriptText: string) => {
    const counts = new Map<string, { count: number; text: string }>();
    for (const beat of parsePlayableStoryTreeBeats(
      "screenplay-duplicate-check",
      scriptText,
    )) {
      if (beat.kind !== "choice" && beat.kind !== "operation") continue;
      const wording = beat.kind === "choice"
        ? beat.text.replace(
            /^\s*(?:(?:选项\s*[A-ZＡ-Ｚ一二三四五六七八九十百零\d]+|选择\s*[A-Z]?\d+)\s*[:：]|[A-ZＡ-Ｚ一二三四五六七八九\d]+[.、．)）:：])\s*/iu,
            "",
          ).trim()
        : beat.text.replace(
            /^\s*操作\s*[一二三四五六七八九十百零\dA-Z]*\s*[:：]\s*/iu,
            "",
          ).trim();
      if (!wording) continue;
      const key = `${beat.kind}\u0000${wording}`;
      const previous = counts.get(key);
      counts.set(key, { count: (previous?.count ?? 0) + 1, text: wording });
    }
    return counts;
  };

  const previousCounts = countWording(previousText);
  const nextCounts = countWording(nextText);
  const duplicates: string[] = [];
  for (const [key, next] of nextCounts) {
    if (
      next.count > 1 &&
      next.count > (previousCounts.get(key)?.count ?? 0)
    ) {
      duplicates.push(next.text);
    }
  }
  return duplicates;
}

export function playableStoryTreeScreenplayText(
  tree: PlayableStoryTree,
): string {
  const blocks: string[] = [];
  for (let chapterIndex = 0; chapterIndex < tree.chapters.length; chapterIndex += 1) {
    const chapter = tree.chapters[chapterIndex]!;
    const activeEpisodes = chapter.episodes
      .map((episode) => ({
        episode,
        sections: episode.sections.filter((section) => !section.sourceRemoved),
      }))
      .filter(({ sections }) => sections.length > 0);
    if (!activeEpisodes.length) continue;
    blocks.push(
      `第${chapterIndex + 1}篇章，${chapter.title.trim() || `第${chapterIndex + 1}篇章`}`,
    );
    for (const { episode, sections } of activeEpisodes) {
      blocks.push(`第${episode.number}集：${episode.title.trim() || `第${episode.number}集`}`);
      for (const section of sections) {
        const sceneNumber = `${section.episodeNumber}-${section.sceneNumber}${section.sceneSuffix ?? ""}`;
        blocks.push(
          `${sceneNumber} ${section.title.trim() || `场次 ${sceneNumber}`}${section.scriptText ? `\n${section.scriptText}` : ""}`,
        );
      }
    }
  }
  return blocks.join("\n\n");
}

export function formatPlayableScreenplayText(tree: PlayableStoryTree): string {
  return playableStoryTreeScreenplayText(tree);
}

/** Extracts the common screenplay forms without rewriting the source text. */
export function parsePlayableStoryTreeAffectionChange(
  text: string,
  beatKind: PlayableStoryTreeBeatKind = "state",
): PlayableStoryTreeAffectionChange | undefined {
  const normalized = text.normalize("NFKC");
  const named = normalized.match(
    /(?<name>[\p{L}\p{N}·]{1,24})\s*(?:的)?\s*好感(?:度)?\s*(?<op>增加|减少|提升|下降|上升|降低|[+\-])\s*(?<value>\d+(?:\.\d+)?)/u,
  );
  const generic = normalized.match(
    /好感(?:度)?\s*(?<op>增加|减少|提升|下降|上升|降低|[+\-])\s*(?<value>\d+(?:\.\d+)?)\s*(?:[（(]\s*(?<name>[\p{L}\p{N}·]{1,24})\s*[）)])?/u,
  );
  const match = named ?? generic;
  if (!match?.groups) return undefined;
  const value = Number(match.groups.value);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  const negative = /减少|下降|降低|^-/u.test(match.groups.op ?? "");
  const characterName = (match.groups.name ?? "未指定角色").trim();
  const threshold = Number(
    /(?:达到|不低于|至少|阈值|门槛)\s*(\d+(?:\.\d+)?)/u.exec(normalized)?.[1],
  );
  return {
    characterId: affectionCharacterId(characterName),
    characterName,
    delta: negative ? -value : value,
    trigger: beatKind === "choice" || beatKind === "operation" ? "choice" : "scene-enter",
    sourceText: text,
    ...(Number.isFinite(threshold) ? { threshold } : {}),
  };
}

function cleanSceneTitle(value: string): string {
  return value
    .replace(/\s*人物\s*[:：].*$/u, "")
    .replace(/(?:—|－|-|·)?\s*(?:延展剧情|剧情分支).*/u, "")
    .replace(/\s*选项[一二三四五六七八九十\d]+[:：].*$/u, "")
    .replace(/\s*【分支[:：].*$/u, "")
    .replace(/\s*【(?:结局|汇合)】\s*$/u, "")
    .replace(/\s*(?:日|夜|晨|早|晚|午|黄昏|清晨)\s*(?:内|外)?$/u, "")
    .trim();
}

function extractBranchLabel(title: string, suffix: string | undefined): string {
  const explicit = title.match(/(?:选项[一二三四五六七八九十\d]+[:：]\s*|【分支[:：])【?([^】\]]+)[】\]]?/u)?.[1]?.trim();
  if (explicit) return explicit;
  const numberedBranch = title.match(/剧情分支\s*([\d.]+)/u)?.[1];
  if (numberedBranch) return `剧情分支${numberedBranch}`;
  return suffix ? `${suffix}分支` : "";
}

function uniqueSectionId(
  episode: number,
  scene: number,
  suffix: string | undefined,
  occurrences: Map<string, number>,
): string {
  const base = `ep-${String(episode).padStart(2, "0")}-scene-${String(scene).padStart(2, "0")}${suffix ? `-${suffix.toLowerCase()}` : ""}`;
  const count = occurrences.get(base) ?? 0;
  occurrences.set(base, count + 1);
  return count ? `${base}-${count + 1}` : base;
}

function suggestStoryTreeLinks(
  chapters: readonly PlayableStoryTreeChapter[],
): PlayableStoryTreeLink[] {
  const links: PlayableStoryTreeLink[] = [];
  const add = (
    from: PlayableStoryTreeSection,
    to: PlayableStoryTreeSection,
    label: string,
    status: PlayableStoryTreeLink["status"],
  ) => {
    const id = `link-${from.id}-to-${to.id}`;
    if (links.some((link) => link.id === id)) return;
    links.push({
      id,
      fromSectionId: from.id,
      toSectionId: to.id,
      label,
      status,
      sourceSnapshot: {
        fromSectionId: from.id,
        toSectionId: to.id,
        label,
        status,
      },
    });
  };

  const episodes = chapters.flatMap((chapter, chapterIndex) =>
    chapter.episodes.map((episode) => ({ chapterIndex, episode })),
  );
  for (const [episodeIndex, entry] of episodes.entries()) {
    const episode = entry.episode;
    const sections = episode.sections;
    let index = 0;
    while (index < sections.length) {
      const section = sections[index]!;
      if (section.kind === "branch") {
        let branchEnd = index + 1;
        while (branchEnd < sections.length && sections[branchEnd]!.kind === "branch") branchEnd += 1;
        let source = sections.slice(0, index).findLast((item) => item.kind !== "branch");
        const previousEpisode = episodes[episodeIndex - 1]?.episode;
        if (
          !source &&
          previousEpisode?.sections.length &&
          previousEpisode.sections.every((item) => item.kind !== "branch")
        ) {
          source = previousEpisode.sections.at(-1);
        }
        if (source) {
          for (const branch of sections.slice(index, branchEnd)) {
            add(source, branch, branch.title || branch.sceneSuffix || "分支", "suggested");
          }
        }
        const merge = sections[branchEnd];
        if (merge) {
          for (const branch of sections.slice(index, branchEnd)) {
            add(branch, merge, "主线汇合", "suggested");
          }
        }
        index = branchEnd;
        continue;
      }
      const next = sections[index + 1];
      if (next && next.kind !== "branch") add(section, next, "继续", "confirmed");
      index += 1;
    }
    if (episodeIndex < episodes.length - 1) {
      const nextEntry = episodes[episodeIndex + 1]!;
      const nextEpisode = nextEntry.episode;
      const target = nextEpisode.sections[0];
      if (!target) continue;
      const terminal = sections.at(-1);
      if (terminal && terminal.kind !== "branch") {
        const uncertain =
          sections.some((section) => section.kind === "branch") ||
          nextEpisode.sections.some((section) => section.kind === "branch") ||
          entry.chapterIndex !== nextEntry.chapterIndex;
        add(terminal, target, "下一集", uncertain ? "suggested" : "confirmed");
      } else if (terminal) {
        let branchStart = sections.length - 1;
        while (
          branchStart > 0 &&
          sections[branchStart - 1]!.kind === "branch"
        ) {
          branchStart -= 1;
        }
        for (const branch of sections.slice(branchStart)) {
          add(branch, target, "下一集", "suggested");
        }
      }
    }
  }
  return links;
}

export function fingerprint(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}-${value.length}`;
}
