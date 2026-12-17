// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as api from "../src/renderer/api.js";
import * as canvasApi from "../src/renderer/canvas-api.js";
import * as libraryAssets from "../src/renderer/library-assets.js";
import type { PlayableStoryTree } from "../src/shared/playable-story-tree.js";
import { fingerprint, parseScreenplayText, playableStoryTreeSections } from "../src/shared/playable-story-tree.js";

const { tree } = vi.hoisted(() => {
  localStorage.setItem("ohmygame:language", "zh-CN");
  return {
    tree: {
    version: 1,
    chapters: [
      {
        id: "chapter-1",
        title: "第一篇章",
        episodes: [
          {
            id: "episode-1",
            number: 1,
            title: "第一集",
            sections: [
              {
                id: "scene-1",
                episodeNumber: 1,
                sceneNumber: 1,
                title: "初遇",
                kind: "scene",
                objective: "",
                prerequisite: "",
                beats: [{ id: "beat-1", kind: "plot", text: "主角发现一封信" }],
                scriptText: "",
                sourceSnapshot: {
                  heading: "初遇",
                  body: "",
                  title: "初遇",
                  beats: [],
                },
              },
              {
                id: "scene-2",
                episodeNumber: 1,
                sceneNumber: 2,
                title: "分支后果",
                kind: "branch",
                objective: "",
                prerequisite: "",
                beats: [],
                scriptText: "",
                sourceSnapshot: {
                  heading: "分支后果",
                  body: "",
                  title: "分支后果",
                  beats: [],
                },
              },
            ],
          },
          {
            id: "episode-2",
            number: 2,
            title: "第二集",
            sections: [
              {
                id: "scene-3",
                episodeNumber: 2,
                sceneNumber: 1,
                title: "尾声",
                kind: "ending",
                objective: "",
                prerequisite: "",
                beats: [],
                scriptText: "",
                sourceSnapshot: {
                  heading: "尾声",
                  body: "",
                  title: "尾声",
                  beats: [],
                },
              },
            ],
          },
        ],
      },
    ],
    links: [
      {
        id: "link-1",
        fromSectionId: "scene-1",
        toSectionId: "scene-2",
        label: "相信来信",
        status: "confirmed",
      },
    ],
    } satisfies PlayableStoryTree,
  };
});

import { PlayableStoryTreePanel } from "../src/renderer/playable-story-tree-panel.js";
import { parseScreenplayOverview, screenplayOverviewChunks, screenplayOverviewFingerprint } from "../src/renderer/screenplay-overview.js";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function readyStoryTree(): PlayableStoryTree {
  const ready = structuredClone(tree) as PlayableStoryTree;
  const sections = ready.chapters.flatMap((chapter) =>
    chapter.episodes.flatMap((episode) => episode.sections),
  );
  sections.forEach((section) => {
    section.canvasNodeId = `canvas-${section.id}`;
  });
  ready.links.forEach((link) => {
    link.status = "confirmed";
  });
  ready.links.push({
    id: "link-2",
    fromSectionId: "scene-2",
    toSectionId: "scene-3",
    label: "继续",
    status: "confirmed",
  });
  return ready;
}

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;
let scrollIntoViewDescriptor: PropertyDescriptor | undefined;

async function openScreenplayEditor(sectionId = "scene-1"): Promise<void> {
  const editButton = host?.querySelector<HTMLButtonElement>(
    `[data-scene-id="${sectionId}"] .story-tree-screenplay-edit-toggle`,
  );
  await act(async () => editButton?.click());
}

async function openScreenplayAnalysis(): Promise<void> {
  const tab = [...host!.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    .find((button) => button.textContent?.includes("分析"));
  await act(async () => tab?.click());
}

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  host?.remove();
  if (scrollIntoViewDescriptor)
    Object.defineProperty(
      HTMLElement.prototype,
      "scrollIntoView",
      scrollIntoViewDescriptor,
    );
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  scrollIntoViewDescriptor = undefined;
  root = undefined;
  host = undefined;
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.spyOn(api, "listLibraryAssets").mockResolvedValue([]);
});

it("summarizes actual interaction types by episode in the analysis tab without requiring AI", async () => {
  const source = parseScreenplayText([
    "第1集：离开", "1-1 门前", "选项一：出门", "选项二：留下", "第2集：抵达", "2-1 车站", "【操作：滑动】", "【操作：长按】",
  ], "story.txt").tree;
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: source, revision: "rev" });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, { projectId: "project-1", visible: true }));
    await Promise.resolve();
  });
  await openScreenplayAnalysis();
  const summary = host.querySelector(".story-tree-screenplay-tools")!;
  expect(summary.textContent).toContain("互动类型：选项、滑动、长按");
  expect(summary.textContent).toContain("第 1 集：选项");
  expect(summary.textContent).toContain("第 2 集：滑动、长按");
});

it("shows world rules and distinguishes matching excerpts from unsupported analysis", async () => {
  const analyzed = structuredClone(tree) as PlayableStoryTree;
  analyzed.chapters[0]!.episodes[0]!.sections[0]!.scriptText = "城门每晚十点关闭。";
  analyzed.overview = {
    sourceFingerprint: screenplayOverviewFingerprint(analyzed),
    world: "", outline: "洪水逼近", characters: [], props: [],
    worldProfile: { timeAndPlace: "海岬城", socialOrder: "", rules: ["城门每晚十点关闭"], stakes: [] },
    evidence: [
      { sectionId: "scene-1", label: "第1集 / 1-1", theme: "world", claim: "城门夜间关闭", quote: "城门每晚十点关闭", matched: true },
      { sectionId: "scene-1", label: "第1集 / 1-1", theme: "world", claim: "城门永远不再打开", quote: "永远不再打开", matched: false },
      { sectionId: "scene-1", label: "第1集 / 1-1", theme: "plot", kind: "inference", claim: "居民感到恐惧", quote: "", matched: false },
    ],
  };
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: analyzed, revision: "revision-1" });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, { projectId: "project-1", visible: true }));
    await Promise.resolve();
  });
  await openScreenplayAnalysis();
  expect(host.querySelector(".story-tree-screenplay-interactions")).toBeNull();
  const analysis = host.querySelector(".story-tree-screenplay-analysis")!;
  expect(analysis.textContent).toContain("城门每晚十点关闭");
  expect(analysis.textContent).toContain("原文摘录");
  expect(analysis.textContent).toContain("未找到对应原文");
  expect(analysis.textContent).toContain("未提供原文依据");
  expect(analysis.querySelector(".story-tree-evidence-kind")?.textContent).toContain("AI 推断");
  expect(analysis.textContent).toContain("第1集 / 1-1");
});

it("keeps screenplay actions below the analysis", async () => {
  const analyzed = structuredClone(tree) as PlayableStoryTree;
  analyzed.overview = {
    sourceFingerprint: screenplayOverviewFingerprint(analyzed),
    world: "测试世界", outline: "", characters: [], props: [],
  };
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: analyzed, revision: "revision-1" });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, { projectId: "project-1", visible: true }));
    await Promise.resolve();
  });
  await openScreenplayAnalysis();

  const tools = host.querySelector<HTMLElement>(".story-tree-screenplay-tools")!;
  const controlRow = host.querySelector<HTMLElement>(".story-tree-screenplay-control-row")!;
  const actions = host.querySelector<HTMLElement>(".story-tree-screenplay-tool-actions")!;
  const footer = host.querySelector<HTMLElement>(".story-tree-chapter-footer")!;
  expect(tools.nextElementSibling).toBe(controlRow);
  expect(controlRow.contains(actions)).toBe(true);
  expect(controlRow.contains(footer)).toBe(true);
  expect(actions.querySelectorAll("button")).toHaveLength(3);
  expect(footer.querySelectorAll("button")).toHaveLength(2);
  expect(tools.textContent).toContain("测试世界");
});

it("automatically analyzes a saved screenplay and saves verifiable evidence by theme", async () => {
  const source = structuredClone(tree) as PlayableStoryTree;
  source.chapters[0]!.episodes = [source.chapters[0]!.episodes[0]!];
  source.chapters[0]!.episodes[0]!.sections = [source.chapters[0]!.episodes[0]!.sections[0]!];
  source.chapters[0]!.episodes[0]!.sections[0]!.scriptText = "城门每晚十点关闭。";
  source.links = [];
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: source, revision: "revision-1" });
  const generate = vi.spyOn(canvasApi, "generateCanvasText").mockResolvedValue({
    model: { provider: "test", id: "model" },
    text: JSON.stringify({
      world: "", outline: "防潮警报", characters: [], props: [],
      worldProfile: { timeAndPlace: "海岬城", socialOrder: "", rules: ["城门关闭"], stakes: [] },
      evidence: [{ theme: "world", claim: "城门夜间关闭", quote: "城门每晚十点关闭" }],
    }),
  });
  const save = vi.spyOn(api, "savePlayableStoryTree").mockImplementation(async (_id, nextTree) => ({ tree: nextTree, revision: "revision-2" }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, { projectId: "project-1", visible: true, model: { provider: "test", id: "model" } }));
    await Promise.resolve();
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(generate).toHaveBeenCalledWith("project-1", expect.any(String), { provider: "test", id: "model" }, "off", undefined, undefined, 8_000);
  expect(save.mock.calls[0]![1].overview?.evidence).toEqual([expect.objectContaining({ theme: "world", matched: true, quote: "城门每晚十点关闭" })]);
  expect(host.querySelector(".story-tree-screenplay-analysis")?.textContent).toContain("原文摘录");
});

