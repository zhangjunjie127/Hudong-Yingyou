import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { fillAgentScreenplayScenes, saveAgentScreenplay } from "../src/daemon/playable-agent-screenplay.js";
import { readPlayableStoryTree, writePlayableStoryTree } from "../src/daemon/playable-story-tree-store.js";
import { parseScreenplayText, playableStoryTreeSections } from "../src/shared/playable-story-tree.js";
import { generatedScreenplayIssues, parseGeneratedScreenplay, requestedEpisodes, screenplayAssignment, screenplayContinuationContext } from "../src/daemon/generated-screenplay.js";
import { screenplayOverviewFingerprint } from "../src/shared/playable-story-generation.js";
import { createAgentTools, projectPiToolNames } from "../src/daemon/agent-tools.js";
import { ProjectManager } from "../src/daemon/projects.js";
import { ToolRunner } from "../src/daemon/tools.js";

it("flags identical branches even when both meet the text duration threshold", () => {
  const body = "他取出信封，递给身旁的值班员。".repeat(12);
  const lines = ["第1集：出站", "1-1 门口", "选项一：上楼", "选项二：离开",
    "1-2 楼梯【分支：上楼】", body, "1-3 出口【分支：离开】", body, "1-4 天台【汇合】", "天亮了。"];
  const { tree } = parseGeneratedScreenplay(lines, "sample.txt");
  expect(generatedScreenplayIssues(lines.join("\n"), tree)).toEqual([expect.stringMatching(/1-2 and 1-3.*identical/)]);
});

