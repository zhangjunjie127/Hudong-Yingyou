import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createNodeCodebase,
  createPlayableStarterCodebase,
  readNodeCodebase,
  writeNodeCodebase,
} from "../src/daemon/playable-codebase.js";
import {
  addPlayableNode,
  assignPlayableStoryTreeVideos,
  syncPlayableStoryTree,
} from "../src/daemon/playable-add-node.js";
import { playablePreset } from "../src/daemon/playable-presets.js";
import {
  PlayableStoryTreeConflictError,
  readPlayableStoryTree,
  writePlayableStoryTree,
} from "../src/daemon/playable-story-tree-store.js";
import {
  removePlayableStoryTreeChapter,
  fingerprint,
  parseScreenplayText,
  playableStoryTreeSections,
  playableStoryTreeCanvasStatus,
  reconcilePlayableStoryTree,
} from "../src/shared/playable-story-tree.js";
import { completePlayableStoryTreeRoutes } from "../src/shared/playable-story-tree-routes.js";
import { addPlayableNodeAsset } from "../src/shared/playable-editor.js";
import { setPlayableBackdrop } from "../src/shared/playable-backdrop.js";
import { readPlayableAffectionConfig } from "../src/shared/playable-affection.js";
import { validatePlayableProject } from "../src/daemon/playable-project.js";

const workspaces: string[] = [];

afterEach(async () => {
  await Promise.all(workspaces.splice(0).map((workspace) =>
    rm(workspace, { recursive: true, force: true }),
  ));
});

async function createWorkspace(): Promise<string> {
  const workspace = await mkdtemp(path.join(tmpdir(), "story-tree-"));
  workspaces.push(workspace);
  await createNodeCodebase(
    workspace,
    createPlayableStarterCodebase("Story tree test", { width: 1280, height: 720 }),
  );
  return workspace;
}

function simpleTree() {
  return parseScreenplayText([
    "第1集",
    "1-1 开场",
    "固定剧情",
    "1-2 选择",
    "结束剧情",
  ], "screenplay.txt").tree;
}

function choiceTree(count: number) {
  const tree = simpleTree();
  const episode = tree.chapters[0]!.episodes[0]!;
  const source = episode.sections[0]!;
  source.beats = Array.from({ length: count }, (_, index) => ({
    id: `choice-${index}`,
    kind: "choice" as const,
    text: `选项${index + 1}：路线${index + 1}`,
  }));
  episode.sections = [source, ...Array.from({ length: count }, (_, index) => ({
    ...structuredClone(episode.sections[1]!),
    id: `target-${index}`,
    title: `目的地${index + 1}`,
    sceneNumber: index + 2,
  }))];
  tree.links = episode.sections.slice(1).map((target, index) => ({
    id: `route-${index}`,
    fromSectionId: source.id,
    toSectionId: target.id,
    label: "下一集",
    status: "suggested" as const,
  }));
  return tree;
}

function isMainMenuNode(node: {
  story?: { hidden?: boolean };
  signals: { id: string }[];
}) {
  return (
    node.story?.hidden === true &&
    node.signals.some((signal) => signal.id === "start")
  );
}

function isStoryTreeScene(node: { story?: { hidden?: boolean } }) {
  return node.story?.hidden !== true;
}

function storyEdges(graph: {
  nodes: {
    id: string;
    story?: { hidden?: boolean };
    signals: { id: string }[];
  }[];
  edges: { source: { nodeId: string } }[];
}) {
  const menuIds = new Set(graph.nodes.filter(isMainMenuNode).map((node) => node.id));
  return graph.edges.filter((edge) => !menuIds.has(edge.source.nodeId));
}