it("resumes a failed screenplay analysis from revision-checked saved parts", async () => {
  const source = structuredClone(tree) as PlayableStoryTree;
  const sections = playableStoryTreeSections(source);
  sections.forEach((section, index) => { section.scriptText = `测试场景${index + 1}的原始内容。`; });
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: source, revision: "revision-1" });
  const valid = JSON.stringify({ world: "", outline: "场景概述", characters: [], props: [] });
  const generate = vi.spyOn(canvasApi, "generateCanvasText")
    .mockResolvedValueOnce({ model: { provider: "test", id: "model" }, text: valid })
    .mockRejectedValueOnce(new Error("The model reached the output limit. Try a shorter excerpt or another model."))
    .mockResolvedValueOnce({ model: { provider: "test", id: "model" }, text: JSON.stringify({ world: "", outline: "只有剧情已返回" }) })
    .mockRejectedValueOnce(new Error("The model reached the output limit. Try a shorter excerpt or another model."))
    .mockResolvedValue({ model: { provider: "test", id: "model" }, text: valid });
  let savedRevision = 1;
  const save = vi.spyOn(api, "savePlayableStoryTree").mockImplementation(async (_id, nextTree, revision) => {
    expect(revision).toBe(`revision-${savedRevision}`);
    savedRevision += 1;
    return { tree: structuredClone(nextTree), revision: `revision-${savedRevision}` };
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, { projectId: "project-1", visible: true, model: { provider: "test", id: "model" } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const failed = save.mock.calls.at(-1)![1];
  expect(failed.overviewDraft).toMatchObject({ status: "failed", parts: [{ id: expect.stringContaining("scene-1:") }] });
  expect(failed.overview).toBeUndefined();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("模型输出达到长度上限");
  await act(async () => {
    [...host!.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent?.includes("AI 分析剧本"))?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const final = save.mock.calls.at(-1)![1];
  expect(final.overview).toBeDefined();
  expect(final.overviewDraft).toBeUndefined();
  expect(playableStoryTreeSections(final).map((section) => section.scriptText)).toEqual(sections.map((section) => section.scriptText));
  expect(generate.mock.calls.filter((call) => call[1].includes("测试场景1的原始内容"))).toHaveLength(1);
  expect(generate.mock.calls.filter((call) => call[1].includes("测试场景2的原始内容"))).toHaveLength(4);
});

it("recovers a truncated scene with separate story and asset requests and keeps its saved predecessors", async () => {
  const source = parseScreenplayText(["第19集", "19-1 山路", "先前场景已经分析。", "第20集", "20-1 会议厅", "小林打开了旧信。"], "story.txt").tree;
  const model = { provider: "test", id: "model" };
  const sourceFingerprint = screenplayOverviewFingerprint(source);
  const [first, scene] = screenplayOverviewChunks(source);
  source.overviewDraft = {
    sourceFingerprint, model, status: "failed", failedChunkLabel: scene!.label,
    parts: [{ id: first!.id, label: first!.label, overview: { sourceFingerprint, world: "", outline: "已保存", characters: [], props: [] }, evidence: [] }],
  };
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: source, revision: "revision-1" });
  const generate = vi.spyOn(canvasApi, "generateCanvasText")
    .mockRejectedValueOnce(new Error("The model reached the output limit. Try a shorter excerpt or another model."))
    .mockResolvedValueOnce({ model, text: JSON.stringify({ world: "旧城", outline: "发现旧信", evidence: [{ claim: "小林读信", quote: "小林打开了旧信" }] }) })
    .mockResolvedValueOnce({ model, text: JSON.stringify({
      characters: [{ name: "小林", role: "主角", description: "读信" }], props: ["旧信"], scenes: ["会议厅"],
      coreElementOccurrences: { characters: [{ name: "小林", appearances: 3 }], props: [], scenes: [], characterLooks: [] },
      outline: "不应覆盖剧情",
    }) });
  const save = vi.spyOn(api, "savePlayableStoryTree").mockImplementation(async (_id, nextTree) => ({ tree: nextTree, revision: "revision-2" }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, { projectId: "project-1", visible: true, model }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(generate).toHaveBeenCalledTimes(3);
  const [, story, assets] = generate.mock.calls;
  expect([story![6], assets![6]]).toEqual([12_000, 12_000]);
  expect(story![1]).toContain('"outline"');
  expect(story![1]).not.toContain('"coreElementOccurrences"');
  expect(assets![1]).toContain('"coreElementOccurrences"');
  expect(assets![1]).not.toContain('"outline"');
  for (const call of generate.mock.calls) {
    expect(call[1]).toContain(scene!.text);
    expect(call[1]).not.toContain(first!.sourceText);
  }
  expect(save).toHaveBeenCalledTimes(1);
  const [, saved, revision] = save.mock.calls[0]!;
  expect(revision).toBe("revision-1");
  expect(saved.overviewDraft).toBeUndefined();
  expect(saved.chapters).toEqual(source.chapters);
  expect(saved.overview).toMatchObject({
    outline: expect.stringMatching(/已保存[\s\S]*发现旧信/u), characters: [expect.objectContaining({ name: "小林" })],
    coreElements: expect.objectContaining({ characters: ["小林"] }),
    evidence: [expect.objectContaining({ matched: true, sectionId: scene!.sectionId, label: scene!.label })],
  });
  expect(saved.overview?.outline).not.toContain("不应覆盖剧情");
});

it("retries malformed fast analysis with the model's normal reasoning setting", async () => {
  const source = structuredClone(tree) as PlayableStoryTree;
  source.chapters[0]!.episodes[0]!.sections = [source.chapters[0]!.episodes[0]!.sections[0]!];
  source.chapters[0]!.episodes = [source.chapters[0]!.episodes[0]!];
  source.chapters[0]!.episodes[0]!.sections[0]!.scriptText = "主角发现一封信。";
  source.links = [];
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: source, revision: "revision-1" });
  const generate = vi.spyOn(canvasApi, "generateCanvasText")
    .mockResolvedValueOnce({ model: { provider: "test", id: "model" }, text: "{invalid" })
    .mockResolvedValueOnce({ model: { provider: "test", id: "model" }, text: JSON.stringify({ world: "", outline: "来信", characters: [], props: [] }) });
  const save = vi.spyOn(api, "savePlayableStoryTree").mockImplementation(async (_id, nextTree) => ({ tree: nextTree, revision: "revision-2" }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, { projectId: "project-1", visible: true, model: { provider: "test", id: "model" } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(generate.mock.calls.map((call) => call[3])).toEqual(["off", undefined]);
  expect(save.mock.calls.at(-1)![1].overview?.outline).toContain("来信");
});

it("does not reuse analysis parts from a different model", async () => {
  const source = structuredClone(tree) as PlayableStoryTree;
  source.chapters[0]!.episodes[0]!.sections = [source.chapters[0]!.episodes[0]!.sections[0]!];
  source.chapters[0]!.episodes = [source.chapters[0]!.episodes[0]!];
  source.chapters[0]!.episodes[0]!.sections[0]!.scriptText = "主角发现一封信。";
  source.links = [];
  const sourceFingerprint = screenplayOverviewFingerprint(source);
  const chunk = screenplayOverviewChunks(source)[0]!;
  source.overviewDraft = {
    sourceFingerprint, model: { provider: "test", id: "old-model" }, status: "failed",
    parts: [{ id: chunk.id, label: chunk.label, overview: parseScreenplayOverview(JSON.stringify({ world: "", outline: "旧结果", characters: [], props: [] }), sourceFingerprint), evidence: [] }],
  };
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: source, revision: "revision-1" });
  const generate = vi.spyOn(canvasApi, "generateCanvasText").mockResolvedValue({
    model: { provider: "test", id: "new-model" }, text: JSON.stringify({ world: "", outline: "新结果", characters: [], props: [] }),
  });
  const save = vi.spyOn(api, "savePlayableStoryTree").mockImplementation(async (_id, nextTree) => ({ tree: nextTree, revision: "revision-2" }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, { projectId: "project-1", visible: true, model: { provider: "test", id: "new-model" } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(generate).toHaveBeenCalledTimes(1);
  expect(save.mock.calls.at(-1)![1].overview?.outline).toContain("新结果");
});

it("stops analysis if another tab changes the story before a progress save", async () => {
  const source = structuredClone(tree) as PlayableStoryTree;
  playableStoryTreeSections(source).slice(0, 2).forEach((section) => { section.scriptText = "原始场景。"; });
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: source, revision: "revision-1" });
  const generate = vi.spyOn(canvasApi, "generateCanvasText").mockResolvedValue({
    model: { provider: "test", id: "model" }, text: JSON.stringify({ world: "", outline: "概述", characters: [], props: [] }),
  });
  const save = vi.spyOn(api, "savePlayableStoryTree").mockRejectedValue(new Error("The story tree changed. Reload and try again."));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, { projectId: "project-1", visible: true, model: { provider: "test", id: "model" } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(generate).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledTimes(1);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("The story tree changed");
});

it("starts screenplay continuation in the AI conversation instead of generating in the panel", async () => {
  const source = parseScreenplayText(["第1集：开始", "1-1 房间", "主角收到来信。"], "story.txt").tree;
  source.overview = { sourceFingerprint: screenplayOverviewFingerprint(source), world: "", outline: "", characters: [], props: [] };
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: source, revision: "revision-1" });
  const generate = vi.spyOn(canvasApi, "generateCanvasText");
  const save = vi.spyOn(api, "savePlayableStoryTree").mockImplementation(async (_id, nextTree) => ({ tree: nextTree, revision: "revision-2" }));
  const onStartScreenplayContinuation = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, {
      projectId: "project-1",
      visible: true,
      model: { provider: "test", id: "model" },
      continuationChatReady: true,
      onStartScreenplayContinuation,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const button = [...host.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent?.includes("续写剧本"));
  await act(async () => button?.click());
  expect(onStartScreenplayContinuation).toHaveBeenCalledOnce();
  expect(onStartScreenplayContinuation).toHaveBeenCalledWith(1);
  expect(host.querySelector(".story-tree-screenplay-continuation")).toBeNull();
  expect(generate).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it("keeps screenplay continuation unavailable while the AI chat is busy", async () => {
  const source = parseScreenplayText(["第1集：开始", "1-1 房间", "主角收到来信。"], "story.txt").tree;
  source.overview = { sourceFingerprint: screenplayOverviewFingerprint(source), world: "", outline: "", characters: [], props: [] };
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: source, revision: "revision-1" });
  const onStartScreenplayContinuation = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, {
      projectId: "project-1",
      visible: true,
      model: { provider: "test", id: "model" },
      continuationChatReady: false,
      onStartScreenplayContinuation,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const button = [...host.querySelectorAll<HTMLButtonElement>("button")]
    .find((item) => item.textContent?.includes("续写剧本"))!;
  expect(button.disabled).toBe(true);
  await act(async () => button.click());
  expect(onStartScreenplayContinuation).not.toHaveBeenCalled();
});

it("enables screenplay continuation for CLI runtimes without a built-in model", async () => {
  const source = parseScreenplayText(["第1集：开始", "1-1 房间", "主角收到来信。"], "story.txt").tree;
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: source, revision: "revision-1" });
  const onStartScreenplayContinuation = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, {
      projectId: "project-1",
      visible: true,
      model: undefined,
      continuationChatReady: true,
      onStartScreenplayContinuation,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const button = [...host.querySelectorAll<HTMLButtonElement>("button")]
    .find((item) => item.textContent?.includes("续写剧本"))!;
  expect(button.disabled).toBe(false);
  await act(async () => button.click());
  expect(onStartScreenplayContinuation).toHaveBeenCalledWith(1);
});

it("reports a truncated analysis without saving partial results", async () => {
  const source = structuredClone(tree) as PlayableStoryTree;
  source.chapters[0]!.episodes[0]!.sections[0]!.scriptText = "城门每晚十点关闭。";
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: source, revision: "revision-1" });
  vi.spyOn(canvasApi, "generateCanvasText").mockRejectedValue(new Error("The model reached the output limit. Try a shorter excerpt or another model."));
  const save = vi.spyOn(api, "savePlayableStoryTree");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, { projectId: "project-1", visible: true, model: { provider: "test", id: "model" } }));
    await Promise.resolve();
  });
  const button = [...host.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent?.includes("AI 分析剧本"));
  await act(async () => {
    button?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent)
    .toBe("分析");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("模型输出达到长度上限");
  const error = host.querySelector<HTMLElement>(".story-tree-error")!;
  const actions = host.querySelector<HTMLElement>(".story-tree-screenplay-tool-actions")!;
  expect(Boolean(error.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING))
    .toBe(true);
  expect(save).not.toHaveBeenCalled();
});

