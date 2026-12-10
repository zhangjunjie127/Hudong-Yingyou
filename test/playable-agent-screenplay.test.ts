import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { fillAgentScreenplayScenes, saveAgentScreenplay } from "../src/daemon/playable-agent-screenplay.js";
import { readPlayableStoryTree, writePlayableStoryTree } from "../src/daemon/playable-story-tree-store.js";
import { parseScreenplayText, playableStoryTreeSections } from "../src/shared/playable-story-tree.js";
import { createAgentTools, projectPiToolNames } from "../src/daemon/agent-tools.js";
import { ProjectManager } from "../src/daemon/projects.js";
import { ToolRunner } from "../src/daemon/tools.js";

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
