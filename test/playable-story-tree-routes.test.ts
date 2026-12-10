import { describe, expect, it } from "vitest";
import {
  parseScreenplayText,
  playableStoryTreeSections,
  reconcilePlayableStoryTree,
} from "../src/shared/playable-story-tree.js";
import {
  completePlayableStoryTreeRoutes,
  playableStoryTreeExitLabel,
  playableStoryTreeInSceneActionIds,
} from "../src/shared/playable-story-tree-routes.js";

function treeWith(...lines: string[]) {
  const tree = parseScreenplayText(lines, "routes.txt").tree;
  tree.links = [];
  return tree;
}

describe("story route completion", () => {
  it("does not infer destinations when a named choice is missing or ambiguous", () => {
    const tree = parseScreenplayText([
      "第1集", "1-1 起点", "选项一：A，前往存在。", "选项二：B，前往不存在。",
      "1-2 存在", "本段结束。", "1-3 另一场", "剧情。",
    ], "routes.txt").tree;
    const start = playableStoryTreeSections(tree)[0]!;
    expect(completePlayableStoryTreeRoutes(tree).links.filter((link) => link.fromSectionId === start.id)).toEqual([]);
  });

  it("preserves manually edited routes even when screenplay text names a different destination", () => {
    const tree = parseScreenplayText([
      "第1集", "1-1 起点", "本段结束，前往甲。", "1-2 甲", "剧情。", "1-3 乙", "剧情。",
    ], "routes.txt").tree;
    const sections = playableStoryTreeSections(tree);
    const authored = tree.links.find((link) => link.fromSectionId === sections[0]!.id)!;
    authored.toSectionId = sections[2]!.id;
    authored.label = "手动路线";
    authored.status = "confirmed";
    const routes = completePlayableStoryTreeRoutes(tree).links.filter((link) => link.fromSectionId === sections[0]!.id);
    expect(routes).toEqual([authored]);
  });
  it("uses destination scene titles for generic Exit labels and preserves named choices", () => {
    for (const generic of ["", "继续", "下一集", "主线汇合"]) {
      expect(playableStoryTreeExitLabel(generic, "古董摊")).toBe("古董摊");
    }
    expect(playableStoryTreeExitLabel("拒绝赌注", "古董摊")).toBe("拒绝赌注");
    expect(playableStoryTreeExitLabel("下一集")).toBe("下一集");
  });

  it("adds provisional ordinary continuations across episodes without mutating the input", () => {
    const tree = treeWith(
      "第1集",
      "1-1 开场",
      "剧情",
      "1-2 后续",
      "剧情",
      "第2集",
      "2-1 结尾",
      "剧情",
    );
    const before = structuredClone(tree);
    const sections = playableStoryTreeSections(tree);
    const completed = completePlayableStoryTreeRoutes(tree);
    expect(
      completed.links.map((link) => [
        link.fromSectionId,
        link.toSectionId,
        link.status,
      ]),
    ).toEqual([
      [sections[0]!.id, sections[1]!.id, "suggested"],
      [sections[1]!.id, sections[2]!.id, "suggested"],
    ]);
    expect(tree).toEqual(before);
    expect(completePlayableStoryTreeRoutes(completed)).toBe(completed);
  });

  it("uses an explicit scene reference instead of connecting to the next episode's first branch", () => {
    const tree = treeWith(
      "第2集",
      "2-1B 离开",
      "后续接3-2",
      "第3集",
      "3-1A 赌局",
      "剧情",
      "3-1B 拒绝",
      "剧情",
      "3-2 古董摊",
      "剧情",
    );
    const sections = playableStoryTreeSections(tree);
    const completed = completePlayableStoryTreeRoutes(tree);
    expect(
      completed.links.filter((link) => link.fromSectionId === sections[0]!.id),
    ).toEqual([
      expect.objectContaining({
        toSectionId: sections[3]!.id,
        status: "suggested",
      }),
    ]);
  });

  it("does not guess a destination when the explicit reference is missing or ambiguous", () => {
    for (const reference of ["后续接8-8", "后续接1-2"]) {
      const tree = treeWith(
        "第1集",
        "1-1 开始",
        reference,
        "1-2 重复一",
        "剧情",
        "1-2 重复二",
        "剧情",
      );
      const source = playableStoryTreeSections(tree)[0]!;
      expect(
        completePlayableStoryTreeRoutes(tree).links.some(
          (link) => link.fromSectionId === source.id,
        ),
      ).toBe(false);
    }
  });

  it("preserves authored destinations and deliberately removed managed exits", () => {
    const tree = treeWith(
      "第1集",
      "1-1 开始",
      "剧情",
      "1-2 后续",
      "剧情",
      "1-3 终点",
      "剧情",
    );
    const [source, middle, last] = playableStoryTreeSections(tree);
    tree.links.push({
      id: "manual",
      fromSectionId: source!.id,
      toSectionId: last!.id,
      label: "我的路线",
      status: "confirmed",
    });
    middle!.canvasSnapshot = {
      title: middle!.title,
      exits: [{ id: "old", label: "继续", targetSectionId: last!.id }],
    };
    expect(completePlayableStoryTreeRoutes(tree)).toBe(tree);
  });

  it("does not connect endings or replay outcomes to later scenes", () => {
    const tree = treeWith(
      "第1集",
      "1-1 结束",
      "剧情",
      "1-2 失败",
      "按钮：【返回故事线】",
      "1-3 其他",
      "剧情",
    );
    playableStoryTreeSections(tree)[0]!.kind = "ending";
    expect(completePlayableStoryTreeRoutes(tree).links).toEqual([]);
  });

  it("does not bypass removed scenes or invent links between consecutive branch-only episodes", () => {
    const tree = treeWith(
      "第1集",
      "1-1A 分支",
      "剧情",
      "1-1B 分支",
      "剧情",
      "第2集",
      "2-1A 另一组",
      "剧情",
    );
    expect(completePlayableStoryTreeRoutes(tree).links).toEqual([]);
    const removed = treeWith(
      "第1集",
      "1-1 开始",
      "剧情",
      "1-2 删除",
      "剧情",
      "1-3 后续",
      "剧情",
    );
    playableStoryTreeSections(removed)[1]!.sourceRemoved = true;
    expect(completePlayableStoryTreeRoutes(removed).links).toEqual([]);
  });

  it("recognizes sibling alternatives from existing edges even when their kind is scene", () => {
    const tree = treeWith(
      "第1集",
      "1-1 选择",
      "选项一：甲",
      "选项二：乙",
      "1-2 甲",
      "剧情",
      "1-3 乙",
      "剧情",
      "1-4 汇合",
      "剧情",
    );
    const [source, a, b, merge] = playableStoryTreeSections(tree);
    tree.links = [a!, b!].map((target) => ({
      id: target.id,
      fromSectionId: source!.id,
      toSectionId: target.id,
      label: target.title,
      status: "confirmed",
    }));
    const completed = completePlayableStoryTreeRoutes(tree);
    for (const branch of [a!, b!]) {
      expect(
        completed.links.filter((link) => link.fromSectionId === branch.id),
      ).toEqual([expect.objectContaining({ toSectionId: merge!.id })]);
    }
  });

  it("matches cross-episode branches from a choice inside another branch, regardless of scene numbering", () => {
    const tree = treeWith(
      "第1集",
      "1-1A 旧分支",
      "剧情",
      "1-1B 决策",
      "选项一：【甲】",
      "选项二：【乙】",
      "选项三：【丙】",
      "第2集",
      "2-1A 甲",
      "剧情",
      "2-2B 乙",
      "剧情",
      "2-2C 丙",
      "剧情",
    );
    const sections = playableStoryTreeSections(tree);
    const completed = completePlayableStoryTreeRoutes(tree);
    expect(
      completed.links
        .filter((link) => link.fromSectionId === sections[1]!.id)
        .map((link) => link.toSectionId),
    ).toEqual(sections.slice(2).map((section) => section.id));
    expect(
      completed.links.some((link) => link.fromSectionId === sections[0]!.id),
    ).toBe(false);
  });

  it("keeps mid-scene interactions out of shared continuation expansion in choice-less scenes", () => {
    const tree = treeWith(
      "第1集",
      "1-1 密室",
      "按钮：【拨开蛛网】",
      "△蜘蛛网后露出一扇暗门。",
      "按钮：【长按推开暗门】",
      "1-2 密道",
      "剧情",
    );
    const [first, next] = playableStoryTreeSections(tree);
    const completed = completePlayableStoryTreeRoutes(tree);
    expect(
      completed.links.filter((link) => link.fromSectionId === first!.id),
    ).toEqual([
      expect.objectContaining({
        toSectionId: next!.id,
        label: "继续",
        status: "suggested",
      }),
    ]);
  });

  it("ignores snapshot exits without an active destination when completing missing routes", () => {
    const tree = treeWith(
      "第1集",
      "1-1 结尾前",
      "剧情",
      "1-2 结局",
      "剧情",
    );
    const [first, second] = playableStoryTreeSections(tree);
    first!.canvasSnapshot = {
      title: first!.title,
      exits: [{ id: "action-local", label: "查看纸条", targetSectionId: "" }],
    };
    const completed = completePlayableStoryTreeRoutes(tree);
    expect(
      completed.links.filter((link) => link.fromSectionId === first!.id),
    ).toEqual([
      expect.objectContaining({
        toSectionId: second!.id,
        status: "suggested",
      }),
    ]);
  });

  it("keeps adjacent choice-less operations shared even when narrative follows them", () => {
    const tree = treeWith(
      "第1集",
      "1-1 问答",
      "按钮：【操作一：点头】",
      "按钮：【操作二：摇头】",
      "△对方记下答复。",
      "1-2 后续",
      "剧情",
    );
    const [first, next] = playableStoryTreeSections(tree);
    const completed = completePlayableStoryTreeRoutes(tree);
    expect(
      completed.links
        .filter((link) => link.fromSectionId === first!.id)
        .map((link) => [link.label, link.toSectionId]),
    ).toEqual([
      ["按钮：【操作一：点头】", next!.id],
      ["按钮：【操作二：摇头】", next!.id],
    ]);
  });

  it("maps positional A/B branch operations and preserves confirmed named routes without overwriting them", () => {
    const branchTree = treeWith(
      "第1集",
      "1-1 岔路",
      "按钮：【操作一：走小路】",
      "△小路幽深。",
      "按钮：【操作二：走大路】",
      "1-2A 左侧林地",
      "剧情",
      "1-2B 右侧官道",
      "剧情",
    );
    const [start, left, right] = playableStoryTreeSections(branchTree);
    const branchCompleted = completePlayableStoryTreeRoutes(branchTree);
    expect(
      branchCompleted.links
        .filter((link) => link.fromSectionId === start!.id)
        .map((link) => link.toSectionId),
    ).toEqual([left!.id, right!.id]);

    const confirmedTree = parseScreenplayText([
      "第1集",
      "1-1 警报",
      "按钮：【呼救】",
      "△他四下张望。",
      "按钮：【喊保安】",
      "按钮：【拉警铃】",
      "1-2 保卫室",
      "剧情。",
    ], "confirmed.txt").tree;
    const [alarm, guard] = playableStoryTreeSections(confirmedTree);
    confirmedTree.links = [{
      id: "confirmed-call",
      fromSectionId: alarm!.id,
      toSectionId: guard!.id,
      label: "呼救",
      status: "confirmed",
    }];
    const preserved = completePlayableStoryTreeRoutes(confirmedTree);
    expect(preserved.links).toEqual(confirmedTree.links);

    const byTargetTitle = structuredClone(confirmedTree);
    playableStoryTreeSections(byTargetTitle)[1]!.title = "呼救";
    byTargetTitle.links = [{
      id: "confirmed-call-by-title",
      fromSectionId: alarm!.id,
      toSectionId: guard!.id,
      label: "继续",
      status: "confirmed",
    }];
    expect(completePlayableStoryTreeRoutes(byTargetTitle).links).toEqual(byTargetTitle.links);
  });

  it("keeps explicit numbered destination operations as routes instead of demoting them to in-scene", () => {
    const soloTree = treeWith(
      "第1集",
      "1-1 撤离点",
      "按钮：【撤离，后续接2-1】",
      "△他收拾行装等待指令。",
    );
    expect(completePlayableStoryTreeRoutes(soloTree).links).toEqual([]);

    const followedTree = parseScreenplayText([
      "第1集",
      "1-1 撤离点",
      "按钮：【撤离，后续接2-1】",
      "△等待接应。",
      "1-2 后续",
      "剧情。",
    ], "explicit-followed.txt").tree;
    const startId = playableStoryTreeSections(followedTree)[0]!.id;
    expect(
      completePlayableStoryTreeRoutes(followedTree).links.filter(
        (link) => link.fromSectionId === startId,
      ),
    ).toEqual([]);
  });

  it("handles standalone 后续接 targets, shared parallel operations, and navigation-reserved operations", () => {
    // Missing explicit 后续接2-1 target must NOT turn an earlier op+narrative into an in-scene action.
    const missingRefTree = parseScreenplayText([
      "第1集",
      "1-1 门前",
      "按钮：【敲门】",
      "△里面传来回应。",
      "后续接2-1",
    ], "missing-ref.txt").tree;
    const missingStart = playableStoryTreeSections(missingRefTree)[0]!;
    expect(completePlayableStoryTreeRoutes(missingRefTree).links).toEqual([]);
    expect(playableStoryTreeInSceneActionIds(missingStart, { routeCount: 0 }).size).toBe(0);

    // Parallel non-nav operations followed by valid 后续接1-2 expand into both shared exits.
    const sharedTree = parseScreenplayText([
      "第1集",
      "1-1 走廊",
      "按钮：【挥手】",
      "按钮：【点头】",
      "后续接1-2",
      "1-2 尽头",
      "剧情。",
    ], "shared-ref.txt").tree;
    const [corr, end] = playableStoryTreeSections(sharedTree);
    expect(completePlayableStoryTreeRoutes(sharedTree).links).toEqual([
      expect.objectContaining({ fromSectionId: corr!.id, toSectionId: end!.id, label: "按钮：【挥手】" }),
      expect.objectContaining({ fromSectionId: corr!.id, toSectionId: end!.id, label: "按钮：【点头】" }),
    ]);

    // Author deleting a previously synced 后续接 route keeps it deleted.
    const syncedRefTree = parseScreenplayText([
      "第1集",
      "1-1 入口",
      "△提示。",
      "后续接1-2",
      "1-2 后续",
      "剧情。",
    ], "deleted-ref.txt").tree;
    const [entry, target] = playableStoryTreeSections(syncedRefTree);
    entry!.canvasSnapshot = {
      title: entry!.title,
      exits: [{ id: "exit-1", label: "后续接", targetSectionId: target!.id }],
    };
    syncedRefTree.links = [];
    expect(completePlayableStoryTreeRoutes(syncedRefTree).links).toEqual([]);

    // Choice-less mid-scene op before a navigation op reserves only the navigation op as exit.
    const navTree = parseScreenplayText([
      "第1集",
      "1-1 密室",
      "按钮：【擦净石碑】",
      "△显出字迹。",
      "按钮：【进入隧道】",
      "1-2 隧道",
      "剧情。",
    ], "nav-reserve.txt").tree;
    const stele = playableStoryTreeSections(navTree)[0]!;
    const inScene = playableStoryTreeInSceneActionIds(stele, { routeCount: 1, requiredRouteActions: 1 });
    expect([...inScene]).toEqual([stele.beats[0]!.id]);
    expect(navTree.links).toHaveLength(1);
    expect(playableStoryTreeExitLabel("后续接", "密室")).toBe("密室");

    // Multiple actions each with 后续接1-2 resolve individually; if any ref is missing (9-9), none leak onto 1-2.
    const bothValid = parseScreenplayText([
      "第1集",
      "1-1 岔道",
      "按钮：【走左，后续接1-2】",
      "按钮：【走右，后续接1-2】",
      "1-2 终点",
      "剧情。",
    ], "dual-valid-ref.txt").tree;
    const [dualStart, dualTarget] = playableStoryTreeSections(bothValid);
    expect(completePlayableStoryTreeRoutes(bothValid).links).toEqual([
      expect.objectContaining({ fromSectionId: dualStart!.id, toSectionId: dualTarget!.id, label: "按钮：【走左，后续接1-2】" }),
      expect.objectContaining({ fromSectionId: dualStart!.id, toSectionId: dualTarget!.id, label: "按钮：【走右，后续接1-2】" }),
    ]);

    const oneMissing = parseScreenplayText([
      "第1集",
      "1-1 岔道",
      "按钮：【走左，后续接1-2】",
      "按钮：【走右，后续接9-9】",
      "1-2 终点",
      "剧情。",
    ], "one-missing-ref.txt").tree;
    expect(completePlayableStoryTreeRoutes(oneMissing).links).toEqual([]);

    // Re-importing the same screenplay after confirming 后续接1-3 keeps only 1-1 -> 1-3 without restoring 1-1 -> 1-2.
    const refScript = [
      "第1集",
      "1-1 起点",
      "剧情。",
      "后续接1-3",
      "1-2 支线",
      "剧情。",
      "1-3 目标",
      "结局。",
    ];
    const firstCompleted = completePlayableStoryTreeRoutes(parseScreenplayText(refScript, "reimport.txt").tree);
    firstCompleted.links.find((link) => link.fromSectionId === "ep-01-scene-01")!.status = "confirmed";
    const reimported = reconcilePlayableStoryTree(firstCompleted, parseScreenplayText(refScript, "reimport.txt").tree).tree;
    const reCompleted = completePlayableStoryTreeRoutes(reimported);
    const [r1, , r3] = playableStoryTreeSections(reCompleted);
    expect(reCompleted.links.filter((link) => link.fromSectionId === r1!.id)).toEqual([
      expect.objectContaining({ fromSectionId: r1!.id, toSectionId: r3!.id, status: "confirmed" }),
    ]);
  });

  it("keeps sequential routes when narrative outcome descriptions contain → arrows", () => {
    const tree = parseScreenplayText([
      "第1集",
      "1-1 车间",
      "【互动节点 挺身而出・决策选择】",
      "直接高喊：吸引注意 → 接续原剧情",
      "1-2 饭桌",
      "主动道歉：父子关系缓和 → 父子关系缓和，好感+5",
      "1-3 房间",
      "继续剧情。",
    ], "arrows.txt").tree;
    const completed = completePlayableStoryTreeRoutes(tree);
    const [s1, s2, s3] = playableStoryTreeSections(completed);
    expect(completed.links.map((link) => [link.fromSectionId, link.toSectionId])).toEqual([
      [s1!.id, s2!.id],
      [s2!.id, s3!.id],
    ]);
  });
});
