import type { PlayableStoryTree, PlayableStoryTreeSection } from "../shared/playable-story-tree.js";

export type Resource = { key: string; name: string; kind: string; prompt: string; asset?: string; locked?: boolean; history?: string[] };
export function updateResource(row:Resource, patch:Partial<Resource>):Resource {
  if (!("asset" in patch) || row.asset===patch.asset) return {...row,...patch};
  const history=(row.history ?? []).filter(id=>id!==patch.asset && id!==row.asset);
  if (row.asset) history.unshift(row.asset);
  return {...row,...patch,history};
}
export function resourceImageInput<T extends { aspectRatio: string; resolution: string }>(row: Resource, options: readonly T[]) {
  const character = row.kind === "角色";
  const option = (character && ["16:9","3:2","4:3","21:9"].map(ratio =>
    options.find(o => o.aspectRatio === ratio)).find(Boolean)) || options[0];
  const prompt = character ? [
    `横版写实电影角色设定图，唯一角色：${row.name}。以下资料只用于提取外貌、时代和服饰：`,
    row.prompt.replace(/【未分章\s*\/[^】]*】/g,"").replace("统一写实电影质感，单一画面，无文字和水印。","").trim(),
    "固定构图：左侧三分之一为高清正面半身像，右侧三分之二为同一人的全身三视图，从左到右依次为正面、侧面、背面。三视图自然站立、等高对齐，从头到脚完整可见，互不遮挡。",
    "四个视图的五官、发型、体型、服装和配饰完全一致。纯色背景，无文字、无水印，不画剧情场景、剧情动作或其他人物。",
  ].join("\n") : row.prompt;
  return {prompt, ...(option ? {resolution:option.resolution,aspectRatio:option.aspectRatio} : {})};
}
export function storyResources(tree: PlayableStoryTree): Resource[] {
  const info = tree.overview;
  if (!info) return [];
  const core = info.coreElements;
  const world = info.world.slice(0,400);
  const removed = tree.removedCoreElements;
  const rows = new Map<string, Resource>();
  function add(kind: string, name: string, detail = "") {
    name = name.trim();
    const key = `${kind}:${name}`;
    if (name && !rows.has(key)) rows.set(key, {key, kind, name, prompt: kind === "角色" ?
      `角色：${name}。${detail}\n时代与世界观参考：${world}` :
      `影视${kind}设定，${name}。${detail}\n${world}。统一写实电影质感，单一画面，无文字和水印。`});
  }
  for (const name of [...core?.characters ?? [], ...info.characters.map(c => c.name)]) {
    if (!removed?.characters.includes(name)) add("角色", name, info.characters.find(c => c.name === name)?.description);
  }
  for (const name of [...core?.scenes ?? [], ...info.scenes ?? []]) {
    if (!removed?.scenes.includes(name)) add("场景", name, info.sceneGroups?.find(s => s.name === name)?.location);
  }
  for (const name of [...core?.props ?? [], ...info.props]) if (!removed?.props.includes(name)) add("道具", name);
  for (const look of core?.characterLooks ?? []) {
    if (!removed?.characterLooks.some(x => x.characterName === look.characterName && x.outfit === look.outfit)
      && !removed?.characters.includes(look.characterName))
      add("造型", `${look.characterName} / ${look.outfit}`, info.characters.find(c => c.name === look.characterName)?.description);
  }
  return [...rows.values()];
}

export function sceneSeconds(section: PlayableStoryTreeSection) {
  const text = `${section.title}\n${section.scriptText}`;
  const clock = text.match(/(?:节点时长|场景时长|总时长|时长|duration)\s*[:：]?\s*(?:(\d+)[:：])?(\d{1,3})[:：]([0-5]\d)(?!\d)/i);
  if (clock) return Math.max(1, Number(clock[1] ?? 0)*3600 + Number(clock[2])*60 + Number(clock[3]));
  const explicit = text.match(/(?:节点时长|场景时长|总时长|时长|duration)\s*[:：]?\s*(?:(\d+)\s*分(?:钟)?)?\s*(\d+)\s*(?:秒|s\b)/i);
  if (explicit) return Math.max(1, Number(explicit[1] ?? 0) * 60 + Number(explicit[2]));
  const minutes=text.match(/(?:节点时长|场景时长|总时长|时长|duration)\s*[:：]?\s*(\d+)\s*分钟/i);
  if (minutes) return Math.max(1, Number(minutes[1])*60);
  const count = section.scriptText.replace(/\s+/g, "").length;
  return Math.max(section.kind === "branch" ? 30 : 5, Math.ceil(count / 4));
}

// Reuse a continuation only when it was made from this exact preceding clip.
export function linkedShotId(clips: Record<string,string>, base: string, previous: string | undefined, index: number) {
  if (!index) return base;
  if (!previous) return "";
  if (clips[base] && clips[`frame:${base}:${previous}`] &&
      Object.keys(clips).filter(key=>key.startsWith(`frame:${base}:`)).length === 1) return base;
  return JSON.stringify([base, previous]);
}

// Prefer the fewest requests; trim only when the model cannot represent the exact length.
export function splitStoryShots(seconds: number, options: readonly number[], script: string) {
  const lengths = [...new Set(options)].filter(n => Number.isInteger(n) && n > 0 && n <= 60).sort((a,b) => b-a);
  if (!lengths.length || !Number.isInteger(seconds) || seconds < 1 || seconds > 7200) return [];
  const best = [0], take = [0];
  let total = 0;
  for (let i = 1; i < seconds + lengths[0]!; i++) {
    best[i] = Infinity;
    for (const n of lengths) if (i >= n && best[i-n]! + 1 < best[i]!) {
      best[i] = best[i-n]! + 1;
      take[i] = n;
    }
    if (i >= seconds && Number.isFinite(best[i])) { total = i; break; }
  }
  const lines = script.split(/(?<=[。！？.!?\n])/u).map(s => s.trim()).filter(Boolean);
  let start = 0;
  const shots = [];
  while (total > 0) {
    const duration = take[total]!;
    const end = Math.min(start + duration, seconds);
    const from = Math.ceil(lines.length * start / seconds);
    const to = Math.ceil(lines.length * end / seconds);
    const prompt = lines.slice(from,to).join("\n") || (start ? "延续上一镜头的动作和情绪，不重复对白，不增加新剧情。" : "");
    shots.push({start, duration, seconds: end - start, prompt});
    total -= duration;
    start = end;
  }
  return shots;
}
