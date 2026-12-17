import {
  playableStoryTreeSections,
  type PlayableStoryTree,
  type PlayableStoryTreeSection,
} from "../shared/playable-story-tree.js";

const minimumSeconds = 30;
const hanPerSecond = 4;
const wordsPerSecond = 2.5;

export const BRANCH_DURATION_RULE = [
  `In original writing, continuation and adaptation, every option must deliver at least ${minimumSeconds} seconds of distinct playable story from entry until just before convergence or through its independent ending. This is a hard minimum, including failure routes and nested choices.`,
  `Across the scenes on each path, budget at least ${minimumSeconds * hanPerSecond} Chinese characters or ${minimumSeconds * wordsPerSecond} English words of actual action and dialogue. Allow a margin. Exclude speaker names, headings, interaction labels, player waits and shared scenes.`,
  "Develop the immediate consequence, a character response and a meaningful change consistent with the source. Never pad with repeated lines, empty shots, time labels or delays.",
].join(" ");

// Use integer milliseconds so a fractional shortfall cannot round up to a pass.
function sceneMilliseconds(
  scene: PlayableStoryTreeSection,
  seenLines: Set<string>,
): number {
  let ms = 0;
  for (const beat of scene.beats) {
    if (beat.kind !== "plot") continue;
    const line = beat.text.trim();
    if (
      /^(?:预计时长|时长|持续时间|duration|后续接|接续|接入|跳转到|转至|返回上一级|重新选择|→)/iu.test(
        line,
      )
    )
      continue;
    const text = line
      .replace(/^[^▲△:：\n，。！？,.!?]{1,24}[:：]\s*/u, "")
      .replace(
        /【[^】]*】|\d+(?:\.\d+)?\s*(?:秒|seconds?\b)|(?:后续接|接续|接入|跳转到|转至)\s*\d+[-－—]\d+[a-z]?/giu,
        "",
      )
      .trim();
    const key = text.replace(/[\s\p{P}\p{S}]/gu, "");
    if (!key || seenLines.has(key)) continue;
    seenLines.add(key);
    const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
    const words =
      text.replace(/\p{Script=Han}/gu, " ").match(/\p{L}+(?:['’-]\p{L}+)*/gu)
        ?.length ?? 0;
    ms += han * (1000 / hanPerSecond) + words * (1000 / wordsPerSecond);
  }
  return ms;
}

function sceneRef(scene: PlayableStoryTreeSection) {
  return `${scene.episodeNumber}-${scene.sceneNumber}${scene.sceneSuffix ?? ""}`;
}

/** Check generated material only. A scene edit must not be blocked by an unrelated legacy branch. */
export function branchDurationIssues(
  tree: PlayableStoryTree,
  edits?: readonly PlayableStoryTreeSection[],
): string[] {
  const replacements = new Map(edits?.map((scene) => [scene.id, scene]));
  const scenes = playableStoryTreeSections(tree)
    .filter((scene) => !scene.sourceRemoved)
    .map((scene) => replacements.get(scene.id) ?? scene);
  const byId = new Map(scenes.map((scene) => [scene.id, scene]));
  const outgoing = new Map(
    scenes.map((scene) => [scene.id, new Set<string>()]),
  );
  for (const link of tree.links) {
    if (byId.has(link.toSectionId))
      outgoing.get(link.fromSectionId)?.add(link.toSectionId);
  }
  const incoming = new Map<string, number>();
  const entries = new Set<string>();
  const decisionByEntry = new Map<string, string>();
  const issues: string[] = [];
  for (const [parent, targets] of outgoing) {
    if (targets.size < 2 || byId.get(parent)?.kind === "ending") continue;
    const bodies = new Map<string, { ref: string; changed: boolean }>();
    for (const target of targets) {
      const visited = new Set([parent]);
      const lines: string[] = [];
      let changed = !edits;
      let id: string | undefined = target;
      while (id && !visited.has(id)) {
        const scene: PlayableStoryTreeSection = byId.get(id)!;
        if (scene.kind === "merge" || (incoming.get(id) ?? 0) > 1) break;
        visited.add(id);
        changed ||= replacements.has(id);
        for (const beat of scene.beats) {
          if (beat.kind === "plot" && !/^(?:后续接|跳转到|转至|→)/u.test(beat.text.trim()))
            lines.push(beat.text);
        }
        const next: Set<string> = outgoing.get(id)!;
        id = scene.kind !== "ending" && next.size === 1 ? next.values().next().value : undefined;
      }
      const body = lines.join("").normalize("NFKC").replace(/\s/gu, "");
      if (!body) continue;
      const ref = sceneRef(byId.get(target)!);
      const previous = bodies.get(body);
      if (previous && (changed || previous.changed))
        issues.push(`Branches ${previous.ref} and ${ref} have identical action and dialogue. Rewrite their distinct consequences before convergence.`);
      bodies.set(body, { ref, changed: changed || !!previous?.changed });
    }
  }
  for (const scene of scenes) {
    const targets = outgoing.get(scene.id)!;
    if (scene.kind === "ending") targets.clear();
    if (scene.kind === "branch") entries.add(scene.id);
    const choices = scene.beats.filter((beat) => beat.kind === "choice").length;
    // A batch may end on a pending decision. Once routes exist they need distinct playable content.
    if (
      !edits &&
      choices >= 2 &&
      targets.size < choices &&
      (targets.size || scene !== scenes.at(-1))
    ) {
      issues.push(
        `Decision ${sceneRef(scene)} needs a distinct branch of at least ${minimumSeconds} seconds for each option before convergence`,
      );
    }
    for (const target of targets) {
      incoming.set(target, (incoming.get(target) ?? 0) + 1);
      if (targets.size > 1) {
        entries.add(target);
        decisionByEntry.set(target, scene.id);
      }
    }
  }

  routes: for (const id of entries) {
    const entry = byId.get(id)!;
    const visited = new Set<string>();
    const decision = decisionByEntry.get(id);
    if (decision) visited.add(decision);
    const seenLines = new Set<string>();
    let scene: PlayableStoryTreeSection | undefined = entry;
    let ms = 0;
    let affected = !edits;
    while (scene && !visited.has(scene.id)) {
      if (scene.kind === "merge" || (incoming.get(scene.id) ?? 0) > 1) break;
      visited.add(scene.id);
      if (replacements.has(scene.id)) affected = true;
      ms += sceneMilliseconds(scene, seenLines);
      const next: Set<string> = outgoing.get(scene.id)!;
      // Every child of a nested decision is independently subject to the full minimum.
      if (ms >= minimumSeconds * 1000 || next.size > 1) continue routes;
      const [target] = next;
      scene = target ? byId.get(target) : undefined;
    }
    if (!affected) continue;
    issues.push(
      `Branch ${sceneRef(entry)} "${entry.title}" estimated ${ms / 1000}s; minimum ${minimumSeconds} seconds. Expand its own action and dialogue before convergence or ending`,
    );
  }
  return issues;
}
