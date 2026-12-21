import {
  findNewPlayableScreenplayDuplicates,
  parseScreenplayText,
  playableStoryTreeSections,
  screenplayOrdinal,
  type PlayableStoryTree,
} from "../shared/playable-story-tree.js";
import { screenplayOverviewMatchesCurrentSource } from "../shared/playable-story-generation.js";
import { resolveSectionNumberedReferences } from "../shared/playable-story-tree-routes.js";
import { branchDurationIssues } from "./screenplay-branch-duration.js";

// Retrieve source passages, not assertions: dialogue may lie and routes may conflict.
const continuityCues = {
  clue: /伏笔|线索|证据|真相|揭开|揭晓|谜底|回收|\b(?:clue|evidence|revealed|solved)\b/iu,
  knowledge: /秘密|知情|得知|知道|发现|目睹|听见|瞒着|认出|\b(?:secret|knows?|knew|learned|witnessed|discovered)\b/iu,
  possession: /交给|交还|拿走|藏起|丢失|归还|销毁|捡起|钥匙|\b(?:gave|handed|lost|hid|destroyed|returned|key)\b/iu,
  character: /好感|受伤|重伤|身亡|死亡|失踪|苏醒|背叛|结盟|承诺|答应|发誓|\b(?:injured|died|missing|betrayed|promised|swore)\b/iu,
};

/** A short reading aid, not a substitute for the source or an assumption about which path was played. */
export function screenplayContinuationContext(tree: PlayableStoryTree): string {
  const scenes = playableStoryTreeSections(tree).filter(
    (scene) => !scene.sourceRemoved,
  );
  const refs = new Map(
    scenes.map((scene) => [
      scene.id,
      `${scene.episodeNumber}-${scene.sceneNumber}${scene.sceneSuffix ?? ""}`,
    ]),
  );
  const overview = screenplayOverviewMatchesCurrentSource(tree)
    ? tree.overview
    : undefined;
  const list = (items?: string[]) =>
    items?.slice(0, 5).map((value) => value.slice(0, 100));
  const background = overview && {
    world: (overview.worldSummary || overview.world).slice(0, 360),
    rules: list(overview.worldProfile?.rules),
    plot: (overview.plotSummary || overview.outline).slice(0, 600),
    characters: overview.characters
      .slice(0, 8)
      .map(({ name, role, description }) =>
        `${name}: ${role} ${description}`.slice(0, 145),
      ),
    clues: list(overview.clues?.length ? overview.clues : overview.clueSummary),
    props: list(overview.props),
    narrativeRules: list(overview.narrativeRules),
    conflicts: list(overview.conflicts),
    alternativeEndings: list(overview.endings),
  };
  const incoming = new Map<string, PlayableStoryTree["links"]>();
  const outgoing = new Map<string, PlayableStoryTree["links"]>();
  for (const link of tree.links) {
    if (!refs.has(link.fromSectionId) || !refs.has(link.toSectionId)) continue;
    const before = incoming.get(link.toSectionId) ?? [];
    before.push(link);
    incoming.set(link.toSectionId, before);
    const after = outgoing.get(link.fromSectionId) ?? [];
    after.push(link);
    outgoing.set(link.fromSectionId, after);
  }
  const evidence = new Map<string, string[]>();
  for (const item of overview?.evidence ?? []) {
    if (!item.matched || item.kind === "inference" || !item.quote.trim() ||
        (item.theme !== "clues" && item.theme !== "characters")) continue;
    const quotes = evidence.get(item.sectionId) ?? [];
    if (quotes.length < 4) quotes.push(item.quote);
    evidence.set(item.sectionId, quotes);
  }
  const passages = scenes.flatMap(scene => {
    const parents = incoming.get(scene.id) ?? [];
    const quotes = evidence.get(scene.id) ?? [];
    return scene.scriptText.split(/\r?\n/u).flatMap((line) => {
      const text = line.trim();
      if (!text || /^(?:选项|操作|【操作)/u.test(text)) return [];
      const topics = Object.entries(continuityCues).filter(([, cue]) => cue.test(text)).map(([topic]) => topic);
      if (quotes.some(quote => text.includes(quote))) topics.push("source");
      if (!topics.length) return [];
      return [{
        ref: refs.get(scene.id), kind: scene.kind, topics,
        title: scene.title.slice(0, 36),
        quote: text.length > 140 ? `${text.slice(0, 140)}…` : text,
        from: parents.slice(0, 3).map(link => ({
          ref: refs.get(link.fromSectionId), via: link.label.slice(0, 32), status: link.status,
        })),
        moreParents: parents.length > 3 || undefined,
      }];
    });
  });
  // Reserve both setup and latest evidence per topic before filling with recent changes.
  const selected = new Set<typeof passages[number]>();
  let remaining = 3000;
  function retain(entry: typeof passages[number] | undefined) {
    if (!entry || selected.has(entry)) return;
    const size = JSON.stringify(entry).length + 1;
    if (size > remaining) return;
    selected.add(entry);
    remaining -= size;
  }
  const newest = [...passages].reverse();
  for (const topic of [...Object.keys(continuityCues), "source"]) {
    retain(passages.find(item => item.topics.includes(topic)));
    retain(newest.find(item => item.topics.includes(topic)));
  }
  for (const entry of newest) {
    if (remaining < 40) break;
    retain(entry);
  }
  const memory = passages.filter(entry => selected.has(entry));
  const recent = scenes.slice(-10).map((scene) => ({
    ref: refs.get(scene.id),
    kind: scene.kind,
    title: scene.title.slice(0, 60),
    excerpt: scene.scriptText.trim().slice(-210),
    choices: scene.beats
      .filter((beat) => beat.kind === "choice")
      .slice(0, 7)
      .map((beat) => beat.text.slice(0, 60)),
    routes: (outgoing.get(scene.id) ?? [])
      .slice(0, 7)
      .map((link) => ({
        label: link.label.slice(0, 60),
        to: refs.get(link.toSectionId),
        status: link.status,
      })),
  }));
  // Retain older decision points and state changes with their original path references.
  const earlier = scenes.slice(0, -10).flatMap(scene => {
    const facts = scene.beats.filter(beat => beat.kind === "choice" || beat.kind === "state")
      .slice(0, 4).map(beat => beat.text.slice(0, 70));
    if (!facts.length && scene.kind === "scene") return [];
    return [{ ref: refs.get(scene.id), kind: scene.kind, facts,
      consequence: scene.beats.filter(b => b.kind === "plot").at(-1)?.text.slice(-100),
      routes: (outgoing.get(scene.id) ?? [])
        .slice(0, 4).map(link => ({ to: refs.get(link.toSectionId), status: link.status })) }];
  });
  // Anchor the first decision while keeping the latest consequences in order.
  const firstDecision = earlier.find(entry => entry.facts.length);
  if (earlier.length > 16) earlier.splice(0, earlier.length - 16);
  if (firstDecision && !earlier.includes(firstDecision)) {
    earlier[0] = firstDecision;
  }
  const data = { background, recent, earlier, memory };
  while (earlier.length && (JSON.stringify(earlier).length > 3000 || JSON.stringify(data).length > 11_500))
    earlier.splice(earlier.length > 1 && earlier[0] === firstDecision ? 1 : 0, 1);
  // Drop entire records, never cut JSON or combine independent endings into one timeline.
  while (JSON.stringify(data).length > 11_500 && recent.length > 1)
    recent.shift();
  while (memory.length && JSON.stringify(data).length > 11_500) memory.shift();
  if (JSON.stringify(data).length > 11_500) data.background = undefined;
  return JSON.stringify(data);
}