it("does not render story tree search controls", async () => {
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  expect(host.querySelector(".story-tree-search")).toBeNull();
  expect(host.querySelector('input[aria-label="搜索剧情树"]')).toBeNull();
  expect(host.querySelector('button[aria-label="下一个搜索结果"]')).toBeNull();
});

it("collapses only the story tree and can expand it from the screenplay header", async () => {
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const treePane = host.querySelector<HTMLElement>(".story-tree-outline-pane");
  const panes = host.querySelector(".story-tree-panes");
  expect(panes?.classList.contains("is-tree-collapsed")).toBe(false);
  expect(
    host.querySelector('.story-tree-outline-pane [aria-label="向左收起剧情树"]'),
  ).not.toBeNull();
  expect(host.querySelector('button[aria-label="最大化剧本"]')).toBeNull();

  await act(async () => {
    host
      ?.querySelector<HTMLButtonElement>(
        '.story-tree-outline-pane [aria-label="向左收起剧情树"]',
      )
      ?.click();
  });

  expect(panes?.classList.contains("is-tree-collapsed")).toBe(true);
  expect(treePane).not.toBeNull();
  expect(host.querySelector(".story-tree-chapters-pane")?.hasAttribute("hidden"))
    .toBe(false);
  expect(host.querySelector(".story-tree-chapters-pane")?.textContent)
    .toContain("初遇");
  const expandButton = host.querySelector<HTMLButtonElement>(
    '.story-tree-chapters-pane [aria-label="展开剧情树"]',
  );
  expect(expandButton).not.toBeNull();

  await act(async () => expandButton?.click());

  expect(panes?.classList.contains("is-tree-collapsed")).toBe(false);
  expect(
    host.querySelector('.story-tree-outline-pane [aria-label="向左收起剧情树"]'),
  ).not.toBeNull();
});

it("opens the full screenplay only on request and closes back to its launch button", async () => {
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree,
    revision: "revision-1",
  });
  const projectId = "panel-close-screenplay-editor";
  const draftKey = `screenplay-editor-draft:${projectId}`;
  localStorage.removeItem(draftKey);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId,
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const openButton = [...host.querySelectorAll<HTMLButtonElement>("button")]
    .find((button) => button.textContent?.includes("编辑完整剧本"));
  expect(openButton).toBeDefined();
  expect(host.querySelector(".screenplay-full-editor")).toBeNull();
  await act(async () => openButton?.click());

  expect(document.querySelector('[role="dialog"].screenplay-full-editor')).not.toBeNull();
  const textarea = document.querySelector<HTMLTextAreaElement>(
    ".screenplay-full-editor textarea",
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(textarea, "关闭后应保留的剧本草稿");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(textarea.value).toBe("关闭后应保留的剧本草稿");

  const maximizeButton = document.querySelector<HTMLButtonElement>(
    ".screenplay-full-editor .screenplay-editor-maximize",
  );
  expect(maximizeButton).toBeDefined();
  await act(async () => maximizeButton?.click());

  expect(document.querySelector('[role="dialog"].screenplay-full-editor')).toBeNull();
  expect(host.querySelector(".screenplay-full-editor")).toBeNull();
  expect(openButton?.textContent).toContain("编辑完整剧本");

  await act(async () => openButton?.click());
  expect(document.querySelector('[role="dialog"].screenplay-full-editor'))
    .not.toBeNull();
  expect(
    document.querySelector<HTMLTextAreaElement>(
      ".screenplay-full-editor textarea",
    )?.value,
  ).toBe("关闭后应保留的剧本草稿");

  await act(async () => {
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  expect(document.querySelector(".screenplay-full-editor")).toBeNull();
  expect(openButton?.textContent).toContain("编辑完整剧本");
  localStorage.removeItem(draftKey);
});

it("keeps screenplay and the read-only story tree visible side by side", async () => {
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  expect(host.querySelectorAll(".story-tree-pane")).toHaveLength(2);
  const screenplayPane = host.querySelector(".story-tree-chapters-pane");
  expect(screenplayPane).toBeTruthy();
  expect(screenplayPane?.getAttribute("aria-label")).toBe("剧本");
  expect(screenplayPane?.querySelector('[role="tab"][aria-selected="true"]')?.textContent)
    .toBe("剧本");
  expect(host.querySelector(".story-tree-outline-pane")).toBeTruthy();
  expect(host.querySelector(".story-tree-chapters-pane")?.textContent).not.toContain("待生成");
  expect(host.querySelector(".story-tree-outline-pane")?.textContent).toContain("待生成");
  expect(host.querySelectorAll('[role="tab"]')).toHaveLength(2);
  expect(host.querySelector(".story-tree-outline")).toBeTruthy();
  expect(host.querySelector(".story-tree-editor")).toBeNull();
  expect(host.querySelector(".story-tree-actions")).toBeNull();
  expect(
    [...host.querySelectorAll<HTMLElement>(".story-tree-screenplay-preview")]
      .map((preview) => preview.closest<HTMLElement>("[data-scene-id]")?.dataset.sceneId),
  ).toEqual(["scene-1", "scene-2", "scene-3"]);
  expect(host.querySelector('[data-testid="story-tree-section-editor"]'))
    .toBeNull();
  expect(host.querySelector("textarea")).toBeNull();
  expect(host.querySelector(".story-tree-chapter-actions")).toBeNull();
  expect(host.textContent).not.toContain("添加篇章");
  expect(host.textContent).toContain("主角发现一封信");
  expect(host.textContent).toContain("相信来信");
  expect(host.textContent).toContain("分支后果");
  expect(host.textContent).toContain("尾声");
  expect(host.textContent).not.toContain("缺少入线");
  expect(host.textContent).not.toContain("缺少出线");
  expect(host.querySelector(".story-tree-sync-status")).toBeNull();
  expect(
    host.querySelector(".story-tree-chapter-summary .story-tree-row-count")
      ?.textContent,
  ).toBe("2");
  expect(
    [
      ...host.querySelectorAll(
        ".story-tree-episode > summary .story-tree-row-count",
      ),
    ].map((count) => count.textContent),
  ).toEqual(["2", "1"]);

  const firstScene = [...host.querySelectorAll<HTMLButtonElement>(
    ".story-tree-section-select",
  )].find((button) => button.textContent?.includes("初遇"));
  await act(async () => firstScene?.click());
  expect(firstScene?.classList.contains("is-selected")).toBe(true);
  expect(host.querySelector('[data-testid="story-tree-section-editor"]')).toBeNull();
  await act(async () => firstScene?.click());
  expect(firstScene?.classList.contains("is-selected")).toBe(false);
  await openScreenplayEditor();
  expect(host.querySelector('[data-testid="story-tree-section-editor"]')).not.toBeNull();

  expect(
    [...host.querySelector(".story-tree-chapter-summary")!.children]
      .filter((child) =>
        child.matches(
          ".story-tree-inline-name-editor, .story-tree-row-delete",
        ),
      )
      .map((child) =>
        child.classList.contains("story-tree-row-delete")
          ? "delete"
          : "name",
      ),
  ).toEqual(["name", "delete"]);
  expect(
    [
      ...host
        .querySelector(".story-tree-chapter-summary .story-tree-inline-name-editor")!
        .children,
    ]
      .filter((child) =>
        child.matches(
          ".story-tree-inline-name-display, .story-tree-row-count, .story-tree-inline-name-edit",
        ),
      )
      .map((child) =>
        child.classList.contains("story-tree-row-count")
            ? "count"
            : child.classList.contains("story-tree-inline-name-edit")
              ? "edit"
              : "name",
      ),
  ).toEqual(["name", "count", "edit"]);

  const episodeToggles = host.querySelectorAll<HTMLButtonElement>(
    ".story-tree-outline-heading.is-episode",
  );
  expect(episodeToggles).toHaveLength(2);
  expect(episodeToggles[0]?.getAttribute("aria-expanded")).toBe("true");
  expect(episodeToggles[1]?.getAttribute("aria-expanded")).toBe("true");
  await act(async () => episodeToggles[0]?.click());

  expect(episodeToggles[0]?.getAttribute("aria-expanded")).toBe("false");
  expect(host.querySelector(".story-tree-outline")?.textContent).not.toContain(
    "主角发现一封信",
  );
  expect(host.textContent).toContain("尾声");

  await act(async () => episodeToggles[0]?.click());
  const branchToggle = host.querySelector<HTMLButtonElement>(
    ".story-tree-outline-heading.is-branch-group",
  );
  expect(branchToggle?.getAttribute("aria-expanded")).toBe("true");
  await act(async () => branchToggle?.click());
  expect(branchToggle?.getAttribute("aria-expanded")).toBe("false");
  await act(async () => branchToggle?.click());
  expect(branchToggle?.getAttribute("aria-expanded")).toBe("true");
});

it("shows every scene screenplay in order and emphasizes choices and operations", async () => {
  const orderedTree = structuredClone(tree) as PlayableStoryTree;
  const [opening, branch] = orderedTree.chapters[0]!.episodes[0]!.sections;
  opening!.scriptText = [
    "苏尘：发现一封信",
    "【操作：长按】查看信封",
    "选项一：拆开信件",
    "选项二：交给九儿姐",
  ].join("\n");
  opening!.beats = [
    { id: "plot-opening", kind: "plot", text: "苏尘：发现一封信" },
    { id: "operation-opening", kind: "operation", text: "【操作：长按】查看信封" },
    { id: "choice-opening-1", kind: "choice", text: "选项一：拆开信件" },
    { id: "choice-opening-2", kind: "choice", text: "选项二：交给九儿姐" },
  ];
  branch!.scriptText = "分支正文";
  orderedTree.chapters[0]!.episodes[1]!.sections[0]!.scriptText = "结尾正文";
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: orderedTree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const previews = [
    ...host.querySelectorAll<HTMLElement>(".story-tree-screenplay-preview"),
  ];
  expect(
    previews.map(
      (preview) => preview.closest<HTMLElement>("[data-scene-id]")?.dataset.sceneId,
    ),
  ).toEqual(["scene-1", "scene-2", "scene-3"]);
  expect(
    previews.flatMap((preview) =>
      [...preview.querySelectorAll(".story-tree-screenplay-line > span")].map(
        (line) => line.textContent,
      ),
    ),
  ).toEqual([
    "苏尘：发现一封信",
    "【操作：长按】查看信封",
    "选项一：拆开信件",
    "选项二：交给九儿姐",
    "分支正文",
    "结尾正文",
  ]);
  expect(previews[0]?.querySelectorAll(".story-tree-screenplay-line.is-choice"))
    .toHaveLength(2);
  expect(
    previews[0]?.querySelectorAll(".story-tree-screenplay-line.is-operation"),
  ).toHaveLength(1);
  expect(previews[0]?.textContent?.match(/选项一：拆开信件/g)).toHaveLength(1);
  expect(host.querySelector(".story-tree-chapter-actions")).toBeNull();
});

it("marks legacy duplicate scene names for saving without changing screenplay text", async () => {
  const legacyTree = structuredClone(tree) as PlayableStoryTree;
  const sections = legacyTree.chapters[0]!.episodes[0]!.sections;
  for (const [index, section] of sections.entries()) {
    section.title = "木屋";
    section.sourceSnapshot.title = "木屋";
    section.sourceSnapshot.heading = `${index + 1} 木屋`;
    section.scriptText = `剧本原文${index + 1}`;
    section.sourceSnapshot.body = section.scriptText;
    delete section.autoTitleBase;
  }
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: legacyTree,
    revision: "revision-1",
  });
  const save = vi.spyOn(api, "savePlayableStoryTree").mockImplementation(
    async (_projectId, nextTree) => ({
      tree: nextTree,
      revision: "revision-2",
    }),
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  expect(
    [...host.querySelectorAll(".story-tree-section-select > span")].map(
      (element) => element.textContent,
    ),
  ).toEqual(["木屋_1", "木屋_2", "尾声"]);
  expect(host.querySelector(".story-tree-notice")?.textContent).toContain(
    "自动添加编号",
  );
  expect(save).not.toHaveBeenCalled();

  const saveButton = host.querySelector<HTMLButtonElement>(
    '.story-tree-chapter-footer [aria-label="保存剧情树"]',
  );
  await act(async () => {
    saveButton?.click();
    await Promise.resolve();
  });

  const savedSections =
    save.mock.calls[0]?.[1].chapters[0]?.episodes[0]?.sections ?? [];
  expect(savedSections.map((section) => section.title)).toEqual(["木屋_1", "木屋_2"]);
  expect(savedSections.map((section) => section.scriptText)).toEqual([
    "剧本原文1",
    "剧本原文2",
  ]);
  expect(savedSections.map((section) => section.sourceSnapshot.title))
    .toEqual(["木屋", "木屋"]);
});

