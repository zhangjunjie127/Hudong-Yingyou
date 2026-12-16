import {
  appendPlayableStoryTree,
  findNewPlayableScreenplayDuplicates,
  fingerprint,
  parsePlayableStoryTreeBeats,
  playableStoryTreeSections,
  screenplayChapterNumber,
  type PlayableStoryTree,
  type PlayableStoryTreeSection,
} from "../shared/playable-story-tree.js";
import { generatedScreenplayIssues, parseGeneratedScreenplay, requestedEpisodes, requestsLinearStory } from "./generated-screenplay.js";
import { branchDurationIssues } from "./screenplay-branch-duration.js";
import { changePlayableStoryTree, readPlayableStoryTree } from "./playable-story-tree-store.js";

/** Saves complete, newly written episodes without replacing existing scenes. */
export async function saveAgentScreenplay(workspacePath: string, screenplay: string, signal?: AbortSignal, assignment?: string) {
  const text = screenplay.trim();
  if (!text) throw new Error("The screenplay is empty; nothing was saved.");
  const lines = text.split(/\r?\n/u);
  let inScene = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (screenplayChapterNumber(trimmed) !== undefined || /^(?:第\s*\d+\s*集(?:\s*[:：|｜].*)?$|Episode\s+\d+\b)/iu.test(trimmed)) {
      inScene = false;
    } else if (/^\d+[-－]\d+[A-Z]?\s*/u.test(trimmed)) {
      inScene = true;
    } else if (!inScene) {
      throw new Error("Put every screenplay paragraph inside a numbered scene (for example, 第1集：标题 followed by 1-1 场景名). Nothing was saved.");
    }
  }
  const parsed = parseGeneratedScreenplay(lines, "AI screenplay.txt");
  if (parsed.warnings.includes("no-scenes") || !playableStoryTreeSections(parsed.tree).length) {
    throw new Error("No numbered screenplay scenes were found. Nothing was saved.");
  }
  const first = parsed.tree.chapters[0]!.episodes[0]!.number;
  const issues = generatedScreenplayIssues(text, parsed.tree, requestedEpisodes(assignment, first));
  if (requestsLinearStory(assignment) && playableStoryTreeSections(parsed.tree).some((scene) =>
    scene.kind === "branch" || scene.kind === "merge" || scene.beats.some((beat) => beat.kind === "choice"))) {
    issues.push("Linear mode cannot contain branching choices");
  }
  if (issues.length) throw new Error(`${issues.join("; ")}. Nothing was saved.`);
  parsed.tree.source = { fileName: "AI screenplay.txt", fingerprint: fingerprint(text), screenplayText: text };
  signal?.throwIfAborted();
  const current = await readPlayableStoryTree(workspacePath);
  return changePlayableStoryTree(workspacePath, current.revision, async (latest, save) => {
    signal?.throwIfAborted();
    let tree = parsed.tree;
    const last = latest.tree?.chapters.flatMap((chapter) => chapter.episodes)
      .filter((episode) => episode.sections.some((scene) => !scene.sourceRemoved && scene.scriptText.trim())).at(-1);
    const next = (last?.number ?? 0) + 1;
    if (first !== next) {
      throw new Error(`Screenplay episode-conflict: expected episode ${next}, received ${first}. Nothing was saved.`);
    }
    if (latest.tree) {
      const result = appendPlayableStoryTree(latest.tree, tree);
      if (!result.ok) throw new Error(`The screenplay could not be appended (${result.error}). Existing scenes were not changed. Resolve the conflict before retrying.`);
      const previousSections = new Map(
        playableStoryTreeSections(latest.tree).map((section) => [section.id, section]),
      );
      const previousLinks = new Set(latest.tree.links.map((link) => link.id));
      result.tree.links = result.tree.links.filter((link) => {
        if (previousLinks.has(link.id)) return true;
        const from = previousSections.get(link.fromSectionId);
        return !from || (from.kind !== "branch" && !from.beats.some((beat) => beat.kind === "choice"));
      });
      tree = result.tree;
    }
    const saved = await save(tree);
    return { revision: saved.revision, addedScenes: playableStoryTreeSections(parsed.tree).length };
  });
}

