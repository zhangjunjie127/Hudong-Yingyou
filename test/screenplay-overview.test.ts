import { describe, expect, it } from "vitest";
import { analyzeScreenplayOverviewChunk } from "../src/renderer/screenplay-overview.js";
import { combineScreenplayOverviews, parseScreenplayCharacterReview, parseScreenplayCharacterReviewBatch, parseScreenplayEvidence, parseScreenplayGoalSummary, parseScreenplayNarrativeSummary, parseScreenplayOverview, screenplayCharacterPairs, screenplayCharacterReviewBatchInstruction, screenplayCharacterReviewBatches, screenplayGoalSummaryInstruction, screenplayInteractionExperience, screenplayNarrativeSummaryBatches, screenplayNarrativeSummaryInstruction, screenplayOverviewCacheKey, screenplayOverviewChunks, screenplayOverviewDraftPreview, screenplayOverviewFingerprint, screenplayOverviewInstruction, screenplayOverviewListSummaryInstruction, screenplayOverviewMatchesCurrentSource, screenplayPlotSummaryInstruction, uniqueScreenplayGenres } from "../src/renderer/screenplay-overview.js";
import { isPlayableStoryTree, type PlayableStoryTree } from "../src/shared/playable-story-tree.js";

describe("screenplay overview", () => {
  const fragment = { id: "4-6", label: "4-6", sectionId: "s", sourceText: "信", text: "信" };
  it("keeps valid assets when empty lists are omitted or null", async () => {
    let requests = 0;
    const result = await analyzeScreenplayOverviewChunk(fragment, "source", async () => {
      requests++;
      return JSON.stringify({ world: "", outline: "来信", characters: [], props: ["信"], evidence: null,
        coreElementOccurrences: { props: [{ name: "信", appearances: 1 }] } });
    });
    expect(requests).toBe(1);
    expect(result.overview.coreElementOccurrences?.props).toEqual([{ name: "信", appearances: 1 }]);
    expect(result.evidence).toEqual([]);
  });

  it("recovers repeated malformed responses by separating story and assets", async () => {
    const replies = ["{", "{", '{"world":"","outline":"来信"}', '{"characters":[],"props":["信"]}'];
    const result = await analyzeScreenplayOverviewChunk(fragment, "source", async () => replies.shift()!);
    expect(result.overview).toMatchObject({ outline: "来信", props: ["信"] });
  });

  it("never retries authentication failures as formatting errors", async () => {
    let requests = 0;
    await expect(analyzeScreenplayOverviewChunk(fragment, "source", async () => {
      requests++;
      throw new Error("401 Unauthorized");
    })).rejects.toThrow("401 Unauthorized");
    expect(requests).toBe(1);
  });

  it("keeps only repeatedly visible core elements and preserves distinct character outfits", () => {
    const part = (label: string, coreElementOccurrences: NonNullable<NonNullable<PlayableStoryTree["overview"]>["coreElementOccurrences"]>) => ({
      label,
      overview: {
        sourceFingerprint: "source",
        world: "",
        outline: "",
        characters: [],
        props: [],
        coreElementOccurrences,
      },
    });
    const overview = combineScreenplayOverviews("source", [
      part("第一集 / 1-1 站台", { characters: [{ name: "林澈", appearances: 1 }], scenes: [{ name: "地铁站", appearances: 1 }], props: [{ name: "车票", appearances: 1 }], characterLooks: [{ characterName: "林澈", outfit: "制服" }] }),
      part("第一集 / 1-2 车厢", { characters: [{ name: "林澈", appearances: 1 }], scenes: [{ name: "地铁站", appearances: 1 }], props: [{ name: "车票", appearances: 1 }], characterLooks: [{ characterName: "林澈", outfit: "便服" }] }),
      part("第二集 / 2-1 出口", { characters: [{ name: "林澈", appearances: 1 }], scenes: [{ name: "地铁站", appearances: 1 }], props: [{ name: "车票", appearances: 1 }], characterLooks: [] }),
      part("第二集 / 2-2 屋内", { characters: [{ name: "邻居", appearances: 1 }, { name: "老人", appearances: 1 }], scenes: [{ name: "出租屋", appearances: 1 }], props: [{ name: "茶杯", appearances: 1 }], characterLooks: [{ characterName: "老人", outfit: "雨衣" }] }),
    ]);

    expect(overview.coreElements).toEqual({
      characters: ["林澈", "老人"],
      scenes: ["地铁站"],
      props: ["车票"],
      characterLooks: [
        { characterName: "林澈", outfit: "制服" },
        { characterName: "林澈", outfit: "便服" },
        { characterName: "老人", outfit: "雨衣" },
      ],
    });
    expect(overview.characters).toEqual([]);
  });

  it("asks analysis to exclude mentions and retain outfit variants below the appearance threshold", () => {
    const instruction = screenplayOverviewInstruction("第一集 / 1-1 站台\n林澈穿制服登场。");
    expect(instruction).toContain("at least three actual appearances");
    expect(instruction).toContain("Do not count mere dialogue/name mentions");
    expect(instruction).toContain("Each genuinely different outfit is an independent look");
  });

  it("validates shortlist data and persisted removals without requiring the new fields in older trees", () => {
    const base = { version: 1 as const, chapters: [], links: [] };
    expect(isPlayableStoryTree({
      ...base,
      removedCoreElements: { characters: ["林澈"], scenes: [], props: [], characterLooks: [] },
    })).toBe(true);
    expect(isPlayableStoryTree({
      ...base,
      removedCoreElements: { characters: ["林澈"], scenes: [], props: [], characterLooks: "invalid" },
    })).toBe(false);
    expect(isPlayableStoryTree(base)).toBe(true);
  });

  it("batches all narrative notes for whole-story synthesis without exact duplicates", () => {
    const notes = Array.from({ length: 140 }, (_, index) => `线索${index}${"描述".repeat(30)}`);
    const batches = screenplayNarrativeSummaryBatches([...notes, notes[0]!, "未明确"]);
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.flat()).toEqual(notes);
    expect(screenplayNarrativeSummaryInstruction(batches[0]!)).toContain("whole-story");
    expect(parseScreenplayNarrativeSummary('{"summary":"以对话推动剧情，悬念逐步揭示。"}')).toBe("以对话推动剧情，悬念逐步揭示。");
    expect(() => parseScreenplayNarrativeSummary('{"summary":"第一行\\n第二行"}')).toThrow();
  });

  it("summarizes goals across the whole screenplay instead of exposing per-scene candidates", () => {
    const instruction = screenplayGoalSummaryInstruction([
      "Core-goal candidate: 找到失踪的姐姐",
      "Secondary-goal candidate: 查清旧车站的秘密",
      "Secondary-goal candidate: 在旧车站发现一张车票",
      "Secondary-goal candidate: 找到失踪的姐姐",
    ]);
    expect(instruction).toContain("whole screenplay");
    expect(instruction).toContain("not scene by scene or episode by episode");
    expect(instruction).toContain("outlines as primary evidence");
    expect(instruction).toContain("recurring character arcs");
    expect(instruction).toContain("component, prerequisite, milestone, or outcome of the core goal");
    expect(instruction).toContain("one-off events");
    expect(parseScreenplayGoalSummary(JSON.stringify({
      coreGoal: "找到失踪的姐姐并揭开她失踪背后的真相",
      sideGoals: ["查清旧车站的秘密", "找到失踪的姐姐并揭开她失踪背后的真相。"],
    }))).toEqual({
      coreGoal: "找到失踪的姐姐并揭开她失踪背后的真相",
      sideGoals: ["查清旧车站的秘密"],
    });
    expect(() => parseScreenplayGoalSummary(JSON.stringify({
      coreGoal: "第一句。\n第二句。",
      sideGoals: [],
    }))).toThrow();
  });

  it("removes semantic duplicates of the core goal and repeated subplot candidates", () => {
    expect(parseScreenplayGoalSummary(JSON.stringify({
      coreGoal: "找到淘小宝并修好基因库，使次元坐标重新对上，帮助桃甜回家。",
      sideGoals: [
        "修复正版基因库、找回次元坐标，帮助桃甜回到现代世界。",
        "猫天天依靠民众口碑维持力量，找回记忆、身份与被偷走的正版基因库。",
        "桃甜与猫天天在逃亡和互助中建立信任与感情。",
        "桃甜与猫天天在逃亡中建立感情与信任。",
      ],
    }))).toEqual({
      coreGoal: "找到淘小宝并修好基因库，使次元坐标重新对上，帮助桃甜回家。",
      sideGoals: [
        "猫天天依靠民众口碑维持力量，找回记忆、身份与被偷走的正版基因库。",
        "桃甜与猫天天在逃亡和互助中建立信任与感情。",
      ],
    });
  });

  it("keeps every story-level summary separate from scene and episode lists", () => {
    const plotInstruction = screenplayPlotSummaryInstruction(["【第一场】发现信件", "【第二场】找到旧车站"]);
    expect(plotInstruction).toContain("single continuous synopsis");
    expect(plotInstruction).toContain("not analysis notes, a scene list, or an episode-by-episode recap");
    expect(screenplayOverviewListSummaryInstruction("clues", []).toLowerCase()).toContain("episode-level discoveries");
    expect(screenplayOverviewListSummaryInstruction("narrativeRules", []).toLowerCase()).toContain("episode-specific mechanics");
    expect(screenplayOverviewListSummaryInstruction("endings", []).toLowerCase()).toContain("episode wrap-ups");
  });
  it("preserves analyzed locations and narrative elements in the saved overview", () => {
    const overview = parseScreenplayOverview(JSON.stringify({
      world: "", outline: "", characters: [], props: [],
      worldProfile: {
        timeAndPlace: "当代旧城", socialOrder: "地方家族掌握资源",
        rules: ["档案被家族控制"], stakes: ["调查可能招致报复"],
      },
      scenes: ["木屋"], conflicts: ["寻找真相"], clues: ["旧信"],
      narrativeRules: ["限时选择"], endings: ["平安归来"],
      genres: ["悬疑"], narrativeStyle: "第三人称", narrativeProfile: {
        perspective: "第三人称跟随", timeStructure: "顺叙", informationRelease: "线索递进与结尾悬念", rhythmTone: "快节奏悬疑",
      }, interactionExperience: ["限时抉择"],
      coreGoal: "寻找真相", sideGoals: ["找到旧信"],
    }), "source");
    const combined = combineScreenplayOverviews("source", [{ label: "第一场", overview }], ["choice", "timed-operation"]);
    expect(combined.scenes).toEqual(["木屋"]);
    expect(combined.conflicts).toEqual(["寻找真相"]);
    expect(combined.clues).toEqual(["旧信"]);
    expect(combined.narrativeRules).toEqual(["限时选择"]);
    expect(combined.endings).toEqual(["平安归来"]);
    expect(combined.genres).toEqual(["悬疑"]);
    expect(combined.narrativeStyle).toBe("第三人称");
    expect(combined.worldProfile).toEqual({
      timeAndPlace: "当代旧城", socialOrder: "地方家族掌握资源",
      rules: ["档案被家族控制"], stakes: ["调查可能招致报复"],
    });
    expect(combined.narrativeProfile).toEqual({
      perspective: "第三人称跟随", timeStructure: "顺叙", informationRelease: "线索递进与结尾悬念", rhythmTone: "快节奏悬疑",
    });
    expect(combined.interactionExperience).toEqual(["choice", "timed-operation"]);
    expect(combined.coreGoal).toBe("");
    expect(combined.sideGoals).toEqual([]);
    expect(isPlayableStoryTree({ version: 1, chapters: [], links: [], overview: combined })).toBe(true);
    expect(isPlayableStoryTree({
      version: 1,
      chapters: [],
      links: [],
      overviewDraft: {
        sourceFingerprint: "source",
        status: "failed",
        error: "模型连接失败",
        failedChunkLabel: "第一场",
        parts: [{ id: "scene-1", label: "第一场", overview, evidence: [] }],
      },
    })).toBe(true);
  });
  it("merges repeated genre labels across screenplay fragments", () => {
    const first = parseScreenplayOverview(JSON.stringify({
      world: "", outline: "", characters: [], props: [], genres: ["悬疑", "都市"],
    }), "source");
    const second = parseScreenplayOverview(JSON.stringify({
      world: "", outline: "", characters: [], props: [], genres: ["悬疑", "都市"],
    }), "source");

    const combined = combineScreenplayOverviews("source", [
      { label: "第一集", overview: first },
      { label: "第二集", overview: second },
    ]);

    expect(combined.genres).toEqual(["悬疑", "都市"]);
  });
  it("normalizes spacing and full-width variants when deduplicating genre labels", () => {
    expect(uniqueScreenplayGenres(["悬疑", " 悬疑 ", "悬 疑", "都市", "都市，"]))
      .toEqual(["悬疑", "都市"]);
  });
  it("keys cached results by project, selected model and full instruction", async () => {
    const model = { provider: "test", id: "one" };
    const first = await screenplayOverviewCacheKey("project-a", model, "scene");
    expect(first).toMatch(/^[0-9a-f]{64}$/u);
    expect(await screenplayOverviewCacheKey("project-a", model, "scene")).toBe(first);
    expect(await screenplayOverviewCacheKey("project-b", model, "scene")).not.toBe(first);
    expect(await screenplayOverviewCacheKey("project-a", { ...model, id: "two" }, "scene")).not.toBe(first);
    expect(await screenplayOverviewCacheKey("project-a", model, "changed")).not.toBe(first);
  });
  it("accepts structured material without changing the screenplay", () => {
    const result = parseScreenplayOverview(JSON.stringify({
      world: "旧城",
      outline: "寻找来信",
      characters: [{ name: "林夏", role: "主角", description: "记者" }],
      props: ["旧信"],
    }), "source-1");
    expect(result).toEqual({
      sourceFingerprint: "source-1",
      world: "旧城",
      outline: "寻找来信",
      characters: [{ name: "林夏", role: "主角", description: "记者" }],
      props: ["旧信"],
    });
    expect(screenplayOverviewInstruction("原剧本").includes("原剧本")).toBe(true);
  });

  it("recovers valid overview JSON with a model preamble and missing empty character fields", () => {
    const result = parseScreenplayOverview([
      "我会严格遵循格式。",
      '```json',
      '{"world":"古玩江湖","outline":"苏尘下山复仇","characters":[{"name":"苏尘","description":"寻找父母遇害真相"}],"props":[]}',
      '```',
    ].join("\n"), "source-2");
    expect(result).toMatchObject({
      world: "古玩江湖",
      characters: [{ name: "苏尘", role: "", description: "寻找父母遇害真相" }],
    });
  });

  it("keeps valid screenplay analysis when optional profile fields have invalid shapes", () => {
    const result = parseScreenplayOverview(JSON.stringify({
      world: "古玩江湖",
      outline: "苏尘寻找父母遇害真相。",
      characters: [{ name: "苏尘", role: "主角", description: "鉴宝师" }],
      props: ["旧铜牌"],
      scenes: ["古玩市场"],
      worldProfile: { timeAndPlace: "当代金陵", rules: "不存在数组中" },
      narrativeProfile: ["不是结构化画像"],
    }), "source-3");

    expect(result).toMatchObject({
      world: "古玩江湖",
      outline: "苏尘寻找父母遇害真相。",
      characters: [{ name: "苏尘", role: "主角" }],
      props: ["旧铜牌"],
      scenes: ["古玩市场"],
    });
    expect(result.worldProfile).toBeUndefined();
    expect(result.narrativeProfile).toBeUndefined();
  });

  it("builds a visible partial overview from matching saved analysis fragments", () => {
    const tree = parseTreeForIdentity("scene-1");
    tree.source = {
      fileName: "剧本.txt",
      fingerprint: "source-1",
      screenplayText: "第1集\n1-1 房间\n林夏发现一封旧信。",
    };
    const fingerprint = screenplayOverviewFingerprint(tree);
    tree.overviewDraft = {
      sourceFingerprint: fingerprint,
      status: "running",
      parts: [{
        id: "part-1",
        label: "第1集 / 1-1 房间",
        overview: parseScreenplayOverview(JSON.stringify({
          world: "旧城区",
          outline: "林夏发现一封旧信。",
          characters: [{ name: "林夏", role: "主角", description: "寻找真相" }],
          props: ["旧信"],
          scenes: ["房间"],
        }), fingerprint),
        evidence: [],
      }],
    };

    expect(screenplayOverviewDraftPreview(tree)).toMatchObject({
      world: "旧城区",
      outline: expect.stringContaining("林夏发现一封旧信"),
      characters: [{ name: "林夏", role: "主角" }],
      props: [expect.stringContaining("旧信")],
      scenes: ["房间"],
    });
    tree.source.screenplayText += "\n新增正文";
    expect(screenplayOverviewDraftPreview(tree)).toBeUndefined();
  });

  it("rejects incomplete model output and detects a changed source", () => {
    expect(() => parseScreenplayOverview('{"outline":"故事"}', "source")).toThrow();
    const tree: PlayableStoryTree = { version: 1, chapters: [], links: [] };
    const changed: PlayableStoryTree = {
      ...tree,
      chapters: [{ id: "c", title: "篇章", episodes: [{
        id: "e", number: 1, title: "第一集", sections: [{
          id: "s", episodeNumber: 1, sceneNumber: 1, title: "来信", kind: "scene",
          objective: "", prerequisite: "", beats: [], scriptText: "一封信。",
          sourceSnapshot: { heading: "", body: "", title: "", beats: [] },
        }],
      }] }],
    };
    expect(screenplayOverviewFingerprint(tree)).not.toBe(screenplayOverviewFingerprint(changed));
  });

  it("marks an overview stale when an identical scene is recreated with a new identity", () => {
    const original = parseTreeForIdentity("old-scene");
    const recreated = parseTreeForIdentity("new-scene");
    expect(screenplayOverviewFingerprint(original)).not.toBe(screenplayOverviewFingerprint(recreated));
  });

  it("keeps a saved screenplay overview current across node normalization", () => {
    const original = parseTreeForIdentity("scene-1");
    original.source = {
      fileName: "剧本.txt",
      fingerprint: "source-1",
      screenplayText: "第1集\n1-1 房间\n主角推门。",
    };
    const normalized = structuredClone(original);
    normalized.chapters[0]!.episodes[0]!.sections[0]!.title = "房间_1";
    normalized.chapters[0]!.episodes[0]!.sections[0]!.sourceSnapshot.title = "房间_1";
    expect(screenplayOverviewFingerprint(normalized)).toBe(screenplayOverviewFingerprint(original));

    normalized.source!.screenplayText = "第1集\n1-1 房间\n主角推门后发现旧信。";
    expect(screenplayOverviewFingerprint(normalized)).not.toBe(screenplayOverviewFingerprint(original));
  });

  it("accepts a legacy completed overview without calling the model again", () => {
    const tree = parseTreeForIdentity("scene-1");
    tree.source = {
      fileName: "剧本.txt",
      fingerprint: "source-1",
      screenplayText: "第1集\n1-1 房间\n主角推门。",
    };
    tree.overview = {
      sourceFingerprint: screenplayOverviewFingerprint({ ...tree, source: undefined }),
      world: "旧城",
      outline: "主角推门。",
      characters: [],
      props: [],
    };
    expect(screenplayOverviewMatchesCurrentSource(tree)).toBe(true);
  });

  it("splits long scenes without losing text and keeps source labels", () => {
    const text = "场景内容".repeat(2_000);
    const tree: PlayableStoryTree = { version: 1, links: [], chapters: [{
      id: "c", title: "第一章", episodes: [{ id: "e", number: 1, title: "来信", sections: [{
        id: "s", episodeNumber: 1, sceneNumber: 1, title: "室内", kind: "scene",
        objective: "", prerequisite: "", beats: [], scriptText: text,
        sourceSnapshot: { heading: "", body: "", title: "", beats: [] },
      }] }],
    }] };
    const chunks = screenplayOverviewChunks(tree);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((chunk) => chunk.text.slice(chunk.text.indexOf("\n") + 1)).join("")).toBe(text);
    const overview = parseScreenplayOverview('{"world":"","outline":"进门","characters":[],"props":["信"]}', "v1");
    const combined = combineScreenplayOverviews("v1", chunks.map((chunk) => ({ label: chunk.label, overview })));
    expect(combined.outline).toContain("1-1 室内");
    expect(combined.props).toHaveLength(chunks.length);
  });

  it("checks quotations against the actual scene fragment without trusting the model", () => {
    const chunk = { id: "chunk-1", label: "第1集 / 1-1", sectionId: "scene-1", text: "标签\n林夏拿起旧信。", sourceText: "林夏拿起旧信。" };
    const evidence = parseScreenplayEvidence(JSON.stringify({ evidence: [
      { theme: "clues", claim: "发现线索", quote: "林夏拿起旧信" },
      { claim: "看见真相", quote: "信中写着真相" },
      { theme: "plot", kind: "inference", claim: "没有依据", quote: "" },
    ] }), chunk);
    expect(evidence.map((item) => item.matched)).toEqual([true, false, false]);
    expect(evidence[0]).toMatchObject({ sectionId: "scene-1", label: "第1集 / 1-1" });
    expect(evidence[0]).toMatchObject({ theme: "clues" });
    expect(evidence[2]).toMatchObject({ theme: "plot", kind: "inference" });
    expect(parseScreenplayEvidence("{}", chunk)).toEqual([]);
    expect(isPlayableStoryTree({
      version: 1, chapters: [], links: [],
      overview: { sourceFingerprint: "v1", world: "", outline: "", characters: [], props: [], evidence,
        characterReview: { totalPairs: 1, comparisons: [{
          name: "林夏", leftSectionId: "a", rightSectionId: "b", leftLabel: "第一场", rightLabel: "第二场",
          status: "inconclusive", reason: "时间不明",
        }] },
      },
    })).toBe(true);
  });

  it("limits character comparisons and preserves uncertainty", () => {
    const occurrences = Array.from({ length: 24 }, (_, index) => ({
      name: "林夏",
      chunk: { id: `chunk-${index}`, label: `第${index + 1}场`, sectionId: `s${index}`, text: "正文", sourceText: "正文" },
    }));
    const review = screenplayCharacterPairs(occurrences);
    expect(review.totalPairs).toBe(23);
    expect(review.pairs).toHaveLength(23);
    const many = Array.from({ length: 2_002 }, (_, index) => ({
      name: "林夏",
      chunk: { id: `many-${index}`, label: `第${index + 1}场`, sectionId: `s${index}`, text: "正文", sourceText: "正文" },
    }));
    expect(screenplayCharacterPairs(many)).toMatchObject({ totalPairs: 2_001 });
    expect(screenplayCharacterPairs(many).pairs).toHaveLength(2_000);
    expect(parseScreenplayCharacterReview('{"status":"inconclusive","reason":"时间不明"}'))
      .toEqual({ status: "inconclusive", reason: "时间不明" });
    expect(() => parseScreenplayCharacterReview('{"status":"certain","reason":"错误"}')).toThrow();
  });

  it("batches character consistency checks without accepting mismatched scene ids", () => {
    const pairs = Array.from({ length: 7 }, (_, index) => ({
      name: "林夏",
      left: { id: `left-${index}`, label: `第${index + 1}场`, sectionId: `left-${index}`, text: "正文", sourceText: `林夏在第${index + 1}场出现。` },
      right: { id: `right-${index}`, label: `第${index + 2}场`, sectionId: `right-${index}`, text: "正文", sourceText: `林夏在第${index + 2}场出现。` },
    }));
    const batches = screenplayCharacterReviewBatches(pairs);
    expect(batches.map((batch) => batch.length)).toEqual([6, 1]);
    expect(screenplayCharacterReviewBatchInstruction(batches[0]!).length).toBeLessThan(12_000);
    const parsed = parseScreenplayCharacterReviewBatch(JSON.stringify({ reviews: pairs.slice(0, 6).map((pair, index) => ({
      leftSectionId: pair.left.sectionId,
      rightSectionId: pair.right.sectionId,
      status: index === 0 ? "inconclusive" : "no-obvious-conflict",
      reason: index === 0 ? "时间不明" : "未见矛盾",
    })) }), batches[0]!);
    expect(parsed).toHaveLength(6);
    expect(parsed[0]?.status).toBe("inconclusive");
    expect(() => parseScreenplayCharacterReviewBatch(JSON.stringify({ reviews: [
      { leftSectionId: "right-0", rightSectionId: "right-1", status: "possible", reason: "错误" },
      ...pairs.slice(1, 6).map((pair) => ({
        leftSectionId: pair.left.sectionId,
        rightSectionId: pair.right.sectionId,
        status: "no-obvious-conflict",
        reason: "未见矛盾",
      })),
    ] }), batches[0]!)).toThrow();
  });

  it("summarizes unique interaction types for the whole screenplay", () => {
    const tree: PlayableStoryTree = { version: 1, links: [], chapters: [{
      id: "chapter", title: "第一章", episodes: [{ id: "episode", number: 1, title: "第一集", sections: [{
        id: "scene", episodeNumber: 1, sceneNumber: 1, title: "木屋", kind: "scene", objective: "", prerequisite: "",
        scriptText: "", sourceSnapshot: { heading: "", body: "", title: "", beats: [] },
        beats: [
          { id: "choice", kind: "choice", text: "选项一：进入木屋" },
          { id: "timer", kind: "operation", text: "限时操作：10 秒内点击" },
          { id: "affection", kind: "state", text: "林夏好感度增加 1" },
          { id: "input", kind: "operation", text: "输入密码" },
          { id: "tap", kind: "operation", text: "点击窗户" },
          { id: "swipe", kind: "operation", text: "向左滑动" },
          { id: "hold", kind: "operation", text: "长按开关" },
        ],
      }] }],
    }] };
    expect(screenplayInteractionExperience(tree)).toEqual([
      "choice", "click", "swipe", "hold", "timed-operation", "affection", "text-input",
    ]);
  });

  it("recognizes lettered choices under an option heading in existing screenplay text", () => {
    const tree = parseTreeForIdentity("scene");
    tree.chapters[0]!.episodes[0]!.sections[0]!.scriptText = "【选项】\nA. 寻找护士\nB. 接听电话";
    expect(screenplayInteractionExperience(tree)).toContain("choice");
  });
});

function parseTreeForIdentity(id: string): PlayableStoryTree {
  return { version: 1, links: [], chapters: [{
    id: "chapter", title: "第一章", episodes: [{
      id: "episode", number: 1, title: "第一集", sections: [{
        id, episodeNumber: 1, sceneNumber: 1, title: "房间", kind: "scene",
        objective: "", prerequisite: "", beats: [], scriptText: "主角推门。",
        sourceSnapshot: { heading: "", body: "", title: "", beats: [] },
      }],
    }],
  }] };
}