describe("playable story tree canvas sync", () => {
  it("generates the explicit 13-scene cross-branch screenplay without chaining alternatives", async () => {
    const workspace = await createWorkspace();
    const screenplay = `第1篇章，节点跳转测试
第1集：分支测试
1-1 09
选项一：A，前往10-A（选项一）。
选项二：B，前往10-B（选项二）。
1-2 10-A（选项一）
选项一：跟着裴哥，前往11（跟着裴哥）。
选项二：一起逃，前往11（一起逃）。
1-3 10-B（选项二）
选项一：跟着裴哥，前往11（跟着裴哥）。
选项二：一起逃，前往11（一起逃）。
1-4 11（跟着裴哥）
选项一：独自逃走，前往12（独自逃走）。
选项二：救陆，前往12（救陆）。
1-5 11（一起逃）
选项一：独自逃走，前往12（独自逃走）。
选项二：救陆，前往12（救陆）。
1-6 12（独自逃走）
本段结束，前往20。
1-7 12（救陆）
本段结束，前往20。
1-8 20
本段结束，前往21。
1-9 21
本段结束，前往22-1。
1-10 22-1
选项一：拒绝，前往22-2（拒绝）。
选项二：主动帮忙，前往22-2（主动帮忙）。
1-11 22-2（拒绝）
本段结束，前往22-3。
1-12 22-2（主动帮忙）
本段结束，前往22-3。
1-13 22-3
测试结束。`;
    const tree = parseScreenplayText(screenplay.split("\n"), "test.txt").tree;
    const sections = playableStoryTreeSections(tree);
    const names = ["09", "10-A（选项一）", "10-B（选项二）", "11（跟着裴哥）", "11（一起逃）", "12（独自逃走）", "12（救陆）", "20", "21", "22-1", "22-2（拒绝）", "22-2（主动帮忙）", "22-3"];
    expect(sections.map((section) => section.title)).toEqual(names);
    const expected = [[0,1],[0,2],[1,3],[1,4],[2,3],[2,4],[3,5],[3,6],[4,5],[4,6],[5,7],[6,7],[7,8],[8,9],[9,10],[9,11],[10,12],[11,12]];
    const routes = (links: typeof tree.links) => links.map((link) => [sections.findIndex((section) => section.id === link.fromSectionId), sections.findIndex((section) => section.id === link.toSectionId)].join("-")).sort();
    expect(routes(tree.links)).toEqual(expected.map((pair) => pair.join("-")).sort());
    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const generated = playableStoryTreeSections(result.tree!);
    const graph = (await readNodeCodebase(workspace)).graph;
    const storyIds = new Set(generated.map((section) => section.canvasNodeId));
    const actual = graph.edges.filter((edge) => storyIds.has(edge.source.nodeId) && storyIds.has(edge.targetNodeId)).map((edge) => [generated.findIndex((section) => section.canvasNodeId === edge.source.nodeId), generated.findIndex((section) => section.canvasNodeId === edge.targetNodeId)].join("-")).sort();
    expect(actual).toEqual(expected.map((pair) => pair.join("-")).sort());
    expect(generated.map((section) => graph.nodes.find((node) => node.id === section.canvasNodeId)?.title)).toEqual(names);
    for (const index of [0, 1, 2, 3, 4, 9]) {
      const node = graph.nodes.find((item) => item.id === generated[index]!.canvasNodeId)!;
      expect(graph.edges.filter((edge) => edge.source.nodeId === node.id)).toHaveLength(2);
    }
    const startNode = graph.nodes.find((node) => node.id === generated[0]!.canvasNodeId)!;
    const startHtml = await readFile(path.join(workspace, startNode.source.html), "utf8");
    expect(startHtml).toContain(">A</button>");
    expect(startHtml).toContain(">B</button>");
    const repeated = await syncPlayableStoryTree(workspace, result.tree, result.tree!);
    expect(repeated).toMatchObject({ applied: true, addedNodes: 0, updatedNodes: 0 });
  });
  it("adds a reusable main menu before the first story scene and makes it the project entry", async () => {
    const workspace = await createWorkspace();
    const result = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const sections = playableStoryTreeSections(result.tree!);
    const codebase = await readNodeCodebase(workspace);
    const menu = codebase.graph.nodes.find(
      (node) => node.story?.hidden && node.signals.some((signal) => signal.id === "start"),
    )!;
    const storyMap = codebase.graph.nodes.find(
      (node) => node.title === "故事地图" &&
        node.story?.hidden &&
        node.signals.length === 0,
    )!;
    const firstScene = codebase.graph.nodes.find(
      (node) => node.id === sections[0]!.canvasNodeId,
    )!;
    const menuHtml = await readFile(path.join(workspace, menu.source.html), "utf8");
    const storyMapHtml = await readFile(path.join(workspace, storyMap.source.html), "utf8");
    const storyMapJavascript = await readFile(
      path.join(workspace, storyMap.source.javascript),
      "utf8",
    );
    const menuPosition = codebase.editorLayout.nodes[menu.id]!;
    const firstPosition = codebase.editorLayout.nodes[firstScene.id]!;

    expect(menu.title).toBe("主菜单");
    expect(menuHtml).not.toMatch(/data-putenggame-(?:no-input-mode|continue-without-input)/);
    expect(menuHtml).toContain('data-putenggame-button-action="story-map"');
    expect(codebase.graph.entryNodeId).toBe(menu.id);
    expect(codebase.graph.edges).toContainEqual(expect.objectContaining({
      source: { nodeId: menu.id, signal: "start" },
      targetNodeId: firstScene.id,
      mode: "replace",
    }));
    expect(menu.signals).toContainEqual(expect.objectContaining({
      id: "story-map",
      role: "navigation",
    }));
    expect(codebase.graph.edges).toContainEqual(expect.objectContaining({
      source: { nodeId: menu.id, signal: "story-map" },
      targetNodeId: storyMap.id,
      mode: "push",
    }));
    expect(storyMapHtml).toContain('data-putenggame-scene-preset="story-map"');
    expect(storyMapHtml).toContain('data-map');
    expect(storyMapJavascript).toContain("context.navigation.back()");
    expect(menuPosition.x).toBeLessThan(firstPosition.x);
    expect(result.tree!.chapters.flatMap((chapter) =>
      chapter.episodes.flatMap((episode) => episode.sections),
    ).some((section) => section.canvasNodeId === menu.id)).toBe(false);

    const repeated = await syncPlayableStoryTree(workspace, result.tree, result.tree!);
    const afterRepeat = await readNodeCodebase(workspace);
    expect(repeated).toMatchObject({ applied: true, addedNodes: 0, updatedNodes: 0 });
    expect(afterRepeat.graph.nodes.filter((node) => node.story?.hidden &&
      node.signals.some((signal) => signal.id === "start"))).toHaveLength(1);
    expect(afterRepeat.graph.nodes.filter((node) =>
      node.title === "故事地图" && node.story?.hidden && node.signals.length === 0,
    )).toHaveLength(1);
    expect(afterRepeat.graph.edges.filter((edge) =>
      edge.source.nodeId === menu.id && edge.source.signal === "start",
    )).toHaveLength(1);
    expect(afterRepeat.graph.edges.filter((edge) =>
      edge.source.nodeId === menu.id && edge.source.signal === "story-map",
    )).toHaveLength(1);
  });

  it("reuses an existing Main menu instead of creating a duplicate", async () => {
    const workspace = await createWorkspace();
    await addPlayableNode(workspace, {
      preset: "main-menu",
      id: "menu",
      title: "主菜单",
      position: { x: 80, y: 80 },
    });
    const result = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const codebase = await readNodeCodebase(workspace);
    const sections = playableStoryTreeSections(result.tree!);

    expect(codebase.graph.nodes.filter((node) => node.story?.hidden &&
      node.signals.some((signal) => signal.id === "start"))).toHaveLength(1);
    expect(codebase.graph.entryNodeId).toBe("menu");
    expect(codebase.graph.edges).toContainEqual(expect.objectContaining({
      source: { nodeId: "menu", signal: "start" },
      targetNodeId: sections[0]!.canvasNodeId,
    }));
    expect(result.addedNodes).toBe(2);
  });

  it("reuses a legacy Story Map and connects it with a returnable route", async () => {
    const workspace = await createWorkspace();
    await addPlayableNode(workspace, {
      preset: "story-map",
      id: "existing-map",
      title: "自定义地图",
      position: { x: 160, y: 520 },
    });
    const before = await readNodeCodebase(workspace);
    const existingMap = before.graph.nodes.find((node) => node.id === "existing-map")!;
    const legacyHtml = (await readFile(path.join(workspace, existingMap.source.html), "utf8"))
      .replace(' data-putenggame-scene-preset="story-map"', "");
    await writeNodeCodebase(workspace, {
      graph: before.graph,
      editorLayout: before.editorLayout,
      sources: { [existingMap.source.html]: legacyHtml },
    });

    const result = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const after = await readNodeCodebase(workspace);
    const menu = after.graph.nodes.find(isMainMenuNode)!;

    expect(after.graph.nodes.filter((node) => node.id === "existing-map")).toHaveLength(1);
    expect(after.graph.nodes.filter((node) =>
      node.story?.hidden &&
      !node.signals.some((signal) => signal.id === "start") &&
      /data-map/.test(legacyHtml),
    )).toHaveLength(1);
    expect(after.graph.edges).toContainEqual(expect.objectContaining({
      source: { nodeId: menu.id, signal: "story-map" },
      targetNodeId: "existing-map",
      mode: "push",
    }));
    expect(after.editorLayout.nodes["existing-map"]).toEqual({ x: 160, y: 520 });
    expect(result.addedNodes).toBe(2);
  });

  it("asks before replacing an existing Main menu Story Map destination", async () => {
    const workspace = await createWorkspace();
    await addPlayableNode(workspace, {
      preset: "main-menu",
      id: "menu",
      title: "主菜单",
    });
    await addPlayableNode(workspace, {
      preset: "blank",
      id: "custom-destination",
      title: "自定义场景",
    });
    const before = await readNodeCodebase(workspace);
    before.graph.edges.push({
      id: "custom-story-map-destination",
      source: { nodeId: "menu", signal: "story-map" },
      targetNodeId: "custom-destination",
      mode: "replace",
    });
    await writeNodeCodebase(workspace, {
      graph: before.graph,
      editorLayout: before.editorLayout,
    });

    const preview = await syncPlayableStoryTree(workspace, undefined, simpleTree());

    expect(preview.applied).toBe(false);
    expect(preview.confirmations).toContainEqual(expect.objectContaining({
      nodeId: "menu",
      changes: expect.arrayContaining([
        "The Main menu Story Map Exit will be connected to the generated Story Map Scene.",
      ]),
    }));
    expect((await readNodeCodebase(workspace)).graph.edges).toContainEqual(
      expect.objectContaining({
        id: "custom-story-map-destination",
        targetNodeId: "custom-destination",
        mode: "replace",
      }),
    );

    const applied = await syncPlayableStoryTree(
      workspace,
      undefined,
      simpleTree(),
      true,
    );
    const after = await readNodeCodebase(workspace);
    const map = after.graph.nodes.find((node) =>
      node.title === "故事地图" && node.story?.hidden && node.signals.length === 0,
    )!;

    expect(applied.applied).toBe(true);
    expect(after.graph.edges).toContainEqual(expect.objectContaining({
      id: "custom-story-map-destination",
      targetNodeId: map.id,
      mode: "push",
    }));
  });

  it("renames legacy generic exits to their destination scene after confirmation", async () => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const tree = structuredClone(first.tree!);
    const [source, target] = playableStoryTreeSections(tree);
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find((item) => item.id === source!.canvasNodeId)!;
    const signalId = source!.canvasSnapshot!.exits[0]!.id;
    const signal = node.signals.find((item) => item.id === signalId)!;
    signal.label = "下一集";
    source!.canvasSnapshot!.exits[0]!.label = "下一集";
    const oldPosition = codebase.editorLayout.nodes[node.id];
    await writeNodeCodebase(workspace, {
      graph: codebase.graph,
      editorLayout: codebase.editorLayout,
    });

    const preview = await syncPlayableStoryTree(workspace, tree, tree);
    expect(preview.applied).toBe(false);
    expect(preview.confirmations).toHaveLength(1);
    const applied = await syncPlayableStoryTree(workspace, tree, tree, true);
    const after = await readNodeCodebase(workspace);
    expect(after.graph.nodes.find((item) => item.id === node.id)!.signals
      .find((item) => item.id === signalId)!.label).toBe(target!.title);
    expect(after.editorLayout.nodes[node.id]).toEqual(oldPosition);
    expect(applied.tree!.chapters[0]!.episodes[0]!.sections[0]!
      .canvasSnapshot!.exits[0]!.label).toBe(target!.title);
  });

  it("does not add a button for an automatic continuation scene", async () => {
    const workspace = await createWorkspace();
    const result = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const section = playableStoryTreeSections(result.tree!)[0]!;
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find((item) => item.id === section.canvasNodeId)!;
    const html = await readFile(path.join(workspace, node.source.html), "utf8");

    expect(html).not.toMatch(/<button\b[^>]*data-signal=/iu);
    expect(section.canvasSnapshot!.storyButtons).toEqual([]);
    expect(codebase.graph.edges.filter((edge) => edge.source.nodeId === node.id))
      .toHaveLength(1);
  });

  it("uses disambiguated story tree names for generated canvas nodes", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 木屋",
      "角色进入",
      "1-2 木屋",
      "角色离开",
    ], "screenplay.txt").tree;

    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const codebase = await readNodeCodebase(workspace);

    expect(playableStoryTreeSections(result.tree!).map((section) => section.title))
      .toEqual(["木屋_1", "木屋_2"]);
    expect(codebase.graph.nodes.filter(isStoryTreeScene).map((node) => node.title)).toEqual([
      "木屋_1",
      "木屋_2",
    ]);
  });

  it("removes a legacy generated button from an automatic continuation scene", async () => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const previous = structuredClone(first.tree!);
    const section = playableStoryTreeSections(previous)[0]!;
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find((item) => item.id === section.canvasNodeId)!;
    const sourceHtml = await readFile(path.join(workspace, node.source.html), "utf8");
    const legacyHtml = sourceHtml.replace(
      "</main>",
      '<button data-signal="next" data-putenggame-story-tree-generated="true">继续</button>\n</main>',
    );
    section.canvasSnapshot!.storyButtons = [{ signal: "next", signature: "legacy" }];
    await writeNodeCodebase(workspace, {
      graph: codebase.graph,
      editorLayout: codebase.editorLayout,
      sources: { [node.source.html]: legacyHtml },
    });

    const applied = await syncPlayableStoryTree(workspace, previous, previous, true);
    const html = await readFile(path.join(workspace, node.source.html), "utf8");

    expect(html).not.toContain("data-putenggame-story-tree-generated=\"true\"");
    expect(applied.updatedNodes).toBe(1);
    expect(playableStoryTreeSections(applied.tree!)[0]!.canvasSnapshot!.storyButtons)
      .toEqual([]);
  });

  it("completes missing routes around cross-episode branches without chaining sibling alternatives", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第3集",
      "3-1B 赌串摊——延展剧情 选项二：【拒绝赌注，转身离开】",
      "拿钱离开。",
      "3-2 古董摊",
      "选项一：【采用包圆法】",
      "选项二：【采用捎带法】",
      "选项三：【采用火中取栗法】",
      "第4集",
      "4-1A 古董摊——延展剧情 选项一：【采用包圆法】",
      "按钮：【划动屏幕擦掉灰尘】",
      "4-2B 古董摊——延展剧情 选项二：【采用捎带法】",
      "带着古董离开。",
      "4-2C 古董摊——延展剧情 选项三：【采用火中取栗法】",
      "按钮：【长按屏幕摔掉金蟾】",
      "第5集",
      "5-1 出租屋",
      "三条路线在这里继续。",
    ], "branches.txt").tree;
    const [refuse, choice, a, b, c, next] = playableStoryTreeSections(tree);
    tree.links = [
      { id: "merge", fromSectionId: refuse!.id, toSectionId: choice!.id, label: "主线汇合", status: "suggested" },
      { id: "first", fromSectionId: choice!.id, toSectionId: a!.id, label: "下一集", status: "suggested" },
    ];
    const original = structuredClone(tree);
    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const codebase = await readNodeCodebase(workspace);
    const generated = new Map(playableStoryTreeSections(result.tree!).map((section) => [section.id, section.canvasNodeId]));
    const targets = (id: string) => codebase.graph.edges
      .filter((edge) => edge.source.nodeId === generated.get(id))
      .map((edge) => edge.targetNodeId);
    expect(targets(choice!.id)).toEqual([a, b, c].map((section) => generated.get(section!.id)));
    for (const section of [a, b, c]) {
      expect(targets(section!.id)).toEqual([generated.get(next!.id)]);
    }
    expect(targets(refuse!.id)).toEqual([generated.get(choice!.id)]);
    expect(result.tree!.links).toHaveLength(7);
    expect(result.tree!.links.every((link) => link.status === "suggested")).toBe(true);
    expect(tree).toEqual(original);
    const repeated = await syncPlayableStoryTree(workspace, result.tree, result.tree!);
    expect(repeated).toMatchObject({ applied: true, addedNodes: 0, updatedNodes: 0 });
    expect((await readNodeCodebase(workspace)).graph).toEqual(codebase.graph);
  });

  it.each([2, 3, 5])("creates %i directly connected choices instead of limiting exits to the preset", async (count) => {
    const workspace = await createWorkspace();
    const tree = choiceTree(count);
    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const sections = playableStoryTreeSections(result.tree!);
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find((item) => item.id === sections[0]!.canvasNodeId)!;
    const exits = sections[0]!.canvasSnapshot!.exits;
    expect(node.signals).toHaveLength(count);
    const generatedHtml = await readFile(path.join(workspace, node.source.html), "utf8");
    expect(generatedHtml).toContain('data-putenggame-no-input-mode="wait"');
    expect(generatedHtml).not.toContain('class="choices"');
    expect(exits).toHaveLength(count);
    expect(storyEdges(codebase.graph)).toHaveLength(count);
    expect(playableStoryTreeCanvasStatus(result.tree!)).toMatchObject({
      pendingRemovalNodeIds: [],
      pendingGenerationCount: 0,
    });
    expect(sections[0]!.canvasSnapshot!.storyButtons!.map((button) => button.beatId))
      .toEqual(sections[0]!.beats.map((beat) => beat.id));

    const html = await readFile(path.join(workspace, node.source.html), "utf8");
    const applied = await syncPlayableStoryTree(workspace, result.tree, result.tree!);
    expect(applied).toMatchObject({ applied: true, addedNodes: 0, updatedNodes: 0 });
    expect(playableStoryTreeCanvasStatus(applied.tree!)).toMatchObject({
      pendingRemovalNodeIds: [],
      pendingGenerationCount: 0,
    });
    expect(await readFile(path.join(workspace, node.source.html), "utf8")).toBe(html);
    expect((await readNodeCodebase(workspace)).graph).toEqual(codebase.graph);
  });

  it("creates a button for every branch when one route has a generic label", async () => {
    const workspace = await createWorkspace();
    const tree = choiceTree(2);
    const [source, firstTarget, secondTarget] = playableStoryTreeSections(tree);
    source!.beats = [];
    firstTarget!.title = "剧情分支2.1";
    secondTarget!.title = "剧情分支2.2";
    tree.links[0]!.label = "下一集";
    tree.links[1]!.label = "剧情分支2.2";

    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const sections = playableStoryTreeSections(result.tree!);
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find(
      (item) => item.id === sections[0]!.canvasNodeId,
    )!;
    const html = await readFile(path.join(workspace, node.source.html), "utf8");
    const buttons = sections[0]!.canvasSnapshot!.storyButtons!;

    expect(buttons).toHaveLength(2);
    expect(buttons.every((button) => html.includes(`data-signal="${button.signal}"`)))
      .toBe(true);
    expect(html).toContain("剧情分支2.1");
    expect(html).toContain("剧情分支2.2");
  });

  it("restores a missing generic branch button in an existing scene after confirmation", async () => {
    const workspace = await createWorkspace();
    const tree = choiceTree(2);
    const [source, firstTarget, secondTarget] = playableStoryTreeSections(tree);
    source!.beats = [];
    firstTarget!.title = "剧情分支2.1";
    secondTarget!.title = "剧情分支2.2";
    tree.links[0]!.label = "下一集";
    tree.links[1]!.label = "剧情分支2.2";

    const first = await syncPlayableStoryTree(workspace, undefined, tree);
    const sections = playableStoryTreeSections(first.tree!);
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find(
      (item) => item.id === sections[0]!.canvasNodeId,
    )!;
    const missingSignal = sections[0]!.canvasSnapshot!.exits.find(
      (exit) => exit.targetSectionId === firstTarget!.id,
    )!.id;
    const originalHtml = await readFile(path.join(workspace, node.source.html), "utf8");
    const missingButton = new RegExp(
      `<button\\b(?=[^>]*\\bdata-signal=(["'])${missingSignal}\\1)[^>]*>[\\s\\S]*?<\\/button>`,
      "i",
    );
    const legacyHtml = originalHtml.replace(missingButton, "");
    const legacyTree = structuredClone(first.tree!);
    const legacySection = playableStoryTreeSections(legacyTree)[0]!;
    legacySection.canvasSnapshot!.storyButtons =
      legacySection.canvasSnapshot!.storyButtons!.filter(
        (button) => button.signal !== missingSignal,
      );
    await writeNodeCodebase(workspace, {
      graph: codebase.graph,
      editorLayout: codebase.editorLayout,
      sources: { [node.source.html]: legacyHtml },
    });
    const preview = await syncPlayableStoryTree(workspace, legacyTree, legacyTree);

    expect(preview.applied).toBe(false);
    expect(preview.confirmations[0]!.changes)
      .toContain("A missing branch option will be restored.");

    const applied = await syncPlayableStoryTree(
      workspace,
      legacyTree,
      legacyTree,
      true,
    );
    const after = await readNodeCodebase(workspace);
    const html = await readFile(path.join(workspace, node.source.html), "utf8");

    expect(applied.applied).toBe(true);
    expect(playableStoryTreeSections(applied.tree!)[0]!.canvasSnapshot!.storyButtons)
      .toHaveLength(2);
    expect(after.graph.nodes.find((item) => item.id === node.id)!.signals)
      .toHaveLength(2);
    expect(html).toContain("剧情分支2.1");
    expect(html).toContain("剧情分支2.2");
  });

  it.each([
    ["长按开门2秒", "hold"],
    ["向左滑动", "swipe-left"],
    ["连续点击5次", "multi-click"],
    ["双击开门", "double-click"],
    ["快速点击按钮", "quick-click"],
    ["3秒内完成QTE", "click"],
  ])("generates and connects the suggested operation %s", async (text, interaction) => {
    const workspace = await createWorkspace();
    const tree = simpleTree();
    const section = playableStoryTreeSections(tree)[0]!;
    section.beats = [{ id: "operation", kind: "operation", text }];
    tree.links[0]!.status = "suggested";
    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find((item) =>
      item.id === playableStoryTreeSections(result.tree!)[0]!.canvasNodeId,
    )!;
    const html = await readFile(path.join(workspace, node.source.html), "utf8");
    expect(html).toContain(`data-putenggame-motion-interaction="${interaction}"`);
    expect(html).toContain('data-putenggame-no-input-mode="wait"');
    expect(html).toContain('data-putenggame-story-tree-beat-id="operation"');
    expect(codebase.graph.edges.filter((edge) => edge.source.nodeId === node.id)).toHaveLength(1);
    expect(result.pendingLinks).toBe(1);
  });

  it("repairs a legacy two-button scene after confirmation without moving or resizing its buttons", async () => {
    const workspace = await createWorkspace();
    const tree = choiceTree(3);
    const first = await syncPlayableStoryTree(workspace, undefined, tree);
    const sections = playableStoryTreeSections(first.tree!);
    const codebase = await readNodeCodebase(workspace);
    const source = codebase.graph.nodes.find((node) => node.id === sections[0]!.canvasNodeId)!;
    const preset = playablePreset("choice")!;
    const legacyHtml = preset.source(source.title).html
      .replaceAll(' data-putenggame-button-preset="script" data-putenggame-system-art data-putenggame-button-theme="system"', "")
      .replaceAll("width: 28cqw; justify-self: center; ", "")
      .replace('style="--delay: 0.6s"', 'style="left:123px;top:234px;width:87px;height:43px" data-author-note="keep"');
    source.signals = structuredClone(preset.signals);
    codebase.graph.edges = [];
    sections[0]!.canvasSnapshot!.exits = [];
    sections[0]!.canvasSnapshot!.storyButtons = [];
    await writeNodeCodebase(workspace, {
      graph: codebase.graph,
      editorLayout: codebase.editorLayout,
      sources: { [source.source.html]: legacyHtml },
    });
    const preview = await syncPlayableStoryTree(workspace, first.tree, first.tree!);
    expect(preview.applied).toBe(false);
    expect(await readFile(path.join(workspace, source.source.html), "utf8")).toBe(legacyHtml);
    const applied = await syncPlayableStoryTree(workspace, first.tree, first.tree!, true);
    const after = await readNodeCodebase(workspace);
    const html = await readFile(path.join(workspace, source.source.html), "utf8");
    expect(storyEdges(after.graph)).toHaveLength(3);
    expect(after.graph.nodes.find((node) => node.id === source.id)!.signals).toHaveLength(3);
    expect(after.editorLayout).toEqual(codebase.editorLayout);
    expect(html).toContain('style="left:123px;top:234px;width:87px;height:43px"');
    expect(html).toContain('data-author-note="keep"');
    expect(html).not.toContain("I had no choice.");
    expect(html).not.toContain("Who else would come?");
    expect(playableStoryTreeSections(applied.tree!)[0]!.canvasSnapshot!.storyButtons).toHaveLength(3);
  });

  it("retains an operation with no target and reuses its button when a destination is supplied", async () => {
    const workspace = await createWorkspace();
    const tree = simpleTree();
    tree.links = [];
    playableStoryTreeSections(tree)[1]!.kind = "branch";
    playableStoryTreeSections(tree)[0]!.beats = [
      { id: "hold", kind: "operation", text: "长按开门2秒" },
    ];
    const first = await syncPlayableStoryTree(workspace, undefined, tree);
    const sections = playableStoryTreeSections(first.tree!);
    const node = (await readNodeCodebase(workspace)).graph.nodes.find((item) =>
      item.id === sections[0]!.canvasNodeId,
    )!;
    const html = await readFile(path.join(workspace, node.source.html), "utf8");
    expect(node.signals).toHaveLength(1);
    expect(html).toContain('data-putenggame-motion-interaction="hold"');
    const repeated = await syncPlayableStoryTree(workspace, first.tree, first.tree!);
    expect(repeated).toMatchObject({ applied: true, updatedNodes: 0 });
    const next = structuredClone(first.tree!);
    next.links.push({
      id: "hold-destination",
      fromSectionId: sections[0]!.id,
      toSectionId: sections[1]!.id,
      label: "继续",
      status: "suggested",
    });
    const applied = await syncPlayableStoryTree(workspace, first.tree, next, true);
    const after = await readNodeCodebase(workspace);
    expect(applied.applied).toBe(true);
    expect(storyEdges(after.graph)).toHaveLength(1);
    expect(after.graph.edges.find((edge) => edge.source.nodeId === node.id)?.source.signal)
      .toBe(node.signals[0]!.id);
    expect(await readFile(path.join(workspace, node.source.html), "utf8")).toBe(html);
  });

  it("keeps existing button identities when a choice is inserted before them or removed", async () => {
    const workspace = await createWorkspace();
    const tree = choiceTree(3);
    tree.links.forEach((link, index) => { link.label = `路线${index + 1}`; });
    const first = await syncPlayableStoryTree(workspace, undefined, tree);
    const original = playableStoryTreeSections(first.tree!)[0]!;
    const before = await readNodeCodebase(workspace);
    const node = before.graph.nodes.find((item) => item.id === original.canvasNodeId)!;
    const originalButtons = original.canvasSnapshot!.storyButtons!;
    const originalHtml = await readFile(path.join(workspace, node.source.html), "utf8");
    const next = structuredClone(first.tree!);
    const section = playableStoryTreeSections(next)[0]!;
    section.beats.unshift({ id: "inserted", kind: "choice", text: "新增路线" });
    next.links.unshift({
      id: "inserted-route", fromSectionId: section.id,
      toSectionId: playableStoryTreeSections(next)[1]!.id,
      label: "新增路线", status: "suggested",
    });
    const applied = await syncPlayableStoryTree(workspace, first.tree, next, true);
    const newButtons = playableStoryTreeSections(applied.tree!)[0]!.canvasSnapshot!.storyButtons!;
    expect(newButtons).toHaveLength(4);
    for (const button of originalButtons) {
      expect(newButtons.find((item) => item.beatId === button.beatId)).toEqual(button);
    }
    const removed = structuredClone(applied.tree!);
    playableStoryTreeSections(removed)[0]!.beats = original.beats;
    removed.links = removed.links.filter((link) => link.id !== "inserted-route").reverse();
    const reapplied = await syncPlayableStoryTree(workspace, applied.tree, removed, true);
    expect(playableStoryTreeSections(reapplied.tree!)[0]!.canvasSnapshot!.storyButtons!)
      .toEqual(expect.arrayContaining(originalButtons));
    expect(await readFile(path.join(workspace, node.source.html), "utf8")).toBe(originalHtml);
    expect((await readNodeCodebase(workspace)).editorLayout).toEqual(before.editorLayout);
  });

  it("does not replace a manually redirected edge when the story has not changed", async () => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, choiceTree(3));
    const before = await readNodeCodebase(workspace);
    before.graph.edges[0]!.targetNodeId = before.graph.edges[1]!.targetNodeId;
    await writeNodeCodebase(workspace, { graph: before.graph, editorLayout: before.editorLayout });
    const repeated = await syncPlayableStoryTree(workspace, first.tree, first.tree!);
    expect(repeated).toMatchObject({ applied: true, updatedNodes: 0 });
    expect((await readNodeCodebase(workspace)).graph).toEqual(before.graph);
  });

  it("updates provisional positional mappings even when their labels are identical", async () => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, choiceTree(3));
    const section = playableStoryTreeSections(first.tree!)[0]!;
    const before = await readNodeCodebase(workspace);
    const source = before.graph.nodes.find((node) => node.id === section.canvasNodeId)!;
    const html = await readFile(path.join(workspace, source.source.html), "utf8");
    const next = structuredClone(first.tree!);
    const firstTarget = next.links[0]!.toSectionId;
    next.links[0]!.toSectionId = next.links[1]!.toSectionId;
    next.links[1]!.toSectionId = firstTarget;
    const preview = await syncPlayableStoryTree(workspace, first.tree, next);
    expect(preview.applied).toBe(false);
    const applied = await syncPlayableStoryTree(workspace, first.tree, next, true);
    const after = await readNodeCodebase(workspace);
    const firstButton = section.canvasSnapshot!.storyButtons![0]!;
    const target = playableStoryTreeSections(applied.tree!).find((item) => item.id === next.links[0]!.toSectionId)!;
    expect(after.graph.edges.find((edge) => edge.source.nodeId === source.id && edge.source.signal === firstButton.signal)!.targetNodeId)
      .toBe(target.canvasNodeId);
    expect(await readFile(path.join(workspace, source.source.html), "utf8")).toBe(html);
    expect(after.editorLayout).toEqual(before.editorLayout);
  });

  it("generates all three choice buttons and directly connects suggested routes", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集", "1-1 选择", "选项一：【当场拆穿】",
      "选项二：【默默离开】", "选项三：【以身入局】",
      "第2集", "2-1A 当场拆穿", "分支剧情",
      "2-1B 默默离开", "分支剧情", "2-1C 以身入局", "分支剧情",
    ], "choices.txt").tree;
    const sections = playableStoryTreeSections(tree);
    tree.links = sections.slice(1).map((target, index) => ({
      id: `choice-${index}`,
      fromSectionId: sections[0]!.id,
      toSectionId: target.id,
      label: index === 0 ? "下一集" : target.title,
      status: "suggested",
    }));
    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const codebase = await readNodeCodebase(workspace);
    const generated = playableStoryTreeSections(result.tree!);
    const source = codebase.graph.nodes.find((node) => node.id === generated[0]!.canvasNodeId)!;
    const edges = codebase.graph.edges.filter((edge) => edge.source.nodeId === source.id);
    expect(source.signals.map((signal) => signal.label)).toEqual(
      sections[0]!.beats
        .filter((beat) => beat.kind === "choice")
        .map((beat) => beat.text),
    );
    expect(source.signals.some((signal) => signal.label === "下一集")).toBe(false);
    expect(edges).toHaveLength(3);
    expect(source.signals).toHaveLength(3);
    const html = await readFile(path.join(workspace, source.source.html), "utf8");
    for (const beat of sections[0]!.beats.filter((beat) => beat.kind === "choice")) {
      expect(html).toContain(`data-putenggame-story-tree-beat-id="${beat.id}"`);
    }
    expect(new Set(edges.map((edge) => edge.targetNodeId)).size).toBe(3);
    expect(result.pendingLinks).toBe(3);
    expect(result.tree!.links.every((link) => link.status === "suggested")).toBe(true);
    expect(result.tree!.links.map((link) => link.label)).toEqual([
      "当场拆穿",
      "B分支",
      "C分支",
    ]);
    const repeated = await syncPlayableStoryTree(workspace, result.tree, result.tree!);
    expect(repeated).toMatchObject({ applied: true, addedNodes: 0, updatedNodes: 0 });
    expect(await readFile(path.join(workspace, source.source.html), "utf8")).toBe(html);
    expect((await readNodeCodebase(workspace)).graph).toEqual(codebase.graph);
  });

  it("deduplicates repeated screenplay choices and fans one generic continuation out to each choice", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第45集",
      "45-1 出租屋",
      "选项一：【利诱他】",
      "选项二：【尊重他】",
      "选项一：【利诱他】",
      "选项二：【尊重他】",
      "45-2 茶楼",
      "进入茶楼。",
    ], "duplicate-choices.txt").tree;
    const [sourceSection] = playableStoryTreeSections(tree);

    expect(sourceSection!.beats.filter((beat) => beat.kind === "choice")).toHaveLength(4);
    expect(tree.links.filter((link) => link.fromSectionId === sourceSection!.id))
      .toHaveLength(1);

    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const generated = playableStoryTreeSections(result.tree!);
    const codebase = await readNodeCodebase(workspace);
    const source = codebase.graph.nodes.find((node) =>
      node.id === generated[0]!.canvasNodeId,
    )!;
    const edges = codebase.graph.edges.filter((edge) => edge.source.nodeId === source.id);
    const html = await readFile(path.join(workspace, source.source.html), "utf8");
    const sourceLinks = result.tree!.links.filter(
      (link) => link.fromSectionId === sourceSection!.id,
    );

    expect(sourceLinks).toHaveLength(2);
    expect(sourceLinks.map((link) => link.label)).toEqual([
      "选项一：【利诱他】",
      "选项二：【尊重他】",
    ]);
    expect(source.signals.map((signal) => signal.label)).toEqual([
      "选项一：【利诱他】",
      "选项二：【尊重他】",
    ]);
    expect(edges).toHaveLength(2);
    expect(edges.every((edge) => edge.targetNodeId === generated[1]!.canvasNodeId))
      .toBe(true);
    expect(html.match(/data-putenggame-story-tree-generated="true"/gu)).toHaveLength(2);
    expect(html).toContain(
      `data-putenggame-story-tree-beat-id="${sourceSection!.beats[0]!.id}"`,
    );
    expect(html).toContain(
      `data-putenggame-story-tree-beat-id="${sourceSection!.beats[1]!.id}"`,
    );
    const repeated = await syncPlayableStoryTree(workspace, result.tree, result.tree!);
    expect(repeated).toMatchObject({ applied: true, addedNodes: 0, updatedNodes: 0 });
    expect((await readNodeCodebase(workspace)).graph).toEqual(codebase.graph);
  });

  it("keeps a mid-scene inspection playable without exempting unresolved choices from release validation", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集", "1-1 房间", "按钮：【划动屏幕查看细节】", "△他发现了信上的指纹。",
      "选项一：【说出真相】", "选项二：【保持沉默】",
    ], "excerpt.txt").tree;
    const generated = await syncPlayableStoryTree(workspace, undefined, tree, false, "generate");
    const section = playableStoryTreeSections(generated.tree!)[0]!;
    const before = await readNodeCodebase(workspace);
    const node = before.graph.nodes.find((n) => n.id === section.canvasNodeId)!;
    const inspection = node.signals.find((s) => s.label.includes("划动"))!;
    expect(inspection.role).toBe("interaction");
    expect(node.signals.filter((s) => !s.role).map((s) => s.label)).toEqual(["选项一：【说出真相】", "选项二：【保持沉默】"]);
    const issues = (await validatePlayableProject(workspace, "export")).issues;
    expect(issues.filter((i) => i.code === "unconnected-signal")).toHaveLength(2);
    expect(issues.some((i) => i.message.includes(inspection.id))).toBe(false);

    // Unmodified legacy exits can be upgraded after review, but an authored
    // route on that same control must remain navigable.
    delete inspection.role;
    await writeNodeCodebase(workspace, { graph: before.graph, editorLayout: before.editorLayout });
    const preview = await syncPlayableStoryTree(workspace, generated.tree, generated.tree!, false, "update");
    expect(preview.applied).toBe(false);
    expect(preview.confirmations.map((c) => c.nodeId)).toEqual([node.id]);
    const target = before.graph.nodes.find((n) => n.id !== node.id)!;
    before.graph.edges.push({ id: "manual-inspect", source: { nodeId: node.id, signal: inspection.id }, targetNodeId: target.id, mode: "replace" });
    await writeNodeCodebase(workspace, { graph: before.graph, editorLayout: before.editorLayout });
    await syncPlayableStoryTree(workspace, generated.tree, generated.tree!, false, "update");
    const wired = await readNodeCodebase(workspace);
    expect(wired.graph.edges.some((e) => e.id === "manual-inspect")).toBe(true);
    expect(wired.graph.nodes.find((n) => n.id === node.id)!.signals.find((s) => s.id === inspection.id)?.role).toBeUndefined();
  });

  it("connects every operation button to a shared continuation without a separate route exit", async () => {
    const workspace = await createWorkspace();
    const tree = simpleTree();
    const [sourceSection] = playableStoryTreeSections(tree);
    sourceSection!.beats = [
      { id: "swipe", kind: "operation", text: "操作一：向左滑动" },
      { id: "tap", kind: "operation", text: "操作二：点击继续" },
    ];

    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const sections = playableStoryTreeSections(result.tree!);
    const codebase = await readNodeCodebase(workspace);
    const source = codebase.graph.nodes.find(
      (node) => node.id === sections[0]!.canvasNodeId,
    )!;
    const edges = codebase.graph.edges.filter((edge) => edge.source.nodeId === source.id);
    const buttons = sections[0]!.canvasSnapshot!.storyButtons!;

    expect(buttons).toHaveLength(2);
    expect(source.signals.map((signal) => signal.id).sort())
      .toEqual(buttons.map((button) => button.signal).sort());
    expect(edges).toHaveLength(2);
    expect(edges.map((edge) => edge.source.signal).sort())
      .toEqual(buttons.map((button) => button.signal).sort());
    expect(edges.every((edge) => edge.targetNodeId === sections[1]!.canvasNodeId))
      .toBe(true);
  });

  it("does not treat sibling branches as button destinations for a scene in a branch", async () => {
    const workspace = await createWorkspace();
    const tree = simpleTree();
    const episode = tree.chapters[0]!.episodes[0]!;
    const [source, template] = episode.sections;
    source!.kind = "branch";
    source!.beats = [
      { id: "swipe", kind: "operation", text: "按钮：【划动屏幕躲避】" },
      { id: "return", kind: "operation", text: "按钮：【返回故事线】" },
    ];
    const sibling = {
      ...structuredClone(template!),
      id: "sibling",
      title: "默默离开",
      kind: "branch" as const,
    };
    const target = {
      ...structuredClone(template!),
      id: "next-branch",
      title: "答应赌注",
      kind: "branch" as const,
      episodeNumber: 2,
    };
    const otherBranch = {
      ...structuredClone(target),
      id: "other-branch",
      title: "拒绝赌注",
    };
    episode.sections = [source!, sibling];
    tree.chapters[0]!.episodes.push({
      id: "episode-2",
      number: 2,
      title: "第2集",
      sections: [target, otherBranch],
    });
    tree.links = [{
      id: "continue",
      fromSectionId: source!.id,
      toSectionId: target.id,
      label: "下一集",
      status: "confirmed",
    }];

    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const sections = playableStoryTreeSections(result.tree!);
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find((item) => item.id === sections[0]!.canvasNodeId)!;
    const edges = codebase.graph.edges.filter((edge) => edge.source.nodeId === node.id);
    expect(edges).toHaveLength(2);
    expect(edges.every((edge) =>
      edge.targetNodeId === sections.find((section) => section.id === target.id)!.canvasNodeId,
    )).toBe(true);
    expect(result.tree!.links.filter((link) => link.fromSectionId === source!.id)
      .every((link) => link.status === "confirmed")).toBe(true);
  });

  it("repairs a legacy shared route using the existing operation buttons after confirmation", async () => {
    const workspace = await createWorkspace();
    const tree = simpleTree();
    const [sourceSection] = playableStoryTreeSections(tree);
    sourceSection!.beats = [
      { id: "swipe", kind: "operation", text: "操作一：向左滑动" },
      { id: "tap", kind: "operation", text: "操作二：点击继续" },
    ];
    tree.links[0]!.status = "confirmed";
    const first = await syncPlayableStoryTree(workspace, undefined, tree);
    const legacy = structuredClone(first.tree!);
    const sections = playableStoryTreeSections(legacy);
    const before = await readNodeCodebase(workspace);
    const node = before.graph.nodes.find((item) => item.id === sections[0]!.canvasNodeId)!;
    const buttons = sections[0]!.canvasSnapshot!.storyButtons!;
    const html = await readFile(path.join(workspace, node.source.html), "utf8");
    const legacySignal = "legacy-route";
    node.signals.push({ id: legacySignal, label: sections[1]!.title });
    before.graph.edges = before.graph.edges.filter((edge) => edge.source.nodeId !== node.id);
    before.graph.edges.push({
      id: "legacy-edge",
      source: { nodeId: node.id, signal: legacySignal },
      targetNodeId: sections[1]!.canvasNodeId!,
      mode: "replace",
    });
    sections[0]!.canvasSnapshot!.exits = [
      { id: legacySignal, label: sections[1]!.title, targetSectionId: sections[1]!.id },
      ...buttons.map((button) => ({
        id: button.signal,
        label: node.signals.find((signal) => signal.id === button.signal)!.label,
        targetSectionId: "",
      })),
    ];
    legacy.links = [{
      id: "legacy-route",
      fromSectionId: sections[0]!.id,
      toSectionId: sections[1]!.id,
      label: "继续",
      status: "confirmed",
    }];
    await writeNodeCodebase(workspace, {
      graph: before.graph,
      editorLayout: before.editorLayout,
    });

    const preview = await syncPlayableStoryTree(workspace, legacy, legacy);
    expect(preview.applied).toBe(false);
    expect((await readNodeCodebase(workspace)).graph).toEqual(before.graph);
    const repaired = await syncPlayableStoryTree(workspace, legacy, legacy, true);
    const after = await readNodeCodebase(workspace);
    const updated = after.graph.nodes.find((item) => item.id === node.id)!;
    const edges = after.graph.edges.filter((edge) => edge.source.nodeId === node.id);
    expect(updated.signals.map((signal) => signal.id).sort())
      .toEqual(buttons.map((button) => button.signal).sort());
    expect(edges.map((edge) => edge.source.signal).sort())
      .toEqual(buttons.map((button) => button.signal).sort());
    expect(edges.every((edge) => edge.targetNodeId === sections[1]!.canvasNodeId)).toBe(true);
    expect(repaired.tree!.links.every((link) => link.status === "confirmed")).toBe(true);
    expect(await readFile(path.join(workspace, node.source.html), "utf8")).toBe(html);
    expect(after.editorLayout).toEqual(before.editorLayout);
    const repeated = await syncPlayableStoryTree(workspace, repaired.tree, repaired.tree!);
    expect(repeated).toMatchObject({ applied: true, updatedNodes: 0 });
    expect((await readNodeCodebase(workspace)).graph).toEqual(after.graph);
  });

  it("retains manually connected button edges and navigation modes during shared-route repair", async () => {
    const workspace = await createWorkspace();
    const tree = simpleTree();
    const [sourceSection] = playableStoryTreeSections(tree);
    sourceSection!.beats = [
      { id: "swipe", kind: "operation", text: "操作一：向左滑动" },
      { id: "tap", kind: "operation", text: "操作二：点击继续" },
    ];
    const first = await syncPlayableStoryTree(workspace, undefined, tree);
    const legacy = structuredClone(first.tree!);
    const sections = playableStoryTreeSections(legacy);
    const before = await readNodeCodebase(workspace);
    const node = before.graph.nodes.find((item) => item.id === sections[0]!.canvasNodeId)!;
    const buttons = sections[0]!.canvasSnapshot!.storyButtons!;
    const manuallyConnected = buttons.map((button, index) => ({
      id: `manual-button-edge-${index}`,
      source: { nodeId: node.id, signal: button.signal },
      targetNodeId: sections[1]!.canvasNodeId!,
      mode: (index === 0 ? "push" : "replace") as "push" | "replace",
    }));
    node.signals.push({ id: "legacy-route", label: sections[1]!.title });
    before.graph.edges = before.graph.edges.filter((edge) => edge.source.nodeId !== node.id);
    before.graph.edges.push(
      {
        id: "legacy-edge",
        source: { nodeId: node.id, signal: "legacy-route" },
        targetNodeId: sections[1]!.canvasNodeId!,
        mode: "replace",
      },
      ...manuallyConnected,
    );
    sections[0]!.canvasSnapshot!.exits = [
      { id: "legacy-route", label: sections[1]!.title, targetSectionId: sections[1]!.id },
      ...buttons.map((button) => ({
        id: button.signal,
        label: node.signals.find((signal) => signal.id === button.signal)!.label,
        targetSectionId: "",
      })),
    ];
    legacy.links = [{
      id: "legacy-route",
      fromSectionId: sections[0]!.id,
      toSectionId: sections[1]!.id,
      label: "继续",
      status: "confirmed",
    }];
    await writeNodeCodebase(workspace, {
      graph: before.graph,
      editorLayout: before.editorLayout,
    });

    const preview = await syncPlayableStoryTree(workspace, legacy, legacy);
    expect(preview.confirmations[0]!.changes)
      .toContain("Tree-managed connections were edited on the canvas.");
    await syncPlayableStoryTree(workspace, legacy, legacy, true);
    const after = await readNodeCodebase(workspace);
    expect(after.graph.edges.filter((edge) => edge.source.nodeId === node.id))
      .toEqual(manuallyConnected);
  });

  it("keeps separate operation branches connected to their respective destinations", async () => {
    const workspace = await createWorkspace();
    const tree = choiceTree(2);
    const [source, ...targets] = playableStoryTreeSections(tree);
    source!.beats = [
      { id: "left", kind: "operation", text: "操作一：打开左门" },
      { id: "right", kind: "operation", text: "操作二：打开右门" },
    ];
    tree.links[0]!.label = "打开左门";
    tree.links[1]!.label = "打开右门";
    tree.links.reverse();
    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const sections = playableStoryTreeSections(result.tree!);
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find((item) => item.id === sections[0]!.canvasNodeId)!;
    const buttons = sections[0]!.canvasSnapshot!.storyButtons!;
    const edges = codebase.graph.edges.filter((edge) => edge.source.nodeId === node.id);
    expect(edges).toHaveLength(2);
    for (const [index, beatId] of ["left", "right"].entries()) {
      const signal = buttons.find((button) => button.beatId === beatId)!.signal;
      expect(edges.find((edge) => edge.source.signal === signal)?.targetNodeId)
        .toBe(sections.find((section) => section.id === targets[index]!.id)!.canvasNodeId);
    }
  });

  it("completes missing operation routes to the matching branch instead of sharing one branch", async () => {
    const workspace = await createWorkspace();
    const tree = choiceTree(2);
    const [source, ...targets] = playableStoryTreeSections(tree);
    source!.beats = [
      { id: "left", kind: "operation", text: "操作一：打开左门" },
      { id: "right", kind: "operation", text: "操作二：打开右门" },
    ];
    targets[0]!.title = "打开左门";
    targets[1]!.title = "打开右门";
    targets.forEach((target) => { target.kind = "branch"; });
    tree.links = [{ ...tree.links[0]!, label: "打开左门", status: "confirmed" }];

    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const sections = playableStoryTreeSections(result.tree!);
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find((item) => item.id === sections[0]!.canvasNodeId)!;
    const buttons = sections[0]!.canvasSnapshot!.storyButtons!;
    const edges = codebase.graph.edges.filter((edge) => edge.source.nodeId === node.id);
    expect(edges).toHaveLength(2);
    for (const [index, beatId] of ["left", "right"].entries()) {
      const signal = buttons.find((button) => button.beatId === beatId)!.signal;
      expect(edges.find((edge) => edge.source.signal === signal)?.targetNodeId)
        .toBe(sections.find((section) => section.id === targets[index]!.id)!.canvasNodeId);
    }
    expect(result.tree!.links.find((link) => link.toSectionId === targets[0]!.id)?.status)
      .toBe("confirmed");
    expect(result.tree!.links.find((link) => link.toSectionId === targets[1]!.id)?.status)
      .toBe("suggested");
  });

  it("orders connected choices by screenplay order even when tree links are reversed", async () => {
    const workspace = await createWorkspace();
    const tree = choiceTree(3);
    const [source, ...targets] = playableStoryTreeSections(tree);
    source!.beats = [
      { id: "choice-a", kind: "choice", text: "选项一：左侧" },
      { id: "choice-b", kind: "choice", text: "选项二：中间" },
      { id: "choice-c", kind: "choice", text: "选项三：右侧" },
    ];
    targets.forEach((target, index) => {
      target!.title = ["左侧", "中间", "右侧"][index]!;
    });
    tree.links.reverse();
    tree.links.forEach((link) => { link.label = "下一集"; });

    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const generated = playableStoryTreeSections(result.tree!);
    const codebase = await readNodeCodebase(workspace);
    const generatedSource = codebase.graph.nodes.find((node) =>
      node.id === generated[0]!.canvasNodeId,
    )!;
    const outgoing = codebase.graph.edges.filter(
      (edge) => edge.source.nodeId === generatedSource.id,
    );

    expect(generatedSource.signals.map((signal) => signal.label)).toEqual([
      "选项一：左侧",
      "选项二：中间",
      "选项三：右侧",
    ]);
    expect(generated[0]!.canvasSnapshot!.storyButtons!.map((button) => button.beatId))
      .toEqual(["choice-a", "choice-b", "choice-c"]);
    expect(outgoing.map((edge) => {
      const label = generatedSource.signals.find(
        (signal) => signal.id === edge.source.signal,
      )!.label;
      const targetId = generated.find((section) =>
        section.canvasNodeId === edge.targetNodeId,
      )!.id;
      return [label, targetId];
    })).toEqual([
      ["选项一：左侧", targets[0]!.id],
      ["选项二：中间", targets[1]!.id],
      ["选项三：右侧", targets[2]!.id],
    ]);
  });

  it("does not leave the blank preset's unconnected next exit on multi-route scenes", async () => {
    const workspace = await createWorkspace();
    const tree = simpleTree();
    const [source] = playableStoryTreeSections(tree);
    source!.beats = [
      { id: "open-left", kind: "operation", text: "操作一：打开左门" },
      { id: "open-right", kind: "operation", text: "操作二：打开右门" },
    ];
    const third = {
      ...structuredClone(playableStoryTreeSections(tree)[1]!),
      id: "third-scene",
      title: "第三场景",
      sceneNumber: 3,
    };
    tree.chapters[0]!.episodes[0]!.sections.push(third);
    tree.links = [
      {
        id: "left-route",
        fromSectionId: source!.id,
        toSectionId: playableStoryTreeSections(tree)[1]!.id,
        label: "打开左门",
        status: "suggested",
      },
      {
        id: "right-route",
        fromSectionId: source!.id,
        toSectionId: third.id,
        label: "打开右门",
        status: "suggested",
      },
    ];

    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const generated = playableStoryTreeSections(result.tree!);
    const sourceNode = (await readNodeCodebase(workspace)).graph.nodes.find(
      (node) => node.id === generated[0]!.canvasNodeId,
    )!;

    expect(sourceNode.signals.map((signal) => signal.label)).toEqual([
      "操作一：打开左门",
      "操作二：打开右门",
    ]);
    expect(sourceNode.signals.some((signal) => signal.id === "next")).toBe(false);
  });

  it("asks before removing a legacy unconnected Next exit from a multi-route scene", async () => {
    const workspace = await createWorkspace();
    const tree = simpleTree();
    const [source] = playableStoryTreeSections(tree);
    source!.beats = [
      { id: "open-left", kind: "operation", text: "操作一：打开左门" },
      { id: "open-right", kind: "operation", text: "操作二：打开右门" },
    ];
    const third = {
      ...structuredClone(playableStoryTreeSections(tree)[1]!),
      id: "third-scene",
      title: "第三场景",
      sceneNumber: 3,
    };
    tree.chapters[0]!.episodes[0]!.sections.push(third);
    tree.links = [
      {
        id: "left-route",
        fromSectionId: source!.id,
        toSectionId: playableStoryTreeSections(tree)[1]!.id,
        label: "打开左门",
        status: "suggested",
      },
      {
        id: "right-route",
        fromSectionId: source!.id,
        toSectionId: third.id,
        label: "打开右门",
        status: "suggested",
      },
    ];
    const first = await syncPlayableStoryTree(workspace, undefined, tree);
    const generated = playableStoryTreeSections(first.tree!);
    const codebase = await readNodeCodebase(workspace);
    const sourceNode = codebase.graph.nodes.find(
      (node) => node.id === generated[0]!.canvasNodeId,
    )!;
    sourceNode.signals.unshift({ id: "next", label: "Next" });
    await writeNodeCodebase(workspace, {
      graph: codebase.graph,
      editorLayout: codebase.editorLayout,
    });

    const preview = await syncPlayableStoryTree(workspace, first.tree, first.tree!);
    expect(preview.applied).toBe(false);
    expect(preview.confirmations).toContainEqual(expect.objectContaining({
      nodeId: sourceNode.id,
      changes: expect.arrayContaining(["An unused default Next exit will be removed."]),
    }));
    expect((await readNodeCodebase(workspace)).graph.nodes
      .find((node) => node.id === sourceNode.id)!.signals)
      .toContainEqual({ id: "next", label: "Next" });

    await syncPlayableStoryTree(workspace, first.tree, first.tree!, true);
    expect((await readNodeCodebase(workspace)).graph.nodes
      .find((node) => node.id === sourceNode.id)!.signals
      .some((signal) => signal.id === "next")).toBe(false);
  });

  it("imports renumbered scenes without rewriting existing buttons, assets, or canvas positions", async () => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const originalTree = first.tree!;
    const oldSection = playableStoryTreeSections(originalTree)[0]!;
    const before = await readNodeCodebase(workspace);
    const oldNode = before.graph.nodes.find((node) => node.id === oldSection.canvasNodeId)!;
    const withAsset = addPlayableNodeAsset(before.graph, oldNode.id, {
      name: "custom-background.png",
      type: "image",
      source: { kind: "library", assetId: "user-background" },
    });
    const originalHtml = await readFile(path.join(workspace, oldNode.source.html), "utf8");
    const customHtml = `${setPlayableBackdrop(originalHtml, withAsset.assetId, "image")!}
<button data-user-button="kept" style="left:123px;top:234px;width:87px;height:43px;transform:scale(1.25)">Custom</button>`;
    const customCss = `${await readFile(path.join(workspace, oldNode.source.css), "utf8")}
[data-user-button] { transform-origin: center; }`;
    before.editorLayout.nodes[oldNode.id] = { x: 321, y: 654 };
    await writeNodeCodebase(workspace, {
      graph: withAsset.graph,
      editorLayout: before.editorLayout,
      sources: { [oldNode.source.html]: customHtml, [oldNode.source.css]: customCss },
    });
    const oldFiles = new Map<string, string>();
    for (const node of before.graph.nodes) {
      for (const file of Object.values(node.source)) {
        oldFiles.set(file, await readFile(path.join(workspace, file), "utf8"));
      }
    }
    const imported = parseScreenplayText([
      "第1集", "1-1 序幕", "新增剧情", "1-2 开场", "固定剧情", "1-3 选择", "结束剧情",
    ], "new.txt").tree;
    const reconciled = reconcilePlayableStoryTree(originalTree, imported).tree;
    const synced = await syncPlayableStoryTree(workspace, originalTree, reconciled, true);
    const after = await readNodeCodebase(workspace);

    expect(synced.addedNodes).toBe(1);
    expect(after.graph.nodes.filter(isStoryTreeScene)).toHaveLength(3);
    expect(storyEdges(after.graph)).toHaveLength(2);
    expect(after.graph.assets).toEqual(withAsset.graph.assets);
    expect(after.graph.nodes.find((node) => node.id === oldNode.id)?.assets)
      .toEqual(withAsset.graph.nodes.find((node) => node.id === oldNode.id)!.assets);
    expect(after.editorLayout.nodes).toMatchObject(before.editorLayout.nodes);
    for (const [file, content] of oldFiles) {
      expect(await readFile(path.join(workspace, file), "utf8")).toBe(content);
    }
    const importedAgain = reconcilePlayableStoryTree(synced.tree!, imported).tree;
    const repeated = await syncPlayableStoryTree(workspace, synced.tree, importedAgain);
    expect(repeated).toMatchObject({ applied: true, addedNodes: 0, updatedNodes: 0 });
    for (const [file, content] of oldFiles) {
      expect(await readFile(path.join(workspace, file), "utf8")).toBe(content);
    }
  });

  it("creates missing scenes and only overwrites changed titles after confirmation", async () => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, simpleTree());

    expect(first.applied).toBe(true);
    expect(first.addedNodes).toBe(2);
    const generated = first.tree!;
    const sections = playableStoryTreeSections(generated);
    const codebase = await readNodeCodebase(workspace);
    const menu = codebase.graph.nodes.find(isMainMenuNode)!;
    expect(codebase.graph.entryNodeId).toBe(menu.id);
    expect(codebase.graph.edges).toContainEqual(expect.objectContaining({
      source: { nodeId: menu.id, signal: "start" },
      targetNodeId: sections[0]?.canvasNodeId,
    }));
    expect(codebase.graph.nodes.filter(isStoryTreeScene)).toHaveLength(2);
    expect(storyEdges(codebase.graph)).toHaveLength(1);

    const firstNode = codebase.graph.nodes.find((node) => node.id === sections[0]?.canvasNodeId)!;
    const originalLayout = structuredClone(codebase.editorLayout);
    const editedSource = "<main>author's existing scene source</main>";
    await writeFile(path.join(workspace, firstNode.source.html), editedSource);

    const changedTree = structuredClone(generated);
    playableStoryTreeSections(changedTree)[0]!.title = "Revised title";
    const preview = await syncPlayableStoryTree(workspace, generated, changedTree);

    expect(preview.applied).toBe(false);
    expect(preview.confirmations).toContainEqual(expect.objectContaining({
      nodeId: firstNode.id,
      changes: expect.arrayContaining(["The Scene title will be updated from the story tree."]),
    }));
    expect(await readFile(path.join(workspace, firstNode.source.html), "utf8")).toBe(editedSource);

    const applied = await syncPlayableStoryTree(workspace, generated, changedTree, true);
    const after = await readNodeCodebase(workspace);
    expect(applied.applied).toBe(true);
    expect(applied.updatedNodes).toBe(1);
    expect(after.graph.nodes.find((node) => node.id === firstNode.id)?.title).toBe("Revised title");
    expect(after.editorLayout).toEqual(originalLayout);
    expect(await readFile(path.join(workspace, firstNode.source.html), "utf8")).toBe(editedSource);
  });

  it("recreates deleted story-tree scenes without disturbing ordinary canvas nodes", async () => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const codebase = await readNodeCodebase(workspace);
    const manualNode = {
      id: "manual-scene",
      title: "手动场景",
      source: {
        html: "nodes/manual-scene/index.html",
        css: "nodes/manual-scene/style.css",
        javascript: "nodes/manual-scene/node.js",
      },
      assets: [],
      signals: [],
    };
    const manualPosition = { x: 760, y: 240 };
    await mkdir(path.join(workspace, "nodes", manualNode.id), { recursive: true });
    await writeFile(path.join(workspace, manualNode.source.html), "<main>Manual scene</main>");
    await writeFile(path.join(workspace, manualNode.source.css), "");
    await writeFile(path.join(workspace, manualNode.source.javascript), "export function mount() {}");
    await writeNodeCodebase(workspace, {
      graph: {
        ...codebase.graph,
        entryNodeId: manualNode.id,
        nodes: [manualNode],
        edges: [],
      },
      editorLayout: {
        ...codebase.editorLayout,
        nodes: { [manualNode.id]: manualPosition },
      },
    });

    const result = await syncPlayableStoryTree(
      workspace,
      first.tree,
      first.tree!,
      false,
      "generate",
    );
    const after = await readNodeCodebase(workspace);

    expect(result.applied).toBe(true);
    expect(result.addedNodes).toBe(2);
    expect(after.graph.nodes).toHaveLength(5);
    const menu = after.graph.nodes.find(isMainMenuNode)!;
    expect(after.graph.entryNodeId).toBe(menu.id);
    expect(after.graph.nodes.find((node) => node.id === manualNode.id)).toEqual(manualNode);
    expect(after.editorLayout.nodes[manualNode.id]).toEqual(manualPosition);
    expect(storyEdges(after.graph)).toHaveLength(1);
    expect(playableStoryTreeSections(result.tree!).every((section) =>
      after.graph.nodes.some((node) => node.id === section.canvasNodeId),
    )).toBe(true);
  });

  it("does not recreate a screenplay-removed scene after its canvas node was deleted", async () => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const tree = structuredClone(first.tree!);
    const sections = playableStoryTreeSections(tree);
    sections[1]!.sourceRemoved = true;

    const codebase = await readNodeCodebase(workspace);
    const removedNodeId = sections[1]!.canvasNodeId!;
    const graph = {
      ...codebase.graph,
      nodes: codebase.graph.nodes.filter((node) => node.id !== removedNodeId),
      edges: codebase.graph.edges.filter((edge) =>
        edge.source.nodeId !== removedNodeId &&
        edge.targetNodeId !== removedNodeId,
      ),
    };
    const editorLayout = structuredClone(codebase.editorLayout);
    delete editorLayout.nodes[removedNodeId];
    await writeNodeCodebase(workspace, { graph, editorLayout });

    const result = await syncPlayableStoryTree(workspace, first.tree, tree);
    const after = await readNodeCodebase(workspace);

    expect(result.applied).toBe(true);
    expect(result.addedNodes).toBe(0);
    expect(after.graph.nodes.map((node) => node.id)).not.toContain(removedNodeId);
  });

  it("detaches a removed chapter but keeps its canvas nodes, edges, and positions", async () => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const tree = removePlayableStoryTreeChapter(first.tree!, first.tree!.chapters[0]!.id);
    const before = await readNodeCodebase(workspace);
    const detachedSections = playableStoryTreeSections(tree);
    const detachedNodeIds = detachedSections.map((section) => section.canvasNodeId!);
    const detachedPositions = Object.fromEntries(
      detachedNodeIds.map((nodeId) => [nodeId, before.editorLayout.nodes[nodeId]]),
    );
    const detachedNode = before.graph.nodes.find((node) => node.id === detachedNodeIds[0])!;
    const retainedSource = "<main>kept as an ordinary canvas scene</main>";
    await writeFile(path.join(workspace, detachedNode.source.html), retainedSource);
    const result = await syncPlayableStoryTree(workspace, first.tree, tree, true);
    const after = await readNodeCodebase(workspace);

    expect(result.applied).toBe(true);
    expect(result.tree).toBeDefined();
    expect(playableStoryTreeSections(result.tree!)).toHaveLength(0);
    expect(after.graph.nodes.filter(isStoryTreeScene)).toHaveLength(2);
    expect(after.graph.nodes.filter(isStoryTreeScene)
      .every((node) => node.storyTreeDetached)).toBe(true);
    expect(storyEdges(after.graph)).toHaveLength(1);
    expect(after.editorLayout.nodes).toMatchObject(detachedPositions);
    expect(await readFile(path.join(workspace, detachedNode.source.html), "utf8"))
      .toBe(retainedSource);
  });

  it("creates newly synced scenes and connects confirmed routes without moving existing scenes", async () => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const nextTree = parseScreenplayText([
      "第1集",
      "1-1 开场",
      "固定剧情",
      "1-2 选择",
      "结束剧情",
      "1-3 新增场景",
      "新增内容",
    ], "screenplay.txt").tree;
    const newSection = playableStoryTreeSections(nextTree)[2]!;
    const reconciled = structuredClone(first.tree!);
    reconciled.chapters[0]!.episodes[0]!.sections.push(newSection);
    reconciled.links.push({
      id: "link-confirmed-new-scene",
      fromSectionId: playableStoryTreeSections(reconciled)[1]!.id,
      toSectionId: newSection.id,
      label: "继续",
      status: "confirmed",
    });
    const existingPositions = structuredClone((await readNodeCodebase(workspace)).editorLayout.nodes);

    const preview = await syncPlayableStoryTree(workspace, first.tree, reconciled);
    const result = await syncPlayableStoryTree(workspace, first.tree, reconciled, true);
    const after = await readNodeCodebase(workspace);
    const generatedSection = playableStoryTreeSections(result.tree!)[2]!;
    const generatedNode = after.graph.nodes.find(
      (node) => node.id === generatedSection.canvasNodeId,
    )!;

    expect(preview.applied).toBe(false);
    expect(preview.confirmations.some((item) =>
      item.changes.includes("The Scene's tree connections will be updated."),
    )).toBe(true);
    expect(result.applied).toBe(true);
    expect(result.addedNodes).toBe(1);
    expect(after.graph.nodes.filter(isStoryTreeScene)).toHaveLength(3);
    expect(storyEdges(after.graph)).toHaveLength(2);
    expect(after.graph.edges.some((edge) =>
      edge.source.nodeId === playableStoryTreeSections(result.tree!)[1]!.canvasNodeId &&
      edge.targetNodeId === generatedNode.id,
    )).toBe(true);
    for (const [nodeId, position] of Object.entries(existingPositions)) {
      expect(after.editorLayout.nodes[nodeId]).toEqual(position);
    }
    expect(after.editorLayout.nodes[generatedNode.id]).toBeDefined();
  });

  it("moves the managed game entry only when the story tree adds an earlier scene", async () => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const original = first.tree!;
    const originalSections = playableStoryTreeSections(original);
    const before = await readNodeCodebase(workspace);
    const originalEntryId = before.graph.entryNodeId;
    const originalPositions = structuredClone(before.editorLayout.nodes);
    const updatedTree = structuredClone(original);
    const earlierScene = structuredClone(originalSections[0]!);
    earlierScene.id = "ep-01-scene-00-prologue";
    earlierScene.sceneNumber = 0;
    earlierScene.title = "新增序幕";
    earlierScene.scriptText = "新增开场内容";
    earlierScene.beats = [{
      id: `${earlierScene.id}-beat-1`,
      kind: "plot",
      text: "新增开场内容",
    }];
    earlierScene.sourceSnapshot = {
      heading: "1-0 新增序幕",
      body: "新增开场内容",
      title: "新增序幕",
      beats: structuredClone(earlierScene.beats),
    };
    delete earlierScene.canvasNodeId;
    delete earlierScene.canvasSnapshot;
    updatedTree.chapters[0]!.episodes[0]!.sections.unshift(earlierScene);
    updatedTree.links.push({
      id: "prologue-to-opening",
      fromSectionId: earlierScene.id,
      toSectionId: originalSections[0]!.id,
      label: "进入故事",
      status: "confirmed",
    });

    const preview = await syncPlayableStoryTree(workspace, original, updatedTree);
    expect(preview.applied).toBe(false);
    expect(preview.confirmations).toContainEqual(expect.objectContaining({
      changes: expect.arrayContaining(["The story entry Scene will be updated."]),
    }));

    const applied = await syncPlayableStoryTree(
      workspace,
      original,
      updatedTree,
      true,
    );
    const after = await readNodeCodebase(workspace);
    const generatedEntry = playableStoryTreeSections(applied.tree!)
      .find((section) => section.id === earlierScene.id)!;
    expect(after.graph.entryNodeId).toBe(originalEntryId);
    expect(after.graph.edges).toContainEqual(expect.objectContaining({
      source: { nodeId: originalEntryId, signal: "start" },
      targetNodeId: generatedEntry.canvasNodeId,
    }));
    for (const [nodeId, position] of Object.entries(originalPositions)) {
      expect(after.editorLayout.nodes[nodeId]).toEqual(position);
    }
    expect(after.graph.nodes.find((node) => node.id === originalEntryId)?.title)
      .toBe("主菜单");
    expect(after.graph.nodes.find((node) => node.id === originalSections[0]!.canvasNodeId)?.title)
      .toBe(originalSections[0]!.title);
  });

  it("keeps screenplay prose in the story tree instead of generated nodes", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 门外",
      "雨夜，主角来到门前。",
      "【长按门把手进入】",
      "1-2 门内",
      "屋内空无一人。",
      "1-3 走廊",
      "脚步声从走廊深处传来。",
    ], "screenplay.txt").tree;
    const first = await syncPlayableStoryTree(workspace, undefined, tree);
    const initialTree = first.tree!;
    const initialSections = playableStoryTreeSections(initialTree);
    const codebase = await readNodeCodebase(workspace);
    const firstNode = codebase.graph.nodes.find(
      (node) => node.id === initialSections[0]!.canvasNodeId,
    )!;
    const untouchedNode = codebase.graph.nodes.find(
      (node) => node.id === initialSections[1]!.canvasNodeId,
    )!;
    const firstPath = path.join(workspace, firstNode.source.html);
    const untouchedPath = path.join(workspace, untouchedNode.source.html);
    const firstHtml = await readFile(firstPath, "utf8");
    const untouchedHtml = await readFile(untouchedPath, "utf8");
    expect(firstHtml).not.toContain("雨夜，主角来到门前。");
    expect(firstHtml).not.toContain("data-putenggame-story-tree-content=");
    expect(firstHtml).toContain("长按门把手进入");
    const authorMarkup = '<aside data-author-content>作者手动添加，必须保留</aside>';
    await writeFile(
      firstPath,
      firstHtml.replace("</main>", `${authorMarkup}</main>`),
    );

    const updatedTree = structuredClone(initialTree);
    const updatedBeats = playableStoryTreeSections(updatedTree)[0]!.beats;
    updatedBeats[0]!.text = "雨夜，主角带着钥匙来到门前。";
    const updated = await syncPlayableStoryTree(
      workspace,
      initialTree,
      updatedTree,
    );
    const after = await readNodeCodebase(workspace);
    const updatedHtml = await readFile(firstPath, "utf8");

    expect(updated.applied).toBe(true);
    expect(updated.updatedNodes).toBe(0);
    expect(updatedHtml).not.toContain("雨夜，主角来到门前。");
    expect(updatedHtml).not.toContain("雨夜，主角带着钥匙来到门前。");
    expect(updatedHtml).toContain("长按门把手进入");
    expect(updatedHtml).toContain(authorMarkup);
    expect(await readFile(untouchedPath, "utf8")).toBe(untouchedHtml);
    expect(after.editorLayout).toEqual(codebase.editorLayout);
    expect(after.graph.nodes.find((node) => node.id === untouchedNode.id))
      .toEqual(untouchedNode);
  });

  it("preserves manually authored canvas text when screenplay prose changes", async () => {
    const workspace = await createWorkspace();
    const sourceTree = parseScreenplayText([
      "第1集",
      "1-1 线索",
      "找到一封信。",
      "主角决定继续调查。",
      "1-2 调查",
      "前往档案室。",
    ], "screenplay.txt").tree;
    const first = await syncPlayableStoryTree(workspace, undefined, sourceTree);
    const initialTree = first.tree!;
    const firstSection = playableStoryTreeSections(initialTree)[0]!;
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find(
      (candidate) => candidate.id === firstSection.canvasNodeId,
    )!;
    const htmlPath = path.join(workspace, node.source.html);
    const originalHtml = await readFile(htmlPath, "utf8");
    const editedHtml = originalHtml.replace(
      "</main>",
      '<p data-author-content>我手动重写了这段。</p></main>',
    );
    await writeFile(htmlPath, editedHtml);

    const updatedTree = structuredClone(initialTree);
    playableStoryTreeSections(updatedTree)[0]!.beats[0]!.text =
      "发现一封写着日期的信。";
    const updated = await syncPlayableStoryTree(
      workspace,
      initialTree,
      updatedTree,
    );

    const finalHtml = await readFile(htmlPath, "utf8");
    expect(updated.applied).toBe(true);
    expect(finalHtml).toContain("我手动重写了这段。");
    expect(finalHtml).not.toContain("发现一封写着日期的信。");
  });

  it("removes legacy generated screenplay text only after confirmation", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 门外",
      "雨夜，主角来到门前。",
      "1-2 门内",
      "屋内空无一人。",
    ], "screenplay.txt").tree;
    const first = await syncPlayableStoryTree(workspace, undefined, tree);
    const previousTree = structuredClone(first.tree!);
    const section = playableStoryTreeSections(previousTree)[0]!;
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find(
      (candidate) => candidate.id === section.canvasNodeId,
    )!;
    const htmlPath = path.join(workspace, node.source.html);
    const originalHtml = await readFile(htmlPath, "utf8");
    const beat = section.beats[0]!;
    const beatMarkup =
      `<p data-putenggame-story-tree-beat-id="${beat.id}" data-kind="${beat.kind}">雨夜，主角来到门前。</p>`;
    const legacyPanel =
      `<section data-putenggame-story-tree-content="${section.id}">${beatMarkup}</section>`;
    await writeFile(
      htmlPath,
      originalHtml.replace("</main>", `${legacyPanel}</main>`),
    );
    section.canvasSnapshot!.beats = [
      { id: beat.id, signature: fingerprint(beatMarkup) },
    ];

    const preview = await syncPlayableStoryTree(
      workspace,
      previousTree,
      structuredClone(previousTree),
    );
    expect(preview.applied).toBe(false);
    expect(preview.confirmations).toContainEqual(expect.objectContaining({
      nodeId: node.id,
      changes: expect.arrayContaining([
        "Story-tree scene content will be removed.",
      ]),
    }));
    expect(await readFile(htmlPath, "utf8")).toContain(legacyPanel);

    const applied = await syncPlayableStoryTree(
      workspace,
      previousTree,
      structuredClone(previousTree),
      true,
    );
    const cleanedHtml = await readFile(htmlPath, "utf8");
    expect(applied.applied).toBe(true);
    expect(cleanedHtml).not.toContain("雨夜，主角来到门前。");
    expect(cleanedHtml).not.toContain("data-putenggame-story-tree-content=");
  });

  it("preserves hand-authored panel content while removing legacy generated screenplay text", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 门外",
      "雨夜，主角来到门前。",
      "1-2 门内",
      "屋内空无一人。",
    ], "screenplay.txt").tree;
    const first = await syncPlayableStoryTree(workspace, undefined, tree);
    const previousTree = structuredClone(first.tree!);
    const section = playableStoryTreeSections(previousTree)[0]!;
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find(
      (candidate) => candidate.id === section.canvasNodeId,
    )!;
    const htmlPath = path.join(workspace, node.source.html);
    const originalHtml = await readFile(htmlPath, "utf8");
    const beat = section.beats[0]!;
    const beatMarkup =
      `<p data-putenggame-story-tree-beat-id="${beat.id}" data-kind="${beat.kind}">雨夜，主角来到门前。</p>`;
    const authorMarkup = "<aside>人工补充内容</aside>";
    const legacyPanel =
      `<section data-putenggame-story-tree-content="${section.id}">${beatMarkup}${authorMarkup}</section>`;
    await writeFile(
      htmlPath,
      originalHtml.replace("</main>", `${legacyPanel}</main>`),
    );
    section.canvasSnapshot!.beats = [
      { id: beat.id, signature: fingerprint(beatMarkup) },
    ];

    const preview = await syncPlayableStoryTree(
      workspace,
      previousTree,
      structuredClone(previousTree),
    );
    expect(preview.applied).toBe(false);
    expect(await readFile(htmlPath, "utf8")).toContain(legacyPanel);

    await syncPlayableStoryTree(
      workspace,
      previousTree,
      structuredClone(previousTree),
      true,
    );
    const cleanedHtml = await readFile(htmlPath, "utf8");
    expect(cleanedHtml).not.toContain("雨夜，主角来到门前。");
    expect(cleanedHtml).toContain(authorMarkup);
    expect(cleanedHtml).toContain(`data-putenggame-story-tree-content="${section.id}"`);
  });

  it("lays generated branches left to right on separate rows with fixed clearance", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 开始",
      "开始剧情",
      "1-2 分支A",
      "A路线",
      "1-3 分支B",
      "B路线",
      "1-4 A后续",
      "A后续",
      "1-5 B后续",
      "B后续",
      "1-6 汇合",
      "汇合剧情",
    ], "screenplay.txt").tree;
    const sections = playableStoryTreeSections(tree);
    const [start, branchA, branchB, afterA, afterB, merge] = sections;
    tree.links = [
      [start!, branchA!],
      [start!, branchB!],
      [branchA!, afterA!],
      [branchB!, afterB!],
      [afterA!, merge!],
      [afterB!, merge!],
    ].map(([from, to], index) => ({
      id: `route-${index}`,
      fromSectionId: from.id,
      toSectionId: to.id,
      label: "继续",
      status: "confirmed" as const,
    }));

    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const codebase = await readNodeCodebase(workspace);
    const positions = new Map(
      playableStoryTreeSections(result.tree!).map((section) => [
        section.id,
        codebase.editorLayout.nodes[section.canvasNodeId!]!,
      ]),
    );
    const gap = 140;
    const aspect = codebase.graph.viewport.width / codebase.graph.viewport.height;
    const stageWidth = 440 * Math.min(1, aspect);
    const stageHeight = 440 / Math.max(1, aspect);
    const columnStep = stageWidth + gap;
    const rowStep = stageHeight + 28 + gap;

    expect(positions.get(branchA!.id)!.x - positions.get(start!.id)!.x)
      .toBeGreaterThanOrEqual(columnStep);
    expect(positions.get(branchA!.id)!.x).toBe(positions.get(branchB!.id)!.x);
    expect(Math.abs(positions.get(branchA!.id)!.y - positions.get(branchB!.id)!.y))
      .toBeGreaterThanOrEqual(rowStep);
    expect(positions.get(branchA!.id)!.y).toBe(positions.get(start!.id)!.y);
    expect(positions.get(branchA!.id)!.y).toBe(positions.get(afterA!.id)!.y);
    expect(positions.get(branchB!.id)!.y).toBe(positions.get(afterB!.id)!.y);
    expect(positions.get(afterA!.id)!.x - positions.get(branchA!.id)!.x)
      .toBeGreaterThanOrEqual(columnStep);
    expect(positions.get(merge!.id)!.x - positions.get(afterA!.id)!.x)
      .toBeGreaterThanOrEqual(columnStep);
    expect(positions.get(merge!.id)!.y).toBe(positions.get(start!.id)!.y);
    expect(storyEdges(codebase.graph)).toHaveLength(6);
  });

  it("generates missing nodes without overwriting existing canvas scenes", async () => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const existingTree = first.tree!;
    const existingSections = playableStoryTreeSections(existingTree);
    const before = await readNodeCodebase(workspace);
    const existingNode = before.graph.nodes.find(
      (node) => node.id === existingSections[0]!.canvasNodeId,
    )!;
    const graph = structuredClone(before.graph);
    graph.nodes.find((node) => node.id === existingNode.id)!.title = "画布手动修改";
    await writeNodeCodebase(workspace, {
      graph,
      editorLayout: before.editorLayout,
    });

    const nextTree = structuredClone(existingTree);
    const newSection = parseScreenplayText([
      "第1集",
      "1-3 新场景",
      "新内容",
    ], "screenplay.txt").tree.chapters[0]!.episodes[0]!.sections[0]!;
    nextTree.chapters[0]!.episodes[0]!.sections.push(newSection);
    nextTree.links.push({
      id: "new-scene-route",
      fromSectionId: newSection.id,
      toSectionId: existingSections[0]!.id,
      label: "回到开场",
      status: "confirmed",
    });

    const result = await syncPlayableStoryTree(
      workspace,
      existingTree,
      nextTree,
      false,
      "generate",
    );
    const after = await readNodeCodebase(workspace);
    const generated = playableStoryTreeSections(result.tree!).find(
      (section) => section.id === newSection.id,
    )!;

    expect(result.applied).toBe(true);
    expect(result.confirmations).toHaveLength(0);
    expect(result.addedNodes).toBe(1);
    expect(result.updatedNodes).toBe(0);
    expect(after.graph.nodes.find((node) => node.id === existingNode.id)?.title)
      .toBe("画布手动修改");
    expect(after.graph.edges.some((edge) =>
      edge.source.nodeId === generated.canvasNodeId &&
      edge.targetNodeId === existingNode.id,
    )).toBe(true);
  });

  it("does not add videos while generating story nodes", async () => {
    const workspace = await createWorkspace();
    const tree = simpleTree();
    const scene = playableStoryTreeSections(tree)[0]!;
    const result = await syncPlayableStoryTree(
      workspace,
      undefined,
      tree,
      false,
      "generate",
    );
    const codebase = await readNodeCodebase(workspace);
    const linkedScene = playableStoryTreeSections(result.tree!).find(
      (candidate) => candidate.id === scene.id,
    )!;
    const node = codebase.graph.nodes.find(
      (candidate) => candidate.id === linkedScene.canvasNodeId,
    )!;
    const assetId = Object.entries(codebase.graph.assets).find(
      ([, asset]) =>
        asset.source.kind === "library" &&
        asset.source.assetId === "library-opening-video",
    )?.[0];
    const html = await readFile(path.join(workspace, node.source.html), "utf8");

    expect(result.addedNodes).toBe(2);
    expect(assetId).toBeUndefined();
    expect(node.assets).toEqual([]);
    expect(html).not.toContain('data-type="video"');
  });

  it("uses the ending preset for the final scene by default", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 开场",
      "开场剧情",
      "第2集",
      "2-1 尾声",
      "收尾剧情",
    ], "screenplay.txt").tree;
    const result = await syncPlayableStoryTree(
      workspace,
      undefined,
      tree,
      false,
      "generate",
    );
    const generatedSections = playableStoryTreeSections(result.tree!);
    const previousEpisodeLast = generatedSections.at(-2)!;
    const finalSection = generatedSections.at(-1)!;
    const codebase = await readNodeCodebase(workspace);
    const previousEpisodeLastNode = codebase.graph.nodes.find(
      (candidate) => candidate.id === previousEpisodeLast.canvasNodeId,
    )!;
    const node = codebase.graph.nodes.find(
      (candidate) => candidate.id === finalSection.canvasNodeId,
    )!;
    const html = await readFile(path.join(workspace, node.source.html), "utf8");

    expect(previousEpisodeLastNode.signals.map((signal) => signal.id)).toEqual(["next"]);
    expect(node.signals).toEqual([]);
    expect(html).toContain("data-restart");
  });

  it("respects a manually selected preset for the final scene", async () => {
    const workspace = await createWorkspace();
    const tree = simpleTree();
    const finalSection = playableStoryTreeSections(tree).at(-1)!;

    await syncPlayableStoryTree(
      workspace,
      undefined,
      tree,
      false,
      "generate",
      { [finalSection.id]: "blank" },
    );
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find(
      (candidate) => candidate.title === finalSection.title,
    )!;

    expect(node.signals.map((signal) => signal.id)).toEqual(["next"]);
  });

  it("adds a matched Library video after node and route confirmation", async () => {
    const workspace = await createWorkspace();
    const generated = await syncPlayableStoryTree(
      workspace,
      undefined,
      simpleTree(),
      false,
      "generate",
    );
    const tree = structuredClone(generated.tree!);
    tree.links.forEach((link) => {
      link.status = "confirmed";
    });
    const section = playableStoryTreeSections(tree)[0]!;
    const result = await assignPlayableStoryTreeVideos(workspace, tree, {
      [section.id]: {
        assetId: "library-opening-video",
        name: "第1集_开场.mp4",
      },
    });
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find(
      (candidate) => candidate.id === section.canvasNodeId,
    )!;
    const assetId = Object.entries(codebase.graph.assets).find(
      ([, asset]) =>
        asset.source.kind === "library" &&
        asset.source.assetId === "library-opening-video",
    )?.[0];
    const html = await readFile(path.join(workspace, node.source.html), "utf8");

    expect(result).toEqual({ addedVideos: 1, alreadyMatchedVideos: 0, skippedVideoAssignments: 0 });
    expect(await assignPlayableStoryTreeVideos(workspace, tree, {
      [section.id]: { assetId: "library-opening-video", name: "第1集_开场.mp4" },
    })).toEqual({ addedVideos: 0, alreadyMatchedVideos: 1, skippedVideoAssignments: 1 });
    expect(node.assets).toContain(assetId);
    expect(html).toContain(`data-asset="${assetId}" data-type="video"`);
    // Older projects can retain the background in HTML and the global table
    // while the individual Scene has lost its declaration.
    node.assets = [];
    await writeNodeCodebase(workspace, codebase);
    await assignPlayableStoryTreeVideos(workspace, tree, {
      [section.id]: { assetId: "library-opening-video", name: "第1集_开场.mp4" },
    });
    expect((await readNodeCodebase(workspace)).graph.nodes.find(n => n.id === node.id)?.assets).toEqual([assetId]);
    expect(await readFile(path.join(workspace, node.source.html), "utf8")).toBe(html);
  });

  it("allows video matching when a linked canvas node is marked as an ending", async () => {
    const workspace = await createWorkspace();
    const generated = await syncPlayableStoryTree(
      workspace,
      undefined,
      simpleTree(),
    );
    const tree = structuredClone(generated.tree!);
    const sections = playableStoryTreeSections(tree);
    const endingSection = sections.at(-1)!;
    endingSection.kind = "scene";
    tree.links.forEach((link) => {
      link.status = "confirmed";
    });
    const codebase = await readNodeCodebase(workspace);
    const endingNode = codebase.graph.nodes.find(
      (node) => node.id === endingSection.canvasNodeId,
    )!;
    endingNode.story = { ...endingNode.story, ending: true };
    await writeNodeCodebase(workspace, {
      graph: codebase.graph,
      editorLayout: codebase.editorLayout,
    });

    await expect(
      assignPlayableStoryTreeVideos(workspace, tree, {
        [sections[0]!.id]: {
          assetId: "library-opening-video",
          name: "第1集_开场.mp4",
        },
      }),
    ).resolves.toEqual({ addedVideos: 1, alreadyMatchedVideos: 0, skippedVideoAssignments: 0 });
  });

  it("allows video matching while generated routes remain suggested for proofreading", async () => {
    const workspace = await createWorkspace();
    const generated = await syncPlayableStoryTree(
      workspace,
      undefined,
      simpleTree(),
      false,
      "generate",
    );
    const tree = structuredClone(generated.tree!);
    playableStoryTreeSections(tree).at(-1)!.kind = "ending";
    tree.links[0]!.status = "suggested";
    const section = playableStoryTreeSections(tree)[0]!;

    await expect(
      assignPlayableStoryTreeVideos(workspace, tree, {
        [section.id]: {
          assetId: "library-opening-video",
          name: "第1集_开场.mp4",
        },
      }),
    ).resolves.toEqual({ addedVideos: 1, alreadyMatchedVideos: 0, skippedVideoAssignments: 0 });
  });

  it("preserves an existing scene background instead of replacing it with a matched video", async () => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const tree = structuredClone(first.tree!);
    playableStoryTreeSections(tree).at(-1)!.kind = "ending";
    tree.links.forEach((link) => {
      link.status = "confirmed";
    });
    const section = playableStoryTreeSections(first.tree!)[0]!;
    const before = await readNodeCodebase(workspace);
    const node = before.graph.nodes.find(
      (candidate) => candidate.id === section.canvasNodeId,
    )!;
    const existing = addPlayableNodeAsset(before.graph, node.id, {
      name: "manual-background.mp4",
      type: "video",
      source: {
        kind: "library",
        assetId: "library-manual-background",
      },
    });
    const originalHtml = await readFile(path.join(workspace, node.source.html), "utf8");
    const htmlWithBackground = setPlayableBackdrop(
      originalHtml,
      existing.assetId,
      "video",
    )!;
    await writeNodeCodebase(workspace, {
      graph: existing.graph,
      editorLayout: before.editorLayout,
      sources: { [node.source.html]: htmlWithBackground },
    });

    const result = await assignPlayableStoryTreeVideos(workspace, tree, {
      [section.id]: {
        assetId: "library-matched-background",
        name: "第1集_开场.mp4",
      },
    });
    const after = await readNodeCodebase(workspace);
    const updatedNode = after.graph.nodes.find(
      (candidate) => candidate.id === node.id,
    )!;
    const updatedHtml = await readFile(
      path.join(workspace, updatedNode.source.html),
      "utf8",
    );

    expect(result.addedVideos).toBe(0);
    expect(result.skippedVideoAssignments).toBe(1);
    expect(updatedNode.assets).toContain(existing.assetId);
    expect(updatedHtml).toContain(`data-asset="${existing.assetId}"`);
    expect(updatedHtml).not.toContain("library-matched-background");
    expect(
      Object.values(after.graph.assets).some(
        (asset) =>
          asset.source.kind === "library" &&
          asset.source.assetId === "library-matched-background",
      ),
    ).toBe(false);
  });

  it.each(["confirmed", "suggested"] as const)("adds %s routes from existing scenes to newly generated scenes", async (status) => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const existingTree = first.tree!;
    const existingSections = playableStoryTreeSections(existingTree);
    const before = await readNodeCodebase(workspace);
    const graphWithManualExit = structuredClone(before.graph);
    const existingSource = graphWithManualExit.nodes.find(
      (node) => node.id === existingSections[1]!.canvasNodeId,
    )!;
    graphWithManualExit.nodes
      .find((node) => node.id === existingSource.id)!
      .signals.push({ id: "manual-return", label: "手动返回" });
    graphWithManualExit.edges.push({
      id: "manual-return-edge",
      source: { nodeId: existingSource.id, signal: "manual-return" },
      targetNodeId: existingSections[0]!.canvasNodeId!,
      mode: "replace",
    });
    await writeNodeCodebase(workspace, {
      graph: graphWithManualExit,
      editorLayout: before.editorLayout,
    });
    const existingCodebase = await readNodeCodebase(workspace);
    const existingEdges = structuredClone(existingCodebase.graph.edges);
    const existingPositions = structuredClone(existingCodebase.editorLayout.nodes);
    const nextTree = structuredClone(existingTree);
    const newSection = parseScreenplayText([
      "第1集",
      "1-3 新场景",
      "新内容",
    ], "screenplay.txt").tree.chapters[0]!.episodes[0]!.sections[0]!;
    nextTree.chapters[0]!.episodes[0]!.sections.push(newSection);
    nextTree.links.push({
      id: "existing-to-new-scene",
      fromSectionId: existingSections[1]!.id,
      toSectionId: newSection.id,
      label: "继续",
      status,
    });

    const result = await syncPlayableStoryTree(
      workspace,
      existingTree,
      nextTree,
      false,
      "generate",
    );
    const after = await readNodeCodebase(workspace);
    const generated = playableStoryTreeSections(result.tree!).find(
      (section) => section.id === newSection.id,
    )!;

    expect(result.applied).toBe(true);
    expect(result.addedNodes).toBe(1);
    expect(after.graph.edges).toEqual(expect.arrayContaining(existingEdges));
    expect(after.graph.edges).toContainEqual(
      expect.objectContaining({ id: "manual-return-edge" }),
    );
    expect(after.graph.edges.some((edge) =>
      edge.source.nodeId === existingSource.id &&
      edge.targetNodeId === generated.canvasNodeId,
    )).toBe(true);
    expect(after.editorLayout.nodes).toMatchObject(existingPositions);
  });

  it("adds positioned button presets for confirmed routes from an existing scene", async () => {
    const workspace = await createWorkspace();
    const first = await syncPlayableStoryTree(workspace, undefined, simpleTree());
    const tree = structuredClone(first.tree!);
    const sections = playableStoryTreeSections(tree);
    const addedScenes = parseScreenplayText([
      "第1集",
      "1-3 左侧出口",
      "左侧剧情",
      "1-4 右侧出口",
      "右侧剧情",
    ], "screenplay.txt").tree.chapters[0]!.episodes[0]!.sections;
    sections[1]!.kind = "scene";
    tree.chapters[0]!.episodes[0]!.sections.push(...addedScenes);
    tree.links.push(
      {
        id: "confirmed-left-exit",
        fromSectionId: sections[1]!.id,
        toSectionId: addedScenes[0]!.id,
        label: "前往左侧",
        status: "confirmed",
      },
      {
        id: "confirmed-right-exit",
        fromSectionId: sections[1]!.id,
        toSectionId: addedScenes[1]!.id,
        label: "前往右侧",
        status: "confirmed",
      },
    );

    const result = await syncPlayableStoryTree(
      workspace,
      first.tree,
      tree,
      false,
      "generate",
    );
    const after = await readNodeCodebase(workspace);
    const sourceNode = after.graph.nodes.find(
      (node) => node.id === sections[1]!.canvasNodeId,
    )!;
    const sourceHtml = await readFile(
      path.join(workspace, sourceNode.source.html),
      "utf8",
    );
    const addedButtons = [...sourceHtml.matchAll(
      /<button\b(?=[^>]*data-putenggame-button-preset)(?=[^>]*data-signal="([^"]+)")[^>]*style="([^"]+)"/g,
    )];
    const addedNodeIds = new Set(
      playableStoryTreeSections(result.tree!)
        .filter((section) => addedScenes.some((added) => added.id === section.id))
        .map((section) => section.canvasNodeId),
    );
    const targetNodes = after.graph.nodes.filter((node) => addedNodeIds.has(node.id));
    const targetHtml = await Promise.all(targetNodes.map((node) =>
      readFile(path.join(workspace, node.source.html), "utf8"),
    ));

    expect(result.applied).toBe(true);
    expect(addedButtons).toHaveLength(2);
    expect(sourceHtml).toContain(">前往左侧</button>");
    expect(sourceHtml).toContain(">前往右侧</button>");
    expect(addedButtons[0]![2]).not.toBe(addedButtons[1]![2]);
    expect(after.graph.edges.filter((edge) =>
      edge.source.nodeId === sourceNode.id,
    )).toHaveLength(2);
    // Ending templates have their own restart button, but no generated route.
    for (const content of targetHtml) {
      expect(content).not.toContain("data-putenggame-story-tree-generated");
      expect(content).not.toMatch(/<button\b[^>]*data-signal=/);
    }
  });

  it("composes a Choice scene from the actual action instead of retaining demo buttons", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 选择",
      "选择1：前往左侧",
      "1-2 左侧",
      "到达左侧",
    ], "screenplay.txt").tree;

    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const after = await readNodeCodebase(workspace);
    const sourceSection = playableStoryTreeSections(result.tree!)[0]!;
    const sourceNode = after.graph.nodes.find(
      (node) => node.id === sourceSection.canvasNodeId,
    )!;
    const html = await readFile(path.join(workspace, sourceNode.source.html), "utf8");

    expect(sourceNode.signals).toHaveLength(1);
    expect(after.graph.edges).toContainEqual(
      expect.objectContaining({
        source: { nodeId: sourceNode.id, signal: sourceNode.signals[0]!.id },
      }),
    );
    expect(html).toContain(`data-signal="${sourceNode.signals[0]!.id}"`);
    expect(html).toContain(">前往左侧</button>");
    expect(html).not.toContain("I had no choice.");
    expect(html).toContain("data-putenggame-button-preset");
  });

  it("updates only a changed generated operation button and preserves its custom attributes", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 门外",
      "雨夜，主角来到门前。",
      "【长按门把手2秒打开门】",
      "1-2 门内",
      "屋内空无一人。",
    ], "screenplay.txt").tree;
    const first = await syncPlayableStoryTree(workspace, undefined, tree);
    const generatedTree = first.tree!;
    const firstSection = playableStoryTreeSections(generatedTree)[0]!;
    const node = (await readNodeCodebase(workspace)).graph.nodes.find(
      (candidate) => candidate.id === firstSection.canvasNodeId,
    )!;
    const nextSection = playableStoryTreeSections(generatedTree)[1]!;
    const nextNode = (await readNodeCodebase(workspace)).graph.nodes.find(
      (candidate) => candidate.id === nextSection.canvasNodeId,
    )!;
    const htmlPath = path.join(workspace, node.source.html);
    const untouchedHtmlPath = path.join(workspace, nextNode.source.html);
    const initialHtml = await readFile(htmlPath, "utf8");
    const untouchedHtml = await readFile(untouchedHtmlPath, "utf8");
    expect(initialHtml).toContain('data-putenggame-motion="hold-charge"');
    expect(initialHtml).toContain('data-putenggame-motion-interaction="hold"');
    const customizedHtml = initialHtml.replace(
      'data-putenggame-story-tree-generated="true"',
      'data-putenggame-story-tree-generated="true" data-author-note="keep-this" data-putenggame-motion-press-effect="green-particle-burst" data-putenggame-motion-effect-color="#3478f6"',
    );
    await writeFile(htmlPath, customizedHtml);

    const updatedTree = structuredClone(generatedTree);
    playableStoryTreeSections(updatedTree)[0]!.beats[1]!.text =
      "向左滑动门把手后进入";
    const preview = await syncPlayableStoryTree(
      workspace,
      generatedTree,
      updatedTree,
    );
    expect(preview.applied).toBe(false);
    expect(preview.confirmations).toContainEqual(expect.objectContaining({
      nodeId: node.id,
      changes: expect.arrayContaining([
        "A generated story button will be updated.",
        "A generated story button was edited on the canvas.",
      ]),
    }));
    expect(await readFile(htmlPath, "utf8")).toBe(customizedHtml);

    const applied = await syncPlayableStoryTree(
      workspace,
      generatedTree,
      updatedTree,
      true,
    );
    const updatedHtml = await readFile(htmlPath, "utf8");
    expect(applied.applied).toBe(true);
    expect(applied.updatedNodes).toBe(1);
    expect(updatedHtml).toContain('data-putenggame-motion="swipe-button"');
    expect(updatedHtml).toContain('data-putenggame-motion-interaction="swipe-left"');
    expect(updatedHtml).not.toContain('data-putenggame-motion="hold-charge"');
    expect(updatedHtml).toContain('data-author-note="keep-this"');
    expect(updatedHtml).not.toMatch(/data-putenggame-motion-(?:press-effect|effect-)/);
    expect(updatedHtml).not.toContain("雨夜，主角来到门前。");
    expect(updatedHtml).toContain("向左滑动门把手后进入");
    expect(await readFile(untouchedHtmlPath, "utf8")).toBe(untouchedHtml);
  });

  it("recommends presets for explicit choices and endings and applies overrides only to new nodes", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 分岔点",
      "选择A1：走左边",
      "1-2 普通场景",
      "固定剧情",
      "1-3 结局展示",
      "主角离开",
    ], "screenplay.txt").tree;
    const sections = playableStoryTreeSections(tree);
    const result = await syncPlayableStoryTree(
      workspace,
      undefined,
      tree,
      false,
      "generate",
      { [sections[1]!.id]: "qte" },
    );
    const codebase = await readNodeCodebase(workspace);
    const generatedSections = playableStoryTreeSections(result.tree!);
    const signalsFor = (sectionIndex: number) =>
      codebase.graph.nodes.find(
        (node) => node.id === generatedSections[sectionIndex]!.canvasNodeId,
      )!.signals.map((signal) => signal.id);

    expect(result.addedNodes).toBe(3);
    expect(signalsFor(0)).toHaveLength(1);
    expect(signalsFor(1)).toEqual(expect.arrayContaining(["success", "fail"]));
    expect(signalsFor(2)).toEqual([]);
  });

  it("generates an affection scene with global character state and story routes", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 分岔点",
      "选项一：安慰林，林好感度+2",
      "选项二：离开",
      "1-2 后续",
      "结束剧情",
      "1-3 离开后",
      "结束剧情",
    ], "screenplay.txt").tree;
    const [source, target, alternate] = playableStoryTreeSections(tree);
    tree.links = [
      {
        id: "comfort",
        fromSectionId: source!.id,
        toSectionId: target!.id,
        label: "安慰林",
        status: "confirmed",
      },
      {
        id: "leave",
        fromSectionId: source!.id,
        toSectionId: alternate!.id,
        label: "离开",
        status: "confirmed",
      },
    ];

    const result = await syncPlayableStoryTree(workspace, undefined, tree);
    const codebase = await readNodeCodebase(workspace);
    const generatedSections = playableStoryTreeSections(result.tree!);
    const generatedSource = generatedSections.find((item) => item.id === source!.id)!;
    const generatedTarget = generatedSections.find((item) => item.id === target!.id)!;
    const generatedAlternate = generatedSections.find((item) => item.id === alternate!.id)!;
    const node = codebase.graph.nodes.find((item) => item.id === generatedSource.canvasNodeId)!;
    const html = await readFile(path.join(workspace, node.source.html), "utf8");
    const config = readPlayableAffectionConfig(html)!;

    expect(codebase.graph.initialState.affection_林).toBe(0);
    expect(codebase.graph.variables?.affection_林).toContain("好感度");
    expect(config.choices).toHaveLength(2);
    expect(config.choices).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "安慰林", characterId: "affection_林", delta: 2 }),
      expect.objectContaining({ label: "离开", characterId: "affection_林", delta: 0 }),
    ]));
    expect(node.signals).toHaveLength(2);
    expect(codebase.graph.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: { nodeId: node.id, signal: node.signals[0]!.id }, targetNodeId: generatedTarget.canvasNodeId }),
      expect.objectContaining({ source: { nodeId: node.id, signal: node.signals[1]!.id }, targetNodeId: generatedAlternate.canvasNodeId }),
    ]));
    expect(result.addedNodes).toBe(3);

    const repeated = await syncPlayableStoryTree(workspace, result.tree, result.tree!);
    expect(repeated).toMatchObject({ applied: true, updatedNodes: 0, confirmations: [] });
    expect((await readNodeCodebase(workspace)).graph).toEqual(codebase.graph);

    const changed = structuredClone(result.tree!);
    changed.links.find((link) => link.id === "comfort")!.toSectionId = alternate!.id;
    const preview = await syncPlayableStoryTree(workspace, result.tree, changed);
    expect(preview.applied).toBe(false);
    expect(preview.confirmations[0]!.changes)
      .toContain("The Scene's tree connections will be updated.");
  });

  it("generalizes in-scene operations across arbitrary verbs, linear scenes, endings, affection nodes, and generate mode", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 山坡埋伏",
      "△【按钮：扔石头】",
      "△石头砸中对手，他踉跄后退。",
      "选项一：【独自逃走】",
      "选项二：【去救同伴】",
      "1-2A 独自逃走",
      "按钮：【拨开藤蔓】",
      "△藤蔓后面露出暗门。",
      "按钮：【推开暗门】",
      "1-2B 去救同伴",
      "选项一：安慰林，林好感度+2",
      "选项二：先撤离",
      "1-3 终点",
      "【按钮：看拈花佛手】",
      "主角：原来这就是真相。",
      "第一季终。",
    ], "generalize.txt").tree;
    const sections = playableStoryTreeSections(tree);
    const [ambush, flee, rescue, ending] = sections;
    rescue!.beats.unshift(
      { id: "grab-rock", kind: "operation", text: "【按钮：抓住石头】" },
      { id: "grab-plot", kind: "plot", text: "△他抓住凸起的石头稳住身形。" },
    );
    tree.links = [
      { id: "flee-route", fromSectionId: ambush!.id, toSectionId: flee!.id, label: "选项一：【独自逃走】", status: "suggested" },
      { id: "rescue-route", fromSectionId: ambush!.id, toSectionId: rescue!.id, label: "选项二：【去救同伴】", status: "suggested" },
      { id: "flee-to-end", fromSectionId: flee!.id, toSectionId: ending!.id, label: "继续", status: "suggested" },
      { id: "rescue-a", fromSectionId: rescue!.id, toSectionId: ending!.id, label: "安慰林", status: "suggested" },
      { id: "rescue-b", fromSectionId: rescue!.id, toSectionId: ending!.id, label: "先撤离", status: "suggested" },
    ];

    const first = await syncPlayableStoryTree(workspace, undefined, tree, false, "generate");
    const generated = await readNodeCodebase(workspace);
    const bySection = (id: string) => {
      const section = playableStoryTreeSections(first.tree!).find((item) => item.id === id)!;
      return generated.graph.nodes.find((node) => node.id === section.canvasNodeId)!;
    };

    const ambushNode = bySection(ambush!.id);
    expect(ambushNode.signals.find((s) => s.label.includes("扔石头"))?.role).toBe("interaction");

    const fleeNode = bySection(flee!.id);
    expect(fleeNode.signals.find((s) => s.label.includes("拨开藤蔓"))?.role).toBe("interaction");
    expect(fleeNode.signals.find((s) => s.label.includes("推开暗门"))?.role).toBeUndefined();
    expect(generated.graph.edges.filter((e) => e.source.nodeId === fleeNode.id)).toHaveLength(1);

    const rescueNode = bySection(rescue!.id);
    expect(rescueNode.signals.find((s) => s.label.includes("抓住石头"))?.role).toBe("interaction");

    const endingNode = bySection(ending!.id);
    expect(endingNode.signals.find((s) => s.label.includes("看拈花佛手"))?.role).toBe("interaction");

    const validation = await validatePlayableProject(workspace, "export");
    expect(validation.issues.filter((issue) => issue.code === "unconnected-signal")).toEqual([]);

    const repeated = await syncPlayableStoryTree(workspace, first.tree, first.tree!);
    expect(repeated).toMatchObject({ applied: true, updatedNodes: 0, confirmations: [] });

    // Generate mode must leave existing affection node signals & HTML intact when adding a new scene.
    rescueNode.signals.push({ id: "custom-note", label: "Custom", role: "interaction" });
    const rescueHtmlPath = path.join(workspace, rescueNode.source.html);
    const modifiedRescueHtml = `${await readFile(rescueHtmlPath, "utf8")}\n<!-- authored -->`;
    await writeFile(rescueHtmlPath, modifiedRescueHtml);
    await writeNodeCodebase(workspace, { graph: generated.graph, editorLayout: generated.editorLayout });

    const extraSection = playableStoryTreeSections(
      parseScreenplayText(["第1集", "1-4 彩蛋", "番外剧情。"], "generalize.txt").tree,
    )[0]!;
    const withNewScene = structuredClone(first.tree!);
    withNewScene.chapters[0]!.episodes[0]!.sections.push(extraSection);
    const genSecond = await syncPlayableStoryTree(workspace, first.tree, withNewScene, false, "generate");
    expect(genSecond.addedNodes).toBe(1);
    const afterGen = await readNodeCodebase(workspace);
    expect(await readFile(rescueHtmlPath, "utf8")).toBe(modifiedRescueHtml);
    expect(
      afterGen.graph.nodes.find((node) => node.id === rescueNode.id)!.signals.some((s) => s.id === "custom-note"),
    ).toBe(true);
  });

  it("keeps navigation-keyword ops and post-choice convergent operations as explicit exits instead of masking choices", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 赌坊",
      "【按钮：前往密室】",
      "△准备挑一项技艺。",
      "选项一：【字画】",
      "选项二：【陶瓷】",
      "△选择任一专项后",
      "按钮：【都略懂】",
      "△双方展开较量。",
      "1-2 后续",
      "剧情。",
    ], "ambiguous.txt").tree;
    const [gamble, next] = playableStoryTreeSections(tree);
    tree.links = [
      { id: "c1", fromSectionId: gamble!.id, toSectionId: next!.id, label: "选项一：【字画】", status: "suggested" },
      { id: "c2", fromSectionId: gamble!.id, toSectionId: next!.id, label: "选项二：【陶瓷】", status: "suggested" },
    ];

    const result = await syncPlayableStoryTree(workspace, undefined, tree, false, "generate");
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find(
      (item) => item.id === playableStoryTreeSections(result.tree!)[0]!.canvasNodeId,
    )!;
    expect(node.signals.find((s) => s.label.includes("前往密室"))?.role).toBeUndefined();
    expect(node.signals.find((s) => s.label.includes("都略懂"))?.role).toBeUndefined();
    const issues = (await validatePlayableProject(workspace, "export")).issues
      .filter((issue) => issue.code === "unconnected-signal");
    expect(issues).toHaveLength(2);
  });

  it("does not wire unreachable affection edges or duplicate existing single-scene action buttons in generate mode", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 看守点",
      "选项一：安慰林，林好感度+2",
      "选项二：先撤离",
      "1-2 看纸条",
      "按钮：【看纸条】",
      "△纸条背面写着日期。",
      "1-3 安慰后续",
      "剧情。",
      "1-4 撤离后续",
      "剧情。",
    ], "generate-guards.txt").tree;
    const [watch, note, comfortNext, leaveNext] = playableStoryTreeSections(tree);
    tree.links = [
      { id: "c1", fromSectionId: watch!.id, toSectionId: comfortNext!.id, label: "安慰林", status: "confirmed" },
      { id: "c2", fromSectionId: watch!.id, toSectionId: leaveNext!.id, label: "先撤离", status: "confirmed" },
    ];
    const first = await syncPlayableStoryTree(workspace, undefined, tree, false, "generate");

    // 1) Adding a 3rd affection choice + target scene and running generate must NOT wire an orphan edge.
    const nextTree = structuredClone(first.tree!);
    const nextSections = playableStoryTreeSections(nextTree);
    nextSections[0]!.beats.push({ id: "choice-3", kind: "choice", text: "选项三：威胁他" });
    const thirdTarget = playableStoryTreeSections(
      parseScreenplayText(["第1集", "1-5 第三线", "剧情。"], "generate-guards.txt").tree,
    )[0]!;
    nextTree.chapters[0]!.episodes[0]!.sections.push(thirdTarget);
    nextTree.links.push({
      id: "c3",
      fromSectionId: watch!.id,
      toSectionId: thirdTarget.id,
      label: "选项三：威胁他",
      status: "suggested",
    });

    // 2) Appending a continuation after a single-scene interaction button reuses its signal instead of duplicating it.
    const followUp = playableStoryTreeSections(
      parseScreenplayText(["第1集", "1-6 后续", "剧情。"], "generate-guards.txt").tree,
    )[0]!;
    nextTree.chapters[0]!.episodes[0]!.sections.push(followUp);
    nextTree.links.push({
      id: "note-next",
      fromSectionId: note!.id,
      toSectionId: followUp.id,
      label: "继续",
      status: "suggested",
    });

    await syncPlayableStoryTree(workspace, first.tree, nextTree, false, "generate");
    const afterGen = await readNodeCodebase(workspace);
    const watchNode = afterGen.graph.nodes.find((n) => n.id === nextSections[0]!.canvasNodeId)!;
    const watchEdges = afterGen.graph.edges.filter((e) => e.source.nodeId === watchNode.id);
    expect(watchEdges).toHaveLength(2);

    const noteNode = afterGen.graph.nodes.find((n) => n.id === nextSections[1]!.canvasNodeId)!;
    expect(noteNode.signals).toHaveLength(1);
    expect(noteNode.signals[0]!.role).toBeUndefined();
    const noteHtml = await readFile(path.join(workspace, noteNode.source.html), "utf8");
    expect(noteHtml.match(/data-putenggame-story-tree-beat-id=/g)).toHaveLength(1);
    expect(afterGen.graph.edges.filter((e) => e.source.nodeId === noteNode.id)).toHaveLength(1);
  });

  it("keeps explicit missing-destination syntax such as 后续接 blocking release export", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 撤离点",
      "按钮：【撤离，后续接2-1】",
      "△等待接应信号。",
      "1-2 后续",
      "剧情。",
    ], "explicit-missing.txt").tree;
    const synced = await syncPlayableStoryTree(workspace, undefined, tree, false, "generate");
    const firstSection = playableStoryTreeSections(synced.tree!)[0]!;
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find((item) => item.id === firstSection.canvasNodeId)!;
    expect(node.signals[0]!.role).toBeUndefined();
    expect(codebase.graph.edges.filter((edge) => edge.source.nodeId === node.id)).toEqual([]);
    const issues = (await validatePlayableProject(workspace, "export")).issues
      .filter((issue) => issue.code === "unconnected-signal");
    expect(issues).toHaveLength(1);
  });

  it("wires positional A/B branch operations to their two buttons without leaving an unconnected signal", async () => {
    const workspace = await createWorkspace();
    const tree = parseScreenplayText([
      "第1集",
      "1-1 岔路",
      "按钮：【操作一：走小路】",
      "△小路幽深。",
      "按钮：【操作二：走大路】",
      "1-2A 左侧林地",
      "剧情。",
      "1-2B 右侧官道",
      "剧情。",
      "1-3 大结局",
      "结局。",
    ], "ab-branch-buttons.txt").tree;
    const synced = await syncPlayableStoryTree(workspace, undefined, tree, false, "generate");
    const [start, left, right] = playableStoryTreeSections(synced.tree!);
    const codebase = await readNodeCodebase(workspace);
    const node = codebase.graph.nodes.find((item) => item.id === start!.canvasNodeId)!;
    const edges = codebase.graph.edges.filter((edge) => edge.source.nodeId === node.id);
    expect(node.signals).toHaveLength(2);
    expect(node.signals.every((signal) => !signal.role)).toBe(true);
    expect(edges).toHaveLength(2);
    const buttons = start!.canvasSnapshot?.storyButtons ?? [];
    const firstBtn = buttons.find((item) => item.beatId === start!.beats[0]!.id);
    const secondBtn = buttons.find((item) => item.beatId === start!.beats[2]!.id);
    expect(firstBtn).toBeDefined();
    expect(secondBtn).toBeDefined();
    expect(edges.find((edge) => edge.source.signal === firstBtn!.signal)?.targetNodeId).toBe(
      left!.canvasNodeId,
    );
    expect(edges.find((edge) => edge.source.signal === secondBtn!.signal)?.targetNodeId).toBe(
      right!.canvasNodeId,
    );
    const issues = (await validatePlayableProject(workspace, "export")).issues
      .filter((issue) => issue.code === "unconnected-signal");
    expect(issues).toEqual([]);
  });

  it("wires existing affection choices added later in generate mode without duplicating routes", async () => {
    const workspace = await createWorkspace();
    const initialTree = parseScreenplayText([
      "第1集",
      "1-1 决策",
      "选项一：安慰林，林好感度+2",
      "选项二：先撤离",
    ], "affection-late.txt").tree;
    const first = await syncPlayableStoryTree(workspace, undefined, initialTree, false, "generate");

    const withTargets = structuredClone(first.tree!);
    const source = playableStoryTreeSections(withTargets)[0]!;
    const comfort = playableStoryTreeSections(
      parseScreenplayText(["第1集", "1-2 安慰线", "剧情。"], "affection-late.txt").tree,
    )[0]!;
    comfort.kind = "ending";
    const leave = playableStoryTreeSections(
      parseScreenplayText(["第1集", "1-3 撤离线", "剧情。"], "affection-late.txt").tree,
    )[0]!;
    leave.kind = "ending";
    withTargets.chapters[0]!.episodes[0]!.sections.push(comfort, leave);
    withTargets.links.push(
      { id: "r1", fromSectionId: source.id, toSectionId: comfort.id, label: "安慰林", status: "confirmed" },
      { id: "r2", fromSectionId: source.id, toSectionId: leave.id, label: "先撤离", status: "confirmed" },
    );

    const second = await syncPlayableStoryTree(workspace, first.tree, withTargets, false, "generate");
    expect(second.addedNodes).toBe(2);
    const afterWire = await readNodeCodebase(workspace);
    const sourceNode = afterWire.graph.nodes.find((item) => item.id === source.canvasNodeId)!;
    expect(afterWire.graph.edges.filter((edge) => edge.source.nodeId === sourceNode.id)).toHaveLength(2);
    const exportIssues = (await validatePlayableProject(workspace, "export")).issues
      .filter((issue) => issue.code === "unconnected-signal");
    expect(exportIssues).toEqual([]);

    // Retargeting an existing wired affection choice and running generate must not emit duplicate-route.
    const retargeted = structuredClone(second.tree!);
    const alt = playableStoryTreeSections(
      parseScreenplayText(["第1集", "1-4 改线", "剧情。"], "affection-late.txt").tree,
    )[0]!;
    alt.kind = "ending";
    retargeted.chapters[0]!.episodes[0]!.sections.push(alt);
    retargeted.links.find((link) => link.id === "r1")!.toSectionId = alt.id;
    await syncPlayableStoryTree(workspace, second.tree, retargeted, false, "generate");
    const afterRetarget = await validatePlayableProject(workspace, "export");
    expect(afterRetarget.issues.filter((issue) => issue.code === "duplicate-route")).toEqual([]);
  });

  it("blocks missing standalone 后续接2-1 after op+narrative, places 3rd incremental button cleanly, disambiguates equal affection labels, and preserves manual exits on affection update", async () => {
    // 1. Standalone 后续接2-1 after op + narrative must remain an unconnected exit blocking export.
    const missingWs = await createWorkspace();
    const missingTree = parseScreenplayText([
      "第1集",
      "1-1 门前",
      "按钮：【敲门】",
      "△里面传来回应。",
      "后续接2-1",
    ], "missing-standalone.txt").tree;
    const missingSynced = await syncPlayableStoryTree(missingWs, undefined, missingTree, false, "generate");
    const missingNode = (await readNodeCodebase(missingWs)).graph.nodes.find(
      (node) => node.id === playableStoryTreeSections(missingSynced.tree!)[0]!.canvasNodeId,
    )!;
    expect(missingNode.signals.some((signal) => signal.role === "interaction")).toBe(false);
    expect((await validatePlayableProject(missingWs, "export")).issues.filter((i) => i.code === "unconnected-signal").length).toBeGreaterThanOrEqual(1);

    // 2. Appending a 3rd choice to a 2-button branch node in generate mode does not overlap existing buttons.
    const overlapWs = await createWorkspace();
    const twoBranchTree = parseScreenplayText([
      "第1集",
      "1-1 路口",
      "选项一：往左",
      "选项二：往右",
      "1-2A 左侧",
      "结局。",
      "1-2B 右侧",
      "结局。",
    ], "overlap-gen.txt").tree;
    const firstGen = await syncPlayableStoryTree(overlapWs, undefined, twoBranchTree, false, "generate");
    const threeBranchTree = structuredClone(firstGen.tree!);
    const branchStart = playableStoryTreeSections(threeBranchTree)[0]!;
    branchStart.beats.push({
      id: "ep-01-scene-01-beat-extra",
      kind: "choice",
      text: "选项三：居中",
    });
    const middle = playableStoryTreeSections(
      parseScreenplayText(["第1集", "1-2C 中路", "结局。"], "overlap-gen.txt").tree,
    )[0]!;
    middle.kind = "ending";
    threeBranchTree.chapters[0]!.episodes[0]!.sections.splice(1, 0, middle);
    threeBranchTree.links.push({
      id: "r-mid",
      fromSectionId: branchStart.id,
      toSectionId: middle.id,
      label: "选项三：居中",
      status: "confirmed",
    });
    await syncPlayableStoryTree(overlapWs, firstGen.tree, threeBranchTree, false, "generate");
    const branchHtml = await readFile(
      path.join(overlapWs, ...(await readNodeCodebase(overlapWs)).graph.nodes.find((n) => n.id === branchStart.canvasNodeId)!.source.html.split("/")),
      "utf8",
    );
    const coords = [...branchHtml.matchAll(/\bleft:([\d.]+)cqw;\s*top:([\d.]+)cqh/gi)].map((m) => `${m[1]},${m[2]}`);
    expect(coords).toHaveLength(3);
    expect(new Set(coords).size).toBe(3);

    // 3. Equal display labels (+1 vs +3) wire the exact affection choice when connected later.
    const eqWs = await createWorkspace();
    const eqInitial = parseScreenplayText([
      "第1集",
      "1-1 安抚",
      "选项一：安慰林，林好感度+1",
      "选项二：安慰林，林好感度+3",
    ], "eq-aff.txt").tree;
    const eqFirst = await syncPlayableStoryTree(eqWs, undefined, eqInitial, false, "generate");
    const eqSecondTree = structuredClone(eqFirst.tree!);
    const eqSrc = playableStoryTreeSections(eqSecondTree)[0]!;
    const eqEnd = playableStoryTreeSections(
      parseScreenplayText(["第1集", "1-2 好结局", "结局。"], "eq-aff.txt").tree,
    )[0]!;
    eqEnd.kind = "ending";
    eqSecondTree.chapters[0]!.episodes[0]!.sections.push(eqEnd);
    eqSecondTree.links.push({
      id: "r-three",
      fromSectionId: eqSrc.id,
      toSectionId: eqEnd.id,
      label: "选项二：安慰林，林好感度+3",
      status: "confirmed",
    });
    const eqSecond = await syncPlayableStoryTree(eqWs, eqFirst.tree, eqSecondTree, false, "generate");
    const eqCodebase = await readNodeCodebase(eqWs);
    const eqNode = eqCodebase.graph.nodes.find((n) => n.id === eqSrc.canvasNodeId)!;
    const eqConfig = readPlayableAffectionConfig(
      await readFile(path.join(eqWs, ...eqNode.source.html.split("/")), "utf8"),
    )!;
    const plusThreeSignal = eqConfig.choices.find((c) => c.delta === 3)!.successSignal;
    expect(eqCodebase.graph.edges.filter((e) => e.source.nodeId === eqNode.id).map((e) => e.source.signal)).toEqual([
      plusThreeSignal,
    ]);

    // 4. Updating an affection node with a manually added exit + edge must keep that manual signal intact.
    const syncedEqEnd = playableStoryTreeSections(eqSecond.tree!).find((s) => s.id === eqEnd.id)!;
    eqNode.signals.push({ id: "manual", label: "手动出口" });
    eqCodebase.graph.edges.push({
      id: "manual-edge",
      source: { nodeId: eqNode.id, signal: "manual" },
      targetNodeId: syncedEqEnd.canvasNodeId!,
      mode: "replace",
    });
    await writeNodeCodebase(eqWs, { graph: eqCodebase.graph, editorLayout: eqCodebase.editorLayout });
    await syncPlayableStoryTree(eqWs, eqSecond.tree, eqSecond.tree!, false, "update");
    const afterManualUpdate = await readNodeCodebase(eqWs);
    expect(
      afterManualUpdate.graph.nodes.find((n) => n.id === eqNode.id)!.signals.some((s) => s.id === "manual"),
    ).toBe(true);
    expect(
      (await validatePlayableProject(eqWs, "export")).issues.filter((i) => i.code === "missing-signal"),
    ).toEqual([]);

    // 5. Incrementally adding a new +3 choice with same display label onto a +1-only node must not steal +1's signal.
    const incWs = await createWorkspace();
    const incOne = parseScreenplayText([
      "第1集",
      "1-1 抉择",
      "选项一：安慰林，林好感度+1",
    ], "inc-eq.txt").tree;
    const incFirst = await syncPlayableStoryTree(incWs, undefined, incOne, false, "generate");
    const incSecondTree = structuredClone(incFirst.tree!);
    const incSrc = playableStoryTreeSections(incSecondTree)[0]!;
    incSrc.beats.push({
      id: "ep-01-scene-01-beat-plus3",
      kind: "choice",
      text: "选项二：安慰林，林好感度+3",
      affection: { characterId: "lin", characterName: "林", delta: 3, trigger: "choice", sourceText: "林好感度+3" },
    });
    const incEnd = playableStoryTreeSections(
      parseScreenplayText(["第1集", "1-2 新分支", "结局。"], "inc-eq.txt").tree,
    )[0]!;
    incEnd.kind = "ending";
    incSecondTree.chapters[0]!.episodes[0]!.sections.push(incEnd);
    incSecondTree.links.push({
      id: "r-new-3",
      fromSectionId: incSrc.id,
      toSectionId: incEnd.id,
      label: "选项二：安慰林，林好感度+3",
      status: "confirmed",
    });
    await syncPlayableStoryTree(incWs, incFirst.tree, incSecondTree, false, "generate");
    const incCodebase = await readNodeCodebase(incWs);
    expect(incCodebase.graph.edges.filter((edge) => edge.source.nodeId === incSrc.canvasNodeId)).toEqual([]);

    // 6. Multi-round deletion of 后续接1-3 stays deleted (1 -> 0 -> 0) and screenplay re-import never re-adds 1-1 -> 1-2.
    const multiWs = await createWorkspace();
    const refScript = [
      "第1集",
      "1-1 起点",
      "剧情。",
      "后续接1-3",
      "1-2 过场",
      "结局。",
      "1-3 目标",
      "结局。",
    ];
    const parsed1 = completePlayableStoryTreeRoutes(parseScreenplayText(refScript, "multi-ref.txt").tree);
    playableStoryTreeSections(parsed1)[1]!.kind = "ending";
    const sync1 = await syncPlayableStoryTree(multiWs, undefined, parsed1, false, "generate");
    const multiStartId = playableStoryTreeSections(sync1.tree!)[0]!.canvasNodeId!;
    expect((await readNodeCodebase(multiWs)).graph.edges.filter((e) => e.source.nodeId === multiStartId)).toHaveLength(1);

    const deletedTree = structuredClone(sync1.tree!);
    deletedTree.links = deletedTree.links.filter((l) => l.fromSectionId !== "ep-01-scene-01");
    const sync2 = await syncPlayableStoryTree(multiWs, sync1.tree, deletedTree, true, "update");
    expect((await readNodeCodebase(multiWs)).graph.edges.filter((e) => e.source.nodeId === multiStartId)).toHaveLength(0);

    const recomputedAfterDelete = completePlayableStoryTreeRoutes(sync2.tree!);
    await syncPlayableStoryTree(multiWs, sync2.tree, recomputedAfterDelete, true, "update");
    expect((await readNodeCodebase(multiWs)).graph.edges.filter((e) => e.source.nodeId === multiStartId)).toHaveLength(0);

    // Re-importing the same script before deletion keeps 1 edge (1-1 -> 1-3) without adding 1-1 -> 1-2.
    const reWs = await createWorkspace();
    const re1 = completePlayableStoryTreeRoutes(parseScreenplayText(refScript, "re-sync.txt").tree);
    playableStoryTreeSections(re1)[1]!.kind = "ending";
    const reSync1 = await syncPlayableStoryTree(reWs, undefined, re1, false, "generate");
    const reStartId = playableStoryTreeSections(reSync1.tree!)[0]!.canvasNodeId!;
    const reimportedIncoming = parseScreenplayText(refScript, "re-sync.txt").tree;
    playableStoryTreeSections(reimportedIncoming)[1]!.kind = "ending";
    const re2 = completePlayableStoryTreeRoutes(reconcilePlayableStoryTree(reSync1.tree!, reimportedIncoming).tree);
    await syncPlayableStoryTree(reWs, reSync1.tree, re2, true, "update");
    const reEdges = (await readNodeCodebase(reWs)).graph.edges.filter((e) => e.source.nodeId === reStartId);
    expect(reEdges).toHaveLength(1);
    expect(reEdges[0]!.targetNodeId).toBe(playableStoryTreeSections(reSync1.tree!)[2]!.canvasNodeId);
  });
});

describe("playable story tree storage", () => {
  it("persists valid trees and rejects stale revisions", async () => {
    const workspace = await createWorkspace();
    const original = await readPlayableStoryTree(workspace);
    const tree = simpleTree();
    const saved = await writePlayableStoryTree(workspace, tree, original.revision);

    expect((await readPlayableStoryTree(workspace)).tree).toEqual(tree);
    await expect(
      writePlayableStoryTree(workspace, tree, original.revision),
    ).rejects.toBeInstanceOf(PlayableStoryTreeConflictError);
    expect(saved.revision).not.toBe(original.revision);
  });
});
