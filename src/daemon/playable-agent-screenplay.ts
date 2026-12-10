import {
  appendPlayableStoryTree,
  fingerprint,
  parseScreenplayText,
  parsePlayableStoryTreeBeats,
  playableStoryTreeSections,
} from "../shared/playable-story-tree.js";
import { changePlayableStoryTree, readPlayableStoryTree } from "./playable-story-tree-store.js";

/** Saves complete, newly written episodes without replacing existing scenes. */
export async function saveAgentScreenplay(workspacePath: string, screenplay: string, signal?: AbortSignal) {
  const text = screenplay.trim();
  if (!text) throw new Error("The screenplay is empty; nothing was saved.");
  const lines = text.split(/\r?\n/u);
  let inScene = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^第([一二三四五六七八九十百\d]+)篇章/u.test(trimmed) || /^第\s*\d+\s*集(?:\s*[:：|｜].*)?$/u.test(trimmed)) {
      inScene = false;
    } else if (/^\d+[-－]\d+[A-Z]?\s*/u.test(trimmed)) {
      inScene = true;
    } else if (!inScene) {
      throw new Error("Put every screenplay paragraph inside a numbered scene (for example, 第1集：标题 followed by 1-1 场景名). Nothing was saved.");
    }
  }
  const parsed = parseScreenplayText(lines, "AI screenplay.txt");
  if (parsed.warnings.includes("no-scenes") || !playableStoryTreeSections(parsed.tree).length) {
    throw new Error("No numbered screenplay scenes were found. Nothing was saved.");
  }
  if (playableStoryTreeSections(parsed.tree).some((section) => !section.scriptText.trim())) {
    throw new Error("Every scene needs screenplay text. Nothing was saved.");
  }
  parsed.tree.source = { fileName: "AI screenplay.txt", fingerprint: fingerprint(text), screenplayText: text };
  signal?.throwIfAborted();
  const current = await readPlayableStoryTree(workspacePath);
  return changePlayableStoryTree(workspacePath, current.revision, async (latest, save) => {
    signal?.throwIfAborted();
    let tree = parsed.tree;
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
      if (scene.scriptText.trim() || scene.beats.length) throw new Error(`Scene ${item.sectionId} already contains screenplay content. Nothing was overwritten.`);
      return { scene, text: item.text.trim() };
    });
    for (const update of updates) {
      update.scene.scriptText = update.text;
      update.scene.beats = parsePlayableStoryTreeBeats(update.scene.id, update.text);
    }
    delete tree.overview;
    delete tree.overviewDraft;
    signal?.throwIfAborted();
    const saved = await save(tree);
    return { revision: saved.revision, addedScenes: updates.length };
  });
}
