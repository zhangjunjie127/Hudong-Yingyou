import {
  type PlayableStoryTree,
  type PlayableStoryTreeBeat,
  type PlayableStoryTreeSection,
} from "./playable-story-tree.js";

export function normalizePlayableStoryTreeActionText(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(
      /^(?:选项|选择|操作)\s*(?:[a-z]\s*\d*|[一二三四五六七八九十\d]+)?\s*[:：、.．-]?\s*/iu,
      "",
    )
    .replace(/[\s\p{P}\p{S}]/gu, "");
}

export function uniquePlayableStoryTreeActions(
  beats: readonly PlayableStoryTreeBeat[],
): PlayableStoryTreeBeat[] {
  const seen = new Set<string>();
  return beats.filter((beat) => {
    if (beat.kind !== "choice" && beat.kind !== "operation") return false;
    const text = normalizePlayableStoryTreeActionText(beat.text);
    const key = `${beat.kind}\0${text || beat.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function playableStoryTreeChoiceLabel(text: string): string {
  const bracketed = text.match(/[【\[]([^】\]]+)[】\]]/u)?.[1];
  if (bracketed?.trim()) return bracketed.trim().slice(0, 240);
  return text
    .replace(
      /^(?:选项|选择|操作)\s*(?:[a-z]\s*\d*|[一二三四五六七八九十\d]+)?\s*[:：、.．-]?\s*/iu,
      "",
    )
    .trim()
    .slice(0, 240);
}

function explicitScreenplayDestination(text: string): string | undefined {
  return text.match(/(?:[，,：:]\s*(?:前往|进入)|(?:本段|播放|场景|剧情)结束后\s*(?:前往|进入)|跳转至|跳转到|→)\s*([^，,。；;\n]+)/u)?.[1]?.trim();
}

/** Resolve explicit destinations in screenplay text before applying positional suggestions. */
export function resolveExplicitScreenplayRoutes(tree: PlayableStoryTree): PlayableStoryTree {
  const sections = tree.chapters.flatMap((chapter) => chapter.episodes.flatMap((episode) => episode.sections))
    .filter((section) => !section.sourceRemoved);
  const normalize = (value: string) => value.normalize("NFKC").trim();
  const names = new Map<string, PlayableStoryTreeSection[]>();
  for (const section of sections) {
    const original = section.sourceSnapshot.heading.replace(/^\d+[-－]\d+[A-Z]?\s*/u, "").trim();
    for (const name of new Set([section.title, original].map(normalize).filter(Boolean))) {
      names.set(name, [...(names.get(name) ?? []), section]);
    }
  }
  let links = [...tree.links];
  for (const section of sections) {
    const choices = uniquePlayableStoryTreeActions(section.beats).filter((beat) => beat.kind === "choice");
    const relevant = choices.length ? choices : section.beats.filter((beat) => explicitScreenplayDestination(beat.text));
    if (!relevant.length) continue;
    const resolved = relevant.map((beat) => {
      const reference = explicitScreenplayDestination(beat.text);
      const targets = reference ? names.get(normalize(reference)) ?? [] : [];
      return targets.length === 1 && targets[0]!.id !== section.id ? { beat, target: targets[0]! } : undefined;
    });
    const existing = links.filter((link) => link.fromSectionId === section.id);
    // Do not turn an unresolved named destination into a positional guess.
    if (resolved.some((item) => !item)) {
      if (relevant.some((beat) => explicitScreenplayDestination(beat.text))) {
        links = links.filter((link) => link.fromSectionId !== section.id || !isUnchangedSourceRoute(link));
      }
      continue;
    }
    if (existing.some((link) => !isUnchangedSourceRoute(link))) continue;
    const rest = links.filter((link) => link.fromSectionId !== section.id);
    const used = new Set(rest.map((link) => link.id));
    const explicit = resolved.map((item, index) => {
      const { beat, target } = item!;
      const base = `link-${section.id}-to-${target.id}`.slice(0, 210);
      let id = base;
      for (let suffix = 2; used.has(id); suffix += 1) id = `${base}-${suffix}`;
      used.add(id);
      const label = choices.length ? beat.text.slice(0, 240) : "继续";
      const status = "suggested" as const;
      return { id, fromSectionId: section.id, toSectionId: target.id, label, status,
        sourceSnapshot: { fromSectionId: section.id, toSectionId: target.id, label, status } };
    });
    // Keep established link ordering when nothing needs changing.
    if (JSON.stringify(existing) !== JSON.stringify(explicit)) links = [...rest, ...explicit];
  }
  return JSON.stringify(links) === JSON.stringify(tree.links) ? tree : { ...tree, links };
}

function isUnchangedSourceRoute(link: PlayableStoryTree["links"][number]): boolean {
  const snapshot = link.sourceSnapshot;
  return Boolean(snapshot && link.fromSectionId === snapshot.fromSectionId &&
    link.toSectionId === snapshot.toSectionId && link.label === snapshot.label &&
    link.status === snapshot.status &&
    JSON.stringify(link.affectionConditions ?? []) === JSON.stringify(snapshot.affectionConditions ?? []));
}

/** Fill structural gaps without replacing authored routes or chaining alternatives. */
export function completePlayableStoryTreeRoutes(
  tree: PlayableStoryTree,
): PlayableStoryTree {
  tree = resolveExplicitScreenplayRoutes(tree);
  const episodes = tree.chapters.flatMap((chapter) => chapter.episodes);
  const sections = episodes.flatMap((episode) => episode.sections);
  const active = sections.filter((section) => !section.sourceRemoved);
  const links = deduplicateStoryTreeLinks(tree.links);
  const alternativeIds = new Set<string>();
  for (const section of active) {
    const targets = new Set(
      tree.links
        .filter((link) => link.fromSectionId === section.id)
        .map((link) => link.toSectionId),
    );
    if (targets.size > 1) targets.forEach((id) => alternativeIds.add(id));
  }
  const isBranch = (section: PlayableStoryTreeSection) =>
    section.kind === "branch" || alternativeIds.has(section.id);
  const outgoing = (section: PlayableStoryTreeSection) =>
    links.filter((link) => link.fromSectionId === section.id);
  const add = (
    from: PlayableStoryTreeSection,
    to: PlayableStoryTreeSection,
    label: string,
  ) => {
    if (
      from.id === to.id ||
      links.some(
        (link) => link.fromSectionId === from.id && link.toSectionId === to.id,
      )
    )
      return;
    const base = `inferred-${from.id}-to-${to.id}`;
    let id = base;
    for (let suffix = 2; links.some((link) => link.id === id); suffix += 1) {
      id = `${base}-${suffix}`;
    }
    links.push({
      id,
      fromSectionId: from.id,
      toSectionId: to.id,
      label,
      status: "suggested",
    });
  };
  const terminal = (section: PlayableStoryTreeSection) =>
    section.kind === "ending" ||
    section.beats.some((beat) =>
      /返回故事线|返回上一级|重新选择|【(?:游戏结束|结局|失败结局)|达成.{0,12}结局/u.test(
        beat.text,
      ),
    );

  const operationBranchSectionIds = new Set<string>();
  for (const [episodeIndex, episode] of episodes.entries()) {
    for (const [index, section] of episode.sections.entries()) {
      if (section.sourceRemoved) continue;
      const actions = uniquePlayableStoryTreeActions(section.beats);
      const choices = actions.filter((beat) => beat.kind === "choice");
      const operations = actions.filter((beat) => beat.kind === "operation");
      const following = episode.sections[index + 1];
      const nextEpisode = episodes[episodeIndex + 1];
      const next = following ?? nextEpisode?.sections[0];
      const candidates = following
        ? episode.sections.slice(index + 1)
        : (nextEpisode?.sections ?? []);
      const branchEnd = candidates.findIndex(
        (item) => item.sourceRemoved || item.kind !== "branch",
      );
      const branches = candidates.slice(
        0,
        branchEnd < 0 ? candidates.length : branchEnd,
      );
      const existing = outgoing(section);
      const explicitTarget = section.beats.some((beat) => explicitScreenplayDestination(beat.text));
      const operationHasBranches =
        choices.length === 0 &&
        operations.length > 1 &&
        branches.length > 1 &&
        existing.every((link) =>
          branches.some((branch) => branch.id === link.toSectionId),
        ) &&
        (section.kind !== "branch" ||
          branches.filter((branch) =>
            operations.some((operation) => matchesChoice(operation.text, branch.title)),
          ).length > 1);
      if (operationHasBranches) operationBranchSectionIds.add(section.id);
      if (terminal(section) && !operationHasBranches) continue;
      const branchActions = choices.length ? choices : operationHasBranches ? operations : [];
      if (branchActions.length) {
        if (explicitTarget && existing.length < branchActions.length) continue;
        // Only inspect the immediately following branch group, even if its scene
        // numbers differ (e.g. 4-1A, 4-2B, 4-2C). Existing destinations win.
        relabelGenericChoiceRoutes(branchActions, existing, active);
        const remaining = Math.max(0, branchActions.length - existing.length);
        if (!remaining) continue;
        const unlinked = branches.filter(
          (branch) => !existing.some((link) => link.toSectionId === branch.id),
        );
        const usedChoices = new Set(
          existing.flatMap((link) => {
            const target = active.find((item) => item.id === link.toSectionId);
            return branchActions
              .filter((choice) =>
                matchesChoice(choice.text, target?.title ?? "") ||
                matchesChoice(choice.text, link.label),
              )
              .map((choice) => choice.id);
          }),
        );
        let added = 0;
        for (const branch of unlinked) {
          const matching = branchActions.filter(
            (choice) =>
              !usedChoices.has(choice.id) &&
              matchesChoice(choice.text, branch.title),
          );
          if (matching.length !== 1 || added >= remaining) continue;
          add(section, branch, matching[0]!.text.slice(0, 240));
          usedChoices.add(matching[0]!.id);
          added += 1;
        }
        // Positional mapping is only safe within one complete candidate group.
        if (
          branches.length === branchActions.length &&
          existing.every((link) =>
            branches.some((branch) => branch.id === link.toSectionId),
          )
        ) {
          for (const branch of branches) {
            if (outgoing(section).length >= branchActions.length) break;
            add(section, branch, branch.title.slice(0, 240));
          }
        }
        continue;
      }
      if (outgoing(section).length) continue;
      if (explicitTarget) continue;
      // A previously generated exit removed by the author is not a missing route.
      if (section.canvasSnapshot?.exits.length) continue;
      const text = section.beats.map((beat) => beat.text).join("\n");
      const references = [
        ...text.matchAll(
          /(?:后续接|接续|接入|跳转到|转至)\s*(\d+)\s*[-－—]\s*(\d+)\s*([A-Za-z])?/gu,
        ),
      ];
      if (references.length) {
        const targets = references.flatMap((match) =>
          active.filter(
            (item) =>
              item.episodeNumber === Number(match[1]) &&
              item.sceneNumber === Number(match[2]) &&
              (item.sceneSuffix ?? "").toUpperCase() ===
                (match[3] ?? "").toUpperCase(),
          ),
        );
        if (targets.length === 1) add(section, targets[0]!, "后续接");
        continue;
      }
      if (isBranch(section)) {
        const rest = episode.sections.slice(index + 1);
        const merge =
          rest.find((item) => !isBranch(item) || item.sourceRemoved) ??
          nextEpisode?.sections[0];
        if (merge && !merge.sourceRemoved && !isBranch(merge)) {
          add(section, merge, "主线汇合");
        }
      } else if (next && !next.sourceRemoved && !isBranch(next)) {
        add(section, next, following ? "继续" : "下一集");
      }
    }
  }
  const expanded = expandSingleContinuationRoutes(
    active,
    links,
    operationBranchSectionIds,
  );
  return sameStoryTreeLinks(tree.links, expanded)
    ? tree
    : { ...tree, links: expanded };
}

function relabelGenericChoiceRoutes(
  choices: readonly PlayableStoryTreeBeat[],
  outgoing: readonly PlayableStoryTree["links"][number][],
  active: readonly PlayableStoryTreeSection[],
): void {
  if (choices.length < 2 || outgoing.length !== choices.length) return;

  const assigned = new Set<string>();
  const generic = outgoing.filter((link) => isGenericStoryRoute(link.label));
  for (const link of generic) {
    const targetTitle = active.find((item) => item.id === link.toSectionId)?.title;
    const matches = choices.filter(
      (choice) =>
        !assigned.has(choice.id) &&
        targetTitle &&
        matchesChoice(choice.text, targetTitle),
    );
    if (matches.length === 1) {
      link.label = playableStoryTreeChoiceLabel(matches[0]!.text);
      assigned.add(matches[0]!.id);
    }
  }

  for (const link of generic) {
    if (!isGenericStoryRoute(link.label)) continue;
    const choice = choices.find((item) => !assigned.has(item.id));
    if (!choice) break;
    link.label = playableStoryTreeChoiceLabel(choice.text);
    assigned.add(choice.id);
  }
}

export function playableStoryTreeExitLabel(
  label: string,
  targetTitle?: string,
): string {
  const normalized = label.trim();
  const isGeneric =
    !normalized || ["继续", "下一集", "主线汇合"].includes(normalized);
  return (isGeneric ? targetTitle || normalized || "继续" : normalized).slice(
    0,
    120,
  );
}

function matchesChoice(text: string, title: string): boolean {
  const action = normalizePlayableStoryTreeActionText(text);
  const target = normalizePlayableStoryTreeActionText(title);
  return Boolean(
    action && target && (action === target || action.endsWith(target)),
  );
}

function deduplicateStoryTreeLinks(
  links: readonly PlayableStoryTree["links"][number][],
): PlayableStoryTree["links"] {
  const seen = new Set<string>();
  return links
    .filter((link) => {
      const key = `${link.fromSectionId}\0${link.toSectionId}\0${normalizePlayableStoryTreeActionText(link.label)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((link) => ({ ...link }));
}

function expandSingleContinuationRoutes(
  sections: readonly PlayableStoryTreeSection[],
  links: PlayableStoryTree["links"],
  operationBranchSectionIds: ReadonlySet<string>,
): PlayableStoryTree["links"] {
  const result = [...links];
  for (const section of sections) {
    const actions = uniquePlayableStoryTreeActions(section.beats);
    const choices = actions.filter((beat) => beat.kind === "choice");
    const operations = actions.filter((beat) => beat.kind === "operation");
    const sharedOperations =
      choices.length === 0 &&
      operations.length > 1 &&
      !operationBranchSectionIds.has(section.id);
    const continuations = sharedOperations ? operations : choices;
    if (continuations.length < 2) continue;
    if (continuations.some((action) => explicitScreenplayDestination(action.text))) continue;
    const outgoing = result.filter((link) => link.fromSectionId === section.id);
    if (
      outgoing.length !== 1 ||
      (!sharedOperations && !isGenericStoryRoute(outgoing[0]!.label))
    ) continue;
    const original = outgoing[0]!;
    const index = result.indexOf(original);
    const ids = new Set(result.map((link) => link.id));
    const expanded = continuations.map((action, actionIndex) => {
      const label = action.text.trim().slice(0, 240);
      const status = sharedOperations ? original.status : "suggested" as const;
      if (actionIndex === 0) {
        return { ...original, label, status };
      }
      const baseId = `${original.id}-${sharedOperations ? "operation" : "choice"}-${actionIndex + 1}`.slice(0, 120);
      let id = baseId;
      for (let suffix = 2; ids.has(id); suffix += 1) {
        id = `${baseId.slice(0, 120 - String(suffix).length - 1)}-${suffix}`;
      }
      ids.add(id);
      const { sourceSnapshot: _sourceSnapshot, ...link } = original;
      return {
        ...link,
        id,
        label,
        status,
      };
    });
    result.splice(index, 1, ...expanded);
  }
  return result;
}

function isGenericStoryRoute(label: string): boolean {
  return !label.trim() || ["继续", "下一集", "主线汇合"].includes(label.trim());
}

function sameStoryTreeLinks(
  left: readonly PlayableStoryTree["links"][number][],
  right: readonly PlayableStoryTree["links"][number][],
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}