it("renders the bottom actions as icon-only controls with hover labels", async () => {
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const actions = [
    ['.story-tree-chapter-footer [aria-label="下载剧本"]', "下载剧本"],
    ['.story-tree-chapter-footer [aria-label="剧情树已保存"]', "剧情树已保存"],
    ['.story-tree-tree-footer [aria-label="生成节点"]', "生成节点"],
    ['.story-tree-tree-footer [aria-label="更新节点"]', "更新节点"],
    ['.story-tree-tree-footer [aria-label="匹配对应视频"]', "匹配对应视频"],
  ] as const;

  for (const [selector, label] of actions) {
    const control = host.querySelector<HTMLElement>(selector);
    expect(control).not.toBeNull();
    expect(control?.getAttribute("title")).toContain(label);
    expect(control?.querySelector("svg")).not.toBeNull();
    expect(control?.textContent?.trim()).toBe("");
  }

  expect(
    host.querySelector('.story-tree-chapters-pane [aria-label="导入剧本"]'),
  ).not.toBeNull();
  expect(host.querySelector(".story-tree-chapter-footer [aria-label='导出规范剧本']"))
    .toBeNull();
  expect(
    host.querySelector('.story-tree-chapter-footer [aria-label="下载 Word"]'),
  ).toBeNull();
  expect(
    host.querySelector('.story-tree-chapter-footer [aria-label="下载 TXT"]'),
  ).toBeNull();
  expect(host.querySelector('.story-tree-outline-pane [aria-label="剧情变量"]'))
    .toBeNull();
  expect(host.querySelector('.story-tree-chapter-footer [aria-label="AI 重新分析"]'))
    .toBeNull();
  expect(host.querySelector('.story-tree-tree-footer [aria-label="导出"]'))
    .toBeNull();
});

it("keeps screenplay import available for an empty story tree", async () => {
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: { version: 1, chapters: [], links: [] },
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  expect(
    host.querySelector('.story-tree-chapters-pane [aria-label="导入剧本"]'),
  ).not.toBeNull();
});

it("persists an imported screenplay so it survives a page reload", async () => {
  let persistedTree: PlayableStoryTree | undefined;
  vi.spyOn(api, "getPlayableStoryTree").mockImplementation(async () => ({
    tree: persistedTree,
    revision: persistedTree ? "revision-2" : "revision-1",
  }));
  const save = vi
    .spyOn(api, "savePlayableStoryTree")
    .mockImplementation(async (_projectId, nextTree) => {
      persistedTree = structuredClone(nextTree);
      return { tree: nextTree, revision: "revision-2" };
    });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const fileInput = host.querySelector<HTMLInputElement>(
    'input[type="file"][accept=".docx,.txt"]',
  )!;
  Object.defineProperty(fileInput, "files", {
    configurable: true,
    value: [new File(["剧名\n第1集\n1-1 木屋\n她推开门。"], "剧本.txt")],
  });
  await act(async () => {
    fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(save).toHaveBeenCalledOnce();
  expect(persistedTree?.source?.screenplayText).toContain("她推开门。");

  await act(async () => root?.unmount());
  root = createRoot(host);
  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  expect(host.textContent).toContain("木屋");
  expect(host.textContent).toContain("她推开门。");
});

it("imports a new screenplay immediately when all previous scenes are detached", async () => {
  const old = parseScreenplayText(["第1集", "1-1 旧场景", "原文"], "old.txt").tree;
  const removed = playableStoryTreeSections(old)[0]!;
  removed.sourceRemoved = true;
  removed.canvasNodeId = "old-canvas-node";
  const save = vi.spyOn(api, "savePlayableStoryTree").mockImplementation(async (_projectId, nextTree) => ({ tree: nextTree, revision: "revision-2" }));
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: old, revision: "revision-1" });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root?.render(createElement(PlayableStoryTreePanel, { projectId: "project-1", visible: true })); await Promise.resolve(); });
  const input = host.querySelector<HTMLInputElement>('input[type="file"][accept=".docx,.txt"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [new File(["第1集\n1-1 新场景\n新内容。"], "new.txt")] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(save).toHaveBeenCalledOnce();
  const sections = playableStoryTreeSections(save.mock.calls[0]![1]);
  expect(sections.find((section) => section.title === "旧场景")).toMatchObject({ sourceRemoved: true, canvasNodeId: "old-canvas-node" });
  expect(sections.find((section) => section.title === "新场景")?.sourceRemoved).toBeUndefined();
  expect(new Set(sections.map((section) => section.id)).size).toBe(2);
});

it("offers append or full update when importing a second episode and preserves the first", async () => {
  const firstText = "第1篇章，重逢\n第1集：初见\n1-1 会议室\n林晚：好久不见。\n1-2 老街\n旧信。";
  const first = parseScreenplayText(firstText.split("\n"), "first.txt").tree;
  first.source = { fileName: "first.txt", fingerprint: fingerprint(firstText), screenplayText: firstText };
  const firstScene = playableStoryTreeSections(first)[0]!;
  firstScene.canvasNodeId = "canvas-first";
  const save = vi.spyOn(api, "savePlayableStoryTree").mockImplementation(async (_projectId, nextTree) => ({
    tree: nextTree, revision: "revision-2",
  }));
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: first, revision: "revision-1" });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, { projectId: "project-1", visible: true }));
    await Promise.resolve();
  });
  const addEpisode = [...host.querySelectorAll<HTMLButtonElement>("button")]
    .find((button) => button.textContent?.includes("添加集数"));
  expect(addEpisode).toBeDefined();
  await act(async () => addEpisode?.click());

  const input = host.querySelector<HTMLInputElement>('input[type="file"][accept=".docx,.txt"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [
    new File(["第2集：旧信\n2-1 旧书店\n毕业照。"], "second.txt"),
  ] });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(save).not.toHaveBeenCalled();
  expect(host.querySelector('[role="dialog"]')?.textContent).toContain("更新整部剧本");
  const append = [...host.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
    .find((button) => button.textContent === "追加新集数");
  expect(append).toBeDefined();
  await act(async () => {
    append?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(save).toHaveBeenCalledOnce();
  const savedTree = save.mock.calls[0]![1];
  expect(savedTree.chapters[0]!.episodes.map((episode) => episode.title)).toEqual(["初见", "旧信"]);
  expect(playableStoryTreeSections(savedTree).map((section) => section.title)).toEqual(["会议室", "老街", "旧书店"]);
  expect(playableStoryTreeSections(savedTree)[0]?.canvasNodeId).toBe("canvas-first");
  expect(playableStoryTreeSections(savedTree).every((section) => !section.sourceRemoved)).toBe(true);
});

it("only marks old scenes missing when the user explicitly updates the full screenplay", async () => {
  const firstText = "第1集\n1-1 会议室\n原文一。";
  const first = parseScreenplayText(firstText.split("\n"), "first.txt").tree;
  first.source = { fileName: "first.txt", fingerprint: fingerprint(firstText), screenplayText: firstText };
  playableStoryTreeSections(first)[0]!.canvasNodeId = "canvas-first";
  const save = vi.spyOn(api, "savePlayableStoryTree").mockImplementation(async (_projectId, nextTree) => ({
    tree: nextTree, revision: "revision-2",
  }));
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: first, revision: "revision-1" });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, { projectId: "project-1", visible: true }));
    await Promise.resolve();
  });
  const input = host.querySelector<HTMLInputElement>('input[type="file"][accept=".docx,.txt"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [
    new File(["第2集\n2-1 旧书店\n原文二。"], "replacement.txt"),
  ] });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const cancel = [...host.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
    .find((button) => button.textContent === "取消");
  expect(cancel).toBeDefined();
  await act(async () => cancel?.click());
  expect(save).not.toHaveBeenCalled();
  expect(host.textContent).toContain("会议室");
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const update = [...host.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
    .find((button) => button.textContent === "更新整部剧本");
  expect(update).toBeDefined();
  await act(async () => {
    update?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const sections = playableStoryTreeSections(save.mock.calls[0]![1]);
  expect(sections.find((section) => section.title === "会议室")).toMatchObject({
    sourceRemoved: true, canvasNodeId: "canvas-first",
  });
  expect(sections.find((section) => section.title === "旧书店")?.sourceRemoved).toBeUndefined();
});

it("keeps the update-nodes action wired to canvas synchronization", async () => {
  const sync = vi.spyOn(api, "syncPlayableStoryTree").mockResolvedValue({
    applied: true,
    tree,
    revision: "revision-2",
    addedNodes: 0,
    updatedNodes: 3,
    pendingLinks: 0,
    confirmations: [],
  });
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree,
    revision: "revision-1",
  });
  const onCanvasSyncComplete = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
        onCanvasSyncComplete,
      }),
    );
    await Promise.resolve();
  });

  const updateButton = host.querySelector<HTMLButtonElement>(
    '.story-tree-tree-footer [aria-label="更新节点"]',
  );
  expect(updateButton?.disabled).toBe(false);
  await act(async () => {
    updateButton?.click();
    await Promise.resolve();
  });

  expect(sync).toHaveBeenCalledWith(
    "project-1",
    tree,
    "revision-1",
    false,
    "update",
  );
  expect(onCanvasSyncComplete).toHaveBeenCalledWith("update");
});

