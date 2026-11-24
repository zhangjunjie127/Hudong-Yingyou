import { expect, it } from "vitest";
import { parseScreenplayText } from "../src/shared/playable-story-tree.js";
import { screenplayOverviewFingerprint } from "../src/renderer/screenplay-overview.js";
import { buildScreenplayContinuationContext } from "../src/renderer/screenplay-continuation-context.js";

it("uses verified story memory and complete recent episodes for a long screenplay", () => {
  const lines = ["第1集：开端", "1-1 港口", "远古线索：主角的母亲曾救下海神。"];
  for (let number = 2; number <= 12; number += 1) {
    lines.push(`第${number}集：第${number}集`, `${number}-1 城中`, `第${number}集完整场景正文。`);
  }
  const tree = parseScreenplayText(lines, "story.txt").tree;
  tree.chapters[0]!.episodes.forEach((episode) => {
    episode.sections[0]!.scriptText = episode.number === 1
      ? "远古线索：主角的母亲曾救下海神。"
      : `第${episode.number}集完整场景正文。`.repeat(100);
  });
  delete tree.source?.screenplayText;
  tree.overview = {
    sourceFingerprint: screenplayOverviewFingerprint(tree),
    world: "海岬城每十年涨潮一次。",
    props: [],
    worldProfile: { timeAndPlace: "海岬城", socialOrder: "潮汐议会治理", rules: ["潮汐钟不可逆转"], stakes: ["第十三次潮汐将淹没旧城"] },
    outline: "主角追查母亲留下的海神线索。",
    plotSummary: "母亲救过海神，海神留下的债将在第十三次潮汐到期。",
    characters: [{ name: "林澈", role: "主角", description: "不相信神明，但始终保护妹妹。" }],
    conflicts: ["潮汐议会隐瞒旧城即将被淹的事实。"],
    clueSummary: ["母亲救过海神；第十三次潮汐是关键期限。"],
    narrativeRuleSummary: ["每次使用潮汐钟都会失去一段记忆。"],
    endingSummary: ["尚未揭示海神债务的最终代价。"],
  };
  const result = buildScreenplayContinuationContext(tree, "", 13, 18);

  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.prompt).toContain("第十三次潮汐将淹没旧城");
  expect(result.prompt).toContain("母亲救过海神");
  expect(result.prompt).toContain("不相信神明");
  expect(result.prompt).toContain("第10集完整场景正文");
  expect(result.prompt).toContain("第11集完整场景正文");
  expect(result.prompt).toContain("第12集完整场景正文");
  expect(result.prompt).not.toContain("远古线索：主角的母亲曾救下海神。");
  expect(result.storyMemory).toBeDefined();
});

it("rolls recent episodes forward while retaining the original story memory", () => {
  const tree = parseScreenplayText(
    ["第1集：开端", "1-1 房间", "主角发现一把钥匙。"],
    "story.txt",
  ).tree;
  const first = buildScreenplayContinuationContext(tree, "", 2, 4);
  expect(first.ok).toBe(true);
  if (!first.ok) return;

  const withNewEpisodes = parseScreenplayText(
    ["第1集：开端", ...Array.from({ length: 5 }, (_, index) => {
      const number = index + 2;
      return [`第${number}集：第${number}集`, `${number}-1 场景`, `第${number}集关键事件。`];
    }).flat()],
    "story.txt",
  ).tree;
  withNewEpisodes.chapters[0]!.episodes.forEach((episode) => {
    episode.sections[0]!.scriptText = episode.number === 1
      ? "主角发现一把钥匙。"
      : `第${episode.number}集关键事件。`;
  });
  const sectionForEpisode = (number: number) => withNewEpisodes.chapters[0]!.episodes
    .find((episode) => episode.number === number)!.sections[0]!;
  sectionForEpisode(2).scriptText = "钥匙打开了母亲留下的仓库。";
  sectionForEpisode(3).scriptText = "仓库账本指向北方。";
  const next = buildScreenplayContinuationContext(withNewEpisodes, "", 4, 4, first.storyMemory);

  expect(next.ok).toBe(true);
  if (!next.ok) return;
  expect(next.prompt).toContain("主角发现一把钥匙。");
  expect(next.prompt).toContain("第2集：场景：钥匙打开了母亲留下的仓库。");
  expect(next.prompt).toContain("第3集：场景：仓库账本指向北方。");
  expect(next.prompt).toContain("第4集关键事件。");
  expect(next.prompt).toContain("第5集关键事件。");
  expect(next.prompt).toContain("第6集关键事件。");
  expect(next.storyMemory.foundation).toEqual(first.storyMemory.foundation);
});

it("requires a current analysis instead of silently truncating a long screenplay", () => {
  const tree = parseScreenplayText(
    ["第1集：开始", "1-1 城市", "很长的正文。".repeat(6000)],
    "story.txt",
  ).tree;

  expect(buildScreenplayContinuationContext(tree, "", 2, 3)).toEqual({
    ok: false,
    reason: "analysis-required",
  });
});

it("preserves the entire screenplay when it fits in the initial context", () => {
  const tree = parseScreenplayText(
    ["第1集：开端", "1-1 房间", "主角发现一封信。"],
    "story.txt",
  ).tree;
  const result = buildScreenplayContinuationContext(tree, "不要改变人物关系。", 2, 3);

  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.prompt).toContain("主角发现一封信。");
  expect(result.prompt).toContain("不要改变人物关系。");
});