export interface EpisodeRange {
  first: number;
  last: number;
}

const continuationCount =
  /(?:续写|再写|接着写)\s*([零〇一二两三四五六七八九十百千\d]+)\s*集(?!以上|以下|左右)|\b(?:continue (?:with )?|write )(\d+) (?:more |additional )episodes\b/iu;

/** A numbered writing assignment takes precedence over the size of the planned series. */
export function requestedEpisodes(
  brief = "",
  next = 1,
): EpisodeRange | undefined {
  const text = brief.normalize("NFKC");
  const continuation = continuationCount.exec(text);
  if (continuation) {
    const count = screenplayOrdinal(continuation[1] ?? continuation[2]!);
    return { first: next, last: next + count - 1 };
  }
  const range =
    /(?:(?:第|只写|续写|生成|编写|^)\s*(\d+)\s*(?:集\s*)?[-–—~至到]\s*第?\s*(\d+)\s*集|\bepisodes?\s+(\d+)\s*(?:[-–—~]|to|through)\s*(\d+)\b)/imu.exec(
      text,
    );
  if (range)
    return {
      first: Number(range[1] ?? range[3]),
      last: Number(range[2] ?? range[4]),
    };
  const total =
    /(?:只写前?|写前|生成前?|编写前?|^前)\s*([零〇一二两三四五六七八九十百千\d]+)\s*集(?!以上|以下|左右)/mu.exec(
      text,
    ) ??
    /(?:共计?|总计|总集数\s*:?)\s*([零〇一二两三四五六七八九十百千\d]+)\s*集(?!以上|以下|左右)/u.exec(
      text,
    ) ??
    /(?:总集数|total episodes)\s*:\s*(\d+)\s*$/imu.exec(text) ??
    /\b(?:first|total(?: of)?|write|generate)\s+(\d+)\s+episodes\b/iu.exec(
      text,
    );
  if (total) return { first: 1, last: screenplayOrdinal(total[1]!) };
  return undefined;
}

export function requestsLinearStory(brief = ""): boolean {
  return /(?:^|[\s，。,:：；;])(?:单线直通结局|单线无分支|无分支剧本|One line straight to the ending|linear (?:story|screenplay) without branches)/iu.test(
    brief,
  );
}

