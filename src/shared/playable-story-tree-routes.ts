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

const SCREENPLAY_NAVIGATION_OPERATION =
  /跳转|转至|进入|前往|后续接|接续|接入|下一[场集]|返回|结局|成功|失败|→|\b(?:go to|jump to|next scene)\b/iu;

/** Return true when a screenplay operation line explicitly describes scene navigation or outcomes. */
export function isScreenplayNavigationOperation(text: string): boolean {
  return (
    SCREENPLAY_NAVIGATION_OPERATION.test(text) ||
    Boolean(explicitScreenplayDestination(text))
  );
}

export interface PlayableStoryTreeInSceneOptions {
  assignedActionIds?: ReadonlySet<string>;
  routeCount?: number;
  requiredRouteActions?: number;
}

function hasExplicitScreenplayDestination(
  section: PlayableStoryTreeSection,
): boolean {
  return section.beats.some(
    (beat) =>
      Boolean(explicitScreenplayDestination(beat.text, beat.kind)) ||
      explicitNumberedSceneReferences(beat.text).length > 0,
  );
}

/**
 * Identifies operation beats that belong inside the mounted scene rather than
 * acting as exit buttons: pre-choice operations followed by narrative (`plot` or
 * `state`), or choice-less operations followed by narrative before the next exit
 * (or at the end of a route-less scene such as a linear ending) while keeping
 * enough candidate actions for the scene's outgoing routes.
 */
export function playableStoryTreeInSceneActionIds(
  section: PlayableStoryTreeSection,
  options: PlayableStoryTreeInSceneOptions = {},
): Set<string> {
  const { assignedActionIds, routeCount = 0, requiredRouteActions } = options;
  const expectsExplicitRoute =
    section.kind !== "ending" && hasExplicitScreenplayDestination(section);
  const effectiveRouteCount = Math.max(routeCount, expectsExplicitRoute ? 1 : 0);
  const inScene = new Set<string>();
  const firstChoice = section.beats.findIndex((beat) => beat.kind === "choice");
  const scanStart = firstChoice >= 0 ? firstChoice - 1 : section.beats.length - 1;
  const minRemainingActions =
    firstChoice >= 0
      ? 0
      : Math.max(
          requiredRouteActions ?? (effectiveRouteCount > 0 ? 1 : 0),
          expectsExplicitRoute && routeCount === 0 ? 1 : 0,
        );
  const candidateOps =
    firstChoice < 0 && effectiveRouteCount > 0
      ? section.beats.slice(0, scanStart + 1).filter(
          (beat) =>
            beat.kind === "operation" &&
            !beat.affection &&
            !assignedActionIds?.has(beat.id),
        ).length
      : 0;
  let hasNarrativeBeforeNextBoundary = false;
  let hasFollowingAction = false;
  for (let i = scanStart; i >= 0; i--) {
    const beat = section.beats[i]!;
    if (beat.kind === "plot" || beat.kind === "state") {
      hasNarrativeBeforeNextBoundary = true;
      continue;
    }
    if (beat.kind !== "operation") continue;
    const eligible =
      !beat.affection &&
      !assignedActionIds?.has(beat.id) &&
      !isScreenplayNavigationOperation(beat.text) &&
      hasNarrativeBeforeNextBoundary &&
      (firstChoice >= 0 ||
        effectiveRouteCount === 0 ||
        (hasFollowingAction && candidateOps - inScene.size > minRemainingActions));
    if (eligible) {
      inScene.add(beat.id);
    } else {
      hasFollowingAction = true;
      if (firstChoice < 0) hasNarrativeBeforeNextBoundary = false;
    }
  }
  return inScene;
}

function explicitNumberedSceneReferences(text: string): RegExpMatchArray[] {
  return [
    ...text.matchAll(
      /(?:后续接|接续|接入|跳转到|转至)\s*(\d+)\s*[-－—]\s*(\d+)\s*([A-Za-z])?/gu,
    ),
  ];
}

