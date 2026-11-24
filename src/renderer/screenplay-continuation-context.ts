import {
  playableStoryTreeScreenplayText,
  type PlayableStoryTree,
} from "../shared/playable-story-tree.js";
import { screenplayOverviewMatchesCurrentSource } from "./screenplay-overview.js";

const MAX_CONTEXT_BYTES = 30_000;
const LONG_SCREENPLAY_BYTES = 4_000;
const MAX_MEMORY_CHARS = 1_900;
const MAX_BRANCHES = 15;
const MAX_EPISODE_NOTE_CHARS = 140;

export interface ScreenplayContinuationMemory {
  foundation: string;
  storySummary: string;
  branchLedger: string;
  baseThroughEpisode: number;
  generatedEpisodeNotes: Array<{ number: number; text: string }>;
}

export type ScreenplayContinuationContextResult =
  | { ok: true; prompt: string; storyMemory: ScreenplayContinuationMemory }
  | { ok: false; reason: "analysis-required" | "context-too-long" };

function truncate(value: string, limit: number): string {
  const characters = Array.from(value.trim());
  if (characters.length <= limit) return characters.join("");
  return `${characters.slice(0, limit - 1).join("")}…`;
}

function overviewMemory(tree: PlayableStoryTree): string {
  const overview = tree.overview!;
  const characters = overview.characters.slice(0, 80).map((character) =>
    `${character.name}（${character.role}）：${character.description}`,
  );
  const fields: Array<[string, string[], number]> = [
    ["世界设定", [overview.world, overview.worldProfile?.timeAndPlace ?? "", overview.worldProfile?.socialOrder ?? "",
      ...(overview.worldProfile?.rules ?? []), ...(overview.worldProfile?.stakes ?? [])], 300],
    ["主线与剧情", [overview.outline, overview.plotSummary ?? "", overview.coreGoal ?? "", ...(overview.sideGoals ?? [])], 300],
    ["人物", characters, 500],
    ["冲突", [...(overview.conflicts ?? []), ...(overview.conflictSummary ?? [])], 150],
    ["线索", [...(overview.clueSummary ?? []), ...(overview.clues ?? [])], 150],
    ["叙事规则", [...(overview.narrativeRuleSummary ?? []), ...(overview.narrativeRules ?? [])], 150],
    ["结局方向", [...(overview.endingSummary ?? []), ...(overview.endings ?? [])], 150],
    ["叙事风格", [overview.narrativeStyle ?? "", overview.narrativeSummary ?? "",
      overview.narrativeProfile
        ? Object.values(overview.narrativeProfile).join("；")
        : ""], 120],
  ];
  let remaining = MAX_MEMORY_CHARS;
  const lines: string[] = [];
  for (const [label, values, limit] of fields) {
    const content = values.map((value) => value.trim()).filter(Boolean).join("\n");
    if (!content || remaining <= label.length + 4) continue;
    const line = `${label}：${truncate(content, Math.min(limit, remaining - label.length - 3))}`;
    lines.push(line);
    remaining -= Array.from(line).length + 1;
  }
  return lines.join("\n");
}

function branchLedger(tree: PlayableStoryTree): string {
  const linksBySection = new Map<string, string[]>();
  for (const link of tree.links) {
    const labels = linksBySection.get(link.fromSectionId) ?? [];
    labels.push(`${link.status === "confirmed" ? "已确认" : "待确认"}路线：${link.label}`);
    linksBySection.set(link.fromSectionId, labels);
  }
  const decisions = tree.chapters.flatMap((chapter) =>
    chapter.episodes.flatMap((episode) =>
      episode.sections.filter((section) => !section.sourceRemoved &&
        (section.kind === "branch" || section.beats.some((beat) => beat.kind === "choice")))
        .map((section) => {
          const choices = section.beats.filter((beat) => beat.kind === "choice").map((beat) => beat.text);
          const routes = linksBySection.get(section.id) ?? [];
          return `第${episode.number}集 / ${section.title}：${[...choices, ...routes].join("；") || section.scriptText}`;
        }),
    ),
  );
  if (decisions.length > MAX_BRANCHES) {
    decisions.splice(0, decisions.length - MAX_BRANCHES);
  }
  return decisions.map((decision) => truncate(decision, 240)).join("\n");
}

function recentEpisodes(tree: PlayableStoryTree): string {
  const episodes = tree.chapters.flatMap((chapter) => chapter.episodes)
    .map((episode) => ({
      episode,
      sections: episode.sections.filter((section) => !section.sourceRemoved),
    }))
    .filter(({ sections }) => sections.length > 0)
    .slice(-3);
  return episodes.map(({ episode, sections }) => [
    `第${episode.number}集：${episode.title}`,
    ...sections.map((section) =>
      `${section.episodeNumber}-${section.sceneNumber}${section.sceneSuffix ?? ""} ${section.title}\n${section.scriptText}`,
    ),
  ].join("\n")).join("\n\n");
}

