import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/daemon/app.js";
import {
  parseScreenplayText,
  playableStoryTreeSections,
  reconcilePlayableStoryTree,
} from "../src/shared/playable-story-tree.js";

const apps: ReturnType<typeof createApp>[] = [];
const dataDirectories: string[] = [];
const storageFailure = vi.hoisted(() => ({
  enabled: false,
  beforeRename: undefined as (() => Promise<void>) | undefined,
}));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    rename: async (...args: Parameters<typeof actual.rename>) => {
      if (String(args[1]).endsWith("story-tree.json")) await storageFailure.beforeRename?.();
      if (storageFailure.enabled && String(args[1]).endsWith("story-tree.json")) {
        throw new Error("Simulated story tree write failure");
      }
      return actual.rename(...args);
    },
  };
});

afterEach(async () => {
  storageFailure.enabled = false;
  storageFailure.beforeRename = undefined;
  await Promise.all(apps.splice(0).map((app) => app.close()));
  await Promise.all(
    dataDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function snapshotWorkspaceFiles(workspace: string) {
  const files: Record<string, string> = {};
  for (const entry of await readdir(workspace, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    files[path.relative(workspace, file)] = (await readFile(file)).toString("base64");
  }
  return files;
}

type StoryTreeTestNode = {
  id: string;
  title: string;
  story?: { hidden?: boolean };
  signals: { id: string }[];
};

function isMainMenuNode(node: StoryTreeTestNode) {
  return (
    node.story?.hidden === true &&
    node.signals.some((signal) => signal.id === "start")
  );
}

describe("playable story tree API", () => {
  it("does not expose the removed manual story-tree analysis endpoint", async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), "story-tree-no-analysis-api-"));
    dataDirectories.push(dataDirectory);
    const app = createApp({ dataDirectory });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/projects/missing/playable/story-tree/analyze",
      payload: {},
    });

    expect(response.statusCode).toBe(404);
  });

  it("returns an AI screenplay draft without saving the source tree", async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), "story-screenplay-write-api-"));
    dataDirectories.push(dataDirectory);
    const model = {
      provider: "openai",
      id: "screenplay-test",
      name: "Screenplay Test",
      api: "openai-completions",
      baseUrl: "https://fixture.example/v1",
      reasoning: false,
      input: ["text"],
      contextWindow: 128_000,
      maxTokens: 8_000,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    };
    const completeSimple = vi.fn(async () => ({
      role: "assistant",
      content: [{
        type: "text",
        text: "【操作：长按】门把手\n选项一：推门进入\n选项二：转身离开",
      }],
      stopReason: "stop",
    }));
    const app = createApp({
      dataDirectory,
      createModelRuntime: async () =>
        ({
          getModel: () => model,
          hasConfiguredAuth: () => true,
          listCredentials: async () => [],
          registerProvider: () => {},
          unregisterProvider: () => {},
          completeSimple,
        }) as never,
    });
    apps.push(app);
    const project = (
      await app.inject({
        method: "POST",
        url: "/projects",
        payload: { name: "Screenplay Writer", type: "interactive-story" },
      })
    ).json();
    const url = `/projects/${project.id}/playable/story-tree`;
    const current = await app.inject({ method: "GET", url });
    const tree = parseScreenplayText(
      ["第1篇章，序章", "第1集", "1-1 木屋", "门锁正在晃动。"],
      "screenplay.txt",
    ).tree;
    const saved = await app.inject({
      method: "PUT",
      url,
      payload: { tree, revision: current.json().revision },
    });
    const wordExport = await app.inject({
      method: "POST",
      url: `${url}/export/word`,
      payload: { tree: saved.json().tree },
    });
    expect(wordExport.statusCode).toBe(200);
    expect(wordExport.headers["content-type"]).toContain(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    expect(wordExport.rawPayload.subarray(0, 2).toString()).toBe("PK");

    const response = await app.inject({
      method: "POST",
      url: `${url}/write`,
      payload: {
        tree: saved.json().tree,
        revision: saved.json().revision,
        sectionId: tree.chapters[0]!.episodes[0]!.sections[0]!.id,
        mode: "draft",
        instruction: "写出玩家需要长按门把手，并能选择推门或离开。",
        model: { provider: "openai", id: "screenplay-test" },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      sectionId: tree.chapters[0]!.episodes[0]!.sections[0]!.id,
      detectedChoices: 2,
      detectedOperations: 1,
      scriptText: "【操作：长按】门把手\n选项一：推门进入\n选项二：转身离开",
    });
    expect(completeSimple).toHaveBeenCalledOnce();
    expect((await app.inject({ method: "GET", url })).json().tree.chapters[0].episodes[0].sections[0].scriptText)
      .toBe("门锁正在晃动。");

    completeSimple.mockResolvedValueOnce({
      role: "assistant",
      content: [{
        type: "text",
        text: "选项一：推门\n选项二：推门",
      }],
      stopReason: "stop",
    });
    const duplicateResponse = await app.inject({
      method: "POST",
      url: `${url}/write`,
      payload: {
        tree: saved.json().tree,
        revision: saved.json().revision,
        sectionId: tree.chapters[0]!.episodes[0]!.sections[0]!.id,
        mode: "draft",
        instruction: "写出两个不同的选择。",
        model: { provider: "openai", id: "screenplay-test" },
      },
    });
    expect(duplicateResponse.statusCode).toBe(422);
    expect(duplicateResponse.json()).toEqual({
      error: "SCREENPLAY_DUPLICATE_TEXT",
    });
  });

  it("translates a complete screenplay without saving over the project", async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), "story-screenplay-translate-api-"));
    dataDirectories.push(dataDirectory);
    const model = {
      provider: "openai",
      id: "screenplay-translator-test",
      name: "Screenplay Translator Test",
      api: "openai-completions",
      baseUrl: "https://fixture.example/v1",
      reasoning: false,
      input: ["text"],
      contextWindow: 128_000,
      maxTokens: 8_000,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    };
    const completeSimple = vi.fn(async () => ({
      role: "assistant",
      content: [{
        type: "text",
        text: JSON.stringify({
          translatedText: "Episode 1\n1-1 Cabin\nShe opens the door.",
          reviewNotes: [],
        }),
      }],
      stopReason: "stop",
    }));
    const app = createApp({
      dataDirectory,
      createModelRuntime: async () =>
        ({
          getModel: () => model,
          hasConfiguredAuth: () => true,
          listCredentials: async () => [],
          registerProvider: () => {},
          unregisterProvider: () => {},
          completeSimple,
        }) as never,
    });
    apps.push(app);
    const project = (
      await app.inject({
        method: "POST",
        url: "/projects",
        payload: { name: "Screenplay Translator", type: "interactive-story" },
      })
    ).json();
    const sourceText = "第1集\n1-1 木屋\n她推开门。";

    const response = await app.inject({
      method: "POST",
      url: `/projects/${project.id}/playable/story-tree/translate`,
      payload: {
        direction: "zh-en",
        scriptText: sourceText,
        model: { provider: "openai", id: "screenplay-translator-test" },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      translatedText: "Episode 1\n1-1 Cabin\nShe opens the door.",
      reviewNotes: [],
    });
    expect(completeSimple).toHaveBeenCalledOnce();
    const screenplay = await app.inject({
      method: "GET",
      url: `/projects/${project.id}/playable/story-tree`,
    });
    expect(screenplay.json().tree).toBeUndefined();
  });

  it("creates a story tree from a brief, saves source materials locally, and leaves the canvas untouched", async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), "story-creation-api-"));
    dataDirectories.push(dataDirectory);
    const model = {
      provider: "openai",
      id: "story-creation-test",
      name: "Story Creation Test",
      api: "openai-completions",
      baseUrl: "https://fixture.example/v1",
      reasoning: false,
      input: ["text"],
      contextWindow: 128_000,
      maxTokens: 8_000,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    };
    const screenplay = [
      "第1篇章，序章",
      "第1集：归来",
      "1-1 木屋",
      "▲林夏推开木屋的门，看见桌上的旧照片。",
      "林夏：这张照片为什么会在这里？",
    ].join("\n");
    const interactiveScreenplay = [
      "第1篇章，序章",
      "第1集：归来",
      "1-1 木屋",
      "▲林夏发现桌上的旧照片。",
      "选项一：立即查看照片",
      "选项二：先拍照留存",
      "1-2 查看照片【分支：立即查看照片】",
      "林夏发现照片背面写着旧案日期。她拉开窗帘，借着透进来的光看清了被手指遮住的最后一位数字。",
      "林夏：这不可能。那天我还在学校开家长会，妈妈说她要去接我，可我在门口等到天黑也没见到她。",
      "▲她翻开书桌抽屉，找到一张泛黄的家长会通知单，把两张纸并排放在窗台上。上面的日期完全一样。她摸了摸通知单上母亲留下的签名，把它收进了口袋。",
      "1-3 拍照留存【分支：先拍照留存】",
      "林夏先拍下照片，再发现背面写着旧案日期。她将镜头对准那串铅笔字，按下快门，手机却弹出存储空间不足的提示。",
      "▲她逐个检查相册，删掉几段模糊的录像，再次举起手机。这次快门响了，她立刻放大照片核对字迹。",
      "林夏：左下角还有一个印章，像是照相馆的名字。等我回去把两面都洗出来再给你看。你把以前那本电话簿找出来，说不定还能查到地址。",
      "1-4 线索汇合【汇合】",
      "林夏记下日期，决定继续调查旧案。",
    ].join("\n");
    const parsed = parseScreenplayText(
      interactiveScreenplay.split("\n"),
      "AI创作小说.txt",
    );
    const novelStructure = {
      mainline: [
        { type: "prose", text: "林夏回到故乡，发现一张揭开旧案的照片。" },
        {
          type: "branch",
          decision: "如何处理照片",
          options: [
            {
              label: "立即查看",
              content: [{ type: "prose", text: "林夏翻看照片，发现背面写着旧案日期。" }],
            },
            {
              label: "先拍照留存",
              content: [{ type: "prose", text: "林夏拍下照片后发现背面写着旧案日期。" }],
            },
          ],
          convergence: "两种方式都让林夏获得了旧案日期。",
        },
      ],
    };
    const outputs = [
      JSON.stringify(novelStructure),
      JSON.stringify({
        outline: "林夏追查旧案，最终发现照片记录了被隐瞒的真相。",
        characters: [{ name: "林夏", role: "主角", description: "回乡调查旧案的记者。" }],
        screenplay: interactiveScreenplay,
      }),
      JSON.stringify({
        sections: parsed.tree.chapters.flatMap((chapter) =>
          chapter.episodes.flatMap((episode) =>
            episode.sections.map((section) => ({
              id: section.id,
              kind: section.kind,
              objective: "发现旧案线索",
              prerequisite: "",
            })),
          ),
        ),
        links: parsed.tree.links.map(({ fromSectionId, toSectionId, label }, i) => ({
          fromSectionId,
          toSectionId: i < 2 ? parsed.tree.links[1 - i]!.toSectionId : toSectionId,
          label,
          status: "confirmed",
        })),
      }),
    ];
    const completeSimple = vi.fn(async (
      _model: unknown,
      _request: { messages: Array<{ content: unknown }> },
    ) => ({
        role: "assistant" as const,
        content: [{ type: "text" as const, text: outputs.shift()! }],
        stopReason: "stop" as const,
      }));
    const app = createApp({
      dataDirectory,
      createModelRuntime: async () =>
        ({
          getModel: () => model,
          hasConfiguredAuth: () => true,
          listCredentials: async () => [],
          registerProvider: () => {},
          unregisterProvider: () => {},
          completeSimple,
        }) as never,
    });
    apps.push(app);
    const project = (
      await app.inject({
        method: "POST",
        url: "/projects",
        payload: { name: "Story Creation", type: "interactive-story" },
      })
    ).json();
    const url = `/projects/${project.id}/playable/story-tree`;
    const current = await app.inject({ method: "GET", url });
    const canvasBefore = await app.inject({
      method: "GET",
      url: `/projects/${project.id}/playable/codebase`,
    });

    const response = await app.inject({
      method: "POST",
      url: `${url}/create`,
      payload: {
        revision: current.json().revision,
        source: {
          kind: "brief",
          instruction: "写一部关于记者林夏回乡调查旧案的悬疑互动剧。",
        },
        model: { provider: "openai", id: "story-creation-test" },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      creationId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
      materials: {
        sourceNovel: expect.stringContaining("【分支点：如何处理照片】"),
        outline: "林夏追查旧案，最终发现照片记录了被隐瞒的真相。",
      },
      savedFiles: {
        novel: expect.stringMatching(/^editor\/creations\/.+\/source-novel\.md$/u),
        storyBible: expect.stringMatching(/^editor\/creations\/.+\/story-bible\.json$/u),
      },
    });
    const review = await app.inject({
      method: "GET",
      url: `${url}/creations/${response.json().creationId}`,
    });
    expect(review.statusCode).toBe(200);
    expect(review.json()).toMatchObject({
      materials: {
        sourceNovel: expect.stringContaining("【分支点：如何处理照片】"),
        outline: "林夏追查旧案，最终发现照片记录了被隐瞒的真相。",
        characters: [{ name: "林夏", role: "主角" }],
      },
      savedFiles: response.json().savedFiles,
    });
    const createdTree = response.json().tree;
    expect(playableStoryTreeSections(createdTree)).toHaveLength(4);
    expect(playableStoryTreeSections(createdTree).filter((section) => section.kind === "branch"))
      .toHaveLength(2);
    expect(createdTree.links).toHaveLength(4);
    expect(playableStoryTreeSections(createdTree).every((section) => !section.canvasNodeId))
      .toBe(true);
    expect(completeSimple).toHaveBeenCalledTimes(3);
    expect(JSON.parse(completeSimple.mock.calls[1]![1].messages[0]!.content as string))
      .toMatchObject({
        authorRequirements: "写一部关于记者林夏回乡调查旧案的悬疑互动剧。",
        branchPlan: { branchOptionCounts: [2], convergenceCount: 1 },
      });
    const sourceNovel = await readFile(
      path.join(project.workspacePath, response.json().savedFiles.novel),
      "utf8",
    );
    expect(sourceNovel).toContain("【主线】");
    expect(sourceNovel).toContain("【分支点：如何处理照片】");
    expect(sourceNovel).toContain("【分支一：立即查看】");
    expect(sourceNovel).toContain("【分支二：先拍照留存】");
    const storyBible = JSON.parse(await readFile(
      path.join(project.workspacePath, response.json().savedFiles.storyBible),
      "utf8",
    ));
    expect(storyBible).toMatchObject({
      outline: "林夏追查旧案，最终发现照片记录了被隐瞒的真相。",
      characters: [{ name: "林夏", role: "主角" }],
    });
    const canvasAfter = await app.inject({
      method: "GET",
      url: `/projects/${project.id}/playable/codebase`,
    });
    expect(canvasAfter.json()).toEqual(canvasBefore.json());

    // The simulated analysis swapped both targets. Check the actual buttons after explicit canvas generation.
    const sync = await app.inject({
      method: "POST", url: `${url}/sync`,
      payload: { tree: createdTree, revision: response.json().revision, mode: "generate" },
    });
    expect(sync.statusCode).toBe(200);
    const [decision, view, photograph] = playableStoryTreeSections(sync.json().tree);
    const { graph } = (await app.inject({ method: "GET", url: `/projects/${project.id}/playable/codebase` })).json();
    const node = graph.nodes.find((candidate: StoryTreeTestNode) => candidate.id === decision!.canvasNodeId);
    for (const [label, target] of [["选项一：立即查看照片", view], ["选项二：先拍照留存", photograph]] as const) {
      const button = node.signals.find((signal: { label: string }) => signal.label === label);
      expect(button).toBeDefined();
      expect(graph.edges).toContainEqual(expect.objectContaining({
        source: expect.objectContaining({ nodeId: node.id, signal: button.id }),
        targetNodeId: target!.canvasNodeId,
      }));
    }
  });

  it("rejects novel-import payloads on the story-generation API", async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), "story-tree-no-novel-import-api-"));
    dataDirectories.push(dataDirectory);
    const createModelRuntime = vi.fn();
    const app = createApp({ dataDirectory, createModelRuntime });
    apps.push(app);
    const project = (
      await app.inject({
        method: "POST",
        url: "/projects",
        payload: { name: "Story Brief", type: "interactive-story" },
      })
    ).json();
    const url = `/projects/${project.id}/playable/story-tree`;
    const current = await app.inject({ method: "GET", url });

    const response = await app.inject({
      method: "POST",
      url: `${url}/create`,
      payload: {
        revision: current.json().revision,
        source: { kind: "novel", text: "旧小说正文", fileName: "story.txt" },
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error).toContain("story brief");
    expect(createModelRuntime).not.toHaveBeenCalled();
  });

  it("rejects screenplay writing against a stale story-tree revision before model access", async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), "story-screenplay-stale-api-"));
    dataDirectories.push(dataDirectory);
    const createModelRuntime = vi.fn();
    const app = createApp({ dataDirectory, createModelRuntime });
    apps.push(app);
    const project = (
      await app.inject({
        method: "POST",
        url: "/projects",
        payload: { name: "Stale Story", type: "interactive-story" },
      })
    ).json();
    const url = `/projects/${project.id}/playable/story-tree`;
    const current = await app.inject({ method: "GET", url });
    const tree = parseScreenplayText(
      ["第1集", "1-1 开场", "原文"],
      "screenplay.txt",
    ).tree;
    const response = await app.inject({
      method: "POST",
      url: `${url}/write`,
      payload: {
        tree,
        revision: "stale-revision",
        sectionId: tree.chapters[0]!.episodes[0]!.sections[0]!.id,
        mode: "draft",
        instruction: "续写",
      },
    });

    expect(current.statusCode).toBe(200);
    expect(response.statusCode).toBe(409);
    expect(response.json().error).toContain("story tree changed");
    expect(createModelRuntime).not.toHaveBeenCalled();
  });

  it("restores canvas and sources when the final story tree save fails, then allows a clean retry", async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), "story-tree-rollback-api-"));
    dataDirectories.push(dataDirectory);
    const app = createApp({ dataDirectory });
    apps.push(app);
    const project = (await app.inject({
      method: "POST", url: "/projects",
      payload: { name: "Rollback", type: "interactive-story" },
    })).json();
    const url = `/projects/${project.id}/playable/story-tree`;
    const current = (await app.inject({ method: "GET", url })).json();
    const tree = parseScreenplayText(["第1集", "1-1 开场", "剧情"], "screenplay.txt").tree;
    const before = (await app.inject({
      method: "GET", url: `/projects/${project.id}/playable/codebase`,
    })).json();
    const filesBefore = await snapshotWorkspaceFiles(project.workspacePath);
    storageFailure.enabled = true;
    const failed = await app.inject({
      method: "POST", url: `${url}/sync`,
      payload: { tree, revision: current.revision },
    });
    expect(failed.statusCode).toBe(400);
    expect(failed.json().error).toContain("Simulated story tree write failure");
    const after = (await app.inject({
      method: "GET", url: `/projects/${project.id}/playable/codebase`,
    })).json();
    expect(after).toEqual(before);
    expect(await snapshotWorkspaceFiles(project.workspacePath)).toEqual(filesBefore);
    expect((await app.inject({ method: "GET", url })).json()).toEqual(current);

    storageFailure.enabled = false;
    const retry = await app.inject({
      method: "POST", url: `${url}/sync`,
      payload: { tree, revision: current.revision },
    });
    expect(retry.statusCode).toBe(200);
    expect(retry.json()).toMatchObject({ applied: true, addedNodes: 1 });
  });

  it("rolls back an update to existing scenes and all newly created source files", async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), "story-tree-update-rollback-"));
    dataDirectories.push(dataDirectory);
    const app = createApp({ dataDirectory });
    apps.push(app);
    const project = (await app.inject({
      method: "POST", url: "/projects",
      payload: { name: "Update rollback", type: "interactive-story" },
    })).json();
    const url = `/projects/${project.id}/playable/story-tree`;
    const empty = (await app.inject({ method: "GET", url })).json();
    const tree = parseScreenplayText(["第1集", "1-1 开场", "固定剧情"], "old.txt").tree;
    const generated = (await app.inject({
      method: "POST", url: `${url}/sync`,
      payload: { tree, revision: empty.revision },
    })).json();
    const codebase = (await app.inject({
      method: "GET", url: `/projects/${project.id}/playable/codebase`,
    })).json();
    const node = codebase.graph.nodes[0];
    const sourcePath = path.join(project.workspacePath, node.source.html);
    const html = await readFile(sourcePath, "utf8");
    await writeFile(sourcePath, `${html}\n<button style="left:123px;top:234px;width:87px">Custom</button>`);
    const updated = reconcilePlayableStoryTree(generated.tree, parseScreenplayText([
      "第1集", "1-1 开场", "修改剧情", "1-2 新场景", "新增剧情",
    ], "new.txt").tree).tree;
    const before = await snapshotWorkspaceFiles(project.workspacePath);
    storageFailure.enabled = true;
    const failed = await app.inject({
      method: "POST", url: `${url}/sync`,
      payload: { tree: updated, revision: generated.revision, confirmOverwrite: true },
    });

    expect(failed.statusCode).toBe(400);
    expect(failed.json().error).toContain("Simulated story tree write failure");
    expect(await snapshotWorkspaceFiles(project.workspacePath)).toEqual(before);
    const saved = (await app.inject({ method: "GET", url })).json();
    expect(saved).toEqual({ tree: generated.tree, revision: generated.revision });
  });

  it("serializes a sync with concurrent tree saves and rejects their stale revisions", async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), "story-tree-concurrent-api-"));
    dataDirectories.push(dataDirectory);
    const app = createApp({ dataDirectory });
    apps.push(app);
    const project = (await app.inject({
      method: "POST", url: "/projects",
      payload: { name: "Concurrent sync", type: "interactive-story" },
    })).json();
    const url = `/projects/${project.id}/playable/story-tree`;
    const current = (await app.inject({ method: "GET", url })).json();
    const tree = parseScreenplayText(["第1集", "1-1 开场", "固定剧情"], "screenplay.txt").tree;
    let release!: () => void;
    let entered!: () => void;
    const enteredRename = new Promise<void>((resolve) => { entered = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    storageFailure.beforeRename = async () => {
      entered();
      await gate;
    };
    const first = app.inject({
      method: "POST", url: `${url}/sync`,
      payload: { tree, revision: current.revision },
    }).then((response) => response);
    await enteredRename;
    let saveFinished = false;
    let syncFinished = false;
    const competingTree = structuredClone(tree);
    playableStoryTreeSections(competingTree)[0]!.title = "Concurrent edit";
    const save = app.inject({
      method: "PUT", url,
      payload: { tree: competingTree, revision: current.revision },
    }).then((response) => { saveFinished = true; return response; });
    const sync = app.inject({
      method: "POST", url: `${url}/sync`,
      payload: { tree: competingTree, revision: current.revision },
    }).then((response) => { syncFinished = true; return response; });
    try {
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(saveFinished).toBe(false);
      expect(syncFinished).toBe(false);
    } finally {
      release();
    }
    const [firstResponse, saveResponse, syncResponse] = await Promise.all([first, save, sync]);
    expect(firstResponse.statusCode).toBe(200);
    expect(saveResponse.statusCode).toBe(409);
    expect(syncResponse.statusCode).toBe(409);
    expect((await app.inject({ method: "GET", url })).json()).toEqual({
      tree: firstResponse.json().tree, revision: firstResponse.json().revision,
    });
    const codebase = (await app.inject({
      method: "GET", url: `/projects/${project.id}/playable/codebase`,
    })).json();
    const nodes = codebase.graph.nodes as StoryTreeTestNode[];
    expect(nodes.filter((node: StoryTreeTestNode) => node.story?.hidden !== true)).toHaveLength(1);
    expect(nodes.find((node: StoryTreeTestNode) => node.title === "开场")).toBeDefined();
    const menu = nodes.find(isMainMenuNode)!;
    const storyMap = nodes.find((node) =>
      node.story?.hidden && !node.signals.some((signal) => signal.id === "start"),
    )!;
    expect(codebase.graph.entryNodeId).toBe(menu.id);
    expect(codebase.graph.edges).toContainEqual(expect.objectContaining({
      source: { nodeId: menu.id, signal: "start" },
      targetNodeId: nodes.find((node: StoryTreeTestNode) => node.title === "开场")!.id,
    }));
    expect(codebase.graph.edges).toContainEqual(expect.objectContaining({
      source: { nodeId: menu.id, signal: "story-map" },
      targetNodeId: storyMap.id,
      mode: "push",
    }));
  });

  it("saves with revision checks and syncs generated scenes through the project API", async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), "story-tree-api-"));
    dataDirectories.push(dataDirectory);
    const app = createApp({ dataDirectory });
    apps.push(app);
    const project = (
      await app.inject({
        method: "POST",
        url: "/projects",
        payload: { name: "Story Tree", type: "interactive-story" },
      })
    ).json();

    const empty = await app.inject({
      method: "GET",
      url: `/projects/${project.id}/playable/story-tree`,
    });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toMatchObject({ revision: expect.any(String) });
    expect(empty.json().tree).toBeUndefined();

    const tree = parseScreenplayText(
      ["第1集", "1-1 开场", "固定剧情", "1-2 收束", "结束剧情"],
      "screenplay.txt",
    ).tree;
    const saved = await app.inject({
      method: "PUT",
      url: `/projects/${project.id}/playable/story-tree`,
      payload: { tree, revision: empty.json().revision },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().tree).toEqual(tree);

    const invalidVideo = await app.inject({
      method: "POST",
      url: `/projects/${project.id}/playable/story-tree/videos`,
      payload: {
        revision: saved.json().revision,
        assignments: {
          [tree.chapters[0]!.episodes[0]!.sections[0]!.id]: "missing-video",
        },
      },
    });
    expect(invalidVideo.statusCode).toBe(400);
    expect(invalidVideo.json().error).toContain("selected background video");

    const stale = await app.inject({
      method: "PUT",
      url: `/projects/${project.id}/playable/story-tree`,
      payload: { tree, revision: empty.json().revision },
    });
    expect(stale.statusCode).toBe(409);

    const generated = await app.inject({
      method: "POST",
      url: `/projects/${project.id}/playable/story-tree/sync`,
      payload: { tree: saved.json().tree, revision: saved.json().revision },
    });
    expect(generated.statusCode).toBe(200);
    expect(generated.json()).toMatchObject({ applied: true, addedNodes: 2 });

    const invalidMode = await app.inject({
      method: "POST",
      url: `/projects/${project.id}/playable/story-tree/sync`,
      payload: {
        tree: generated.json().tree,
        revision: generated.json().revision,
        mode: "replace-everything",
      },
    });
    expect(invalidMode.statusCode).toBe(400);

    const codebase = await app.inject({
      method: "GET",
      url: `/projects/${project.id}/playable/codebase`,
    });
    const graph = codebase.json().graph;
    const nodes = graph.nodes as StoryTreeTestNode[];
    const menu = nodes.find(isMainMenuNode)!;
    const storyMap = nodes.find((node) =>
      node.story?.hidden && !node.signals.some((signal) => signal.id === "start"),
    )!;
    const storyNodes = nodes.filter((node: StoryTreeTestNode) => node.story?.hidden !== true);
    expect(storyNodes).toHaveLength(2);
    expect(graph.edges).toHaveLength(3);
    expect(graph.edges).toContainEqual(expect.objectContaining({
      source: { nodeId: menu.id, signal: "start" },
      targetNodeId: storyNodes[0].id,
    }));
    expect(graph.edges).toContainEqual(expect.objectContaining({
      source: { nodeId: menu.id, signal: "story-map" },
      targetNodeId: storyMap.id,
      mode: "push",
    }));
  });
});
