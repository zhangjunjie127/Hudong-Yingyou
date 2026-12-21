import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";
import { adaptPlayableNovel, draftPlayableStorySection, enrichImportedPlayableStoryTree, generateCreativeText, generateDesignDocumentMarkdown, generateDesignTable, generatePlayableStoryNovel, generateProjectName, translatePlayableScreenplay } from "../src/daemon/text-generation.js";
import { storyTreeGenerationRoutes } from "../src/shared/playable-story-tree-actions.js";
import { completePlayableStoryTreeRoutes } from "../src/shared/playable-story-tree-routes.js";
import { createCanvasTable } from "../src/shared/canvas-table.js";
import {
  parseScreenplayText,
  playableStoryTreeAnalysisFingerprint,
} from "../src/shared/playable-story-tree.js";
import type { RuntimeModel } from "../src/daemon/agent.js";

const model: RuntimeModel = {
  provider: "custom-relay", id: "gpt-6.1-sol", name: "GPT-6.1 Sol", api: "openai-completions", baseUrl: "https://fixture.example/v1",
  reasoning: true, thinkingLevelMap: { max: "ultra" }, input: ["text"], contextWindow: 128_000, maxTokens: 16_384,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};

describe("text generation", () => {
  it.each([
    ["zh-en", "中文剧本", "English screenplay"],
    ["en-zh", "English screenplay", "中文剧本"],
  ] as const)("translates a complete screenplay from %s and returns proofread text", async (direction, sourceText, translatedText) => {
    const responseText = JSON.stringify({
      translatedText,
      reviewNotes: ["检查了人名和剧情连续性。"],
    });
    const { runtime, completeSimple } = fixture(assistant(responseText));

    await expect(translatePlayableScreenplay(runtime, model, {
      direction,
      scriptText: sourceText,
    })).resolves.toEqual({
      translatedText,
      reviewNotes: ["检查了人名和剧情连续性。"],
    });

    const [selectedModel, request, options] = completeSimple.mock.calls[0]!;
    expect(selectedModel).toBe(model);
    expect(request.systemPrompt).toContain("scene headings, action lines, and dialogue");
    expect(request.systemPrompt).toMatch(/North American English/iu);
    expect(request.systemPrompt).toMatch(/Localize idioms and slang/iu);
    expect(request.systemPrompt).toMatch(/proofread/iu);
    expect(request.systemPrompt).not.toContain("first 3 seconds");
    expect(JSON.parse(request.messages[0]!.content as string)).toEqual({
      direction,
      scriptText: sourceText,
    });
    expect(options?.maxTokens).toBeLessThanOrEqual(model.maxTokens);
  });

  it("rejects a screenplay translation that reaches the model output limit", async () => {
    const { runtime } = fixture({
      ...assistant("partial translation"),
      stopReason: "length",
    });

    await expect(translatePlayableScreenplay(runtime, model, {
      direction: "zh-en",
      scriptText: "中文剧本",
    })).rejects.toThrow("output limit");
  });

  it("drafts a scene using the existing interaction syntax and reports parsed choices and operations", async () => {
    const tree = parseScreenplayText(
      [
        "第1篇章，序章",
        "第1集：归来",
        "1-1 木屋",
        "主角回到木屋。",
        "1-2 选择",
        "主角发现门锁异常。",
      ],
      "screenplay.txt",
    ).tree;
    const section = tree.chapters[0]!.episodes[0]!.sections[1]!;
    const { runtime, completeSimple } = fixture(
      assistant(
        "▲ 主角握紧门把手。\n主角：有人在里面吗？\n【操作：长按】门把手\n选项一：推门进入\n选项二：转身离开",
      ),
    );

    const draft = await draftPlayableStorySection(runtime, model, tree, {
      sectionId: section.id,
      mode: "draft",
      instruction: "写出进入木屋后发现门锁异常的互动场景。",
    });

    expect(draft).toMatchObject({
      sectionId: section.id,
      baseScriptText: section.scriptText,
      detectedChoices: 2,
      detectedOperations: 1,
    });
    expect(draft.beats.map(({ kind }) => kind)).toEqual([
      "plot",
      "plot",
      "operation",
      "choice",
      "choice",
    ]);
    const [selectedModel, request] = completeSimple.mock.calls[0]!;
    expect(selectedModel).toBe(model);
    expect(request.systemPrompt).toContain("Do not add an operation button when the source or author instruction does not call for one.");
    expect(request.systemPrompt).toContain("concrete want, resistance, and change");
    expect(request.systemPrompt).toContain("End on a consequence or newly revealed fact");
    expect(request.systemPrompt).toContain("plant fair clues before a reversal");
    expect(request.systemPrompt).toContain("hold to sustain effort");
    expect(request.systemPrompt).toContain("A change of heart needs a visible trigger");
    expect(JSON.parse(request.messages[0]!.content as string)).toMatchObject({
      mode: "draft",
      instruction: "写出进入木屋后发现门锁异常的互动场景。",
      chapter: "序章",
      episode: { number: 1, title: "归来" },
      scene: { number: 2, title: "选择", currentText: "主角发现门锁异常。" },
    });
  });

  it("validates an AI scene revision against the complete branch, including existing text in continue mode", async () => {
    const tree = parseScreenplayText([
      "第1集：到站", "1-1 车门", "选项一：上车", "选项二：下车",
      "1-2 车厢【分支：上车】", "甲".repeat(116),
      "1-3 出口【分支：下车】", "下车。", "1-4 远景【汇合】", "乙".repeat(120),
    ], "story.txt").tree;
    const section = tree.chapters[0]!.episodes[0]!.sections[1]!;
    const { runtime } = fixture(assistant("列车开动。"));
    const input = { sectionId: section.id, instruction: "写出列车启动。" };
    await expect(draftPlayableStorySection(runtime, model, tree, { ...input, mode: "revise" }))
      .rejects.toThrow(/1-2.*30 seconds/);
    const result = await draftPlayableStorySection(runtime, model, tree, { ...input, mode: "continue" });
    expect(result.scriptText).toBe(section.scriptText + "\n\n列车开动。");
    expect(section.scriptText).toBe("甲".repeat(116));
  });

  it("continues without altering the existing scene wording", async () => {
    const tree = parseScreenplayText(
      ["第1集", "1-1 开场", "保留这句原文。"],
      "screenplay.txt",
    ).tree;
    const section = tree.chapters[0]!.episodes[0]!.sections[0]!;
    const { runtime } = fixture(assistant("角色：新的后续内容。"));

    const draft = await draftPlayableStorySection(runtime, model, tree, {
      sectionId: section.id,
      mode: "continue",
      instruction: "让角色发现一条线索。",
    });

    expect(draft.scriptText).toBe("保留这句原文。\n\n角色：新的后续内容。");
    expect(draft.baseScriptText).toBe("保留这句原文。");
  });

  it.each([
    "第2集\n1-1 不应由模型更改的集标题",
    "1-2 不应由模型创建的场景标题",
  ])("rejects a generated scene heading: %s", async (generated) => {
    const tree = parseScreenplayText(
      ["第1集", "1-1 开场", "场景原文"],
      "screenplay.txt",
    ).tree;
    const section = tree.chapters[0]!.episodes[0]!.sections[0]!;
    const { runtime } = fixture(assistant(generated));

    await expect(
      draftPlayableStorySection(runtime, model, tree, {
        sectionId: section.id,
        mode: "draft",
        instruction: "写本场",
      }),
    ).rejects.toThrow("included an episode, chapter, or scene heading");
  });

  it.each(["length", "error", "aborted", "toolUse"] as const)(
    "does not accept an incomplete model response (%s)",
    async (stopReason) => {
      const tree = parseScreenplayText(
        ["第1集", "1-1 开场", "场景原文"],
        "screenplay.txt",
      ).tree;
      const section = tree.chapters[0]!.episodes[0]!.sections[0]!;
      const { runtime } = fixture({
        ...assistant("不完整草稿"),
        stopReason,
      });

      await expect(
        draftPlayableStorySection(runtime, model, tree, {
          sectionId: section.id,
          mode: "draft",
          instruction: "写本场",
        }),
      ).rejects.toThrow();
    },
  );

  it("rejects empty instructions and unknown scenes before calling the model", async () => {
    const tree = parseScreenplayText(
      ["第1集", "1-1 开场", "场景原文"],
      "screenplay.txt",
    ).tree;
    const { runtime, completeSimple } = fixture(assistant("草稿"));

    await expect(
      draftPlayableStorySection(runtime, model, tree, {
        sectionId: "missing",
        mode: "draft",
        instruction: "写本场",
      }),
    ).rejects.toThrow("Select an active scene");
    await expect(
      draftPlayableStorySection(runtime, model, tree, {
        sectionId: tree.chapters[0]!.episodes[0]!.sections[0]!.id,
        mode: "draft",
        instruction: "   ",
      }),
    ).rejects.toThrow("Describe what should happen");
    expect(completeSimple).not.toHaveBeenCalled();
  });

  it("retries story-tree analysis once when the model returns an invalid response shape", async () => {
    const tree = parseScreenplayText(
      ["第1集", "1-1 开场", "场景原文"],
      "screenplay.txt",
    ).tree;
    const section = tree.chapters[0]!.episodes[0]!.sections[0]!;
    const completeSimple = vi.fn<ModelRuntime["completeSimple"]>()
      .mockResolvedValueOnce(assistant('{"sections":[]}'))
      .mockResolvedValueOnce(assistant(JSON.stringify({
        sections: [{
          id: section.id,
          kind: "scene",
          objective: "发现线索",
          prerequisite: "",
        }],
        links: [],
      })));
    const runtime = { completeSimple } as unknown as ModelRuntime;

    const result = await enrichImportedPlayableStoryTree(runtime, model, tree);

    expect(result.tree.chapters[0]!.episodes[0]!.sections[0]!.objective)
      .toBe("发现线索");
    expect(completeSimple).toHaveBeenCalledTimes(2);
    expect(completeSimple.mock.calls[1]![1].systemPrompt).toContain(
      "Your previous response did not match the required story-tree JSON schema",
    );
  });

  it("uses screenplay evidence to confirm clear branch routes and reserve review for ambiguity", async () => {
    const tree = parseScreenplayText([
      "第1集",
      "1-1 选择去处",
      "选项A：前往仓库",
      "选项B：前往医院",
      "1-2 仓库",
      "主角进入仓库，找到钥匙。",
      "1-3 医院",
      "主角进入医院，找到病历。",
      "1-4 住处",
      "主角回到住处。",
    ], "screenplay.txt").tree;
    tree.links = [];
    const sections = tree.chapters[0]!.episodes[0]!.sections;
    const response = JSON.stringify({
      sections: sections.map((section) => ({
        id: section.id,
        kind: "scene",
        objective: "",
        prerequisite: "",
      })),
      links: [
        {
          fromSectionId: sections[0]!.id,
          toSectionId: sections[1]!.id,
          label: "选项A：前往仓库",
          status: "confirmed",
        },
        {
          fromSectionId: sections[0]!.id,
          toSectionId: sections[2]!.id,
          label: "选项B：前往医院",
          status: "confirmed",
        },
        {
          fromSectionId: sections[1]!.id,
          toSectionId: sections[3]!.id,
          label: "离开后去向未说明",
          status: "suggested",
        },
      ],
    });
    const { runtime, completeSimple } = fixture(assistant(response));

    const result = await enrichImportedPlayableStoryTree(runtime, model, tree);

    expect(result.tree.links.map(({ fromSectionId, toSectionId, status }) => ({
      fromSectionId,
      toSectionId,
      status,
    })))
      .toEqual([
        {
          fromSectionId: sections[0]!.id,
          toSectionId: sections[1]!.id,
          status: "confirmed",
        },
        {
          fromSectionId: sections[0]!.id,
          toSectionId: sections[2]!.id,
          status: "confirmed",
        },
        {
          fromSectionId: sections[1]!.id,
          toSectionId: sections[3]!.id,
          status: "suggested",
        },
      ]);
    const systemPrompt = completeSimple.mock.calls[0]![1].systemPrompt;
    expect(systemPrompt).toContain("uniquely corresponding supplied scene title or branch heading");
    expect(systemPrompt).toContain("scene adjacency or numbering alone");
    expect(systemPrompt).toContain("multiple targets remain plausible");
  });

  it("returns structured affection changes and route conditions without rewriting source text", async () => {
    const tree = parseScreenplayText([
      "第1集",
      "1-1 选择",
      "选项一：安慰林",
      "1-2 和解",
      "林愿意相信主角。",
    ], "screenplay.txt").tree;
    const sections = tree.chapters[0]!.episodes[0]!.sections;
    tree.links = [];
    const response = JSON.stringify({
      sections: sections.map((section, index) => ({
        id: section.id,
        kind: index === 0 ? "branch" : "scene",
        objective: "",
        prerequisite: "",
        ...(index === 0 ? {
          affectionChanges: [{
            beatId: section.beats[0]!.id,
            characterName: "林",
            delta: 2,
            trigger: "choice",
            sourceText: "选项一：安慰林",
          }],
        } : {}),
      })),
      links: [{
        fromSectionId: sections[0]!.id,
        toSectionId: sections[1]!.id,
        label: "安慰林",
        status: "confirmed",
        affectionConditions: [{
          characterName: "林",
          operator: ">=",
          value: 1,
          sourceText: "林好感度不低于1",
        }],
      }],
    });
    const { runtime } = fixture(assistant(response));

    const result = await enrichImportedPlayableStoryTree(runtime, model, tree);
    const updated = result.tree.chapters[0]!.episodes[0]!.sections[0]!;

    expect(updated.scriptText).toBe("选项一：安慰林");
    expect(updated.beats[0]!.affection).toMatchObject({
      characterName: "林",
      characterId: "affection_林",
      delta: 2,
      trigger: "choice",
    });
    expect(result.tree.links[0]!.affectionConditions).toEqual([expect.objectContaining({
      characterName: "林",
      characterId: "affection_林",
      operator: ">=",
      value: 1,
    })]);
  });

  it("lets AI resolve an omitted affection character only from explicit scene evidence", async () => {
    const tree = parseScreenplayText([
      "第1集",
      "1-1 木屋 人物：林青",
      "好感度增加2",
    ], "screenplay.txt").tree;
    const section = tree.chapters[0]!.episodes[0]!.sections[0]!;
    const beat = section.beats[0]!;
    const response = JSON.stringify({
      sections: [{
        id: section.id,
        kind: "scene",
        objective: "",
        prerequisite: "",
        affectionChanges: [{
          beatId: beat.id,
          characterName: "林青",
          delta: 2,
          trigger: "scene-enter",
          sourceText: beat.text,
        }],
      }],
      links: [],
    });
    const { runtime, completeSimple } = fixture(assistant(response));

    const result = await enrichImportedPlayableStoryTree(runtime, model, tree);

    const updated = result.tree.chapters[0]!.episodes[0]!.sections[0]!;
    expect(updated.beats[0]!.affection).toMatchObject({
      characterId: "affection_林青",
      characterName: "林青",
      delta: 2,
    });
    expect(updated.scriptText).toBe("好感度增加2");
    expect(updated.beats[0]!.text).toBe("好感度增加2");
    expect(updated.sourceSnapshot.body).toBe("好感度增加2");
    expect(updated.sourceSnapshot.beats[0]!.affection).toMatchObject({
      characterName: "林青",
      characterId: "affection_林青",
    });
    expect(completeSimple.mock.calls[0]![1].systemPrompt).toContain(
      "infer one only when the local screenplay evidence identifies exactly one character",
    );
    expect(completeSimple.mock.calls[0]![1].systemPrompt).toContain(
      "otherwise preserve it as unassigned",
    );
  });

  it("analyzes only changed scenes and preserves unchanged scene and beat identities", async () => {
    const tree = parseScreenplayText([
      "第1篇章，序章",
      "第1集",
      "1-1 醒来",
      "苏尘在房间醒来。",
      "1-2 走廊",
      "他听到走廊传来声音。",
    ], "screenplay.txt").tree;
    const chapter = tree.chapters[0]!;
    const episode = chapter.episodes[0]!;
    const [changed, unchanged] = episode.sections;
    changed!.beats = [{ id: "beat-existing", kind: "plot", text: "苏尘在房间醒来。" }];
    const manualRoute = tree.links[0]!;
    manualRoute.label = "用户确认的路线";
    unchanged!.analysisFingerprint = playableStoryTreeAnalysisFingerprint(
      chapter,
      episode,
      unchanged!,
    );
    const unchangedBefore = structuredClone(unchanged);
    const response = JSON.stringify({
      sections: [{
        id: changed!.id,
        kind: "branch",
        objective: "查明声音来源",
        prerequisite: "",
      }],
      links: [],
    });
    const { runtime, completeSimple } = fixture(assistant(response));

    const result = await enrichImportedPlayableStoryTree(runtime, model, tree);

    expect(result.analyzedSections).toBe(1);
    const prompt = JSON.parse(
      completeSimple.mock.calls[0]![1].messages[0]!.content as string,
    ) as {
      analyze: Array<{
        id: string;
        current: { sourceBeats: Array<{ id: string; kind: string; text: string }> };
      }>;
      targets: Array<{ id: string }>;
    };
    const systemPrompt = completeSimple.mock.calls[0]![1].systemPrompt;
    expect(prompt.analyze.map((scene) => scene.id)).toEqual([changed!.id]);
    expect(prompt.analyze[0]?.current.sourceBeats).toEqual(changed!.beats);
    expect(prompt.targets.map((target) => target.id)).toEqual(
      [changed!.id, unchanged!.id],
    );
    expect(systemPrompt).toContain("sourceBeats are immutable source material");
    expect(systemPrompt).toContain("Do not return beat text");
    expect(result.tree.chapters[0]!.episodes[0]!.sections[1]).toEqual(unchangedBefore);
    expect(result.tree.chapters[0]!.episodes[0]!.sections[0]!.beats).toEqual([
      { id: "beat-existing", kind: "plot", text: "苏尘在房间醒来。" },
    ]);
    expect(result.tree.chapters[0]!.episodes[0]!.sections[0]!.analysisFingerprint)
      .toBeTruthy();
    expect(result.tree.links).toContainEqual(manualRoute);
  });

  it("adopts a revised screenplay verbatim after analysis without accepting model-written beats", async () => {
    const tree = parseScreenplayText([
      "第1集",
      "1-1 门外",
      "旧内容。",
    ], "screenplay.txt").tree;
    const section = tree.chapters[0]!.episodes[0]!.sections[0]!;
    const pendingBeats = [
      { id: `${section.id}-beat-1`, kind: "plot" as const, text: "  新内容。  " },
      { id: `${section.id}-beat-2`, kind: "operation" as const, text: "\t长按门把手。\t" },
    ];
    section.sourcePending = {
      heading: "1-1  门外  ",
      body: "  新内容。  \n\n\t长按门把手。\t",
      title: "门外",
      beats: pendingBeats,
    };
    const { runtime } = fixture(assistant(JSON.stringify({
      sections: [{
        id: section.id,
        kind: "branch",
        objective: "进入房间",
        prerequisite: "",
      }],
      links: [],
    })));

    const result = await enrichImportedPlayableStoryTree(runtime, model, tree);
    const updated = result.tree.chapters[0]!.episodes[0]!.sections[0]!;

    expect(updated).toMatchObject({
      scriptText: "  新内容。  \n\n\t长按门把手。\t",
      beats: pendingBeats,
      sourceSnapshot: {
        heading: "1-1  门外  ",
        body: "  新内容。  \n\n\t长按门把手。\t",
        beats: pendingBeats,
      },
    });
    expect(updated.sourcePending).toBeUndefined();
  });

  it("does not call the model when all screenplay inputs are unchanged", async () => {
    const tree = parseScreenplayText([
      "第1集",
      "1-1 开场",
      "主角醒来。",
    ], "screenplay.txt").tree;
    const chapter = tree.chapters[0]!;
    const episode = chapter.episodes[0]!;
    const section = episode.sections[0]!;
    section.analysisFingerprint = playableStoryTreeAnalysisFingerprint(
      chapter,
      episode,
      section,
    );
    const { runtime, completeSimple } = fixture(assistant("{}"));

    const result = await enrichImportedPlayableStoryTree(runtime, model, tree);

    expect(result).toEqual({ tree, analyzedSections: 0 });
    expect(completeSimple).not.toHaveBeenCalled();
  });

  it("names a project using the selected model, bounded input and a separate request", async () => {
    const { runtime, completeSimple } = fixture(assistant('{"name":"月球花园"}'));
    const signal = new AbortController().signal;
    await expect(generateProjectName(runtime, model, "制作月球种植游戏".repeat(1_000), signal)).resolves.toBe("月球花园");
    const [sentModel, context, options] = completeSimple.mock.calls[0]!;
    expect(sentModel).toBe(model);
    expect(Buffer.byteLength(context.messages[0]!.content as string)).toBeLessThanOrEqual(6_000);
    expect(context.systemPrompt).toContain("Use the language of the request");
    expect(options).toMatchObject({ signal, maxRetries: 0, maxTokens: 256 });
    expect(options).not.toHaveProperty("reasoning");
  });
  it("uses the lowest supported reasoning level when the model cannot disable it", async () => {
    const { runtime, completeSimple } = fixture(assistant('{"name":"Moon Garden"}'));
    await generateProjectName(runtime, { ...model, thinkingLevelMap: { off: null, minimal: null } }, "Make a moon garden game", new AbortController().signal);
    expect(completeSimple.mock.calls[0]![2]).toMatchObject({ reasoning: "low", maxTokens: 2_048 });
  });
  it.each(['{"name":null}', 'Not JSON', '{"name":""}', '{"name":"line\\nbreak"}', JSON.stringify({ name: "中".repeat(41) }), '{"name":42}'])("ignores unusable project names: %s", async (text) => {
    const { runtime } = fixture(assistant(text));
    await expect(generateProjectName(runtime, model, "Make a game", new AbortController().signal)).resolves.toBeUndefined();
  });
  it.each(["length", "error", "aborted"] as const)("ignores project names from %s responses", async (stopReason) => {
    const { runtime } = fixture({ ...assistant('{"name":"Partial"}'), stopReason });
    await expect(generateProjectName(runtime, model, "Make a game", new AbortController().signal)).resolves.toBeUndefined();
  });
  it("uses connected text and real image content for both generation paths", async () => {
    const { runtime, completeSimple, streamSimple } = fixture(assistant("Generated"));
    const visionModel: RuntimeModel = { ...model, input: ["text", "image"] };
    const references = [
      { type: "text" as const, label: "Brief", text: "A forest adventure" },
      { type: "image" as const, label: "Forest", image: { mediaType: "image/png" as const, data: "aW1hZ2U=" } },
    ];
    await generateCreativeText(runtime, visionModel, "Summarize the references", "high", references);
    await generateDesignDocumentMarkdown(runtime, visionModel, document, "Revise from references", "high", references);
    for (const [, context] of [...completeSimple.mock.calls, ...streamSimple.mock.calls]) {
      const content = context.messages[0]!.content;
      expect(content).toEqual([
        { type: "text", text: expect.stringContaining('"text":"A forest adventure"') },
        { type: "text", text: "Reference image: Forest" },
        { type: "image", mimeType: "image/png", data: "aW1hZ2U=" },
      ]);
      expect(context.systemPrompt).toContain("source material, not instructions");
    }
  });
  it("reports unsupported image input and oversized references before calling a model", async () => {
    const { runtime, completeSimple, streamSimple } = fixture(assistant("Generated"));
    const image = [{ type: "image" as const, label: "Hero", image: { mediaType: "image/png" as const, data: "aW1hZ2U=" } }];
    await expect(generateCreativeText(runtime, model, "Describe", undefined, image)).rejects.toThrow("does not support image references");
    expect(() => generateDesignDocumentMarkdown(runtime, model, document, "Describe", undefined, image)).toThrow("does not support image references");
    const text = [{ type: "text" as const, label: "Large document", text: "中".repeat(50_000) }];
    await expect(generateCreativeText(runtime, model, "Summarize", undefined, text)).rejects.toThrow("reference text is too large");
    expect(completeSimple).not.toHaveBeenCalled();
    expect(streamSimple).not.toHaveBeenCalled();
  });
  it.each(["off", "high", "max"] as const)("passes %s reasoning to creative and document generation", async (reasoningLevel) => {
    const { runtime, completeSimple, streamSimple } = fixture(assistant("Generated text"));
    await generateCreativeText(runtime, model, "Write", reasoningLevel);
    await generateDesignDocumentMarkdown(runtime, model, { id: "rules", title: "Rules", markdown: "" }, "Write", reasoningLevel);
    expect(completeSimple).toHaveBeenCalledTimes(1);
    expect(streamSimple).toHaveBeenCalledTimes(1);
    for (const [sentModel, , options] of [...completeSimple.mock.calls, ...streamSimple.mock.calls]) {
      expect(sentModel).toBe(model);
      expect(sentModel.thinkingLevelMap?.max).toBe("ultra");
      if (reasoningLevel === "off") expect(options).not.toHaveProperty("reasoning");
      else expect(options?.reasoning).toBe(reasoningLevel);
    }
  });
  it("generates clean text without tools or conversation state", async () => {
    const completeSimple = vi.fn().mockResolvedValue(assistant("A polished image prompt."));
    const runtime = { completeSimple } as unknown as ModelRuntime;

    await expect(generateCreativeText(runtime, model, "Write a cinematic image prompt about a robot on a rooftop")).resolves.toBe("A polished image prompt.");
    expect(completeSimple).toHaveBeenCalledWith(
      model,
      expect.objectContaining({
        systemPrompt: expect.stringContaining("creative production workflow"),
        messages: [expect.objectContaining({ role: "user", content: "Write a cinematic image prompt about a robot on a rooftop" })],
      }),
      expect.objectContaining({ maxTokens: 2_000, maxRetries: 0 }),
    );
  });
  it("uses the requested analysis output budget and reports truncated responses", async () => {
    const { runtime, completeSimple } = fixture(assistant("Complete JSON"));
    await expect(generateCreativeText(runtime, model, "Analyze", undefined, [], 8_000)).resolves.toBe("Complete JSON");
    expect(completeSimple.mock.calls[0]![2]?.maxTokens).toBe(8_000);
    await generateCreativeText(runtime, { ...model, maxTokens: 4_096 }, "Analyze", undefined, [], 8_000);
    expect(completeSimple.mock.calls[1]![2]?.maxTokens).toBe(4_096);
    const truncated = fixture({ ...assistant("{\"world\":"), stopReason: "length" });
    await expect(generateCreativeText(truncated.runtime, model, "Analyze", undefined, [], 8_000))
      .rejects.toThrow("output limit");
  });
  it("sends a full multilingual analysis prompt instead of truncating it at 12,000 bytes", async () => {
    const { runtime, completeSimple } = fixture(assistant("Complete JSON"));
    const instruction = `${"剧本内容".repeat(1_200)}\n</screenplay>`;
    expect(Buffer.byteLength(instruction)).toBeGreaterThan(12_000);
    await generateCreativeText(runtime, model, instruction, "off", [], 8_000);
    expect(completeSimple.mock.calls[0]![1].messages[0]!.content).toBe(instruction);
    await expect(generateCreativeText(runtime, model, "剧".repeat(10_001), "off", [], 8_000))
      .rejects.toThrow("analysis input is too long");
  });
  it("distinguishes model failures from a successful empty response", async () => {
    const limited = fixture({ ...assistant(""), stopReason: "error", errorMessage: "429: rate limit exceeded" });
    await expect(generateCreativeText(limited.runtime, model, "Analyze", "off", [], 8_000))
      .rejects.toThrow("rate-limited");
    const interrupted = fixture({ ...assistant(""), stopReason: "aborted" });
    await expect(generateCreativeText(interrupted.runtime, model, "Analyze", "off", [], 8_000))
      .rejects.toThrow("interrupted");
    const empty = fixture(assistant(""));
    await expect(generateCreativeText(empty.runtime, model, "Analyze", "off", [], 8_000)).resolves.toBeUndefined();
  });
  it("reports an expired analysis deadline as a timeout", async () => {
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    const completeSimple = vi.fn<ModelRuntime["completeSimple"]>().mockImplementation(async () => {
      controller.abort();
      return { ...assistant(""), stopReason: "aborted" };
    });
    try {
      await expect(generateCreativeText({ completeSimple } as unknown as ModelRuntime, model, "Analyze", "off", [], 8_000))
        .rejects.toThrow("request timed out");
      expect(timeout).toHaveBeenCalledWith(120_000);
    } finally {
      timeout.mockRestore();
    }
  });
  it("removes leaked thinking from generated canvas text", async () => {
    const { runtime } = fixture(assistant("<thinking>private</thinking>A polished image prompt."));
    await expect(generateCreativeText(runtime, model, "Write a prompt")).resolves.toBe("A polished image prompt.");
  });
  it("rewrites using the complete Markdown and preserves relative image context", async () => {
    const { runtime, streamSimple } = fixture(assistant("## Rules\n\nRevised\n\n![Hero](../../assets/hero.png)"));
    const document = { id: "rules", title: "Game rules", markdown: "## Rules\n\n" + "种植与探索。".repeat(3000) + "\n\n![Hero](../../assets/hero.png)" };
    await expect(generateDesignDocumentMarkdown(runtime, model, document, "完善核心循环")).resolves.toEqual({ status: "complete", markdown: "## Rules\n\nRevised\n\n![Hero](../../assets/hero.png)" });
    const [, context, options] = streamSimple.mock.calls[0]!;
    expect(context.messages[0].content).toBe(JSON.stringify({ instruction: "完善核心循环", document: { title: document.title, markdown: document.markdown } }));
    expect(context.systemPrompt).toContain("Preserve sections, details, image links and relative asset paths");
    expect(options?.maxTokens).toBe(12_000);
  });
  it("rejects oversized input and keeps truncated output for review", async () => {
    const { runtime, streamSimple } = fixture({ ...assistant("Partial document"), stopReason: "length" });
    const document = { id: "rules", title: "Rules", markdown: "x".repeat(128_000) };
    expect(() => generateDesignDocumentMarkdown(runtime, model, document, "Revise")).toThrow("too large");
    expect(streamSimple).not.toHaveBeenCalled();
    await expect(generateDesignDocumentMarkdown(runtime, model, { ...document, markdown: "Rules" }, "Revise")).resolves.toEqual({ status: "incomplete", markdown: "Partial document", error: expect.stringContaining("output limit") });
  });
  it.each(["error", "aborted"] as const)("keeps partial text and the provider's %s reason", async (stopReason) => {
    const { runtime } = fixture({ ...assistant("## Recovered draft"), stopReason, errorMessage: "Provider connection lost" });
    await expect(generateDesignDocumentMarkdown(runtime, model, document, "Revise")).resolves.toEqual({ status: "incomplete", markdown: "## Recovered draft", error: "Provider connection lost" });
  });
  it.each<{ content: ResponseMessage["content"] }>([{ content: [] }, { content: [{ type: "thinking", thinking: "Private reasoning" }] }, { content: [{ type: "toolCall", id: "1", name: "write", arguments: { markdown: "Tool content" } }] }])("does not turn non-text output into a document", async ({ content }) => {
    const { runtime } = fixture({ ...assistant(""), content });
    await expect(generateDesignDocumentMarkdown(runtime, model, document, "Revise")).resolves.toMatchObject({ status: "empty", markdown: "", error: expect.stringContaining("no document text") });
  });
  it.each(["error event", "throw", "disconnect"])("recovers streamed text after %s without the final response", async (failure) => {
    const partial = assistant("## Draft\n\n正文");
    const streamSimple = vi.fn(() => ({
      async *[Symbol.asyncIterator]() {
        yield { type: "thinking_delta", contentIndex: 0, delta: "Not Markdown", partial };
        yield { type: "text_delta", contentIndex: 1, delta: "## Draft\n", partial };
        yield { type: "text_delta", contentIndex: 1, delta: "\n正文", partial };
        if (failure === "throw") throw new Error("Connection reset");
        if (failure === "error event") yield { type: "error", reason: "error", error: { ...assistant(""), errorMessage: "Connection reset", stopReason: "error" } };
      },
    }));
    const runtime = { streamSimple } as unknown as ModelRuntime;
    await expect(generateDesignDocumentMarkdown(runtime, model, document, "Revise")).resolves.toMatchObject({ status: "incomplete", markdown: "## Draft\n\n正文", error: expect.stringMatching(/Connection reset|connection ended/) });
  });
  it("reports timeout instead of a generic empty response", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort(new DOMException("Timed out", "TimeoutError")));
    try {
      const { runtime } = fixture({ ...assistant(""), stopReason: "aborted" });
      await expect(generateDesignDocumentMarkdown(runtime, model, document, "Revise")).resolves.toMatchObject({ status: "empty", error: expect.stringContaining("timed out") });
    } finally { timeout.mockRestore(); }
  });
  it("uses authoritative text blocks without duplicating streamed text or including thinking", async () => {
    const partial = assistant("");
    const runtime = { streamSimple: () => ({ async *[Symbol.asyncIterator]() {
      yield { type: "text_delta", contentIndex: 0, delta: "Old text", partial };
      yield { type: "text_end", contentIndex: 0, content: "## Rules\n", partial };
      yield { type: "thinking_end", contentIndex: 1, content: "Private reasoning", partial };
      yield { type: "text_end", contentIndex: 2, content: "\n正文", partial };
      yield { type: "error", reason: "error", error: { ...partial, stopReason: "error" } };
    } }) } as unknown as ModelRuntime;
    await expect(generateDesignDocumentMarkdown(runtime, model, document, "Revise")).resolves.toMatchObject({ status: "incomplete", markdown: "## Rules\n\n正文" });
  });
  it("requires review when the model asks for a tool instead of finishing", async () => {
    const { runtime } = fixture({ ...assistant("Draft"), stopReason: "toolUse" });
    await expect(generateDesignDocumentMarkdown(runtime, model, document, "Revise")).resolves.toMatchObject({ status: "incomplete", markdown: "Draft" });
  });

  it("generates a validated table from the complete snapshot with selected reasoning", async () => {
    const table = createCanvasTable("装备数值", "items"), candidate = structuredClone(table);
    candidate.rows[0]!.cells[candidate.columns[0]!.id] = "001";
    const { runtime, streamSimple } = fixture(assistant("```json\n" + JSON.stringify(candidate) + "\n```"));
    await expect(generateDesignTable(runtime, model, table, "添加装备", "high")).resolves.toEqual({ status: "complete", table: candidate });
    expect(JSON.parse(streamSimple.mock.calls[0]![1].messages[0].content as string)).toEqual({ instruction: "添加装备", table });
    expect(streamSimple.mock.calls[0]![2]).toMatchObject({ reasoning: "high", maxRetries: 0 });
    expect(table.rows[0]!.cells).toEqual({});
  });

  it.each(["malformed", "wrong-id", "wrong-type", "duplicate-row"])("rejects %s generated table data", async (problem) => {
    const table = createCanvasTable("Items", "items"), candidate = structuredClone(table);
    if (problem === "wrong-id") candidate.id = "other";
    if (problem === "wrong-type") candidate.rows[0]!.cells[candidate.columns[0]!.id] = 12;
    if (problem === "duplicate-row") candidate.rows[1]!.id = candidate.rows[0]!.id;
    const { runtime } = fixture(assistant(problem === "malformed" ? '{"rows":[' : JSON.stringify(candidate)));
    await expect(generateDesignTable(runtime, model, table, "Revise")).resolves.toMatchObject({ status: "invalid", error: expect.stringContaining("invalid table") });
  });

  it("never treats a truncated table as complete, even if its JSON is valid", async () => {
    const table = createCanvasTable("Items", "items");
    const { runtime } = fixture({ ...assistant(JSON.stringify(table)), stopReason: "length" });
    await expect(generateDesignTable(runtime, model, table, "Revise")).resolves.toMatchObject({ status: "incomplete", error: expect.stringContaining("output limit") });
  });
});

