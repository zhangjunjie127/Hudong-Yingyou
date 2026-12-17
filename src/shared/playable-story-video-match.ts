export interface PlayableStoryVideoAsset {
  id: string;
  name: string;
  videoContentSha256?: string;
}

export interface PlayableStoryVideoMatchContext {
  chapterTitle: string;
  episodeTitle: string;
  episodeNumber: number;
  sceneTitle: string;
  sceneNumber?: number;
  sceneSuffix?: string;
}

export interface RankedPlayableStoryVideo {
  asset: PlayableStoryVideoAsset;
  score: number;
}

export function rankPlayableStoryVideos(
  context: PlayableStoryVideoMatchContext,
  assets: readonly PlayableStoryVideoAsset[],
): {
  candidates: RankedPlayableStoryVideo[];
  recommendedAssetId?: string;
} {
  const sceneTitle = normalize(context.sceneTitle);
  const episodeTitle = normalize(context.episodeTitle);
  const chapterTitle = normalize(context.chapterTitle);
  const ranked = assets
    .map((asset) => {
      const stem = asset.name.replace(/\.[^.]+$/u, "").normalize("NFKC").trim();
      const name = normalize(stem);
      const code = /^(\d+)[-－—](\d+)([a-z]?)(?=$|[\s_.-])/iu.exec(stem);
      const numbered = !!code && context.sceneNumber !== undefined;
      const exact = numbered && Number(code[1]) === context.episodeNumber &&
        Number(code[2]) === context.sceneNumber &&
        code[3]!.toUpperCase() === (context.sceneSuffix ?? "").toUpperCase();
      const sceneMatch =
        sceneTitle.length > 1 &&
        (name === sceneTitle || includesSceneTitle(name, sceneTitle));
      const episodes = namedEpisodes(asset.name);
      const episodeConflict = (numbered && !exact) || episodes.some((number) => number !== context.episodeNumber);
      const episodeMatch =
        !episodeConflict &&
        (episodes.includes(context.episodeNumber) ||
          (episodes.length === 0 && episodeTitle.length > 1 && name.includes(episodeTitle)));
      const chapterMatch =
        chapterTitle.length > 1 && name.includes(chapterTitle);
      return {
        asset,
        score:
          (exact ? 150 : sceneMatch ? (name === sceneTitle ? 100 : 90) : 0) +
          (episodeMatch ? 15 : 0) +
          (chapterMatch ? 5 : 0),
        sceneMatch: exact || sceneMatch,
        episodeConflict,
      };
    })
    .sort(
      (left, right) =>
        right.score - left.score ||
        left.asset.name.localeCompare(right.asset.name, "zh-CN") ||
        left.asset.id.localeCompare(right.asset.id),
    );
  const copies = new Set<string>();
  const candidates = ranked.filter(({ asset }) => {
    if (!asset.videoContentSha256) return true;
    const key = JSON.stringify([asset.name.normalize("NFKC").toLowerCase(), asset.videoContentSha256]);
    if (copies.has(key)) return false;
    copies.add(key);
    return true;
  });
  const first = candidates[0];
  const second = candidates[1];
  const recommendedAssetId =
    first?.sceneMatch &&
    !first.episodeConflict &&
    (!second || first.score > second.score)
      ? first.asset.id
      : undefined;

  return {
    candidates: candidates.map(({ asset, score }) => ({ asset, score })),
    ...(recommendedAssetId ? { recommendedAssetId } : {}),
  };
}

function includesSceneTitle(name: string, sceneTitle: string): boolean {
  if (!/\d$/u.test(sceneTitle)) return name.includes(sceneTitle);
  let index = name.indexOf(sceneTitle);
  while (index >= 0) {
    const nextCharacter = name[index + sceneTitle.length];
    if (!nextCharacter || !/\d/u.test(nextCharacter)) return true;
    index = name.indexOf(sceneTitle, index + 1);
  }
  return false;
}

function namedEpisodes(name: string): number[] {
  const normalized = name.normalize("NFKC");
  const numbers: number[] = [];
  for (const match of normalized.matchAll(
    /(?<![0-9零〇一二两三四五六七八九十百千])(?:第\s*)?([0-9零〇一二两三四五六七八九十百千]+)\s*(?:集|话|回|期)|(?<![a-z0-9])(?:episode|ep)[\s_-]*(\d+)(?!\d)/giu,
  )) {
    const value = match[1] ?? match[2]!;
    if (/^\d+$/u.test(value)) {
      numbers.push(Number(value));
      continue;
    }
    const digits: Record<string, number> = {
      零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4,
      五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
    };
    const units: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };
    let total = 0;
    let digit = 0;
    for (const character of value) {
      if (units[character]) {
        total += (digit || 1) * units[character]!;
        digit = 0;
      } else {
        digit = digit * 10 + (digits[character] ?? 0);
      }
    }
    numbers.push(total + digit);
  }
  return numbers;
}

function normalize(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}