it("offers canvas synchronization after saving full screenplay changes", async () => {
  const sourceText = "第1集：第一集\n1-1 初遇\n旧正文。";
  const screenplayTree = parseScreenplayText(
    sourceText.split("\n"),
    "screenplay.txt",
  ).tree;
  screenplayTree.source = {
    fileName: "screenplay.txt",
    fingerprint: fingerprint(sourceText),
    screenplayText: sourceText,
  };
  const save = vi.spyOn(api, "savePlayableStoryTree").mockImplementation(
    async (_projectId, nextTree) => ({ tree: nextTree, revision: "revision-2" }),
  );
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: screenplayTree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, {
      projectId: "project-1",
      visible: true,
    }));
    await Promise.resolve();
  });
  const open = [...host.querySelectorAll<HTMLButtonElement>("button")]
    .find((button) => button.textContent?.includes("编辑完整剧本"));
  await act(async () => open?.click());
  const textarea = document.querySelector<HTMLTextAreaElement>(
    ".screenplay-full-editor textarea",
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!
      .set!.call(textarea, "第1集：第一集\n1-1 初遇\n更新正文。");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const preview = [...document.querySelectorAll<HTMLButtonElement>(
    ".screenplay-full-editor button",
  )].find((button) => button.textContent?.includes("预览剧本变更"));
  await act(async () => preview?.click());
  const apply = [...document.querySelectorAll<HTMLButtonElement>(
    ".screenplay-full-editor button",
  )].find((button) => button.textContent?.includes("确认并保存"));
  await act(async () => {
    apply?.click();
    await Promise.resolve();
  });

  expect(save).toHaveBeenCalledOnce();
  expect(host.querySelector(".story-tree-sync-notice")?.textContent)
    .toContain("完整剧本和剧情树已保存");
  expect(host.querySelector(".story-tree-sync-notice button")?.textContent)
    .toBe("更新画布节点");
});

it("keeps the canvas sync prompt visible when auto-analysis runs after saving full screenplay changes", async () => {
  const sourceText = "第1集：第一集\n1-1 初遇\n旧正文。";
  const screenplayTree = parseScreenplayText(
    sourceText.split("\n"),
    "screenplay.txt",
  ).tree;
  screenplayTree.source = {
    fileName: "screenplay.txt",
    fingerprint: fingerprint(sourceText),
    screenplayText: sourceText,
  };
  screenplayTree.overview = {
    sourceFingerprint: screenplayOverviewFingerprint(screenplayTree),
    world: "测试世界",
    outline: "测试大纲",
    characters: [],
    props: [],
  };
  vi.spyOn(api, "savePlayableStoryTree").mockImplementation(
    async (_projectId, nextTree) => ({ tree: nextTree, revision: "revision-2" }),
  );
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: screenplayTree,
    revision: "revision-1",
  });
  vi.spyOn(canvasApi, "generateCanvasText").mockResolvedValue({
    model: { provider: "test", id: "model" },
    text: JSON.stringify({ world: "新世界", outline: "新大纲", characters: [], props: [] }),
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(createElement(PlayableStoryTreePanel, {
      projectId: "project-1",
      visible: true,
      model: { provider: "test", id: "model" },
    }));
    await Promise.resolve();
  });
  const open = [...host.querySelectorAll<HTMLButtonElement>("button")]
    .find((button) => button.textContent?.includes("编辑完整剧本"));
  await act(async () => open?.click());
  const textarea = document.querySelector<HTMLTextAreaElement>(
    ".screenplay-full-editor textarea",
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!
      .set!.call(textarea, "第1集：第一集\n1-1 初遇\n更新正文。");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const preview = [...document.querySelectorAll<HTMLButtonElement>(
    ".screenplay-full-editor button",
  )].find((button) => button.textContent?.includes("预览剧本变更"));
  await act(async () => preview?.click());
  const apply = [...document.querySelectorAll<HTMLButtonElement>(
    ".screenplay-full-editor button",
  )].find((button) => button.textContent?.includes("确认并保存"));
  await act(async () => {
    apply?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  const syncNotice = host.querySelector(".story-tree-sync-notice");
  expect(syncNotice?.textContent).toContain("完整剧本和剧情树已保存");
  const syncButton = syncNotice?.querySelector<HTMLButtonElement>("button");
  expect(syncButton?.textContent).toBe("更新画布节点");
  expect(syncButton?.disabled).toBe(false);
});

it("shows screenplay editing and AI writing controls in the scene editor", async () => {
  const characterTree = structuredClone(tree);
  const section = characterTree.chapters[0]!.episodes[0]!.sections[0]!;
  section.sourceSnapshot.heading = "1-1 木屋 人物：苏尘、九儿姐";
  section.scriptText = "苏尘：你来了\n九儿姐：嗯。";
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: characterTree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  await openScreenplayEditor();
  const editor = host.querySelector<HTMLElement>(
    '[data-testid="story-tree-section-editor"]',
  );
  expect(editor?.classList.contains("is-screenplay-only")).toBe(true);
  expect(editor?.querySelector(".story-tree-section-characters")).toBeNull();
  expect(editor?.querySelector(".story-tree-section-operation")).toBeNull();
  expect(editor?.querySelector(".story-tree-beat-editor")).toBeNull();
  expect(editor?.querySelector('input')).toBeNull();
  expect(editor?.querySelector('select')?.value).toBe("draft");
  expect(
    editor?.querySelector(
      'textarea[aria-label="剧本写作要求"]',
    ),
  ).not.toBeNull();
  expect(editor?.textContent).toContain("生成草稿");
  expect(editor?.querySelector("textarea")?.getAttribute("aria-label")).toBe(
    "剧本原文",
  );
});

it("edits screenplay text and refreshes parsed beats and affection rules", async () => {
  const affectionTree = structuredClone(tree);
  const section = affectionTree.chapters[0]!.episodes[0]!.sections[0]! as
    PlayableStoryTree["chapters"][number]["episodes"][number]["sections"][number];
  section.beats[0] = {
    ...section.beats[0]!,
    kind: "state",
    text: "林青好感度增加2",
    affection: {
      characterId: "affection_林青",
      characterName: "林青",
      delta: 2,
      trigger: "scene-enter",
      sourceText: "林青好感度增加2",
    },
  };
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: affectionTree,
    revision: "revision-1",
  });
  const save = vi.spyOn(api, "savePlayableStoryTree").mockImplementation(
    async (_projectId, nextTree) => ({
      tree: nextTree,
      revision: "revision-2",
    }),
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  expect(
    host.querySelector(
      '.story-tree-episode > summary .story-tree-affection-marker',
    ),
  ).toBeNull();
  expect(host.querySelector(".story-tree-episode-affection")).toBeNull();

  await openScreenplayEditor();
  const editor = host.querySelector<HTMLElement>(
    '[data-testid="story-tree-section-editor"]',
  );
  expect(editor).not.toBeNull();
  expect(editor!.querySelector(".story-tree-section-characters")).toBeNull();
  expect(editor!.querySelector(".story-tree-beat-editor")).toBeNull();
  const screenplay = editor!.querySelector<HTMLTextAreaElement>("textarea");
  expect(screenplay).not.toBeNull();
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  setValue?.call(screenplay, "林青：新的剧本文字");
  await act(async () => {
    screenplay?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(host.textContent).toContain("新的剧本文字");

  const saveButton = [...host.querySelectorAll<HTMLButtonElement>("button")]
    .find((button) => button.getAttribute("aria-label") === "保存剧情树");
  await act(async () => {
    saveButton?.click();
    await Promise.resolve();
  });
  expect(save).toHaveBeenCalledWith("project-1", expect.anything(), "revision-1");
  expect(
    save.mock.calls[0]?.[1].chapters[0]?.episodes[0]?.sections[0]?.scriptText,
  ).toBe("林青：新的剧本文字");
  expect(
    save.mock.calls[0]?.[1].chapters[0]?.episodes[0]?.sections[0]?.beats[0]
      ?.text,
  ).toBe("林青：新的剧本文字");
  expect(
    save.mock.calls[0]?.[1].chapters[0]?.episodes[0]?.sections[0]?.beats[0]
      ?.kind,
  ).toBe("plot");
  expect(
    save.mock.calls[0]?.[1].chapters[0]?.episodes[0]?.sections[0]
      ?.affectionChanges,
  ).toBeUndefined();
});

it("allows unrelated edits to legacy duplicates and blocks another repeated choice", async () => {
  const editedTree = structuredClone(tree) as PlayableStoryTree;
  const section = editedTree.chapters[0]!.episodes[0]!.sections[0]!;
  section.scriptText = "选项一：推门\n选项二：推门";
  section.sourceSnapshot.body = section.scriptText;
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: editedTree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  await openScreenplayEditor();
  const screenplay = host.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="剧本原文"]',
  )!;
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  const unrelatedEdit = `${section.scriptText}\n▲门外传来脚步声。`;
  await act(async () => {
    setValue?.call(screenplay, unrelatedEdit);
    screenplay.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(screenplay.value).toBe(unrelatedEdit);

  await act(async () => {
    setValue?.call(screenplay, `${unrelatedEdit}\n选项三：推门`);
    screenplay.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(screenplay.value).toBe(unrelatedEdit);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("推门");
});

it("rejects an AI draft with a newly repeated choice while preserving the draft preview", async () => {
  const writingTree = structuredClone(tree) as PlayableStoryTree;
  const section = writingTree.chapters[0]!.episodes[0]!.sections[0]!;
  section.scriptText = "主角发现一封信";
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: writingTree,
    revision: "revision-1",
  });
  vi.spyOn(api, "writePlayableScreenplaySection").mockResolvedValue({
    sectionId: section.id,
    baseScriptText: section.scriptText,
    scriptText: "选项一：推门\n选项二：推门",
    beats: [
      { id: "choice-1", kind: "choice", text: "选项一：推门" },
      { id: "choice-2", kind: "choice", text: "选项二：推门" },
    ],
    detectedChoices: 2,
    detectedOperations: 0,
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });
  await openScreenplayEditor();
  const editor = host.querySelector<HTMLElement>(
    '[data-testid="story-tree-section-editor"]',
  )!;
  const instruction = editor.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="剧本写作要求"]',
  )!;
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  await act(async () => {
    setValue?.call(instruction, "设置两个选项");
    instruction.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    editor.querySelector<HTMLButtonElement>(".story-tree-screenplay-write")?.click();
    await Promise.resolve();
  });
  await act(async () => {
    editor
      .querySelector<HTMLButtonElement>(".story-tree-screenplay-draft .is-primary")
      ?.click();
  });

  expect(
    editor.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="剧本原文"]',
    )?.value,
  ).toBe(section.scriptText);
  expect(editor.querySelector(".story-tree-screenplay-draft")).not.toBeNull();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("推门");
});