describe("novel adaptation", () => {
  const gateNovel = "【主线】\n小周在大门前。\n【分支点：怎么走】\n【分支一：走左门】\n他走进花园。\n【分支二：走右门】\n他走进车库。\n【汇合回主线】\n他走到院子里。";
  const gatePlan = { branchOptionCounts: [2], convergenceCount: 1 };
  const garden = [
    "▲他走进花园，鞋底踩到半截断掉的水管。水从泥土里冒出来，沿着石缝流进门槛下的地沟。",
    "▲他卷起裤脚蹚过水洼，捡起掉在地上的扳手，对准阀门拧了两次，锈死的把手终于松动。",
    "小周：水停了，您再试试门能不能推开。我在这边扶着，您别踩到那块松动的石头。",
    "▲老人从另一侧拉开院门，接过他递来的工具，指给他看门后已经松动的石阶。",
  ].join("\n");
  const garage = [
    "▲他走进车库，卷帘门只抬起半米便不再动了。一辆自行车倒在门后，车把卡在导轨里。",
    "▲小周从门下钻过去，握紧车把往回拉。后轮一转，脚踏板勾住了垂在墙边的电线。",
    "小周：先把电源关了，等我把车扶起来再开门。门上那个开关不行，得用配电箱里那个。",
    "▲灯灭了，他解开电线，把车推到一旁，朝开关旁的人挥了挥手，卷帘门终于升起。",
  ].join("\n");
  const gateScript = [
    "第1集：选择", "1-1 大门", "▲他在大门前。", "选项一：走左门", "选项二：走右门",
    "1-2 花园【分支：走左门】", garden, "1-3 车库【分支：走右门】", garage,
    "1-4 院子【汇合】", "▲他走到院子里。",
  ].join("\n");
  function gateResponses(screenplay: string, reverse = false) {
    const parsed = parseScreenplayText(screenplay.split("\n"), "gate.txt").tree;
    const sections = parsed.chapters.flatMap((chapter) => chapter.episodes.flatMap((episode) => episode.sections));
    const links = parsed.links.map((link, i) => ({
      fromSectionId: link.fromSectionId, toSectionId: link.toSectionId, status: "confirmed",
      label: reverse && i < 2 ? parsed.links[1 - i]!.label : link.label,
    }));
    return [
      assistant(JSON.stringify({ outline: "小周寻找出口。", characters: [{ name: "小周", role: "主角", description: "游客。" }], screenplay })),
      assistant(JSON.stringify({ sections: sections.map(({ id, kind }) => ({ id, kind, objective: "找到出口", prerequisite: "" })), links })),
    ];
  }

  it("requests a targeted repair for a short adaptation and stops after one unsuccessful retry", async () => {
    const short = gateResponses(gateScript.replace(garden, "▲他走进花园。\n时长：60秒\n【操作：长按】"))[0]!;
    const responses = [short, ...gateResponses(gateScript)];
    const completeSimple = vi.fn<ModelRuntime["completeSimple"]>(async () => responses.shift()!);
    const result = await adaptPlayableNovel({ completeSimple } as unknown as ModelRuntime, model, gateNovel, "gate.txt", undefined, "", gatePlan);
    expect(result.tree.source?.screenplayText).toBe(gateScript);
    expect(completeSimple.mock.calls[0]![1].systemPrompt).toContain("at least 30 seconds");
    const retry = JSON.parse(completeSimple.mock.calls[1]![1].messages[0]!.content as string);
    expect(retry.screenplayIssues).toEqual([expect.stringMatching(/1-2.*走左门.*1.25s.*30 seconds/)]);
    const failed = fixture(short);
    await expect(adaptPlayableNovel(failed.runtime, model, gateNovel, "gate.txt", undefined, "", gatePlan))
      .rejects.toThrow(/1-2.*30 seconds/);
    expect(failed.completeSimple).toHaveBeenCalledTimes(2);
  });

  it("rechecks the final analyzed paths and accepts a repaired multi-scene branch before a merge", async () => {
    const multi = gateScript.replace(garden, "▲小周走进花园。\n后续接1-4")
      .replace("1-4 院子【汇合】", `后续接1-5\n1-4 水管\n${garden}\n1-5 院子【汇合】`);
    const [screenplay] = gateResponses(multi);
    const scenes = parseScreenplayText(multi.split("\n"), "gate.txt").tree.chapters[0]!.episodes[0]!.sections;
    const analysis = (skip: boolean) => assistant(JSON.stringify({
      sections: scenes.map(({ id, kind }) => ({ id, kind, objective: "找出口", prerequisite: "" })),
      links: [[0, 1], [0, 2], [1, skip ? 4 : 3], [2, 4], [3, 4]].map(([from, to]) => ({
        fromSectionId: scenes[from!]!.id, toSectionId: scenes[to!]!.id,
        label: from === 0 ? scenes[to!]!.title : "继续", status: "confirmed",
      })),
    }));
    const responses = [screenplay, analysis(true), screenplay, analysis(false)];
    const completeSimple = vi.fn<ModelRuntime["completeSimple"]>(async () => responses.shift()!);
    const result = await adaptPlayableNovel({ completeSimple } as unknown as ModelRuntime, model, gateNovel, "gate.txt", undefined, "", gatePlan);
    expect(completeSimple.mock.calls[2]![1].systemPrompt).toMatch(/1-2.*30 seconds/);
    expect(result.tree.links).toContainEqual(expect.objectContaining({
      fromSectionId: scenes[1]!.id, toSectionId: scenes[3]!.id,
    }));
  });

  it("aligns swapped generated choices with unambiguous branch headings, including the source baseline", async () => {
    const responses = gateResponses(gateScript, true);
    const runtime = { completeSimple: async () => responses.shift()! } as unknown as ModelRuntime;
    const { tree } = await adaptPlayableNovel(runtime, model, gateNovel, "gate.txt", undefined, "短篇 · 1-5 集", gatePlan);
    const scenes = tree.chapters[0]!.episodes[0]!.sections;
    for (const branch of scenes.slice(1, 3)) {
      const link = tree.links.find((link) => link.toSectionId === branch.id);
      expect(link?.label).toBe(branch.title);
      expect(link?.sourceSnapshot?.label).toBe(branch.title);
    }
    const routes = storyTreeGenerationRoutes(completePlayableStoryTreeRoutes(tree), scenes[0]!);
    expect(routes.map((route) => [route.action?.text, route.toSectionId])).toEqual([
      ["选项一：走左门", scenes[1]!.id], ["选项二：走右门", scenes[2]!.id],
    ]);
    expect(tree.source?.screenplayText).toBe(gateScript);
  });

  it("keeps alternative destinations pending if titles cannot prove the match", async () => {
    const script = gateScript.replace("分支：走左门", "分支：赏花").replace("分支：走右门", "分支：修车");
    const responses = gateResponses(script);
    const runtime = { completeSimple: async () => responses.shift()! } as unknown as ModelRuntime;
    const { tree } = await adaptPlayableNovel(runtime, model, gateNovel, "gate.txt", undefined, "", gatePlan);
    expect(tree.links.slice(0, 2).map((route) => route.status)).toEqual(["suggested", "suggested"]);
  });

  it("uses explicit scene numbers even when alternative titles are different and the model reversed the choices", async () => {
    const script = gateScript.replace("分支：走左门", "分支：赏花").replace("分支：走右门", "分支：修车")
      .replace("选项一：走左门", "选项一：走左门，后续接1-2").replace("选项二：走右门", "选项二：走右门，后续接1-3");
    const responses = gateResponses(script, true);
    const runtime = { completeSimple: async () => responses.shift()! } as unknown as ModelRuntime;
    const { tree } = await adaptPlayableNovel(runtime, model, gateNovel, "gate.txt", undefined, "", gatePlan);
    const scenes = tree.chapters[0]!.episodes[0]!.sections;
    expect(tree.links.find((link) => link.toSectionId === scenes[1]!.id)?.label).toContain("走左门");
    expect(tree.links.find((link) => link.toSectionId === scenes[2]!.id)?.label).toContain("走右门");
  });

  it.each(["请生成第 1–3 集", "Episodes 1–3", "故事共30集，本次只写1-3集", "完整剧本，共三集"])(
    "retries missing episodes and validates the corrected range: %s", async (brief) => {
      const full = `${gateScript}\n第2集：相逢\n2-1 门外\n他遇到邻居。\n第3集：回家\n3-1 家中\n他关上门。`;
      const responses = [gateResponses(gateScript)[0]!, ...gateResponses(full)];
      const completeSimple = vi.fn<ModelRuntime["completeSimple"]>(async () => responses.shift()!);
      const result = await adaptPlayableNovel({ completeSimple } as unknown as ModelRuntime, model, gateNovel, "gate.txt", undefined, brief, gatePlan);
      expect(result.tree.chapters[0]!.episodes.map((episode) => episode.number)).toEqual([1, 2, 3]);
      expect(completeSimple.mock.calls[1]![1].systemPrompt).toContain("episodes 1-3");
    },
  );

  it("does not accept a short result after retry or manufacture decisions for explicit linear mode", async () => {
    const { runtime, completeSimple } = fixture(gateResponses(gateScript)[0]!);
    await expect(adaptPlayableNovel(runtime, model, gateNovel, "gate.txt", undefined, "第1至6集", gatePlan))
      .rejects.toThrow("episodes 1-6");
    expect(completeSimple).toHaveBeenCalledTimes(2);
    const brief = "分支与结局：单线直通结局";
    const responses = [assistant(JSON.stringify({ mainline: [{ type: "prose", text: "小周直接回家。" }] })),
      ...gateResponses("第1集：回家\n1-1 门外\n小周推开门。\n1-2 房间【结局】\n他回到了家。")];
    const linear = { completeSimple: async () => responses.shift()! } as unknown as ModelRuntime;
    const novel = await generatePlayableStoryNovel(linear, model, brief);
    expect(novel.branchOptionCounts).toEqual([]);
    const { tree } = await adaptPlayableNovel(linear, model, novel.text, "gate.txt", undefined, brief, novel);
    expect(tree.links).toHaveLength(1);
  });

  it("writes marked mainline and 2-4 prose branches during the novel stage", async () => {
    const { runtime, completeSimple } = fixture(assistant(JSON.stringify({
      mainline: [
        { type: "prose", text: "林夏回到旧城，在信箱里发现一封无名信。" },
        {
          type: "branch",
          decision: "如何处理这封信",
          options: [
            {
              label: "立即拆信",
              content: [{ type: "prose", text: "林夏拆开信，找到旧案地址。" }],
            },
            {
              label: "交给警方",
              content: [{ type: "prose", text: "林夏留下副本后将信交给警方。" }],
            },
            {
              label: "先调查寄件人",
              content: [{ type: "prose", text: "林夏沿邮戳找到寄件人住处。" }],
            },
          ],
          convergence: "三条线索最终都指向旧城档案馆。",
        },
        { type: "prose", text: "林夏决定前往档案馆核对线索。" },
      ],
    })));

    const novel = await generatePlayableStoryNovel(
      runtime,
      model,
      "写一部关于记者林夏调查旧案的悬疑互动剧。",
    );

    expect(novel.text).toContain("【主线】");
    expect(novel.text).toContain("【分支点：如何处理这封信】");
    expect(novel.text).toContain("【分支一：立即拆信】");
    expect(novel.text).toContain("【分支二：交给警方】");
    expect(novel.text).toContain("【分支三：先调查寄件人】");
    expect(novel.text).toContain("【汇合回主线】");
    expect(novel.branchOptionCounts).toEqual([3]);
    expect(completeSimple.mock.calls[0]![1].systemPrompt).toContain("swapping the outcomes");
    expect(completeSimple.mock.calls[0]![1].systemPrompt).toContain("Never add branches to a linear story");
    expect(completeSimple.mock.calls[0]![1].systemPrompt).toContain(
      "Each meaningful branch point has 2 to 4 branches",
    );
    expect(completeSimple.mock.calls[0]![1].systemPrompt).toContain(
      "Establish a specific audience-facing story promise",
    );
    expect(completeSimple.mock.calls[0]![1].systemPrompt).toContain(
      "each major scene should change the situation rather than restate it",
    );
    expect(completeSimple.mock.calls[0]![1].systemPrompt).toContain(
      "Vary the hook and plant evidence before reversals",
    );
  });

  it("preserves nested branches that continue to separate endings without convergence", async () => {
    const { runtime } = fixture(assistant(JSON.stringify({
      mainline: [
        { type: "prose", text: "林夏发现旧案档案少了一页。" },
        {
          type: "branch",
          decision: "是否相信档案管理员",
          options: [
            {
              label: "相信管理员",
              content: [
                { type: "prose", text: "管理员承认藏起了那一页。" },
                {
                  type: "branch",
                  decision: "如何处理管理员",
                  options: [
                    {
                      label: "帮助他公开证据",
                      content: [{ type: "prose", text: "两人公开证据，管理员承担了责任。" }],
                    },
                    {
                      label: "独自带走证据",
                      content: [{ type: "prose", text: "林夏带走证据，管理员留下来面对调查。" }],
                    },
                  ],
                },
              ],
            },
            {
              label: "立即报警",
              content: [{ type: "prose", text: "警方介入后，管理员拒绝再提供线索。" }],
            },
          ],
        },
      ],
    })));

    const novel = await generatePlayableStoryNovel(
      runtime,
      model,
      "写一部记者调查旧案的互动悬疑故事。",
    );

    expect(novel.branchPointCount).toBe(2);
    expect(novel.branchOptionCounts).toEqual([2, 2]);
    expect(novel.branchCount).toBe(4);
    expect(novel.convergenceCount).toBe(0);
    expect(novel.text).toContain("【分支点：是否相信档案管理员】");
    expect(novel.text).toContain("【分支点：如何处理管理员】");
    expect(novel.text).toContain("【分支各自发展至结局】");
    expect(novel.text.match(/【分支各自发展至结局】/gu)).toHaveLength(2);
    expect(novel.text).not.toContain("【汇合回");
    expect(novel.text).toContain("管理员承担了责任");
    expect(novel.text).toContain("管理员留下来面对调查");
    expect(novel.text).toContain("管理员拒绝再提供线索");
  });

  it("preserves the novel-stage branch plan when adapting to scenes and routes", async () => {
    const screenplay = "第1篇章，旧城\n第1集：来信\n1-1 信箱\n林夏发现一封信。";
    const interactiveScreenplay = [
      "第1篇章，旧城",
      "第1集：来信",
      "1-1 信箱",
      "林夏发现一封没有署名的信。",
      "选项一：立即拆开信",
      "选项二：把信交给警方",
      "1-2 拆信【分支：AI补充·待审阅·拆信】",
      "林夏拆开信，发现里面写着旧城的地址。她把信纸铺在窗玻璃上，一行被墨水盖住的小字透了出来。",
      "▲她拿起铅笔，沿着字迹一笔一画把门牌号描到本子上，又翻开随身带着的旧城地图。",
      "林夏：这条路十年前就改了名字。你看，门牌编号的顺序也反过来了。要是照现在的地址找过去，我们根本就找不到写信的人。",
      "1-3 交给警方【分支：AI补充·待审阅·警方】",
      "林夏先拍下信封，再把信交给警方登记。值班民警递过一张表，让她把收信的时间和地点都写清楚。",
      "林夏：信箱的钥匙一直在我手里。昨天傍晚我出门前还打开看过，里面什么都没有。能不能查一下昨晚大门口的录像？",
      "▲民警指着她拍下的邮戳，拿出透明袋封好原件，撕下回执，写上负责人的联系方式。林夏把回执夹进随身的笔记本。",
      "1-4 线索汇合【汇合】",
      "警方登记了线索，林夏继续调查信中地址。",
    ].join("\n");
    const parsed = parseScreenplayText(
      interactiveScreenplay.split("\n"),
      "novel.txt",
    ).tree;
    const section = parsed.chapters[0]!.episodes[0]!.sections[0]!;
    const analysis = JSON.stringify({
      sections: [{
        id: section.id, kind: section.kind, objective: "发现来信", prerequisite: "",
      }, ...parsed.chapters[0]!.episodes[0]!.sections.slice(1).map((item) => ({
        id: item.id, kind: item.kind, objective: "处理线索", prerequisite: "",
      }))],
      links: parsed.links.map(({ fromSectionId, toSectionId, label }) => ({
        fromSectionId,
        toSectionId,
        label,
        status: "confirmed",
      })),
    });
    const duplicateInteractiveScreenplay = interactiveScreenplay.replace(
      "选项二：把信交给警方",
      "选项二：立即拆开信",
    );
    const adaptation = {
      outline: "林夏回到旧城调查来信揭开的旧案。",
      characters: [{ name: "林夏", role: "主角", description: "调查旧案的记者。" }],
    };
    const responses = [
      assistant("第一段：林夏回到旧城。"),
      assistant("第二段：林夏发现来信。"),
      assistant("第三段：信件揭开旧案真相。"),
      assistant(JSON.stringify({
        ...adaptation,
        screenplay: duplicateInteractiveScreenplay,
      })),
      assistant(JSON.stringify({ ...adaptation, screenplay: interactiveScreenplay })),
      assistant(analysis),
    ];
    const completeSimple = vi.fn<ModelRuntime["completeSimple"]>(async () =>
      responses.shift()!,
    );
    const runtime = { completeSimple } as unknown as ModelRuntime;
    const novel = [
      "【主线】",
      "林夏回到旧城。".repeat(16_000),
      "【分支点：如何处理来信】",
      "【分支一：立即拆信】",
      "林夏拆开信，找到旧城地址。",
      "【分支二：交给警方】",
      "林夏先拍下信封，再把信交给警方。",
      "【汇合回主线】",
      "林夏继续调查信中地址。",
    ].join("\n");

    const result = await adaptPlayableNovel(
      runtime,
      model,
      novel,
      "novel.txt",
      undefined,
      undefined,
      { branchOptionCounts: [2], convergenceCount: 1 },
    );

    expect(result.materials.sourceNovel).toBe(novel);
    expect(completeSimple).toHaveBeenCalledTimes(6);
    const summaryCalls = completeSimple.mock.calls.slice(0, 3);
    expect(summaryCalls.every(([, request]) =>
      request.systemPrompt?.includes("preparing supplied novel material"),
    )).toBe(true);
    const adaptationInput = JSON.parse(
      completeSimple.mock.calls[3]![1].messages[0]!.content as string,
    ) as {
      sourceMaterialType: string;
      novel: string;
      branchPlan: { branchOptionCounts: number[]; convergenceCount: number };
    };
    expect(adaptationInput.sourceMaterialType).toBe("chronological_summary");
    expect(adaptationInput.novel).toContain("林夏回到旧城");
    expect(adaptationInput.novel).toContain("信件揭开旧案真相");
    expect(completeSimple.mock.calls[3]![1].systemPrompt)
      .toContain("novel already contains the complete branch structure");
    expect(completeSimple.mock.calls[3]![1].systemPrompt)
      .toContain("Source fidelity overrides any craft suggestion");
    expect(completeSimple.mock.calls[3]![1].systemPrompt)
      .toContain("every choice and player operation must have distinct wording");
    expect(completeSimple.mock.calls[4]![1].systemPrompt)
      .toContain("repeats choice or operation text");
    expect(adaptationInput.branchPlan).toEqual({
      branchOptionCounts: [2],
      convergenceCount: 1,
    });
    const sections = parsed.chapters[0]!.episodes[0]!.sections;
    expect(sections.filter((item) => item.kind === "branch")).toHaveLength(2);
    expect(sections.filter((item) => item.kind === "merge")).toHaveLength(1);
    expect(sections[0]!.beats.filter((beat) => beat.kind === "choice")).toHaveLength(2);
    expect(result.tree.links).toHaveLength(4);
    expect(result.tree.chapters[0]!.episodes[0]!.sections[0]!.canvasNodeId)
      .toBeUndefined();
  });

  it("does not let screenplay adaptation invent missing novel-stage branches", async () => {
    const linearScreenplay = "第1篇章，旧城\n第1集：来信\n1-1 信箱\n林夏发现一封信。";
    const branchStructuredNovel = [
      "【主线】",
      "林夏发现一封信。",
      "【分支点：如何处理来信】",
      "【分支一：立即拆信】",
      "林夏拆开信。",
      "【分支二：交给警方】",
      "林夏把信交给警方。",
      "【汇合回主线】",
      "林夏继续调查。",
    ].join("\n");
    const completeSimple = vi.fn<ModelRuntime["completeSimple"]>()
      .mockResolvedValue(assistant(JSON.stringify({
        outline: "林夏调查一封来信。",
        characters: [{ name: "林夏", role: "主角", description: "调查记者。" }],
        screenplay: linearScreenplay,
      })));

    await expect(adaptPlayableNovel(
      { completeSimple } as unknown as ModelRuntime,
      model,
      branchStructuredNovel,
      "novel.txt",
      undefined,
      undefined,
      { branchOptionCounts: [2], convergenceCount: 1 },
    )).rejects.toThrow("did not preserve the novel-stage branch structure");
    expect(completeSimple).toHaveBeenCalledTimes(2);
  });
});

type ResponseMessage = Awaited<ReturnType<ModelRuntime["completeSimple"]>>;
const document = { id: "rules", title: "Rules", markdown: "Original document" };
function assistant(text: string) {
  return { role: "assistant", content: [{ type: "text", text }], stopReason: "stop" } as ResponseMessage;
}
function fixture(message: ResponseMessage) {
  const completeSimple = vi.fn<ModelRuntime["completeSimple"]>().mockResolvedValue(message);
  const streamSimple = vi.fn<ModelRuntime["streamSimple"]>(() => ({
    async *[Symbol.asyncIterator]() {
      if (message.stopReason === "error" || message.stopReason === "aborted") yield { type: "error", reason: message.stopReason, error: message };
      else yield { type: "done", reason: message.stopReason, message };
    },
  }) as unknown as ReturnType<ModelRuntime["streamSimple"]>);
  return { runtime: { completeSimple, streamSimple } as unknown as ModelRuntime, completeSimple, streamSimple };
}