it("only counts a route's own action and dialogue toward 30 seconds when continuing", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "screenplay-timing-"));
  try {
    await saveAgentScreenplay(workspace, "第1集：抵达\n1-1 站台\n车门开启。");
    const before = await readPlayableStoryTree(workspace);
    const body = [
      "车站的挂钟刚敲过九点，候车室的灯忽然全灭了。",
      "林雨摸到口袋里的车票，沿着墙根慢慢走向出口。",
      "脚下踩到一串冰凉的钥匙，铜牌上刻着她的名字。",
      "她捡起钥匙插进门锁里，转了两次门却纹丝不动。",
      "身后的脚步声越来越近，她拔出钥匙躲到长椅下。",
      "手电的光扫过她的鞋尖，随后照亮门上另一把锁。",
    ].join("\n");
    expect(body.match(/\p{Script=Han}/gu)).toHaveLength(120);
    const episode = (left: string) => [
      "第2集：停电", "2-1 站台", body, "选项一：去出口", "选项二：找站长",
      "2-2 大门【分支：去出口】", "▲" + left, "【操作：长按】", "好感度+10",
      "2-3 办公室【分支：找站长】", "站长：" + "A rail ticket lies here. ".repeat(15),
      "2-4 汇合处【汇合】", body,
    ].join("\n");
    await expect(saveAgentScreenplay(workspace, episode(body.slice(0, -5))))
      .rejects.toThrow(/2-2.*29.*30 seconds/);
    expect((await readPlayableStoryTree(workspace)).revision).toBe(before.revision);
    await expect(saveAgentScreenplay(workspace, episode(body))).resolves.toMatchObject({ addedScenes: 4 });
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

it("sums numbered branch scenes, includes independent endings, and never borrows another route's time", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "screenplay-multi-"));
  try {
    const script = [
      "第1集：选择", "1-1 大厅", "选项一：上楼", "选项二：出门",
      "1-2 台阶【分支：上楼】", "甲".repeat(60), "后续接1-4",
      "1-3 院子【分支：出门】", "乙".repeat(40), "后续接1-5",
      "1-4 楼上", "丙".repeat(60), "后续接1-6",
      "1-5 离开【结局】", "丁".repeat(80),
      "1-6 走廊【结局】", "他推开房门。",
    ].join("\n");
    await expect(saveAgentScreenplay(workspace, script.replace("丁", ""))).rejects.toThrow(/1-3.*29.75s/);
    await expect(saveAgentScreenplay(workspace, script)).resolves.toMatchObject({ addedScenes: 6 });
    const { tree } = await readPlayableStoryTree(workspace);
    const scenes = playableStoryTreeSections(tree!);
    expect(tree!.links.filter((link) => link.fromSectionId === scenes[2]!.id).map((link) => link.toSectionId))
      .toEqual([scenes[4]!.id]);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

it("validates only the branch being filled and leaves an unrelated imported short route intact", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "screenplay-fill-branch-"));
  try {
    const tree = parseScreenplayText([
      "第1集：车站", "1-1 站台", "选项一：上车", "选项二：留下",
      "1-2 出发【分支：上车】", "1-3 原地【分支：留下】", "原来的短分支。",
      "1-4 重逢【汇合】", "丙".repeat(120),
    ], "outline.txt").tree;
    const initial = await readPlayableStoryTree(workspace);
    const before = await writePlayableStoryTree(workspace, tree, initial.revision);
    const sectionId = playableStoryTreeSections(tree)[1]!.id;
    await expect(fillAgentScreenplayScenes(workspace, [{ sectionId, text: "列车开动。" }])).rejects.toThrow(/1-2.*30 seconds/);
    expect((await readPlayableStoryTree(workspace)).revision).toBe(before.revision);
    await fillAgentScreenplayScenes(workspace, [{ sectionId, text: "甲".repeat(120) }]);
    expect(playableStoryTreeSections((await readPlayableStoryTree(workspace)).tree!)[2]!.scriptText).toBe("原来的短分支。");
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

it("does not count a return to the decision, an immediate shared destination, or a sibling's runtime", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "screenplay-retry-"));
  try {
    const decision = ["第1集：重来", "1-1 门口", "甲".repeat(120), "选项一：敲门", "选项二：走开"];
    const returning = [
      ...decision, "1-2 碰壁【分支：敲门】", "无人回应。", "后续接1-1",
      "1-3 撤退【分支：走开】", "乙".repeat(120),
    ];
    await expect(saveAgentScreenplay(workspace, returning.join("\n"))).rejects.toThrow(/1-2.*1s.*30 seconds/);
    await expect(saveAgentScreenplay(workspace, [...decision, "1-2 天亮【汇合】", "丙".repeat(200)].join("\n")))
      .rejects.toThrow(/1-1.*30 seconds/);
    const nested = [
      ...decision, "1-2 门内【分支：敲门】", "门开了。", "选项一：进屋，后续接1-4", "选项二：后退，后续接1-5",
      "1-3 街道【分支：走开】", "乙".repeat(120), "后续接1-6",
      "1-4 屋内【分支：进屋】", "丙".repeat(120), "后续接1-6",
      "1-5 门外【分支：后退】", "丁".repeat(119), "后续接1-6",
      "1-6 广场【汇合】", "戊".repeat(120),
    ].join("\n").replace("选项一：敲门", "选项一：敲门，后续接1-2").replace("选项二：走开", "选项二：走开，后续接1-3");
    await expect(saveAgentScreenplay(workspace, nested)).rejects.toThrow(/1-5.*29.75s/);
    await expect(saveAgentScreenplay(workspace, nested.replace("丁", "丁丁"))).resolves.toMatchObject({ addedScenes: 6 });
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

it("uses the chosen range, not the example ranges listed by the guide or a shorter tool argument", () => {
  const guide = "请通过自然对话引导我整理剧本创作需求。提供第 1–3 集、第 1–6 集、完整剧本三个选项。";
  expect(screenplayAssignment(guide)).toBe("");
  expect(requestedEpisodes(screenplayAssignment(guide, ["悬疑", "第 1–6 集", "确认"]))).toEqual({ first: 1, last: 6 });
  expect(requestedEpisodes(screenplayAssignment("已确认的创作简报：\n篇幅：完整剧本", ["12集"]))).toEqual({ first: 1, last: 12 });
  expect(requestedEpisodes("短篇 · 6-10 集")).toBeUndefined();
  expect(requestedEpisodes("共30集，本次只写前3集")).toEqual({ first: 1, last: 3 });
});

it("retains old route-specific clues and refreshed character evidence without merging alternatives", () => {
  const tree = parseScreenplayText([
    "第1集：岔路", "1-1 车站", "选项一：跟上", "选项二：离开",
    "1-2 车厢【分支：跟上】", "林雨拿走了钥匙。", "她得知了秘密。",
    "1-3 站台【分支：离开】", "林雨没有听见秘密。",
    ...Array.from({ length: 40 }, (_, i) => [
      `第${i + 2}集：调查`, `${i + 2}-1 路口`, `线索编号${i}。`, `阿青受伤第${i}天。`,
    ]).flat(),
    "林雨归还了钥匙。",
  ], "story.txt").tree;
  const snapshot = screenplayContinuationContext(tree);
  expect(snapshot.length).toBeLessThanOrEqual(11500);
  const { memory } = JSON.parse(snapshot);
  expect(memory).toEqual(expect.arrayContaining([
    expect.objectContaining({ ref: "1-2", quote: "林雨拿走了钥匙。",
      from: expect.arrayContaining([expect.objectContaining({ ref: "1-1", status: "suggested" })]) }),
    expect.objectContaining({ ref: "1-3", quote: "林雨没有听见秘密。" }),
    expect.objectContaining({ quote: "线索编号0。" }),
    expect.objectContaining({ quote: "线索编号39。" }),
    expect.objectContaining({ quote: "阿青受伤第39天。" }),
    expect.objectContaining({ quote: "林雨归还了钥匙。" }),
  ]));
  playableStoryTreeSections(tree)[1]!.sourceRemoved = true;
  expect(screenplayContinuationContext(tree)).not.toContain("林雨拿走了钥匙");
});

it("keeps the opening decision and latest consequences across a long season", () => {
  const tree = parseScreenplayText(Array.from({ length: 50 }, (_, i) => [
    `第${i + 1}集：证据`, `${i + 1}-1 车站`, `选项一：交出第${i + 1}封信`, "选项二：保密",
  ]).flat(), "story.txt").tree;
  const context = screenplayContinuationContext(tree);
  expect(context.length).toBeLessThanOrEqual(11500);
  const { earlier, recent } = JSON.parse(context);
  expect(earlier[0].facts.join("")).toContain("交出第1封信");
  expect(earlier.at(-1).ref).toBe("40-1");
  expect(recent.at(-1).ref).toBe("50-1");
});

it("keeps continuation context bounded, separates routes, and excludes stale analysis and deleted scenes", () => {
  const tree = parseScreenplayText([
    "第1集：起点", "1-1 站台", "这是第一集。", "第24集：分岔", "24-1 车厢", "选项一：上车", "选项二：留下",
    "24-2 出发【分支：上车】", "林雨找到了来信。", "24-3 原地【分支：留下】", "他没有看到来信。",
    "24-4 旧结局【结局】", "已删除正文",
  ], "story.txt").tree;
  playableStoryTreeSections(tree).at(-1)!.sourceRemoved = true;
  tree.overview = { sourceFingerprint: screenplayOverviewFingerprint(tree), characters: [], props: [],
    world: "旧城没有电", outline: "概要".repeat(20000), clues: ["红色邮戳"], conflicts: ["来信的主人是谁"] };
  const context = screenplayContinuationContext(tree);
  expect(context.length).toBeLessThan(12000);
  for (const text of ["红色邮戳", "旧城没有电", "来信的主人是谁", "24-2", "24-3", "没有看到来信", "找到了来信", "suggested"]) {
    expect(context).toContain(text);
  }
  expect(context).not.toContain("已删除正文");
  tree.overview.sourceFingerprint = "old";
  expect(screenplayContinuationContext(tree)).not.toContain("红色邮戳");
});

it("rejects gaps, repeated episodes, mismatched headings and duplicate actions before committing a batch", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "screenplay-check-"));
  try {
    await saveAgentScreenplay(workspace, "第1集：出发\n1-1 车站\n列车进站。");
    const before = await readPlayableStoryTree(workspace);
    for (const invalid of [
      "第3集\n3-1 站台\n跳集。",
      "第2集\n3-1 站台\n场次和集数不符。",
      "第2集\n2-1 站台\n上车。\n第4集\n4-1 出口\n下车。",
      "第2集\n2-1 站台\n上车。\n第2集\n2-2 出口\n下车。",
      "第2集\n2-1 站台\n上车。\n第3集",
      "第2集\n2-1 站台\n选项一：上车\n选项二：上车",
      "第2集\n2-1 站台\n【操作：点击】\n【操作：点击】",
    ]) {
      await expect(saveAgentScreenplay(workspace, invalid)).rejects.toThrow();
      expect((await readPlayableStoryTree(workspace)).revision).toBe(before.revision);
    }
    const scope = screenplayAssignment("这次请续写两集。");
    await expect(saveAgentScreenplay(workspace, "第2集\n2-1 站台\n上车。", undefined, scope)).rejects.toThrow("episodes 2-3");
    await saveAgentScreenplay(workspace, "第2集\n2-1 站台\n上车。\n第3集\n3-1 出口\n下车。", undefined, scope);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

it("includes a manually added scene in the full screenplay before the next episode, preserving the preamble", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "screenplay-manual-"));
  try {
    const raw = "故事简介\n第1集：启程\n1-1 车站\n列车到站。\n第2集：终点\n2-1 站台\n车门开启。";
    const tree = parseScreenplayText(raw.split("\n"), "story.txt").tree;
    tree.source!.screenplayText = raw;
    const episode = tree.chapters[0]!.episodes[0]!;
    episode.sections.push({
      id: "manual", sceneNumber: 2, episodeNumber: 1, title: "车厢", kind: "scene", scriptText: "",
      objective: "", prerequisite: "", beats: [], sourceManaged: false,
      sourceSnapshot: { heading: "新场景", title: "新场景", body: "", beats: [] },
    });
    await writePlayableStoryTree(workspace, tree, (await readPlayableStoryTree(workspace)).revision);
    await fillAgentScreenplayScenes(workspace, [{ sectionId: "manual", text: "车厢里传来脚步声。" }]);
    const saved = (await readPlayableStoryTree(workspace)).tree!;
    expect(saved.source?.screenplayText).toBe(raw.replace("第2集", "1-2 车厢\n车厢里传来脚步声。\n第2集"));
    expect(playableStoryTreeSections(saved)[1]!.sourceSnapshot.heading).toBe("1-2 车厢");
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

it("fills the original full screenplay in place, without overwriting other lines or accepting duplicate choices", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "screenplay-source-"));
  try {
    const raw = "剧名：归来\r\n第1集：启程\r\n1-1 车站\r\n\r\n1-2 车厢\r\n  林雨：到了。";
    const tree = parseScreenplayText(raw.split("\r\n"), "test.txt").tree;
    tree.source!.screenplayText = raw;
    const sectionId = playableStoryTreeSections(tree)[0]!.id;
    await writePlayableStoryTree(workspace, tree, (await readPlayableStoryTree(workspace)).revision);
    await expect(fillAgentScreenplayScenes(workspace, [{ sectionId, text: "选项一：上车\n选项二：上车" }])).rejects.toThrow("上车");
    await expect(fillAgentScreenplayScenes(workspace, [{ sectionId, text: "上车。\n1-3 新场景\n新正文" }])).rejects.toThrow();
    await fillAgentScreenplayScenes(workspace, [{ sectionId, text: "上车。\n列车启动。" }]);
    const saved = (await readPlayableStoryTree(workspace)).tree!;
    expect(saved.source!.screenplayText).toBe(raw.replace("1-1 车站", "1-1 车站\r\n上车。\r\n列车启动。"));
    const filled = playableStoryTreeSections(saved)[0]!;
    expect(filled.sourceSnapshot.body).toBe(filled.scriptText);
    expect(filled.sourceSnapshot.beats).toEqual(filled.beats);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

it("saves new screenplay episodes and refuses conflicting or malformed additions", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "screenplay-save-"));
  try {
    await saveAgentScreenplay(workspace, "第1集：开端\n1-1 图书馆\n林雨：我找到线索了。\n1-2 走廊\n灯光熄灭。");
    let saved = await readPlayableStoryTree(workspace);
    expect(playableStoryTreeSections(saved.tree!).map((scene) => scene.scriptText)).toEqual(["林雨：我找到线索了。", "灯光熄灭。"]);
    await saveAgentScreenplay(workspace, "第2集：后续\n2-1 天台\n林雨：我们走吧。");
    saved = await readPlayableStoryTree(workspace);
    expect(saved.tree!.chapters.flatMap((chapter) => chapter.episodes.map((episode) => episode.number))).toEqual([1, 2]);
    const revision = saved.revision;
    await expect(saveAgentScreenplay(workspace, "第1集：开端\n1-1 图书馆\n不应覆盖。")).rejects.toThrow("episode-conflict");
    await expect(saveAgentScreenplay(workspace, "第3集：后续\n没有场次标题的正文")).rejects.toThrow("Nothing was saved");
    await expect(saveAgentScreenplay(workspace, "第3集：后续\n3-1 空场景")).rejects.toThrow("Every scene needs screenplay text");
    expect((await readPlayableStoryTree(workspace)).revision).toBe(revision);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

it("reads a saved story tree with its episodes in number order", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "story-tree-order-"));
  try {
    const tree = parseScreenplayText([
      "第1集：开端",
      "1-1 甲场",
      "甲场的正文。",
      "第2集：承接",
      "2-1 乙场",
      "乙场的正文。",
    ], "order.txt").tree;
    tree.chapters[0]!.episodes.reverse();
    await mkdir(path.join(workspace, "editor"), { recursive: true });
    await writeFile(path.join(workspace, "editor", "story-tree.json"), `${JSON.stringify(tree, null, 2)}\n`);

    const saved = await readPlayableStoryTree(workspace);
    expect(saved.tree!.chapters[0]!.episodes.map((episode) => episode.number)).toEqual([1, 2]);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

it("registers a screenplay-saving tool for interactive stories and reports success without echoing the text", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "screenplay-tool-"));
  try {
    const projects = new ProjectManager(directory);
    await projects.load();
    const story = await projects.create("Test story", "interactive-story");
    const game = await projects.create("Test game", "web-game");
    const runner = new ToolRunner(directory, { generate: async () => ({ bytes: Buffer.from("image"), mediaType: "image/webp" }) });
    await runner.load();
    expect(createAgentTools(game, runner, projects).some((tool) => tool.name === "playable_save_screenplay")).toBe(false);
    const tools = createAgentTools(story, runner, projects);
    const tool = tools.find((entry) => entry.name === "playable_save_screenplay")!;
    expect(tool).toBeDefined();
    expect(projectPiToolNames("normal", [], tools.map((entry) => entry.name))).toContain("playable_save_screenplay");
    const guided = createAgentTools(story, runner, projects, undefined, undefined, undefined, undefined, undefined, undefined,
      () => ({ prompt: "已确认的创作简报：\n篇幅：第 1–3 集\n分支与结局：单线直通结局" }))
      .find((entry) => entry.name === "playable_save_screenplay")!;
    await expect(guided.execute("short", { episodeRange: "Episodes 1-1", screenplay: "第1集：开端\n1-1 室内\n只有一集。" }, undefined, undefined, {} as never))
      .rejects.toThrow("episodes 1-3");
    expect((await readPlayableStoryTree(story.workspacePath)).tree).toBeUndefined();
    const complete = createAgentTools(story, runner, projects, undefined, undefined, undefined, undefined, undefined, undefined,
      () => ({ prompt: "已确认的创作简报：\n篇幅：完整剧本\n总集数：3集" }))
      .find((entry) => entry.name === "playable_save_screenplay")!;
    await expect(complete.execute("short", { screenplay: "第1集：开端\n1-1 室内\n只有一集。" }, undefined, undefined, {} as never))
      .rejects.toThrow("episodes 1-3");
    const result = await tool.execute("call", { screenplay: "第1集：开端\n1-1 室内\n林雨：隐秘的对白。" }, undefined, undefined, {} as never);
    expect(JSON.stringify(result.content)).not.toContain("隐秘的对白");
    expect(playableStoryTreeSections((await readPlayableStoryTree(story.workspacePath)).tree!)[0]?.scriptText).toContain("隐秘的对白");
    const outlineStory = await projects.create("Outline", "interactive-story");
    const outline = parseScreenplayText(["第1集：开端", "1-1 空场景"], "outline.txt").tree;
    const initial = await readPlayableStoryTree(outlineStory.workspacePath);
    await writePlayableStoryTree(outlineStory.workspacePath, outline, initial.revision);
    const fillTool = createAgentTools(outlineStory, runner, projects).find((entry) => entry.name === "playable_save_screenplay")!;
    await fillTool.execute("fill", { sections: [{ sectionId: playableStoryTreeSections(outline)[0]!.id, text: "已填写的场景对白" }] }, undefined, undefined, {} as never);
    expect(playableStoryTreeSections((await readPlayableStoryTree(outlineStory.workspacePath)).tree!)[0]?.scriptText).toBe("已填写的场景对白");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it("never silently replaces scenes when two saves race", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "screenplay-race-"));
  try {
    const attempts = await Promise.allSettled([
      saveAgentScreenplay(workspace, "第1集：开端\n1-1 室内\n第一份正文"),
      saveAgentScreenplay(workspace, "第1集：开端\n1-1 室内\n第二份正文"),
    ]);
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === "rejected")).toHaveLength(1);
    const sections = playableStoryTreeSections((await readPlayableStoryTree(workspace)).tree!);
    expect(sections).toHaveLength(1);
    expect(["第一份正文", "第二份正文"]).toContain(sections[0]!.scriptText);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

