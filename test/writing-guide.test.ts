import { describe, expect, it } from "vitest";
import i18next from "i18next";
import {
  confirmedWritingPrompt,
  createWritingGuideDraft,
  isWritingGuideDraft,
  normalizeWritingGuideDraft,
  WRITING_GUIDE_ANSWER_KEYS,
  writingGuideBrief,
  writingGuideErrorMessage,
  writingGuideRefinementInstruction,
} from "../src/renderer/writing-guide.js";

describe("writing guide", () => {
  it("explains missing model configuration while retaining other error details", async () => {
    const previousLanguage = i18next.language;
    try {
      await i18next.changeLanguage("zh-CN");
      expect(writingGuideErrorMessage(new Error("No language model is configured")))
        .toContain("请先在设置中连接语言模型");
      expect(writingGuideErrorMessage(new Error("provider detail"))).toBe("provider detail");
    } finally {
      await i18next.changeLanguage(previousLanguage);
    }
  });
  it("starts with an empty first-step draft", () => {
    expect(createWritingGuideDraft()).toEqual({
      stage: "questions",
      step: 0,
      answers: {},
      revision: "",
      orderVersion: 3,
    });
  });

  it("keeps only story-writing questions in the guide", () => {
    expect(WRITING_GUIDE_ANSWER_KEYS).toEqual([
      "genre", "premise", "protagonist", "tone", "scope", "branching",
    ]);
    expect(writingGuideBrief({
      genre: "suspense",
      platform: "douyin",
      aspectRatio: "9:16",
      resolution: "720p",
      visualStyle: "2d-ink",
    } as never)).not.toMatch(/目标平台|画面比例|清晰度|视频风格|Target platform|Aspect ratio|Resolution|Visual style/iu);
  });

  it("migrates old drafts without carrying production choices into the review brief", () => {
    const legacy = {
      stage: "questions" as const,
      step: 9,
      answers: {
        genre: "suspense",
        branching: "multiple-endings",
        visualStyle: "2d-ink",
        platform: "douyin",
        aspectRatio: "9:16",
        resolution: "720p",
      },
      revision: "",
      refinedBrief: "剧本类型：悬疑推理\n视频风格：2D水墨武侠\n目标平台：抖音\n画面比例：9:16\n清晰度：720P",
      orderVersion: 2,
    };
    expect(isWritingGuideDraft(legacy)).toBe(true);
    const migrated = normalizeWritingGuideDraft(legacy as never);
    expect(migrated.stage).toBe("review");
    expect(migrated.step).toBe(5);
    expect(migrated.answers).toEqual({ genre: "suspense", branching: "multiple-endings" });
    expect(migrated.refinedBrief).toBe("剧本类型：悬疑推理");
    expect(normalizeWritingGuideDraft(migrated)).toEqual(migrated);
  });

  it("migrates drafts saved with the original question order", () => {
    const old = { stage: "questions" as const, step: 6, answers: { branching: "ai-design" }, revision: "" };
    const migrated = normalizeWritingGuideDraft(old as never);
    expect(migrated.stage).toBe("review");
    expect(migrated.step).toBe(5);
    expect(migrated.answers).toEqual(old.answers);
    expect(normalizeWritingGuideDraft(migrated)).toEqual(migrated);
  });

  it("accepts bounded saved guide drafts and rejects malformed or oversized values", () => {
    expect(isWritingGuideDraft({
      stage: "review",
      step: 5,
      answers: { genre: "suspense", premise: "An original idea" },
      revision: "",
      refinedBrief: "Complete brief",
      submitted: true,
    })).toBe(true);
    expect(isWritingGuideDraft({ stage: "review", step: 0, answers: {}, revision: "", submitted: "yes" })).toBe(false);
    expect(isWritingGuideDraft({ stage: "review", step: 10, answers: {}, revision: "" })).toBe(false);
    expect(isWritingGuideDraft({ stage: "review", step: 0, answers: { unknown: "value" }, revision: "" })).toBe(false);
    expect(isWritingGuideDraft({ stage: "review", step: 0, answers: { genre: "x".repeat(4_001) }, revision: "" })).toBe(false);
  });

  it("asks AI to revise only the brief and preserves confirmed constraints", () => {
    const instruction = writingGuideRefinementInstruction("Genre: suspense", "Make the setting coastal.");
    expect(instruction).toContain("Revise only the creative brief");
    expect(instruction).toContain("Genre: suspense");
    expect(instruction).toContain("Make the setting coastal.");
    expect(instruction).toContain("do not begin writing the novel or screenplay");
  });

  it("creates a user-facing approved prompt without exposing internal workflow instructions", () => {
    const prompt = confirmedWritingPrompt("Genre: suspense", "Include a lighthouse.");
    expect(prompt).toContain("Genre: suspense");
    expect(prompt).toContain("Include a lighthouse.");
    expect(prompt).not.toContain("Follow the existing interactive-story creation workflow");
    expect(prompt).not.toContain("2 to 4 distinct options");
    expect(prompt).not.toContain("<approved-creative-brief>");
    expect(prompt).not.toContain("</approved-creative-brief>");
  });
});