function explicitOutgoingMatchedActionIds(
  section: PlayableStoryTreeSection,
  outgoingLinks: readonly PlayableStoryTree["links"][number][],
  activeSections: readonly PlayableStoryTreeSection[],
): Set<string> {
  const actions = uniquePlayableStoryTreeActions(section.beats);
  const byId = new Map(activeSections.map((item) => [item.id, item]));
  const matched = new Set<string>();
  for (const link of outgoingLinks) {
    const targetTitle = byId.get(link.toSectionId)?.title ?? "";
    const routeLabel = isGenericStoryRoute(link.label) ? "" : link.label;
    const candidates = actions.filter(
      (action) =>
        (targetTitle && matchesChoice(action.text, targetTitle)) ||
        (routeLabel && matchesChoice(action.text, routeLabel)),
    );
    if (candidates.length === 1) matched.add(candidates[0]!.id);
  }
  return matched;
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

function explicitScreenplayDestination(
  text: string,
  beatKind?: PlayableStoryTreeBeat["kind"],
): string | undefined {
  const keywordMatch = text.match(
    /(?:[，,：:]\s*(?:前往|进入)|(?:本段|播放|场景|剧情)结束后\s*(?:前往|进入)|跳转至|跳转到)\s*([^，,。；;\n]+)/u,
  )?.[1]?.trim();
  if (keywordMatch) return keywordMatch;
  if (beatKind === "plot" || beatKind === "state") return undefined;
  const arrowMatch = text.match(/→\s*([^，,。；;\n]+)/u)?.[1]?.trim();
  if (!arrowMatch || /^(?:接续原剧情|继续原剧情|原剧情|主线)$/u.test(arrowMatch)) {
    return undefined;
  }
  return arrowMatch;
}

/** Resolve explicit destinations in screenplay text before applying positional suggestions. */
export function resolveExplicitScreenplayRoutes(tree: PlayableStoryTree): PlayableStoryTree {
  const sections = tree.chapters.flatMap((chapter) => chapter.episodes.flatMap((episode) => episode.sections))
    .filter((section) => !section.sourceRemoved);
  const activeIds = new Set(sections.map((section) => section.id));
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
    const relevant = choices.length ? choices : section.beats.filter((beat) => explicitScreenplayDestination(beat.text, beat.kind));
    if (!relevant.length) continue;
    const resolved = relevant.map((beat) => {
      const reference = explicitScreenplayDestination(beat.text, beat.kind);
      const targets = reference ? names.get(normalize(reference)) ?? [] : [];
      return targets.length === 1 && targets[0]!.id !== section.id ? { beat, target: targets[0]! } : undefined;
    });
    const existing = links.filter((link) => link.fromSectionId === section.id);
    // Do not turn an unresolved named destination into a positional guess.
    if (resolved.some((item) => !item)) {
      if (relevant.some((beat) => explicitScreenplayDestination(beat.text, beat.kind))) {
        links = links.filter((link) => link.fromSectionId !== section.id || !isUnchangedSourceRoute(link));
      }
      continue;
    }
    if (
      existing.length === 0 &&
      resolved.every((item) => item && hasRemovedExitTarget(section, activeIds, item.target.id))
    ) {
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

function hasRemovedExitTarget(
  section: PlayableStoryTreeSection,
  activeIds: ReadonlySet<string>,
  targetId?: string,
): boolean {
  const snapshot = section.canvasSnapshot;
  if (!snapshot) return false;
  if (targetId) {
    return (
      snapshot.exits.some((exit) => exit.targetSectionId === targetId) ||
      Boolean(snapshot.removedExitTargetIds?.includes(targetId))
    );
  }
  return (
    snapshot.exits.some(
      (exit) => Boolean(exit.targetSectionId) && activeIds.has(exit.targetSectionId),
    ) ||
    Boolean(snapshot.removedExitTargetIds?.some((id) => activeIds.has(id)))
  );
}

export function resolveSectionNumberedReferences(
  section: PlayableStoryTreeSection,
  active: readonly PlayableStoryTreeSection[],
): {
  hasReferences: boolean;
  unresolved: boolean;
  actionTargets: Array<{ beat: PlayableStoryTreeBeat; target: PlayableStoryTreeSection }>;
  narrativeTargets: PlayableStoryTreeSection[];
} {
  let hasReferences = false;
  let unresolved = false;
  const actionTargets: Array<{
    beat: PlayableStoryTreeBeat;
    target: PlayableStoryTreeSection;
  }> = [];
  const narrativeTargets: PlayableStoryTreeSection[] = [];
  for (const beat of section.beats) {
    const refs = explicitNumberedSceneReferences(beat.text);
    if (!refs.length) continue;
    hasReferences = true;
    const matched = refs.map((match) =>
      active.filter(
        (item) =>
          item.episodeNumber === Number(match[1]) &&
          item.sceneNumber === Number(match[2]) &&
          (item.sceneSuffix ?? "").toUpperCase() ===
            (match[3] ?? "").toUpperCase(),
      ),
    );
    if (matched.some((items) => items.length !== 1)) {
      unresolved = true;
      continue;
    }
    if (beat.kind === "choice" || beat.kind === "operation") {
      if (matched.length !== 1) {
        unresolved = true;
        continue;
      }
      actionTargets.push({ beat, target: matched[0]![0]! });
    } else {
      for (const items of matched) narrativeTargets.push(items[0]!);
    }
  }
  return { hasReferences, unresolved, actionTargets, narrativeTargets };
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
  const activeIds = new Set(active.map((section) => section.id));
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
    routeOptions?: { allowSameTargetDifferentLabel?: boolean; sourceManaged?: boolean },
  ) => {
    const normalizedLabel = normalizePlayableStoryTreeActionText(label);
    if (
      from.id === to.id ||
      links.some(
        (link) =>
          link.fromSectionId === from.id &&
          link.toSectionId === to.id &&
          (!routeOptions?.allowSameTargetDifferentLabel ||
            normalizePlayableStoryTreeActionText(link.label) === normalizedLabel),
      )
    )
      return;
    const base = `inferred-${from.id}-to-${to.id}`;
    let id = base;
    for (let suffix = 2; links.some((link) => link.id === id); suffix += 1) {
      id = `${base}-${suffix}`;
    }
    const status = "suggested" as const;
    links.push({
      id,
      fromSectionId: from.id,
      toSectionId: to.id,
      label,
      status,
      ...(routeOptions?.sourceManaged
        ? {
            sourceSnapshot: {
              fromSectionId: from.id,
              toSectionId: to.id,
              label,
              status,
            },
          }
        : {}),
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
      const explicitTarget = section.beats.some((beat) => explicitScreenplayDestination(beat.text, beat.kind));
      const matchedActionIds = explicitOutgoingMatchedActionIds(section, existing, active);
      const rawOperations = actions.filter((beat) => beat.kind === "operation");
      const branchReserveIds =
        choices.length === 0 && branches.length > 1
          ? new Set(
              rawOperations
                .filter(
                  (beat) =>
                    rawOperations.filter((item) => !isScreenplayNavigationOperation(item.text)).length <=
                      branches.length ||
                    branches.some((branch) => matchesChoice(beat.text, branch.title)),
                )
                .map((beat) => beat.id),
            )
          : undefined;
      const reservedIds = new Set([...matchedActionIds, ...(branchReserveIds ?? [])]);
      const plannedRouteCount =
        existing.length ||
        (branches.length > 1 ? branches.length : !terminal(section) && next ? 1 : 0);
      const inSceneIds = playableStoryTreeInSceneActionIds(section, {
        assignedActionIds: reservedIds.size ? reservedIds : undefined,
        routeCount: plannedRouteCount,
        requiredRouteActions: Math.max(0, plannedRouteCount - matchedActionIds.size),
      });
      const operations = actions.filter(
        (beat) => beat.kind === "operation" && !inSceneIds.has(beat.id),
      );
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
      const numRefs = resolveSectionNumberedReferences(section, active);
      if (numRefs.hasReferences) {
        // Drop auto-generated sequential links ("继续"/"下一集"/"主线汇合") even if an
        // authored/confirmed/inferred numbered route already exists (e.g., after screenplay re-import).
        for (let i = links.length - 1; i >= 0; i -= 1) {
          const link = links[i]!;
          if (
            link.fromSectionId === section.id &&
            !link.id.startsWith("inferred-") &&
            link.label.trim() !== "后续接" &&
            isUnchangedSourceRoute(link) &&
            isGenericStoryRoute(link.label)
          ) {
            links.splice(i, 1);
          }
        }
        const remaining = outgoing(section);
        const presentTargetIds = new Set(remaining.map((link) => link.toSectionId));
        if (remaining.every(isUnchangedSourceRoute)) {
          for (let i = links.length - 1; i >= 0; i -= 1) {
            if (links[i]!.fromSectionId === section.id) links.splice(i, 1);
          }
          if (!numRefs.unresolved) {
            if (numRefs.actionTargets.length > 0 && numRefs.narrativeTargets.length === 0) {
              for (const { beat, target } of numRefs.actionTargets) {
                if (
                  !presentTargetIds.has(target.id) &&
                  hasRemovedExitTarget(section, activeIds, target.id)
                ) continue;
                add(section, target, beat.text.slice(0, 240), {
                  allowSameTargetDifferentLabel: true,
                  sourceManaged: true,
                });
              }
            } else if (numRefs.actionTargets.length === 0) {
              const uniqueTargets = new Map(
                numRefs.narrativeTargets.map((item) => [item.id, item]),
              );
              if (uniqueTargets.size === 1) {
                const target = [...uniqueTargets.values()][0]!;
                if (
                  presentTargetIds.has(target.id) ||
                  !hasRemovedExitTarget(section, activeIds, target.id)
                ) {
                  add(section, target, "后续接", { sourceManaged: true });
                }
              }
            }
          }
        }
        continue;
      }
      if (outgoing(section).length) continue;
      if (explicitTarget) continue;
      // A previously generated exit to an active section removed by the author is not a missing route.
      if (hasRemovedExitTarget(section, activeIds)) continue;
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
    !normalized || ["继续", "下一集", "主线汇合", "后续接"].includes(normalized);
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
    const outgoing = result.filter((link) => link.fromSectionId === section.id);
    if (outgoing.length !== 1 || !isGenericStoryRoute(outgoing[0]!.label)) continue;
    const matchedActionIds = explicitOutgoingMatchedActionIds(section, outgoing, sections);
    if (matchedActionIds.size > 0) continue;
    const actions = uniquePlayableStoryTreeActions(section.beats);
    const choices = actions.filter((beat) => beat.kind === "choice");
    const inSceneIds = operationBranchSectionIds.has(section.id)
      ? new Set<string>()
      : playableStoryTreeInSceneActionIds(section, {
          routeCount: outgoing.length,
          requiredRouteActions: outgoing.length,
        });
    const operations = actions.filter(
      (beat) => beat.kind === "operation" && !inSceneIds.has(beat.id),
    );
    const sharedOperations =
      choices.length === 0 &&
      operations.length > 1 &&
      !operationBranchSectionIds.has(section.id);
    const continuations = sharedOperations ? operations : choices;
    if (continuations.length < 2) continue;
    if (continuations.some((action) => explicitScreenplayDestination(action.text, action.kind))) continue;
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
  return !label.trim() || ["继续", "下一集", "主线汇合", "后续接"].includes(label.trim());
}

function sameStoryTreeLinks(
  left: readonly PlayableStoryTree["links"][number][],
  right: readonly PlayableStoryTree["links"][number][],
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}