function episodeContinuityNote(
  episode: PlayableStoryTree["chapters"][number]["episodes"][number],
): string {
  const details = episode.sections.filter((section) => !section.sourceRemoved).map((section) => {
    const facts = [
      section.objective,
      ...section.beats.map((beat) => beat.text),
    ].filter(Boolean);
    if (!facts.length) facts.push(section.scriptText);
    return `${section.title}：${facts.join("；")}`;
  }).join(" / ");
  return truncate(details, MAX_EPISODE_NOTE_CHARS);
}

function updateGeneratedEpisodeNotes(
  memory: ScreenplayContinuationMemory,
  tree: PlayableStoryTree,
): ScreenplayContinuationMemory {
  const activeEpisodes = tree.chapters.flatMap((chapter) => chapter.episodes)
    .filter((episode) => episode.sections.some((section) => !section.sourceRemoved));
  const recentNumbers = new Set(activeEpisodes.slice(-3).map((episode) => episode.number));
  const knownNumbers = new Set(memory.generatedEpisodeNotes.map((note) => note.number));
  const generated = activeEpisodes
    .filter((episode) => episode.number > memory.baseThroughEpisode &&
      !recentNumbers.has(episode.number) && !knownNumbers.has(episode.number))
    .map((episode) => ({ number: episode.number, text: episodeContinuityNote(episode) }));
  return {
    ...memory,
    branchLedger: branchLedger(tree),
    generatedEpisodeNotes: [...memory.generatedEpisodeNotes, ...generated],
  };
}

function makePrompt(
  requirements: string,
  episodeNumber: number,
  finalEpisode: number,
  storyContext: string,
): string {
  return [
    `Continue this interactive screenplay with episode ${episodeNumber} only, in the screenplay's language.`,
    `Return screenplay text only, starting with 第${episodeNumber}集：标题, followed by numbered scene headings such as ${episodeNumber}-1 场景名. Each scene must contain its screenplay text.`,
    "Treat the story memory as binding canon. Preserve established character knowledge, relationships, motivations, world rules, chronology, clues and consequences. Continue unresolved choices without declaring a branch outcome unless the supplied recent screenplay establishes it. Do not contradict or rewrite prior episodes. Mark actual interactions explicitly as 选项 or 操作：点击/滑动/长按 as appropriate. Do not add interactions solely to satisfy this instruction.",
    `The requested final episode in this run is ${finalEpisode}; ${finalEpisode > episodeNumber ? "do not force the story to end." : "complete the story by this episode."}`,
    `<user-requirements>\n${requirements.trim()}\n</user-requirements>`,
    `<continuity-context>\n${storyContext}\n</continuity-context>`,
  ].join("\n\n");
}

export function buildScreenplayContinuationContext(
  tree: PlayableStoryTree,
  requirements: string,
  episodeNumber: number,
  finalEpisode: number,
  existingMemory?: ScreenplayContinuationMemory,
): ScreenplayContinuationContextResult {
  const source = playableStoryTreeScreenplayText(tree);
  let memory = existingMemory
    ? existingMemory
    : undefined;
  if (!memory) {
    const baseThroughEpisode = Math.max(0, ...tree.chapters.flatMap((chapter) =>
      chapter.episodes.filter((episode) => episode.sections.some((section) => !section.sourceRemoved))
        .map((episode) => episode.number),
    ));
    if (new TextEncoder().encode(source).length <= LONG_SCREENPLAY_BYTES) {
      memory = {
        foundation: source,
        storySummary: "",
        branchLedger: branchLedger(tree),
        baseThroughEpisode,
        generatedEpisodeNotes: [],
      };
    } else {
      if (!screenplayOverviewMatchesCurrentSource(tree)) return { ok: false, reason: "analysis-required" };
      memory = {
        foundation: "",
        storySummary: overviewMemory(tree),
        branchLedger: branchLedger(tree),
        baseThroughEpisode,
        generatedEpisodeNotes: [],
      };
    }
  }
  memory = updateGeneratedEpisodeNotes(memory, tree);

  const recent = recentEpisodes(tree);
  const context = [
    memory.foundation ? `既有剧本全文（固定背景，不可改写）：\n${memory.foundation}` : "",
    memory.storySummary ? `已核验的全剧记忆：\n${memory.storySummary}` : "",
    memory.branchLedger ? `历史选项与分支记录：\n${memory.branchLedger}` : "",
    memory.generatedEpisodeNotes.length
      ? `本次续写中较早集数的事件记录（按集顺序）：\n${memory.generatedEpisodeNotes.map((note) => `第${note.number}集：${note.text}`).join("\n")}`
      : "",
    recent ? `最近三集完整原文（按此承接）：\n${recent}` : "",
  ].filter(Boolean).join("\n\n");
  const prompt = makePrompt(requirements, episodeNumber, finalEpisode, context);
  if (new TextEncoder().encode(prompt).length > MAX_CONTEXT_BYTES) {
    return { ok: false, reason: "context-too-long" };
  }
  return { ok: true, prompt, storyMemory: memory };
}