function insertSceneBodies(tree: PlayableStoryTree, updates: { scene: PlayableStoryTreeSection; text: string }[]) {
  const source = tree.source?.screenplayText;
  if (!tree.source || !source) return;
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/(?<=\n)/u);
  const episodes = tree.chapters.flatMap((chapter) => chapter.episodes);
  const isHeading = (line: string) => screenplayChapterNumber(line) !== undefined ||
    /^(?:第\s*\d+\s*集|Episode\s+\d+\b|\d+[-－]\d+)/iu.test(line.trim());
  const locate = (heading: string) => {
    const matches = lines.flatMap((line, i) => line.trim() === heading.trim() ? [i] : []);
    if (matches.length !== 1 || !/^\d+[-－]\d+/u.test(heading.trim())) {
      throw new Error(`Cannot uniquely locate "${heading}" in the full screenplay. Nothing was saved.`);
    }
    return matches[0]!;
  };
  // Insertions follow screenplay order even when the model returns section IDs in reverse order.
  const byId = new Map(updates.map((update) => [update.scene.id, update]));
  for (const episode of episodes) {
    for (const [i, scene] of episode.sections.entries()) {
      const update = byId.get(scene.id);
      if (!update) continue;
      const body = update.text.replaceAll("\n", newline);
      if (scene.sourceManaged === false) {
        const previous = episode.sections.slice(0, i).findLast((item) => !item.sourceRemoved && item.sourceManaged !== false);
        const heading = `${episode.number}-${scene.sceneNumber}${scene.sceneSuffix ?? ""} ${scene.title}`;
        if (previous) {
          let index = locate(previous.sourceSnapshot.heading) + 1;
          while (index < lines.length && !isHeading(lines[index]!)) index++;
          if (!lines[index - 1]!.endsWith("\n")) lines[index - 1] += newline;
          lines.splice(index, 0, heading + newline, body + (index < lines.length ? newline : ""));
        } else if (episode === episodes.at(-1) && episode.sections.every((item) => item.sourceManaged === false) &&
            !lines.some((line) => new RegExp(`^${episode.number}[-－]\\d+`, "u").test(line.trim()))) {
          if (!lines.at(-1)?.endsWith("\n")) lines[lines.length - 1] += newline;
          lines.push(`第${episode.number}集：${episode.title}${newline}`, heading + newline, body);
        } else {
          throw new Error(`Cannot locate the episode for ${scene.id}. Nothing was saved.`);
        }
        scene.sourceManaged = true;
        scene.sourceSnapshot = { ...scene.sourceSnapshot, title: scene.title, heading };
        continue;
      }
      const index = locate(scene.sourceSnapshot.heading);
      const next = lines.slice(index + 1).find((line) => line.trim());
      if (next && !isHeading(next)) throw new Error(`Scene ${scene.id} already has source text. Nothing was overwritten.`);
      const ending = lines[index]!.match(/\r?\n$/u)?.[0] ?? "";
      if (!ending) lines[index] += newline;
      lines.splice(index + 1, 0, body + ending);
    }
  }
  tree.source.screenplayText = lines.join("");
  tree.source.fingerprint = fingerprint(tree.source.screenplayText);
}

/** Fills existing empty scenes; never replaces any existing screenplay or beats. */
export async function fillAgentScreenplayScenes(
  workspacePath: string,
  sections: readonly { sectionId: string; text: string }[],
  signal?: AbortSignal,
) {
  if (!sections.length || new Set(sections.map((section) => section.sectionId)).size !== sections.length || sections.some((section) => !section.text.trim())) {
    throw new Error("Supply distinct scene IDs and non-empty screenplay text. Nothing was saved.");
  }
  signal?.throwIfAborted();
  const current = await readPlayableStoryTree(workspacePath);
  return changePlayableStoryTree(workspacePath, current.revision, async (latest, save) => {
    if (!latest.tree) throw new Error("There is no story tree. Nothing was saved.");
    const tree = structuredClone(latest.tree);
    const scenes = playableStoryTreeSections(tree);
    const updates = sections.map((item) => {
      const scene = scenes.find((candidate) => candidate.id === item.sectionId && !candidate.sourceRemoved);
      if (!scene) throw new Error(`Scene ${item.sectionId} was not found. Nothing was saved.`);
      if (scene.scriptText.trim() || scene.beats.length || scene.sourcePending || scene.sourceSnapshot.body.trim()) {
        throw new Error(`Scene ${item.sectionId} already contains screenplay content. Nothing was overwritten.`);
      }
      const text = item.text.trim().replace(/\r\n/g, "\n");
      if (text.split("\n").some((line) => screenplayChapterNumber(line) !== undefined ||
        /^(?:第\s*\d+\s*集|Episode\s+\d+\b|\d+[-－]\d+)/iu.test(line.trim()))) {
        throw new Error(`Supply only the scene body for ${item.sectionId}. Nothing was saved.`);
      }
      const repeated = findNewPlayableScreenplayDuplicates("", text);
      if (repeated.length) throw new Error(`Scene ${item.sectionId} repeats choice or operation text: ${repeated.join(", ")}. Nothing was saved.`);
      return { scene, text };
    });
    insertSceneBodies(tree, updates);
    for (const update of updates) {
      const { scene, text } = update;
      scene.scriptText = text;
      scene.beats = parsePlayableStoryTreeBeats(scene.id, text);
      scene.sourceSnapshot = { ...scene.sourceSnapshot, body: text, beats: structuredClone(scene.beats) };
      const changes = scene.beats.flatMap((beat) => beat.affection && beat.affection.trigger !== "choice" ? [beat.affection] : []);
      if (changes.length) scene.affectionChanges = changes;
      delete scene.analysisFingerprint;
    }
    const timingIssues = branchDurationIssues(tree, updates.map(({ scene }) => scene));
    if (timingIssues.length) throw new Error(`${timingIssues.join("; ")}. Nothing was saved.`);
    delete tree.overview;
    delete tree.overviewDraft;
    signal?.throwIfAborted();
    const saved = await save(tree);
    return { revision: saved.revision, addedScenes: updates.length };
  });
}
