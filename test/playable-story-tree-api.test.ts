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
      "1-2 查看照片【分支：AI补充·待审阅·查看照片】",
      "林夏发现照片背面写着旧案日期。",
      "1-3 拍照留存【分支：AI补充·待审阅·拍照留存】",
      "林夏先拍下照片，再发现背面写着旧案日期。",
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
        links: parsed.tree.links.map(({ fromSectionId, toSectionId, label }) => ({
          fromSectionId,
          toSectionId,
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
  });

  it("adapts an imported novel through the same automatic story-tree pipeline", async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), "novel-adaptation-api-"));
    dataDirectories.push(dataDirectory);
    const model = {
      provider: "openai",
      id: "novel-adaptation-test",
      name: "Novel Adaptation Test",
      api: "openai-completions",
      baseUrl: "https://fixture.example/v1",
      reasoning: false,
      input: ["text"],
      contextWindow: 128_000,
      maxTokens: 8_000,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    };
    const sourceNovel = "第一章\n林夏回到旧城，发现信箱里多了一封没有署名的信。";
    const structuredNovel = JSON.stringify({
      mainline: [
        { type: "prose", text: sourceNovel },
        {
          type: "branch",
          decision: "如何处理来信",
          options: [
            {
              label: "立即拆信",
              content: [{ type: "prose", text: "林夏拆开信，找到旧城地址。" }],
            },
            {
              label: "交给警方",
              content: [{ type: "prose", text: "林夏先拍下信件，再将它交给警方。" }],
            },
          ],
          convergence: "警方登记线索后，林夏继续调查地址。",
        },
      ],
    });
    const screenplay = [
      "第1篇章，旧城",
      "第1集：来信",
      "1-1 信箱",
      "▲林夏发现一封没有署名的信。",
      "选项一：立即拆开信",
      "选项二：把信交给警方",
      "1-2 拆信【分支：AI补充·待审阅·拆信】",
      "林夏拆开信，发现里面写着旧城的地址。",
      "1-3 交给警方【分支：AI补充·待审阅·警方】",
      "林夏先拍下信封，再把信交给警方登记。",
      "1-4 线索汇合【汇合】",
      "警方登记了线索，林夏继续调查信中地址。",
    ].join("\n");
    const parsed = parseScreenplayText(screenplay.split("\n"), "novel.txt");
    const outputs = [
      structuredNovel,
      JSON.stringify({
        outline: "林夏沿着来信调查旧城里的秘密。",
        characters: [{ name: "林夏", role: "主角", description: "回乡调查的记者。" }],
        screenplay,
      }),
      JSON.stringify({
        sections: parsed.tree.chapters.flatMap((chapter) =>
          chapter.episodes.flatMap((episode) =>
            episode.sections.map((section) => ({
              id: section.id,
              kind: section.kind,
              objective: "取得第一条线索",
              prerequisite: "",
            })),
          ),
        ),
        links: parsed.tree.links.map(({ fromSectionId, toSectionId, label }) => ({
          fromSectionId,
          toSectionId,
          label,
          status: "confirmed",
        })),
      }),
    ];
    const completeSimple = vi.fn(async () => ({
      role: "assistant",
      content: [{ type: "text", text: outputs.shift()! }],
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
        payload: { name: "Novel Adaptation", type: "interactive-story" },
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
        source: { kind: "novel", text: sourceNovel, fileName: "novel.txt" },
        model: { provider: "openai", id: "novel-adaptation-test" },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().materials.sourceNovel).toContain("【分支点：如何处理来信】");
    expect(response.json().materials.sourceFileName).toBe("novel.txt");
    expect(completeSimple).toHaveBeenCalledTimes(3);
    expect(response.json().savedFiles.originalNovel).toMatch(
      /^editor\/creations\/.+\/source-original\.txt$/u,
    );
    expect(await readFile(
      path.join(project.workspacePath, response.json().savedFiles.novel),
      "utf8",
    )).toContain("【分支一·AI补写：立即拆信】");
    expect(await readFile(
      path.join(project.workspacePath, response.json().savedFiles.originalNovel),
      "utf8",
    )).toBe(sourceNovel);
    const review = await app.inject({
      method: "GET",
      url: `${url}/creations/${response.json().creationId}`,
    });
    expect(review.json().savedFiles.originalNovel).toBe(
      response.json().savedFiles.originalNovel,
    );
    expect(review.json().materials).toMatchObject({
      branchPointCount: 1,
      branchCount: 2,
    });
    expect(playableStoryTreeSections(response.json().tree)).toHaveLength(4);
    expect(response.json().tree.links).toHaveLength(4);
    const canvasAfter = await app.inject({
      method: "GET",
      url: `/projects/${project.id}/playable/codebase`,
    });
    expect(canvasAfter.json()).toEqual(canvasBefore.json());
  });

  it("preserves an imported original before a failed novel-stage branch pass", async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), "novel-branch-retry-api-"));
    dataDirectories.push(dataDirectory);
    const model = {
      provider: "openai",
      id: "novel-branch-retry-test",
      name: "Novel Branch Retry Test",
      api: "openai-completions",
      baseUrl: "https://fixture.example/v1",
      reasoning: false,
      input: ["text"],
      contextWindow: 128_000,
      maxTokens: 8_000,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    };
    const sourceNovel = "一份旧档案揭开了小镇失踪案的秘密。";
    const completeSimple = vi.fn(async () => ({
      role: "assistant",
      content: [{ type: "text", text: JSON.stringify({ mainline: [] }) }],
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
        payload: { name: "Imported Original", type: "interactive-story" },
      })
    ).json();
    const url = `/projects/${project.id}/playable/story-tree`;
    const current = await app.inject({ method: "GET", url });
    const response = await app.inject({
      method: "POST",
      url: `${url}/create`,
      payload: {
        revision: current.json().revision,
        source: { kind: "novel", text: sourceNovel, fileName: "original.txt" },
        model: { provider: "openai", id: "novel-branch-retry-test" },
      },
    });

    expect(response.statusCode).toBe(502);
    expect(response.json().error).toContain("novel-stage branch structure is invalid");
    expect(completeSimple).toHaveBeenCalledTimes(2);
    const creationId = /editor\/creations\/([0-9a-f-]{36})\/source-novel\.md/u.exec(
      response.json().error,
    )?.[1];
    expect(creationId).toBeTruthy();
    expect(await readFile(
      path.join(project.workspacePath, "editor", "creations", creationId!, "source-novel.md"),
      "utf8",
    )).toBe(sourceNovel);
    expect(await readFile(
      path.join(project.workspacePath, "editor", "creations", creationId!, "source-original.txt"),
      "utf8",
    )).toBe(sourceNovel);
  });

  it("rejects novels above 1 MB before saving or contacting the model", async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), "novel-size-limit-api-"));
    dataDirectories.push(dataDirectory);
    const createModelRuntime = vi.fn();
    const app = createApp({ dataDirectory, createModelRuntime });
    apps.push(app);
    const project = (
      await app.inject({
        method: "POST",
        url: "/projects",
        payload: { name: "Novel Size Limit", type: "interactive-story" },
      })
    ).json();
    const url = `/projects/${project.id}/playable/story-tree`;
    const current = await app.inject({ method: "GET", url });

    const response = await app.inject({
      method: "POST",
      url: `${url}/create`,
      payload: {
        revision: current.json().revision,
        source: {
          kind: "novel",
          text: "甲".repeat(500_001),
          fileName: "over-limit.txt",
        },
        model: { provider: "openai", id: "novel-size-limit-test" },
      },
    });

    expect(response.statusCode).toBe(413);
    expect(response.json().error).toContain("1 MB");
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