/** Retain the author's explicit scope even if the agent shortens the tool's brief. */
export function screenplayAssignment(
  prompt = "",
  answers: string[] = [],
): string {
  const picked = answers.findLast(
    (answer) =>
      requestedEpisodes(answer) ||
      /^(?:完整剧本|Complete screenplay|\d+\s*(?:集|episodes))$/iu.test(
        answer.trim(),
      ),
  );
  const linear = answers.findLast((answer) => requestsLinearStory(answer));
  if (picked || linear) {
    const total = picked?.trim().match(/^(\d+)\s*(?:集|episodes)$/iu);
    const scope = total ? `Episodes 1–${total[1]}` : picked;
    return [scope && `Length: ${scope}`, linear, screenplayAssignment(prompt)]
      .filter(Boolean)
      .join("\n");
  }
  const continuation = continuationCount.exec(prompt);
  if (continuation) return continuation[0];
  const fields = prompt
    .split(/\r?\n/u)
    .filter((line) =>
      /^(?:篇幅|写作范围|集数范围|总集数|分支与结局|Length|Scope|Total episodes|Branches and endings)\s*[:：]/iu.test(
        line.trim(),
      ),
    );
  if (fields.length) {
    const assignment = fields.join("\n");
    if (requestedEpisodes(assignment)) return assignment;
    const requested = requestedEpisodes(prompt);
    return requested
      ? `${assignment}\nEpisodes ${requested.first}–${requested.last}`
      : assignment;
  }
  if (
    prompt.includes("请通过自然对话引导我") ||
    prompt.includes("Please guide me through developing my screenplay brief")
  )
    return "";
  if (
    /(?:编写|生成|写作|只写|续写|写第|^第\s*\d+|write|generate|episodes? \d)/iu.test(
      prompt,
    )
  ) {
    const range = requestedEpisodes(prompt);
    return [
      range && `Episodes ${range.first}–${range.last}`,
      requestsLinearStory(prompt) && "One line straight to the ending",
    ]
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

/** Prefer explicit numbered paths over adjacent-scene guesses in a fresh AI draft only. */
export function parseGeneratedScreenplay(lines: string[], fileName: string) {
  const parsed = parseScreenplayText(lines, fileName);
  const scenes = playableStoryTreeSections(parsed.tree);
  for (const scene of scenes) {
    const refs = resolveSectionNumberedReferences(scene, scenes);
    if (!refs.hasReferences || refs.unresolved || scene.kind === "ending")
      continue;
    const choices = scene.beats.filter((beat) => beat.kind === "choice");
    const targets = choices.length
      ? refs.actionTargets.filter(({ beat }) => beat.kind === "choice")
      : refs.narrativeTargets.map((target) => ({ target, beat: undefined }));
    if (
      targets.length !== (choices.length || 1) ||
      targets.some(({ target }) => target.id === scene.id) ||
      new Set(targets.map(({ target }) => target.id)).size !== targets.length
    )
      continue;
    parsed.tree.links = parsed.tree.links.filter(
      (link) => link.fromSectionId !== scene.id,
    );
    for (const { target, beat } of targets) {
      const route = {
        fromSectionId: scene.id,
        toSectionId: target.id,
        label: beat?.text.slice(0, 240) ?? "后续接",
        status: "suggested" as const,
      };
      parsed.tree.links.push({
        id: `link-${scene.id}-to-${target.id}`,
        ...route,
        sourceSnapshot: route,
      });
    }
  }
  return parsed;
}

/** Imports are deliberately tolerant. AI output must match its headings before the parser sorts or drops them. */
export function generatedScreenplayIssues(
  text: string,
  tree: PlayableStoryTree,
  range?: EpisodeRange,
): string[] {
  const headings = [
    ...text.matchAll(/^[ \t]*(?:第\s*(\d+)\s*集|Episode\s+(\d+)\b)/gimu),
  ].map((match) => Number(match[1] ?? match[2]));
  const episodes = tree.chapters.flatMap((chapter) => chapter.episodes);
  const issues: string[] = [];
  if (
    range &&
    (headings[0] !== range.first ||
      headings.at(-1) !== range.last ||
      headings.length !== range.last - range.first + 1)
  ) {
    issues.push(
      `Expected episodes ${range.first}-${range.last}, received ${headings.join(", ") || "none"}`,
    );
  }
  if (
    !headings.length ||
    headings.length !== episodes.length ||
    episodes.some(
      (episode, i) =>
        !episode.sourceHeading ||
        episode.number !== headings[i] ||
        episode.number < 1 ||
        (i > 0 && episode.number !== headings[i - 1]! + 1),
    )
  ) {
    issues.push(
      "Use consecutive episode headings with matching numbered scenes; do not skip, repeat or leave episodes empty",
    );
  }
  const refs = new Set<string>();
  for (const scene of playableStoryTreeSections(tree)) {
    const ref = `${scene.episodeNumber}-${scene.sceneNumber}${scene.sceneSuffix ?? ""}`;
    if (refs.has(ref)) issues.push(`Repeated scene number ${ref}`);
    refs.add(ref);
    if (!scene.scriptText.trim())
      issues.push(`Every scene needs screenplay text (${ref})`);
    for (const duplicate of findNewPlayableScreenplayDuplicates(
      "",
      scene.scriptText,
    )) {
      issues.push(
        `scene "${scene.title}" (${ref}) repeats choice or operation text "${duplicate}"`,
      );
    }
  }
  return [...issues, ...branchDurationIssues(tree)];
}