it("downloads the full story tree screenplay as Word and TXT", async () => {
  const download = vi
    .spyOn(libraryAssets, "downloadAssetBlob")
    .mockImplementation(() => {});
  const exportWord = vi
    .spyOn(api, "exportPlayableStoryTreeWord")
    .mockResolvedValue(new Blob(["PK"], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }));
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const downloadButton = host.querySelector<HTMLButtonElement>(
    '.story-tree-chapter-footer [aria-label="下载剧本"]',
  );
  await act(async () => downloadButton?.click());
  expect(host.querySelector('[role="menu"][aria-label="下载剧本"]'))
    .not.toBeNull();
  await act(async () => {
    host
      ?.querySelector<HTMLButtonElement>(
        '.story-tree-chapter-footer [aria-label="下载 TXT"]',
      )
      ?.click();
  });
  expect(download).toHaveBeenCalledWith(expect.any(Blob), "剧情树剧本.txt");
  expect(await download.mock.calls[0]![0].text()).toContain("第1篇章，第一篇章");

  await act(async () => downloadButton?.click());
  await act(async () => {
    host
      ?.querySelector<HTMLButtonElement>(
        '.story-tree-chapter-footer [aria-label="下载 Word"]',
      )
      ?.click();
    await Promise.resolve();
  });
  expect(exportWord).toHaveBeenCalledWith("project-1", tree);
  expect(download).toHaveBeenLastCalledWith(
    expect.any(Blob),
    "剧情树剧本.docx",
  );
});

it("restores a pending AI scene without changing the original after remount", async () => {
  const original = tree.chapters[0]!.episodes[0]!.sections[0]!;
  const key = "screenplay-section-draft:restore-scene";
  const draft = { sectionId: original.id, baseScriptText: original.scriptText, scriptText: "尚未采纳的对白",
    beats: [], detectedChoices: 0, detectedOperations: 0 };
  localStorage.setItem(key, JSON.stringify(draft));
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({ tree: structuredClone(tree) as PlayableStoryTree, revision: "revision-1" });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  try {
    await act(async () => root?.render(createElement(PlayableStoryTreePanel, { projectId: "restore-scene", visible: true })));
    expect(host.querySelector(".story-tree-screenplay-draft pre")?.textContent).toBe(draft.scriptText);
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="剧本原文"]')?.value).toBe(original.scriptText);
  } finally { localStorage.removeItem(key); }
});

it("keeps an AI screenplay draft separate until the author adopts it", async () => {
  const writingTree = structuredClone(tree) as PlayableStoryTree;
  writingTree.chapters[0]!.episodes[0]!.sections[0]!.scriptText =
    "主角发现一封信";
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: writingTree,
    revision: "revision-1",
  });
  const draft = {
    sectionId: "scene-1",
    baseScriptText: "主角发现一封信",
    scriptText:
      "【操作：长按】门锁\n选项一：当场拆穿\n选项二：默默离开",
    beats: [
      { id: "scene-1-beat-1", kind: "operation" as const, text: "【操作：长按】门锁" },
      { id: "scene-1-beat-2", kind: "choice" as const, text: "选项一：当场拆穿" },
      { id: "scene-1-beat-3", kind: "choice" as const, text: "选项二：默默离开" },
    ],
    detectedChoices: 2,
    detectedOperations: 1,
  };
  const write = vi
    .spyOn(api, "writePlayableScreenplaySection")
    .mockResolvedValue(draft);
  const save = vi.spyOn(api, "savePlayableStoryTree").mockImplementation(
    async (_projectId, nextTree) => ({
      tree: nextTree,
      revision: "revision-2",
    }),
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  await openScreenplayEditor();
  const editor = host.querySelector<HTMLElement>(
    '[data-testid="story-tree-section-editor"]',
  )!;
  const instruction = editor.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="剧本写作要求"]',
  )!;
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  await act(async () => {
    setValue?.call(instruction, "写一个带长按操作和两个选项的冲突场景");
    instruction.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    editor
      .querySelector<HTMLButtonElement>(".story-tree-screenplay-write")
      ?.click();
    await Promise.resolve();
  });

  expect(write).toHaveBeenCalledWith(
    "project-1",
    expect.anything(),
    "revision-1",
    "scene-1",
    "draft",
    "写一个带长按操作和两个选项的冲突场景",
    undefined,
  );
  expect(editor.querySelector(".story-tree-screenplay-draft pre")?.textContent)
    .toBe(draft.scriptText);
  expect(editor.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="剧本原文"]',
  )?.value).toBe("主角发现一封信");
  expect(save).not.toHaveBeenCalled();

  await act(async () => {
    editor
      .querySelector<HTMLButtonElement>(".story-tree-screenplay-draft .is-primary")
      ?.click();
  });
  expect(editor.querySelector(".story-tree-screenplay-draft")).toBeNull();
  expect(editor.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="剧本原文"]',
  )?.value).toBe(draft.scriptText);

  await act(async () => {
    host
      ?.querySelector<HTMLButtonElement>('.story-tree-chapter-footer [aria-label="保存剧情树"]')
      ?.click();
    await Promise.resolve();
  });
  const savedSection = save.mock.calls[0]?.[1].chapters[0]?.episodes[0]?.sections[0];
  expect(savedSection?.beats.map((beat) => beat.kind)).toEqual([
    "operation",
    "choice",
    "choice",
  ]);
  expect(savedSection?.scriptText).toBe(draft.scriptText);
});

it("keeps screenplay import without duplicating AI creation beside chat", async () => {
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: { version: 1, chapters: [], links: [] },
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const actions = host.querySelectorAll(".story-tree-empty button");
  expect(actions).toHaveLength(1);
  expect(actions[0]?.textContent).toContain("导入剧本");
  expect(host.textContent).not.toContain("AI 从需求创作");
  expect(host.querySelectorAll('input[type="file"][accept=".docx,.txt"]'))
    .toHaveLength(1);
});

it("refreshes the story tree after a completed chat creation", async () => {
  const createdTree = structuredClone(tree) as PlayableStoryTree;
  createdTree.chapters[0]!.title = "聊天生成篇章";
  const getTree = vi
    .spyOn(api, "getPlayableStoryTree")
    .mockResolvedValueOnce({
      tree: { version: 1, chapters: [], links: [] },
      revision: "revision-1",
    })
    .mockResolvedValueOnce({
      tree: createdTree,
      revision: "revision-created",
    });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
        refreshRevision: 0,
      }),
    );
    await Promise.resolve();
  });
  expect(host.textContent).not.toContain("聊天生成篇章");
  await openScreenplayAnalysis();

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
        refreshRevision: 1,
        screenplaySaveId: "new-screenplay",
      }),
    );
    await Promise.resolve();
  });

  expect(getTree).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain("聊天生成篇章");
  expect(host.querySelector(".story-tree-chapters-pane.is-analysis-page")).toBeNull();
});

it("loads the full creation review from the chat result reference", async () => {
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: { version: 1, chapters: [], links: [] },
    revision: "revision-created",
  });
  vi.spyOn(api, "getPlayableStoryCreationMaterials").mockResolvedValue({
    materials: {
      sourceNovel: "一封旧信揭开了沉睡多年的秘密。",
      sourceFileName: "AI创作小说.txt",
      outline: "女主循着旧信查明家族往事。",
      branchPointCount: 1,
      branchCount: 2,
      characters: [
        { name: "林夏", role: "主角", description: "回乡调查的记者。" },
      ],
    },
    savedFiles: {
      novel: "editor/creations/creation-1/source-novel.md",
      storyBible: "editor/creations/creation-1/story-bible.json",
    },
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
        creationId: "2edb0608-7c31-42b8-977d-59857f29f8a5",
      }),
    );
    await Promise.resolve();
  });

  expect(host.textContent).toContain("editor/creations/creation-1/source-novel.md");
  expect(host.textContent).toContain("女主循着旧信查明家族往事。");
  expect(host.textContent).toContain("林夏");
  expect(host.textContent).toContain("一封旧信揭开了沉睡多年的秘密。");
});

it("keeps unsaved story-tree edits when a chat refresh arrives", async () => {
  const getTree = vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
        refreshRevision: 0,
      }),
    );
    await Promise.resolve();
  });

  await openScreenplayEditor();
  const screenplay = host.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="剧本原文"]',
  )!;
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  await act(async () => {
    setValue?.call(screenplay, "保留未保存的编辑");
    screenplay.dispatchEvent(new Event("input", { bubbles: true }));
  });

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
        refreshRevision: 1,
      }),
    );
    await Promise.resolve();
  });

  expect(getTree).toHaveBeenCalledTimes(1);
  expect(
    host.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="剧本原文"]',
    )?.value,
  ).toBe("保留未保存的编辑");
});

it("shows suggested routes without per-route confirmation controls", async () => {
  const suggestedTree: PlayableStoryTree = structuredClone(tree);
  suggestedTree.chapters[0]!.episodes[0]!.sections[1]!.kind = "scene";
  suggestedTree.links[0]!.status = "suggested";
  suggestedTree.links[0]!.sourceSnapshot = {
    fromSectionId: suggestedTree.links[0]!.fromSectionId,
    toSectionId: suggestedTree.links[0]!.toSectionId,
    label: suggestedTree.links[0]!.label,
    status: "suggested",
  };
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: suggestedTree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  expect(host.querySelector(".story-tree-route-confirm")).toBeNull();
  expect(host.querySelector(".is-pending-route")).toBeNull();
  expect(host.textContent).toContain("分支后果");
  expect(host.textContent).not.toContain("确认连线");
  expect(host.textContent).not.toContain("待确认");
});

it("allows video matching when generated routes still need human review", async () => {
  const suggestedTree = readyStoryTree();
  suggestedTree.links.forEach((link) => {
    link.status = "suggested";
  });
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: suggestedTree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  expect(host.querySelector(".story-tree-sync-status")).toBeNull();
  expect(host.querySelector(".story-tree-confirm-all-routes")).toBeNull();
  expect(
    host.querySelector(".story-tree-outline-pane .story-tree-warning.is-error"),
  ).toBeNull();
  expect(host.querySelector(".story-tree-route-confirm")).toBeNull();
  expect(host.querySelector(".is-pending-route")).toBeNull();
  expect(
    host.querySelector<HTMLButtonElement>(
      '.story-tree-tree-footer [aria-label="匹配对应视频"]',
    )?.disabled,
  ).toBe(false);
});

it("hides route summaries but still blocks video matching for incomplete routes", async () => {
  const incompleteTree = readyStoryTree();
  incompleteTree.links = incompleteTree.links.filter(
    (link) => link.id !== "link-2",
  );
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: incompleteTree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  expect(host.querySelector(".story-tree-sync-status")).toBeNull();
  expect(host.querySelector(".story-tree-incomplete-route-action")).toBeNull();
  const matchButton = host.querySelector<HTMLButtonElement>(
    '.story-tree-tree-footer [aria-label="匹配对应视频"]',
  );
  expect(matchButton?.disabled).toBe(true);
  expect(matchButton?.title).toContain("请先补全剧情树中缺少的场景去向");
});

