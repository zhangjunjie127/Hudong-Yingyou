import { describe, expect, it } from "vitest";
import {
  diffPlayableStoryTrees,
  findNewPlayableScreenplayDuplicates,
  isPlayableStoryTree,
  normalizePlayableStoryTreeSceneTitles,
  parseScreenplayText,
  parsePlayableStoryTreeAffectionChange,
  playableStoryTreeSections,
  playableStoryTreeScreenplayText,
  reconcilePlayableStoryTree,
  removePlayableStoryTreeEpisode,
} from "../src/shared/playable-story-tree.js";
import {
  createInteractionRecord,
  effectiveStoryForm,
  isInteractionRecord,
} from "../src/shared/interaction-contract.js";

describe("playable story tree", () => {
  it("counts only actual options under an interaction heading without hiding separate gestures", () => {
    const lines = [
      "【互动节点 挤入人群・滑动 QTE】", "交互形式：连续向前滑动", "滑动达标：挤到前排",
      "【互动节点 挺身而出・决策选择】", "交互形式：二选一", "操作说明：点击选择方案", "分支结果：",
      "选项1：【直接高喊“我有办法”（主线）】：", "选项2：【先找父亲小声说方案】",
      "【操作：长按】", "【点击钥匙】",
    ];
    const [scene] = playableStoryTreeSections(parseScreenplayText(["第1集", "1-1 车间", ...lines], "test.txt").tree);
    expect(scene!.beats.filter(b => b.kind === "operation").map(b => b.text))
      .toEqual([lines[0], lines[9], lines[10]]);
    expect(scene!.beats.filter(b => b.kind === "choice")).toHaveLength(2);
    expect(scene!.beats.slice(3, 7).every(b => !b.interaction)).toBe(true);
    expect(scene!.scriptText).toContain(lines[3]);
  });
  it("detects newly repeated choice and operation wording without flagging existing repeats", () => {
    expect(findNewPlayableScreenplayDuplicates(
      "选项一：推门\n选项二：离开\n【操作：长按】门把手",
      "选项一：推门\n选项二：离开\n选项三：推门\n【操作：长按】门把手\n【操作：长按】门把手",
    )).toEqual(["推门", "【操作：长按】门把手"]);
    expect(findNewPlayableScreenplayDuplicates(
      "选项一：推门\n选项二：推门",
      "选项一：推门\n选项二：推门\n固定剧情",
    )).toEqual([]);
  });

  it("exports active screenplay text with headings while preserving scene wording", () => {
    const tree = parseScreenplayText([
      "第1篇章，序章",
      "第1集：初见",
      "1-1 木屋",
      "选项一：推门",
      "选项二：离开",
      "1-2 旧路",
      "回到旧路。",
    ], "screenplay.txt").tree;
    tree.chapters[0]!.episodes[0]!.sections[1]!.sourceRemoved = true;

    expect(playableStoryTreeScreenplayText(tree)).toBe(
      "第1篇章，序章\n\n第1集：初见\n\n1-1 木屋\n选项一：推门\n选项二：离开",
    );
  });

  it("disambiguates repeated scene titles within each episode without changing screenplay text", () => {
    const tree = parseScreenplayText([
      "第1集",
      "1-1 木屋",
      "角色进入木屋",
      "1-2 木屋",
      "角色离开木屋",
      "第2集",
      "2-1 木屋",
      "新的剧情",
    ], "screenplay.txt").tree;

    expect(tree.chapters[0]!.episodes.map((episode) =>
      episode.sections.map((section) => section.title),
    )).toEqual([["木屋_1", "木屋_2"], ["木屋"]]);
    expect(tree.chapters[0]!.episodes[0]!.sections.map((section) => section.scriptText))
      .toEqual(["角色进入木屋", "角色离开木屋"]);
    expect(tree.chapters[0]!.episodes[0]!.sections.map((section) => section.sourceSnapshot.title))
      .toEqual(["木屋", "木屋"]);
  });

  it("avoids collisions with a scene that already has a numbered title", () => {
    const tree = parseScreenplayText([
      "第1集",
      "1-1 木屋",
      "进入",
      "1-2 木屋",
      "离开",
      "1-3 木屋_1",
      "独立场景",
    ], "screenplay.txt").tree;

    expect(tree.chapters[0]!.episodes[0]!.sections.map((section) => section.title))
      .toEqual(["木屋_2", "木屋_3", "木屋_1"]);
    expect(tree.chapters[0]!.episodes[0]!.sections.map((section) => section.sourceSnapshot.title))
      .toEqual(["木屋", "木屋", "木屋_1"]);
  });

  it("normalizes legacy duplicate names without changing screenplay source", () => {
    const tree = parseScreenplayText([
      "第1集",
      "1-1 木屋",
      "原文一",
      "1-2 木屋",
      "原文二",
    ], "screenplay.txt").tree;
    const episode = tree.chapters[0]!.episodes[0]!;
    episode.sections.forEach((section) => {
      section.title = section.sourceSnapshot.title;
      delete section.autoTitleBase;
    });

    const normalized = normalizePlayableStoryTreeSceneTitles(tree);

    expect(normalized.changed).toBe(true);
    expect(normalized.tree.chapters[0]!.episodes[0]!.sections.map((section) => section.title))
      .toEqual(["木屋_1", "木屋_2"]);
    expect(normalized.tree.chapters[0]!.episodes[0]!.sections.map((section) => section.scriptText))
      .toEqual(["原文一", "原文二"]);
    expect(normalized.tree.chapters[0]!.episodes[0]!.sections.map((section) => section.sourceSnapshot.title))
      .toEqual(["木屋", "木屋"]);
    expect(normalizePlayableStoryTreeSceneTitles(normalized.tree).changed).toBe(false);
  });

  it("extracts structured affection changes while preserving the source wording", () => {
    const parsed = parseScreenplayText([
      "第1集",
      "1-1 木屋",
      "选项一：安慰林，林好感度+2",
      "固定对白",
    ], "screenplay.txt").tree;
    const beat = playableStoryTreeSections(parsed)[0]!.beats[0]!;

    expect(beat.text).toBe("选项一：安慰林，林好感度+2");
    expect(beat.kind).toBe("choice");
    expect(beat.affection).toMatchObject({
      characterName: "林",
      characterId: "affection_林",
      delta: 2,
      trigger: "choice",
    });
    expect(parsePlayableStoryTreeAffectionChange("苏尘好感度下降1", "state"))
      .toMatchObject({ characterName: "苏尘", delta: -1, trigger: "scene-enter" });
  });
  it("preserves scene identity, edits, beats, and routes when an insertion renumbers scenes", () => {
    const previous = parseScreenplayText([
      "第1集", "1-1 仓库", "原剧情", "1-2 出口", "离开",
    ], "old.txt").tree;
    const [warehouse, exit] = playableStoryTreeSections(previous);
    warehouse!.canvasNodeId = "warehouse-node";
    warehouse!.objective = "人工目标";
    warehouse!.beats[0]!.text = "人工编辑剧情";
    previous.links[0]!.label = "人工连线";
    const original = structuredClone(previous);
    const incoming = parseScreenplayText([
      "第1集", "1-1 序幕", "新增剧情", "1-2 仓库", "原剧情", "1-3 出口", "离开",
    ], "new.txt").tree;
    const incomingCopy = structuredClone(incoming);

    const { tree, diff } = reconcilePlayableStoryTree(previous, incoming);
    const [intro, moved, end] = playableStoryTreeSections(tree);
    expect(intro!.canvasNodeId).toBeUndefined();
    expect(intro!.id).not.toBe(warehouse!.id);
    expect(moved).toMatchObject({
      id: warehouse!.id,
      sceneNumber: 2,
      canvasNodeId: "warehouse-node",
      objective: "人工目标",
      beats: warehouse!.beats,
    });
    expect(moved!.sourcePending).toBeUndefined();
    expect(end!.id).toBe(exit!.id);
    expect(tree.links).toEqual(expect.arrayContaining([
      expect.objectContaining({ fromSectionId: intro!.id, toSectionId: warehouse!.id }),
      expect.objectContaining({ id: previous.links[0]!.id, label: "人工连线" }),
    ]));
    expect(diff.added).toEqual([intro!.id]);
    expect(isPlayableStoryTree(tree)).toBe(true);
    expect(previous).toEqual(original);
    expect(incoming).toEqual(incomingCopy);
    expect(reconcilePlayableStoryTree(tree, incoming).tree).toEqual(tree);
  });

  it("does not transfer a canvas node to unrelated replacement content at the same number", () => {
    const previous = parseScreenplayText(["第1集", "1-1 仓库", "原剧情"], "old.txt").tree;
    const old = playableStoryTreeSections(previous)[0]!;
    old.canvasNodeId = "warehouse-node";
    const incoming = parseScreenplayText(["第1集", "1-1 医院", "全新剧情"], "new.txt").tree;

    const { tree } = reconcilePlayableStoryTree(previous, incoming);
    const sections = playableStoryTreeSections(tree);
    expect(sections.find((section) => section.title === "医院")?.canvasNodeId).toBeUndefined();
    expect(sections.find((section) => section.id === old.id)).toMatchObject({
      canvasNodeId: "warehouse-node", sourceRemoved: true,
    });
    expect(isPlayableStoryTree(tree)).toBe(true);
  });

  it("keeps reordered source scenes attached to their own canvas nodes", () => {
    const previous = parseScreenplayText([
      "第1集", "1-1 仓库", "原剧情", "1-2 医院", "医院剧情",
    ], "old.txt").tree;
    const [warehouse, hospital] = playableStoryTreeSections(previous);
    warehouse!.canvasNodeId = "warehouse-node";
    hospital!.canvasNodeId = "hospital-node";
    const incoming = parseScreenplayText([
      "第1集", "1-1 医院", "医院剧情", "1-2 仓库", "原剧情",
    ], "new.txt").tree;

    const { tree } = reconcilePlayableStoryTree(previous, incoming);
    expect(playableStoryTreeSections(tree).map((section) => section.canvasNodeId))
      .toEqual(["hospital-node", "warehouse-node"]);
    expect(tree.links).toHaveLength(1);
    expect(tree.links[0]).toMatchObject({
      fromSectionId: hospital!.id, toSectionId: warehouse!.id,
    });
  });

  it("moves a matched scene between renumbered episodes without retaining a duplicate", () => {
    const previous = parseScreenplayText(["第1集", "1-1 仓库", "原剧情"], "old.txt").tree;
    const old = playableStoryTreeSections(previous)[0]!;
    old.canvasNodeId = "warehouse-node";
    const incoming = parseScreenplayText(["第2集", "2-1 仓库", "原剧情"], "new.txt").tree;

    const { tree } = reconcilePlayableStoryTree(previous, incoming);
    expect(playableStoryTreeSections(tree)).toHaveLength(1);
    expect(playableStoryTreeSections(tree)[0]).toMatchObject({
      id: old.id, episodeNumber: 2, canvasNodeId: "warehouse-node",
    });
    expect(isPlayableStoryTree(tree)).toBe(true);
  });

  it("does not guess between duplicate source scenes after numbering changes", () => {
    const previous = parseScreenplayText([
      "第1集", "1-1 开场", "开始", "1-2 仓库", "重复剧情", "1-3 仓库", "重复剧情",
    ], "old.txt").tree;
    playableStoryTreeSections(previous).forEach((section, index) => {
      section.canvasNodeId = `old-${index}`;
    });
    const incoming = parseScreenplayText([
      "第1集", "1-1 序幕", "新增", "1-2 开场", "开始",
      "1-3 仓库", "重复剧情", "1-4 仓库", "重复剧情",
    ], "new.txt").tree;

    const { tree } = reconcilePlayableStoryTree(previous, incoming);
    const active = playableStoryTreeSections(tree).filter((section) => !section.sourceRemoved);
    expect(active.map((section) => section.canvasNodeId)).toEqual([
      undefined, "old-0", undefined, undefined,
    ]);
    expect(playableStoryTreeSections(tree).filter((section) => section.sourceRemoved))
      .toHaveLength(2);
    expect(isPlayableStoryTree(tree)).toBe(true);
  });

  it("leaves a repeated but unchanged import attached to the same scenes", () => {
    const incoming = parseScreenplayText([
      "第1集", "1-1 仓库", "重复剧情", "1-2 仓库", "重复剧情",
    ], "screenplay.txt").tree;
    const previous = structuredClone(incoming);
    playableStoryTreeSections(previous).forEach((section, index) => {
      section.canvasNodeId = `old-${index}`;
    });
    const { tree, diff } = reconcilePlayableStoryTree(previous, incoming);
    expect(tree).toEqual(previous);
    expect(diff.added).toEqual([]);
    expect(diff.changed).toEqual([]);
  });

  it("preserves a manually renamed scene when its screenplay source is unchanged", () => {
    const previous = parseScreenplayText([
      "第1集", "1-1 木屋", "第一段", "1-2 木屋", "第二段",
    ], "old.txt").tree;
    const manuallyRenamed = previous.chapters[0]!.episodes[0]!.sections[0]!;
    manuallyRenamed.title = "木屋入口";
    delete manuallyRenamed.autoTitleBase;
    const incoming = parseScreenplayText([
      "第1集", "1-1 木屋", "第一段", "1-2 木屋", "第二段",
    ], "new.txt").tree;

    const { tree } = reconcilePlayableStoryTree(previous, incoming);

    expect(tree.chapters[0]!.episodes[0]!.sections.map((section) => section.title))
      .toEqual(["木屋入口", "木屋"]);
  });

  it("removes an episode while retaining linked canvas scenes for detaching", () => {
    const tree = parseScreenplayText([
      "第1篇章，第一篇",
      "第1集",
      "1-1 起点",
      "开始",
      "1-2 分支",
      "继续",
      "第2集",
      "2-1 后续",
      "结束",
    ], "screenplay.txt").tree;
    const chapter = tree.chapters[0]!;
    const [removedEpisode, remainingEpisode] = chapter.episodes;
    const linkedScene = removedEpisode!.sections[0]!;
    const unlinkedScene = removedEpisode!.sections[1]!;
    linkedScene.canvasNodeId = "canvas-start";
    tree.links.push({
      id: "route-to-removed-episode",
      fromSectionId: remainingEpisode!.sections[0]!.id,
      toSectionId: linkedScene.id,
      label: "回到起点",
      status: "confirmed",
    });

    const updated = removePlayableStoryTreeEpisode(
      tree,
      chapter.id,
      removedEpisode!.id,
    );
    const remainingSections = playableStoryTreeSections(updated);

    expect(updated.chapters[0]?.episodes.map((episode) => episode.id)).toEqual([
      removedEpisode!.id,
      remainingEpisode!.id,
    ]);
    expect(updated.chapters[0]?.episodes[0]?.sections).toEqual([
      expect.objectContaining({
        id: linkedScene.id,
        canvasNodeId: "canvas-start",
        sourceRemoved: true,
      }),
    ]);
    expect(remainingSections.map((section) => section.id)).toEqual([
      linkedScene.id,
      remainingEpisode!.sections[0]!.id,
    ]);
    expect(remainingSections.map((section) => section.id)).not.toContain(
      unlinkedScene.id,
    );
    expect(updated.links).toEqual([]);
  });

  it("includes removed routes in the tree difference summary", () => {
    const previous = parseScreenplayText([
      "第1集",
      "1-1 起点",
      "开始",
      "1-2 中途",
      "继续",
      "1-3 终点",
      "结束",
    ], "screenplay.txt").tree;
    const next = structuredClone(previous);
    const removed = next.links.pop()!;
    const changed = next.links[0]!;
    changed.label = "修改后的去向";

    const diff = diffPlayableStoryTrees(previous, next);

    expect(diff.changedLinks).toEqual(
      expect.arrayContaining([removed.id, changed.id]),
    );
    expect(diff.changedLinks).toHaveLength(2);
  });

  it("recognizes episodes, scenes, labeled branches, and chapter boundaries", () => {
    const parsed = parseScreenplayText([
      "第1篇章，前篇",
      "第1集",
      "1-1 木屋 夜内人物：苏尘",
      "按钮：长按查看信件",
      "1-2 古董摊 日外人物：苏尘",
      "固定对白",
      "第2集",
      "2-1A 赌串摊 日外——延展剧情 选项一：【当场拆穿】人物：苏尘",
      "选择 D01：当场拆穿",
      "2-1B 赌串摊 日外——延展剧情 选项二：【默默离开】人物：苏尘",
      "固定对白",
      "第2篇章，后篇",
      "第3集",
      "3-1 医院 日内人物：苏尘",
      "固定对白",
    ], "screenplay.txt");

    expect(parsed.tree.chapters.map((chapter) => chapter.title)).toEqual(["前篇", "后篇"]);
    expect(parsed.tree.chapters.map((chapter) => chapter.episodes.map((episode) => episode.number)))
      .toEqual([[1, 2], [3]]);
    expect(playableStoryTreeSections(parsed.tree).map((section) => section.title)).toEqual([
      "木屋",
      "古董摊",
      "当场拆穿",
      "默默离开",
      "医院",
    ]);
    const sections = playableStoryTreeSections(parsed.tree);
    expect(sections[0]?.beats[0]?.kind).toBe("operation");
    expect(sections[2]?.kind).toBe("branch");
    expect(parsed.tree.links.filter((link) => link.status === "suggested")).toHaveLength(4);
    expect(parsed.tree.links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fromSectionId: sections[2]!.id,
          toSectionId: sections[4]!.id,
          label: "下一集",
          status: "suggested",
        }),
        expect.objectContaining({
          fromSectionId: sections[3]!.id,
          toSectionId: sections[4]!.id,
          label: "下一集",
          status: "suggested",
        }),
      ]),
    );
    expect(isPlayableStoryTree(parsed.tree)).toBe(true);
  });

  it("recognizes scene headings followed by a Word line break inside the same paragraph", () => {
    const parsed = parseScreenplayText([
      "第1集",
      "1-1 木屋 夜 内\n人物：苏尘、九儿姐",
      "固定剧情",
      "第2集",
      "2-1A 赌串摊 夜 外——选项一：【当场拆穿】\n人物：苏尘",
      "分支剧情",
    ], "screenplay.txt");

    expect(parsed.tree.chapters.flatMap((chapter) => chapter.episodes.map((episode) => episode.number)))
      .toEqual([1, 2]);
    expect(playableStoryTreeSections(parsed.tree).map((section) => section.title)).toEqual([
      "木屋",
      "当场拆穿",
    ]);
  });

  it("classifies 【】 interaction blocks without falsely matching narrative verbs or descriptors", () => {
    const parsed = parseScreenplayText([
      "第1集",
      "1-1 重症监护室 日 内",
      "△老年林栋戴着面罩敲击笔记本电脑键盘，想按下回车键。",
      "1-2 厂区 日 外",
      "刘副厂长（一把按住图纸）：不行！",
      "【互动节点 挤入人群・滑动 QTE】",
      "交互形式：连续向前滑动",
      "操作说明：3 秒内连续向前滑动屏幕",
      "分支结果：",
      "滑动达标：挤到前排",
      "1-3 走廊 日 内",
      "【闪回】",
      "△算盘珠子滑动，他用力敲击桌面。",
      "【闪出】",
      "【互动节点 焊条选择・点击决策】",
      "选择 E35 焊条：匹配热胀冷缩应力",
    ], "brackets.txt");

    const sections = playableStoryTreeSections(parsed.tree);
    expect(sections[0]!.beats.every((beat) => beat.kind === "plot")).toBe(true);
    expect(sections[1]!.beats.filter((beat) => beat.kind === "operation").map((beat) => beat.text))
      .toEqual(["【互动节点 挤入人群・滑动 QTE】"]);
    expect(sections[1]!.beats.filter((beat) => beat.kind !== "plot")).toHaveLength(1);
    expect(sections[2]!.beats.filter((beat) => beat.kind === "operation").map((beat) => beat.text))
      .toEqual(["【互动节点 焊条选择・点击决策】"]);
    expect(sections[2]!.beats.filter((beat) => beat.kind === "choice")).toHaveLength(0);
  });

  it("preserves screenplay heading and scene wording, spacing, and order", () => {
    const heading = "1-1  木屋 夜内  ";
    const firstLine = "  苏尘推开门，走进木屋。  ";
    const secondLine = "\t他听见楼上有脚步声。\t";
    const parsed = parseScreenplayText([
      "第1篇章， 序章 ",
      "第1集：  初遇 ",
      heading,
      firstLine,
      "",
      secondLine,
      "1-2  走廊",
      "九儿姐出现在走廊尽头。",
    ], "screenplay.txt");
    const sections = playableStoryTreeSections(parsed.tree);

    expect(parsed.tree.chapters[0]?.sourceHeading).toBe("第1篇章， 序章 ");
    expect(parsed.tree.chapters[0]?.episodes[0]?.sourceHeading).toBe("第1集：  初遇 ");
    expect(sections[0]?.sourceSnapshot.heading).toBe(heading);
    expect(sections[0]?.scriptText).toBe(`${firstLine}\n\n${secondLine}`);
    expect(sections[0]?.beats.map((beat) => beat.text)).toEqual([
      firstLine,
      secondLine,
    ]);
    expect(sections.map((section) => section.scriptText)).toEqual([
      `${firstLine}\n\n${secondLine}`,
      "九儿姐出现在走廊尽头。",
    ]);
    expect(isPlayableStoryTree(parsed.tree)).toBe(true);
  });

  it("keeps a trailing scene in the episode when its chapter-end marker comes first", () => {
    const parsed = parseScreenplayText([
      "第36集",
      "36-1 出租屋",
      "结算剧情",
      "第一篇章，江湖窜货场篇，结束。",
      "36-2 面馆",
      "承接剧情",
      "第37集",
      "37-1 茶庄",
      "下一集剧情",
    ], "screenplay.txt");

    expect(parsed.tree.chapters.map((chapter) => chapter.episodes.map((episode) => episode.number)))
      .toEqual([[36], [37]]);
    expect(parsed.tree.chapters[0]?.episodes[0]?.sections.map((section) => section.id)).toEqual([
      "ep-36-scene-01",
      "ep-36-scene-02",
    ]);
  });

  it("merges source changes without discarding manual fields, chapter order, or canvas links", () => {
    const previous = parseScreenplayText([
      "第1篇章，第一篇",
      "第1集",
      "1-1 木屋",
      "原始对白",
      "1-2 古董摊",
      "旧分支文本",
      "1-3 医院",
      "保留场次",
    ], "screenplay.txt").tree;
    const firstEpisode = previous.chapters[0]!.episodes[0]!;
    previous.chapters[0]!.title = "手动篇章名";
    firstEpisode.title = "手动集名";
    firstEpisode.sections[0]!.objective = "保留目标";
    firstEpisode.sections[0]!.canvasNodeId = "existing-node";
    firstEpisode.sections[1]!.title = "手动场景名";
    firstEpisode.sections[1]!.scriptText = "手动保留的原文";
    firstEpisode.sections[1]!.beats[0]!.text = "手动保留的剧情";
    firstEpisode.sections[1]!.canvasNodeId = "branch-node";
    firstEpisode.sections.push({
      id: "manual-scene",
      episodeNumber: 1,
      sceneNumber: 4,
      title: "手动新增场景",
      kind: "scene",
      objective: "",
      prerequisite: "",
      beats: [],
      scriptText: "",
      sourceManaged: false,
      sourceSnapshot: { heading: "手动新增场景", body: "", title: "手动新增场景", beats: [] },
    });
    previous.links.push({
      id: "manual-route",
      fromSectionId: "ep-01-scene-01",
      toSectionId: "manual-scene",
      label: "手动去向",
      status: "suggested",
    });

    const incoming = parseScreenplayText([
      "第1篇章，第一篇",
      "第1集",
      "1-1 木屋",
      "更新对白",
      "1-2 古董摊",
      "更新分支文本",
    ], "screenplay.txt").tree;
    const { tree, diff } = reconcilePlayableStoryTree(previous, incoming);
    const sections = playableStoryTreeSections(tree);
    const updated = sections.find((section) => section.id === "ep-01-scene-01")!;
    const edited = sections.find((section) => section.id === "ep-01-scene-02")!;

    expect(tree.chapters[0]?.title).toBe("手动篇章名");
    expect(tree.chapters[0]?.episodes[0]?.title).toBe("手动集名");
    expect(updated).toMatchObject({
      scriptText: "更新对白",
      objective: "保留目标",
      canvasNodeId: "existing-node",
    });
    expect(edited).toMatchObject({
      title: "手动场景名",
      scriptText: "手动保留的原文",
      canvasNodeId: "branch-node",
      sourcePending: { body: "更新分支文本" },
    });
    const manual = sections.find((section) => section.id === "manual-scene")!;
    expect(manual.sourceManaged).toBe(false);
    expect(manual).not.toHaveProperty("sourceRemoved");
    expect(sections.find((section) => section.id === "ep-01-scene-03")?.sourceRemoved).toBe(true);
    expect(diff.changed).toContain("ep-01-scene-02");
    expect(diff.removed).toContain("ep-01-scene-03");
    expect(diff.unchanged).toContain("manual-scene");
    expect(tree.links.some((link) => link.id === "manual-route")).toBe(true);
    expect(isPlayableStoryTree(tree)).toBe(true);
  });

  it("keeps a manually confirmed route when re-importing the unchanged screenplay", () => {
    const previous = parseScreenplayText([
      "第1集",
      "1-1 主场景",
      "固定剧情",
      "第2集",
      "2-1A 分支 选项一：【甲】",
      "分支甲",
      "2-1B 分支 选项二：【乙】",
      "分支乙",
    ], "screenplay.txt").tree;
    const route = previous.links.find((link) => link.status === "suggested")!;
    route.status = "confirmed";

    const incoming = parseScreenplayText([
      "第1集",
      "1-1 主场景",
      "固定剧情",
      "第2集",
      "2-1A 分支 选项一：【甲】",
      "分支甲",
      "2-1B 分支 选项二：【乙】",
      "分支乙",
    ], "screenplay.txt").tree;
    const merged = reconcilePlayableStoryTree(previous, incoming).tree;

    expect(merged.links.find((link) => link.id === route.id)?.status).toBe("confirmed");
  });

  it("reports when a screenplay contains no recognizable scene headings", () => {
    const parsed = parseScreenplayText(["标题", "正文"], "screenplay.txt");

    expect(parsed.tree.chapters).toEqual([]);
    expect(parsed.warnings).toContain("no-scenes");
  });

  it("orders parsed episodes by number when their headings arrive out of sequence", () => {
    const tree = parseScreenplayText([
      "第2集：后写的一集",
      "2-1 场景二",
      "第二集的正文。",
      "第1集：先写的一集",
      "1-1 场景一",
      "第一集的正文。",
      "第3集：最后的一集",
      "3-1 场景三",
      "第三集的正文。",
    ], "unordered.txt").tree;

    expect(tree.chapters.flatMap((chapter) => chapter.episodes.map((episode) => episode.number))).toEqual([1, 2, 3]);
    expect(tree.chapters[0]!.episodes.map((episode) => episode.sections[0]!.scriptText)).toEqual([
      "第一集的正文。", "第二集的正文。", "第三集的正文。",
    ]);
  });

  it("records explicit interactions as confirmed and prose verbs as review candidates", () => {
    const parsed = parseScreenplayText([
      "第1集",
      "1-1 门前",
      "【操作：长按】门把手 → 1-2A",
      "△他点击屏幕继续，随后按住门把手。",
      "【特写·手】",
      "【画外音：他走了】",
      "选项一：推门 → 1-2A",
      "选项二：离开",
    ], "interactions.txt");
    const beats = playableStoryTreeSections(parsed.tree)[0]!.beats;

    expect(beats.map((beat) => beat.kind)).toEqual([
      "operation", "plot", "plot", "plot", "choice", "choice",
    ]);
    expect(beats[0]!.interaction).toMatchObject({
      status: "confirmed",
      origin: "explicit",
      gestures: ["hold"],
      targetRef: "1-2A",
      consequence: "route",
    });
    expect(beats[1]!.interaction).toMatchObject({
      status: "candidate",
      origin: "inferred",
      consequence: "in-scene",
    });
    expect(beats[1]!.interaction!.gestures).toEqual(expect.arrayContaining(["click", "hold"]));
    expect(beats[2]!.interaction).toBeUndefined();
    expect(beats[3]!.interaction).toBeUndefined();
    expect(beats[4]!.interaction).toMatchObject({
      kind: "choice",
      status: "confirmed",
      targetRef: "1-2A",
      consequence: "route",
    });
    expect(isPlayableStoryTree(parsed.tree)).toBe(true);
  });

  it("accepts leading action brackets without promoting arbitrary descriptive brackets", () => {
    const parsed = parseScreenplayText([
      "第1集",
      "1-1 场地",
      "【长按门把手2秒打开门】",
      "△【按钮：扔石头】",
      "【手机震动】",
      "按钮：【操作一：点头】",
    ], "brackets.txt");
    const beats = playableStoryTreeSections(parsed.tree)[0]!.beats;

    expect(beats.map((beat) => beat.kind)).toEqual(["operation", "operation", "plot", "operation"]);
    expect(beats[0]!.interaction).toMatchObject({
      status: "confirmed",
      gestures: ["hold"],
      params: { durationSeconds: 2 },
    });
    expect(beats[2]!.interaction).toBeUndefined();
  });

  it("validates interaction records and keeps legacy projects on the serial form", () => {
    const record = createInteractionRecord({
      id: "beat-1",
      kind: "operation",
      text: "【操作：点击】",
      explicit: true,
    });

    expect(isInteractionRecord(record)).toBe(true);
    expect(isInteractionRecord({ ...record, status: "unknown" })).toBe(false);
    expect(effectiveStoryForm(undefined)).toBe("serial");
    expect(effectiveStoryForm("single-episode")).toBe("single-episode");
  });
});