it("fills existing empty scenes but atomically refuses to overwrite an occupied scene", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "screenplay-fill-"));
  try {
    const tree = parseScreenplayText(["第1集：开端", "1-1 图书馆", "1-2 走廊", "已有正文"], "test.txt").tree;
    const [empty, occupied] = playableStoryTreeSections(tree);
    const initial = await readPlayableStoryTree(workspace);
    await writePlayableStoryTree(workspace, tree, initial.revision);
    await expect(fillAgentScreenplayScenes(workspace, [
      { sectionId: empty!.id, text: "新正文" },
      { sectionId: occupied!.id, text: "不应覆盖" },
    ])).rejects.toThrow("already contains");
    expect(playableStoryTreeSections((await readPlayableStoryTree(workspace)).tree!)[0]!.scriptText).toBe("");
    await fillAgentScreenplayScenes(workspace, [{ sectionId: empty!.id, text: "新正文" }]);
    const scenes = playableStoryTreeSections((await readPlayableStoryTree(workspace)).tree!);
    expect(scenes.map((scene) => scene.scriptText)).toEqual(["新正文", "已有正文"]);
    expect(scenes[0]!.beats[0]?.text).toBe("新正文");
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

it("does not invent cross-episode suggested links out of existing branch or choice scenes", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "screenplay-branch-append-"));
  try {
    const first = [
      "第1集：抉择",
      "1-1 大厅",
      "主角面前有两扇门。",
      "选项一：【推开左门】",
      "选项二：【推开右门】",
    ].join("\n");
    await saveAgentScreenplay(workspace, first);
    const before = await readPlayableStoryTree(workspace);
    const choiceSection = playableStoryTreeSections(before.tree!)[0]!;
    expect(choiceSection.beats.some((beat) => beat.kind === "choice")).toBe(true);
    await saveAgentScreenplay(workspace, "第2集：后续\n2-1 走廊\n新的剧情继续展开。");
    const after = await readPlayableStoryTree(workspace);
    expect(after.tree!.chapters.flatMap((chapter) => chapter.episodes.map((ep) => ep.number))).toEqual([1, 2]);
    expect(
      after.tree!.links.some((link) => link.fromSectionId === choiceSection.id),
    ).toBe(false);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