it("does not show a global warning for suggested routes", async () => {
  const suggestedTree: PlayableStoryTree = structuredClone(tree);
  suggestedTree.links[0]!.status = "suggested";
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: suggestedTree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  expect(
    host.querySelector(".story-tree-outline-pane .story-tree-warning"),
  ).toBeNull();
  expect(host.querySelector(".story-tree-episode-warning")).toBeNull();
});

it("removes the unnamed chapter warning after its name is corrected", async () => {
  const unnamedTree: PlayableStoryTree = structuredClone(tree);
  unnamedTree.chapters[0]!.title = "待命名篇章";
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: unnamedTree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const unnamedWarning = [...host.querySelectorAll<HTMLButtonElement>(
    ".story-tree-warning",
  )].find((button) => button.textContent?.includes("篇章边界"));
  expect(unnamedWarning).toBeTruthy();
  await act(async () => unnamedWarning?.click());
  const input = host.querySelector<HTMLInputElement>(
    '.story-tree-chapter-summary input[aria-label="编辑篇章名称"]',
  );
  expect(input).toBeTruthy();
  await act(async () => {
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setValue?.call(input, "第一篇章");
    input?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => input?.blur());

  expect(
    [...host.querySelectorAll(".story-tree-warning")].some((button) =>
      button.textContent?.includes("篇章边界"),
    ),
  ).toBe(false);
});

it("shows authored choice text instead of a generic next-episode route", async () => {
  const choiceTree: PlayableStoryTree = structuredClone(tree);
  const source = choiceTree.chapters[0]!.episodes[0]!.sections[0]!;
  const firstTarget = choiceTree.chapters[0]!.episodes[0]!.sections[1]!;
  const secondTarget = choiceTree.chapters[0]!.episodes[1]!.sections[0]!;
  const thirdTarget = structuredClone(secondTarget);
  thirdTarget.id = "scene-4";
  thirdTarget.sceneNumber = 2;
  thirdTarget.title = "C分支";
  choiceTree.chapters[0]!.episodes[1]!.sections.push(thirdTarget);
  firstTarget.title = "当场拆穿";
  source.beats = [
    { id: "choice-a", kind: "choice", text: "选项一：【当场拆穿】" },
    { id: "choice-b", kind: "choice", text: "选项二：【默默离开】" },
    { id: "choice-c", kind: "choice", text: "选项三：【以身入局】" },
  ];
  choiceTree.links = [
    {
      id: "choice-route-a",
      fromSectionId: source.id,
      toSectionId: firstTarget.id,
      label: "下一集",
      status: "suggested",
    },
    {
      id: "choice-route-b",
      fromSectionId: source.id,
      toSectionId: secondTarget.id,
      label: "默默离开",
      status: "suggested",
    },
    {
      id: "choice-route-c",
      fromSectionId: source.id,
      toSectionId: thirdTarget.id,
      label: "C分支",
      status: "suggested",
    },
  ];
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: choiceTree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const outlineText = host.querySelector(".story-tree-outline")?.textContent;
  expect(outlineText).toContain("A_当场拆穿");
  expect(outlineText).toContain("B_默默离开");
  expect(outlineText).toContain("C_以身入局");
  expect(outlineText).not.toContain("A_下一集");
});

it("aligns episode row actions and detaches linked scenes when deleting an episode", async () => {
  const treeWithCanvasScene = structuredClone(tree);
  Object.assign(
    treeWithCanvasScene.chapters[0]!.episodes[0]!.sections[0]!,
    { canvasNodeId: "canvas-scene-1" },
  );
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: treeWithCanvasScene,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const firstEpisode = host.querySelector(".story-tree-episode > summary")!;
  expect(firstEpisode.querySelector("small")?.textContent).toBe("2");
  expect(
    [...firstEpisode.querySelectorAll("button")].map((button) =>
      button.getAttribute("aria-label"),
    ),
  ).toEqual(["编辑集数名称", "删除集数"]);
  expect(
    [
      ...firstEpisode.querySelector(".story-tree-inline-name-editor")!.children,
    ]
      .filter((child) =>
        child.matches(
          ".story-tree-inline-name-display, .story-tree-row-count, .story-tree-inline-name-edit",
        ),
      )
      .map((child) =>
        child.classList.contains("story-tree-row-count")
          ? "count"
          : child.classList.contains("story-tree-inline-name-edit")
            ? "edit"
            : "name",
      ),
  ).toEqual(["name", "count", "edit"]);

  await act(async () => {
    firstEpisode
      .querySelector<HTMLButtonElement>('[aria-label="删除集数"]')
      ?.click();
  });

  expect(host.querySelectorAll(".story-tree-episode")).toHaveLength(1);
  expect(host.textContent).toContain("待解绑的画布节点");
  expect(host.textContent).toContain("初遇");
  expect(host.querySelector(".story-tree-sync-status")).toBeNull();
});

it("adds a scene delete action and detaches its linked canvas node", async () => {
  const treeWithCanvasScene = structuredClone(tree);
  Object.assign(
    treeWithCanvasScene.chapters[0]!.episodes[0]!.sections[0]!,
    { canvasNodeId: "canvas-scene-1" },
  );
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: treeWithCanvasScene,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const firstScene = host.querySelector(".story-tree-section-entry")!;
  const firstSceneRow = firstScene.querySelector(".story-tree-section-row")!;
  expect(
    [...firstSceneRow.children]
      .filter((child) =>
        child.matches(".story-tree-inline-name-editor, .story-tree-row-delete"),
      )
      .map((child) =>
        child.classList.contains("story-tree-row-delete")
          ? "delete"
          : "name",
      ),
  ).toEqual(["name", "delete"]);
  expect(
    [
      ...firstScene.querySelector(".story-tree-inline-name-editor")!.children,
    ]
      .filter((child) =>
        child.matches(
          ".story-tree-section-select, .story-tree-row-count, .story-tree-inline-name-edit",
        ),
      )
      .map((child) =>
        child.classList.contains("story-tree-row-count")
          ? "count"
          : child.classList.contains("story-tree-inline-name-edit")
            ? "edit"
            : "name",
      ),
  ).toEqual(["name", "edit", "count"]);

  await act(async () => {
    firstScene
      .querySelector<HTMLButtonElement>('[aria-label="从剧情树移除场景"]')
      ?.click();
  });

  expect(host.querySelectorAll(".story-tree-section-entry")).toHaveLength(2);
  expect(host.querySelectorAll(".story-tree-detached-scenes > div")).toHaveLength(
    1,
  );
  expect(host.querySelector(".story-tree-detached-scenes")?.textContent).toContain(
    "初遇",
  );
  expect(host.querySelector(".story-tree-sync-status")).toBeNull();
});

it("explains when there are no scenes to generate", async () => {
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: { version: 1, chapters: [], links: [] },
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const generateButton = host.querySelector<HTMLButtonElement>(
    '.story-tree-tree-footer [aria-label="生成节点"]',
  );
  expect(generateButton?.disabled).toBe(false);
  await act(async () => generateButton?.click());

  expect(host.querySelector(".story-tree-notice")?.textContent).toContain(
    "还没有场景",
  );
});

it("explains when all story-tree scenes already have canvas nodes", async () => {
  const generatedTree: PlayableStoryTree = structuredClone(tree);
  generatedTree.chapters.forEach((chapter) =>
    chapter.episodes.forEach((episode) =>
      episode.sections.forEach((section, index) => {
        section.canvasNodeId = `canvas-node-${index}`;
      }),
    ),
  );
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: generatedTree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const generateButton = host.querySelector<HTMLButtonElement>(
    '.story-tree-tree-footer [aria-label="生成节点"]',
  );
  expect(generateButton?.disabled).toBe(false);
  await act(async () => generateButton?.click());

  expect(host.querySelector(".story-tree-notice")?.textContent).toContain(
    "都已生成",
  );
});

it("treats deleted canvas nodes as pending generation", async () => {
  const previouslyLinkedTree: PlayableStoryTree = structuredClone(tree);
  previouslyLinkedTree.chapters.forEach((chapter, chapterIndex) =>
    chapter.episodes.forEach((episode, episodeIndex) =>
      episode.sections.forEach((section, sectionIndex) => {
        section.canvasNodeId = `old-node-${chapterIndex}-${episodeIndex}-${sectionIndex}`;
      }),
    ),
  );
  const existingCanvasNodeIds = previouslyLinkedTree.chapters.flatMap((chapter) =>
    chapter.episodes.flatMap((episode) =>
      episode.sections.map((section) => section.canvasNodeId!),
    ),
  );
  const sync = vi.spyOn(api, "syncPlayableStoryTree").mockResolvedValue({
    applied: true,
    tree: previouslyLinkedTree,
    revision: "revision-2",
    addedNodes: 3,
    updatedNodes: 0,
    pendingLinks: 0,
    confirmations: [],
  });
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: previouslyLinkedTree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
        canvasNodeIds: existingCanvasNodeIds,
      }),
    );
    await Promise.resolve();
  });

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
        canvasNodeIds: [],
      }),
    );
  });

  expect(host.querySelector(".story-tree-sync-status")).toBeNull();
  const generateButton = host.querySelector<HTMLButtonElement>(
    '.story-tree-tree-footer [aria-label="生成节点"]',
  );
  await act(async () => {
    generateButton?.click();
    await Promise.resolve();
  });

  expect(sync).toHaveBeenCalledWith(
    "project-1",
    previouslyLinkedTree,
    "revision-1",
    false,
    "generate",
  );
  expect(host.querySelector(".story-tree-generation-preview")).toBeNull();
});

it("selects a story scene locally without opening its parents", async () => {
  const linkedTree: PlayableStoryTree = structuredClone(tree);
  linkedTree.chapters[0]!.episodes[0]!.sections[1]!.canvasNodeId = "canvas-scene-2";
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: linkedTree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
        canvasNodeIds: ["canvas-scene-2"],
      }),
    );
    await Promise.resolve();
  });

  const chapter = host.querySelector<HTMLDetailsElement>(
    ".story-tree-chapter-list > details",
  );
  const episode = chapter?.querySelector<HTMLDetailsElement>(
    ".story-tree-episode",
  );
  if (episode?.open)
    await act(async () => episode.querySelector("summary")?.click());
  if (chapter?.open)
    await act(async () => chapter.querySelector("summary")?.click());

  const scene = [...host.querySelectorAll<HTMLButtonElement>(
    ".story-tree-outline-scene",
  )].find((button) => button.textContent?.includes("分支后果"));
  await act(async () => scene?.click());

  expect(
    host.querySelector('.story-tree-section-select.is-selected[title="分支后果"]'),
  ).not.toBeNull();
  expect(chapter?.open).toBe(false);
  expect(episode?.open).toBe(false);
});

