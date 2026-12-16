import {
  PLAYABLE_STORY_MAX_SECTIONS,
  diffPlayableStoryTrees,
  findNewPlayableScreenplayDuplicates,
  fingerprint,
  formatPlayableScreenplayText,
  isPlayableStoryTree,
  parsePlayableStoryTreeBeats,
  parseScreenplayText,
  playableStoryTreeSections,
  reconcilePlayableStoryTree,
  screenplayChapterNumber,
  type PlayableStoryTree,
  type PlayableStoryTreeDiff,
  type PlayableStoryTreeSection,
  type PlayableStoryTreeWarning,
} from "../shared/playable-story-tree.js";

export type ScreenplayEditError = "no-scenes" | "scene-limit" | "invalid-tree" | "translation-structure";

export type ScreenplayEditPreview =
  | { ok: false; error: ScreenplayEditError }
  | { ok: false; error: "duplicate"; text: string }
  | { ok: true; tree: PlayableStoryTree; diff: PlayableStoryTreeDiff; warnings: PlayableStoryTreeWarning[] };

/** Builds a preview without mutating or saving the current project. */
export function previewScreenplayEdit(current: PlayableStoryTree, text: string, mode: "edit" | "translation" = "edit"): ScreenplayEditPreview {
  if (mode === "translation") return previewTranslation(current, text);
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
  const previous = new Map(playableStoryTreeSections(current).map((scene) => [scene.id, scene]));
  for (const scene of playableStoryTreeSections(tree)) {
    if (scene.sourceRemoved) continue;
    const old = previous.get(scene.id);
    const before = old?.sourcePending?.body ?? old?.sourceSnapshot.body ?? "";
    const after = scene.sourcePending?.body ?? scene.sourceSnapshot.body;
    if (before === after) continue;
    const duplicate = findNewPlayableScreenplayDuplicates(before, after)[0];
    if (duplicate) return { ok: false, error: "duplicate", text: duplicate };
  }
  if (playableStoryTreeSections(tree).length > PLAYABLE_STORY_MAX_SECTIONS) {
    return { ok: false, error: "scene-limit" };
  }
  if (!isPlayableStoryTree(tree)) return { ok: false, error: "invalid-tree" };
  return { ok: true, tree, diff, warnings: parsed.warnings };
}

function sceneRef(section: PlayableStoryTreeSection): string {
  return `${section.episodeNumber}-${section.sceneNumber}${section.sceneSuffix ?? ""}`;
}

function translationRows(tree: PlayableStoryTree) {
  return tree.chapters.flatMap((chapter, chapterIndex) => chapter.episodes.flatMap((episode, episodeIndex) =>
    episode.sections.map((scene) => ({ chapter, episode, scene, chapterIndex, episodeIndex }))));
}

/** A translation changes wording, not the identities, routes or structure of a project. */
function previewTranslation(current: PlayableStoryTree, text: string): ScreenplayEditPreview {
  const mismatch = { ok: false, error: "translation-structure" } as const;
  const fileName = current.source?.fileName ?? "screenplay.txt";
  const source = current.source?.screenplayText ?? formatPlayableScreenplayText(current);
  const expected = translationRows(parseScreenplayText(source.split(/\r?\n/u), fileName).tree);
  if (!expected.length) return mismatch;
  // A single film-style slug has only one possible destination. Never guess for two or more.
  const slug = /^([ \t]*(?:INT\.?\/EXT\.|INT\.|EXT\.|I\/E\.)[ \t]+[^\r\n]+)/gimu;
  const bareSlugs = [...text.matchAll(slug)];
  if (bareSlugs.length) {
    if (expected.length !== 1 || bareSlugs.length !== 1 || /^\s*\d+[-－]\d+/mu.test(text)) return mismatch;
    text = text.replace(slug, (_line, heading: string) => `${sceneRef(expected[0]!.scene)} ${heading.trim()}`);
  }
  const parsed = parseScreenplayText(text.split(/\r?\n/u), fileName);
  const translated = translationRows(parsed.tree);
  if (expected.length !== translated.length || expected.some((row, i) => {
    const next = translated[i]!;
    const oldChapter = screenplayChapterNumber(row.chapter.sourceHeading);
    const newChapter = screenplayChapterNumber(next.chapter.sourceHeading);
    return sceneRef(row.scene) !== sceneRef(next.scene) || row.chapterIndex !== next.chapterIndex ||
      row.episodeIndex !== next.episodeIndex || (oldChapter !== undefined && newChapter !== undefined && oldChapter !== newChapter);
  })) return mismatch;

  const tree = structuredClone(current);
  const byRef = new Map<string, PlayableStoryTreeSection[]>();
  for (const scene of playableStoryTreeSections(tree).filter((s) => !s.sourceRemoved)) {
    const ref = sceneRef(scene);
    byRef.set(ref, [...(byRef.get(ref) ?? []), scene]);
  }
  const destinations = new Map<PlayableStoryTreeSection, (typeof translated)[number]>();
  for (const [i, row] of translated.entries()) {
    const next = row.scene;
    const candidates = byRef.get(sceneRef(next)) ?? [];
    const original = expected[i]!.scene;
    const matches = candidates.length > 1 ? candidates.filter((s) =>
      s.sourceSnapshot.title === original.sourceSnapshot.title && s.sourceSnapshot.body === original.sourceSnapshot.body) : candidates;
    if (matches.length !== 1 || destinations.has(matches[0]!)) return mismatch;
    const old = matches[0]!;
    destinations.set(old, row);
    const before = old.sourceSnapshot;
    let beats = parsePlayableStoryTreeBeats(old.id, next.scriptText);
    if (before.beats.length === beats.length) {
      beats = beats.map((beat, j) => ({ ...before.beats[j]!, text: beat.text }));
    } else if (before.beats.some((beat) => beat.kind !== "plot" || beat.affection)) {
      return mismatch;
    }
    const snapshot = { ...next.sourceSnapshot, beats };
    if ((old.title !== before.title && old.autoTitleBase !== before.title) ||
        old.scriptText !== before.body || JSON.stringify(old.beats) !== JSON.stringify(before.beats)) {
      old.sourcePending = { ...snapshot, title: next.title, autoTitleBase: next.autoTitleBase };
    } else {
      old.title = next.title;
      old.autoTitleBase = next.autoTitleBase;
      old.scriptText = next.scriptText;
      old.beats = beats;
      old.sourceSnapshot = snapshot;
      delete old.sourcePending;
    }
    delete old.analysisFingerprint;
  }
  // Keep container IDs (including manually added episodes) and independently renamed labels.
  for (const chapter of tree.chapters) {
    for (const episode of chapter.episodes) {
      const translatedOwner = episode.sections.map((s) => destinations.get(s)).find((s) => s !== undefined);
      if (!translatedOwner) continue;
      for (const [container, incoming] of [[episode, translatedOwner.episode], [chapter, translatedOwner.chapter]] as const) {
        if (!incoming.sourceHeading) continue;
        if (container.title === container.sourceTitle) container.title = incoming.title;
        container.sourceTitle = incoming.sourceTitle;
        container.sourceHeading = incoming.sourceHeading;
      }
    }
  }
  tree.source = { fileName, fingerprint: fingerprint(text), screenplayText: text };
  delete tree.overview;
  delete tree.overviewDraft;
  if (!isPlayableStoryTree(tree)) return { ok: false, error: "invalid-tree" };
  return { ok: true, tree, diff: diffPlayableStoryTrees(current, tree), warnings: parsed.warnings };
}