it("does not select a story scene when the matching canvas node is selected", async () => {
  const linkedTree: PlayableStoryTree = structuredClone(tree);
  linkedTree.chapters[0]!.episodes[0]!.sections[1]!.canvasNodeId =
    "canvas-scene-2";
  const scrollIntoView = vi.fn();
  scrollIntoViewDescriptor = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "scrollIntoView",
  );
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: scrollIntoView,
  });
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: linkedTree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const episodeHeading = host.querySelector<HTMLButtonElement>(
    ".story-tree-outline-heading.is-episode",
  );
  const branchHeading = host.querySelector<HTMLButtonElement>(
    ".story-tree-outline-heading.is-branch-group",
  );
  expect(episodeHeading?.getAttribute("aria-expanded")).toBe("true");
  expect(branchHeading?.getAttribute("aria-expanded")).toBe("true");
  await act(async () => branchHeading?.click());
  await act(async () => episodeHeading?.click());
  expect(episodeHeading?.getAttribute("aria-expanded")).toBe("false");
  expect(branchHeading?.isConnected).toBe(false);

  const chapter = host.querySelector<HTMLDetailsElement>(
    ".story-tree-chapter-list > details",
  );
  const chapterEpisode = chapter?.querySelector<HTMLDetailsElement>(
    ".story-tree-episode",
  );
  await act(async () => chapterEpisode?.querySelector("summary")?.click());
  await act(async () => chapter?.querySelector("summary")?.click());
  expect(chapter?.open).toBe(false);
  expect(chapterEpisode?.open).toBe(false);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
        canvasNodeSelection: {
          sequence: 1,
          nodeId: "canvas-scene-2",
        },
      } as never),
    );
  });

  const selectedChapterScene = host.querySelector<HTMLButtonElement>(
    '.story-tree-section-select.is-selected[title="分支后果"]',
  );
  const collapsedEpisodeHeading = host.querySelector<HTMLButtonElement>(
    ".story-tree-outline-heading.is-episode",
  );
  const collapsedBranchHeading = host.querySelector<HTMLButtonElement>(
    ".story-tree-outline-heading.is-branch-group",
  );
  expect(selectedChapterScene).toBeNull();
  expect(collapsedEpisodeHeading?.getAttribute("aria-expanded")).toBe("false");
  expect(collapsedBranchHeading).toBeNull();
  expect(chapter?.open).toBe(false);
  expect(chapterEpisode?.open).toBe(false);
  expect(scrollIntoView).not.toHaveBeenCalled();
});

it("generates nodes without scanning or assigning videos", async () => {
  const beforeSync = vi.fn(async () => {});
  const canvasSyncComplete = vi.fn();
  const canvasSyncProgressChange = vi.fn();
  const assign = vi.spyOn(api, "assignPlayableStoryTreeVideos");
  const sync = vi.spyOn(api, "syncPlayableStoryTree").mockResolvedValue({
    applied: true,
    tree,
    revision: "revision-2",
    addedNodes: 3,
    updatedNodes: 0,
    pendingLinks: 0,
    confirmations: [],
  });
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
        onBeforeSync: beforeSync,
        onCanvasSyncComplete: canvasSyncComplete,
        onCanvasSyncProgressChange: canvasSyncProgressChange,
      }),
    );
    await Promise.resolve();
  });

  const generateButton = host.querySelector<HTMLButtonElement>(
    '.story-tree-tree-footer [aria-label="生成节点"]',
  );
  await act(async () => {
    generateButton?.click();
    await Promise.resolve();
  });

  expect(host.querySelector(".story-tree-generation-preview")).toBeNull();
  expect(sync).toHaveBeenCalledWith(
    "project-1",
    tree,
    "revision-1",
    false,
    "generate",
  );
  expect(api.listLibraryAssets).not.toHaveBeenCalled();
  expect(assign).not.toHaveBeenCalled();
  expect(beforeSync).toHaveBeenCalledOnce();
  expect(beforeSync.mock.invocationCallOrder[0]).toBeLessThan(
    sync.mock.invocationCallOrder[0]!,
  );
  expect(canvasSyncComplete).toHaveBeenCalledOnce();
  expect(canvasSyncProgressChange.mock.calls).toEqual([
    ["generate"],
    [undefined],
  ]);
  expect(host.querySelector(".story-tree-notice")?.textContent).toContain(
    "已生成 3 个画布节点",
  );
});

it("matches unique videos after every node exists and routes are complete", async () => {
  const readyTree = readyStoryTree();
  const endingSection = readyTree.chapters[0]!.episodes[1]!.sections[0]!;
  endingSection.kind = "scene";
  const nodeIds = readyTree.chapters.flatMap((chapter) =>
    chapter.episodes.flatMap((episode) =>
      episode.sections.map((section) => section.canvasNodeId!),
    ),
  );
  const beforeSync = vi.fn(async () => {});
  const canvasSyncComplete = vi.fn();
  const progress = vi.fn();
  const sync = vi.spyOn(api, "syncPlayableStoryTree");
  const assign = vi.spyOn(api, "assignPlayableStoryTreeVideos").mockResolvedValue({
    addedVideos: 1,
    skippedVideoAssignments: 0,
  });
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: readyTree,
    revision: "revision-1",
  });
  vi.spyOn(api, "listLibraryAssets").mockResolvedValue([]);
  const loadAssets = vi.spyOn(libraryAssets, "loadLibraryAssets").mockResolvedValue([
    {
      id: "video-first-scene",
      assetId: "video-first-scene",
      name: "序章_第1集_初遇.mp4",
      path: "序章_第1集_初遇.mp4",
      size: 1024,
      mediaType: "video",
      contentType: "video/mp4",
      createdAt: "2026-01-01T00:00:00.000Z",
      purpose: "asset",
      projects: [],
      referenceOnly: false,
    },
  ]);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
        canvasNodeIds: nodeIds,
        onBeforeSync: beforeSync,
        onCanvasSyncComplete: canvasSyncComplete,
        onCanvasSyncProgressChange: progress,
      }),
    );
    await Promise.resolve();
  });

  const matchButton = host.querySelector<HTMLButtonElement>(
    '.story-tree-tree-footer [aria-label="匹配对应视频"]',
  );
  expect(matchButton?.disabled).toBe(false);
  const endingRow = [...host.querySelectorAll<HTMLElement>(
    ".story-tree-outline-scene-row",
  )].find((row) => row.textContent?.includes("尾声"));
  expect(endingRow?.querySelector(".story-tree-outline-kind")?.textContent).toBe(
    "结局",
  );
  await act(async () => {
    matchButton?.click();
    await Promise.resolve();
  });

  expect(sync).not.toHaveBeenCalled();
  expect(loadAssets).toHaveBeenCalledOnce();
  expect(api.listLibraryAssets).not.toHaveBeenCalled();
  expect(assign).toHaveBeenCalledWith(
    "project-1",
    "revision-1",
    { "scene-1": "video-first-scene" },
  );
  expect(beforeSync).toHaveBeenCalledOnce();
  expect(canvasSyncComplete).toHaveBeenCalledWith("videos");
  expect(progress.mock.calls).toEqual([["videos"], [undefined]]);
  expect(host.querySelector(".story-tree-notice")?.textContent).toContain(
    "新增 1 个",
  );
  expect(host.querySelector(".story-tree-notice")?.textContent).toContain(
    "2 个场景没有匹配的视频",
  );
});

it("shows ambiguous video candidates and applies only the user's selections", async () => {
  const readyTree = readyStoryTree();
  const nodeIds = readyTree.chapters.flatMap((chapter) =>
    chapter.episodes.flatMap((episode) =>
      episode.sections.map((section) => section.canvasNodeId!),
    ),
  );
  const assign = vi.spyOn(api, "assignPlayableStoryTreeVideos").mockResolvedValue({
    addedVideos: 1,
    skippedVideoAssignments: 0,
  });
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree: readyTree,
    revision: "revision-1",
  });
  const loadAssets = vi.spyOn(libraryAssets, "loadLibraryAssets").mockResolvedValue([
    {
      id: "video-first-scene-a",
      assetId: "video-first-scene-a",
      name: "序章_第1集_初遇_镜头A.mp4",
      path: "序章_第1集_初遇_镜头A.mp4",
      size: 1024,
      mediaType: "video",
      contentType: "video/mp4",
      createdAt: "2026-01-01T00:00:00.000Z",
      purpose: "asset",
      projects: [],
      referenceOnly: false,
    },
    {
      id: "video-first-scene-b",
      assetId: "video-first-scene-b",
      name: "序章_第1集_初遇_镜头B.mp4",
      path: "序章_第1集_初遇_镜头B.mp4",
      size: 1024,
      mediaType: "video",
      contentType: "video/mp4",
      createdAt: "2026-01-01T00:00:00.000Z",
      purpose: "asset",
      projects: [],
      referenceOnly: false,
    },
  ]);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
        canvasNodeIds: nodeIds,
      }),
    );
    await Promise.resolve();
  });

  const matchButton = host.querySelector<HTMLButtonElement>(
    '.story-tree-tree-footer [aria-label="匹配对应视频"]',
  );
  await act(async () => {
    matchButton?.click();
    await Promise.resolve();
  });

  const candidateSelect = host.querySelector<HTMLSelectElement>(
    ".story-tree-video-match-candidates select",
  );
  await act(async () => {
    if (candidateSelect) {
      candidateSelect.value = "video-first-scene-a";
      candidateSelect.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  const confirm = host.querySelector<HTMLButtonElement>(
    ".story-tree-video-match-review footer .is-primary",
  );
  await act(async () => {
    confirm?.click();
    await Promise.resolve();
  });

  expect(loadAssets).toHaveBeenCalledOnce();
  expect(assign).toHaveBeenCalledOnce();
  expect(assign).toHaveBeenCalledWith(
    "project-1",
    "revision-1",
    { "scene-1": "video-first-scene-a" },
  );
  expect(api.listLibraryAssets).not.toHaveBeenCalled();
  expect(host.querySelector(".story-tree-notice")?.textContent).toContain(
    "视频匹配完成",
  );
});

it("shows a direct generation error when canvas synchronization fails", async () => {
  vi.spyOn(api, "syncPlayableStoryTree").mockRejectedValue(
    new Error("无法写入画布节点"),
  );
  vi.spyOn(api, "getPlayableStoryTree").mockResolvedValue({
    tree,
    revision: "revision-1",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      createElement(PlayableStoryTreePanel, {
        projectId: "project-1",
        visible: true,
      }),
    );
    await Promise.resolve();
  });

  const generateButton = host.querySelector<HTMLButtonElement>(
    '.story-tree-tree-footer [aria-label="生成节点"]',
  );
  await act(async () => {
    generateButton?.click();
    await Promise.resolve();
  });

  expect(host.querySelector('[role="alert"]')?.textContent).toContain(
    "无法写入画布节点",
  );
});
