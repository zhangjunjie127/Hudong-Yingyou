// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import i18next from "i18next";
import { createWritingGuideDraft, type WritingGuideDraft } from "../src/renderer/writing-guide.js";
import { WritingGuidePanel, WritingGuideWelcome } from "../src/renderer/writing-guide-panel.js";

it("shows a localized placeholder for every custom-choice input", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    for (const language of ["zh-CN", "en"]) {
      await i18next.changeLanguage(language);
      for (const [step, key] of [[0, "genre"], [3, "tone"], [4, "scope"]] as const) {
        const value: WritingGuideDraft = {
          stage: "questions", step, answers: { [key]: "custom:" }, revision: "", orderVersion: 3,
        };
        await act(async () => root.render(<WritingGuidePanel
          value={value}
          additionalPrompt=""
          onChange={() => {}}
          onAdditionalPromptChange={() => {}}
          onRefine={async () => ""}
          onConfirm={() => {}}
          onClose={() => {}}
        />));
        const placeholder = container.querySelector("textarea")?.getAttribute("placeholder");
        expect(placeholder).toBeTruthy();
        expect(placeholder).not.toContain("composer.writingGuide");
      }
    }
  } finally {
    await i18next.changeLanguage("zh-CN");
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("presents the writing prompt as an assistant message with an inline action", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const start = vi.fn();

  try {
    await act(async () => root.render(<WritingGuideWelcome onStart={start} />));
    expect(container.querySelector(".writing-guide-welcome .assistant-message")).toBeTruthy();
    expect(container.querySelector(".writing-guide-panel")).toBeNull();
    const button = container.querySelector<HTMLButtonElement>(".writing-guide-welcome-action");
    expect(button?.textContent).toContain("一起梳理");
    await act(async () => button?.click());
    expect(start).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("collects choices one step at a time, supports review edits, and confirms only the final brief", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const confirmed = vi.fn();
  function Example() {
    const [draft, setDraft] = useState<WritingGuideDraft>(createWritingGuideDraft);
    return <WritingGuidePanel
      value={draft}
      additionalPrompt=""
      onChange={setDraft}
      onAdditionalPromptChange={() => {}}
      onRefine={async () => "Updated brief"}
      onConfirm={confirmed}
      onClose={() => {}}
    />;
  }
  const click = async (selector: string) => {
    const buttons = [...container.querySelectorAll<HTMLButtonElement>("button")];
    const button = buttons.find((item) => item.textContent?.trim() === selector) ?? buttons.find((item) => item.textContent?.includes(selector));
    expect(button, `missing ${selector}: ${container.textContent}`).toBeTruthy();
    await act(async () => button!.click());
  };

  try {
    await act(async () => root.render(<Example />));
    await click("爱情");
    await click("继续");
    await click("暂时没有想法");
    await click("继续");
    await click("让 AI 设计主角");
    await click("继续");
    await click("紧张悬疑");
    await click("继续");
    await click("第 1–3 集");
    await click("继续");
    await click("由 AI 按剧情设计");
    await click("查看需求清单");

    expect(container.querySelectorAll(".writing-guide-review dl > div")).toHaveLength(6);
    expect(container.textContent).toContain("爱情");
    expect(container.textContent).not.toMatch(/视频风格|目标平台|画面比例|清晰度|Visual style|Target platform|Aspect ratio|Resolution/iu);
    await click("确认需求并开始创作");
    expect(confirmed).toHaveBeenCalledWith(expect.stringContaining("剧本类型：爱情"));
    expect(confirmed).toHaveBeenCalledWith(expect.stringContaining("第 1–3 集"));
    expect(String(confirmed.mock.calls[0]?.[0])).not.toMatch(/视频风格|目标平台|画面比例|清晰度|Visual style|Target platform|Aspect ratio|Resolution/iu);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("sends a natural-language revision to the safe AI refiner and confirms the returned brief", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const confirmed = vi.fn();
  const refine = vi.fn(async () => "AI updated the story to take place by the sea.");
  const draft: WritingGuideDraft = {
    stage: "review",
    step: 5,
    answers: { genre: "suspense" },
    revision: "Change the setting to the seaside.",
    refinedBrief: "A suspense story in the mountains.",
  };
  function Example() {
    const [value, setValue] = useState(draft);
    return <WritingGuidePanel
      value={value}
      additionalPrompt=""
      onChange={setValue}
      onAdditionalPromptChange={() => {}}
      onRefine={refine}
      onConfirm={confirmed}
      onClose={() => {}}
    />;
  }
  const click = async (selector: string) => {
    const button = [...container.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent?.includes(selector));
    expect(button).toBeTruthy();
    await act(async () => button!.click());
  };

  try {
    await act(async () => root.render(<Example />));
    await click("让 AI 更新需求稿");
    expect(refine).toHaveBeenCalledWith(expect.stringContaining("Change the setting to the seaside."));
    expect(container.querySelector<HTMLTextAreaElement>(".writing-guide-final-brief")?.value).toContain("AI updated the story");
    await click("确认需求并开始创作");
    expect(confirmed).toHaveBeenCalledWith("AI updated the story to take place by the sea.");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("revises only the creative brief and never reintroduces removed production fields", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const refine = vi.fn(async (_instruction: string) => "A revised suspense story.");
  function Example() {
    const [value, setValue] = useState<WritingGuideDraft>({
      stage: "review",
      step: 5,
      answers: { genre: "suspense" },
      revision: "Make the central mystery clearer.",
      refinedBrief: "A suspense story.",
    });
    return <WritingGuidePanel value={value} additionalPrompt="" onChange={setValue}
      onAdditionalPromptChange={() => {}} onRefine={refine} onConfirm={() => {}} onClose={() => {}} />;
  }
  try {
    await act(async () => root.render(<Example />));
    const button = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((item) => item.textContent?.includes("让 AI 更新需求稿"));
    await act(async () => button?.click());
    expect(refine).toHaveBeenCalledWith(expect.stringContaining("Make the central mystery clearer."));
    expect(String(refine.mock.calls[0]?.[0])).not.toMatch(/production selections|目标平台|画面比例|清晰度|视频风格/iu);
    expect(container.querySelector(".writing-guide-review dl")).toBeNull();
    expect(container.textContent).toContain("下方需求稿包含最新修改");
    expect(container.querySelector<HTMLTextAreaElement>(".writing-guide-final-brief")?.value).toBe("A revised suspense story.");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("keeps a revised brief visible and asks before returning to old answers", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const confirmDiscard = vi.spyOn(window, "confirm").mockReturnValue(false);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  function Example() {
    const [value, setValue] = useState<WritingGuideDraft>({
      stage: "review", step: 5, answers: { premise: "蓝色日记" },
      revision: "", refinedBrief: "故事想法：红色日记",
    });
    return <WritingGuidePanel value={value} additionalPrompt="" onChange={setValue}
      onAdditionalPromptChange={() => {}} onRefine={async () => ""} onConfirm={() => {}} onClose={() => {}} />;
  }
  try {
    await act(async () => root.render(<Example />));
    expect(container.querySelector(".writing-guide-review dl")).toBeNull();
    const back = [...container.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("返回问题"))!;
    await act(async () => back.click());
    expect(confirmDiscard).toHaveBeenCalledOnce();
    expect(container.querySelector<HTMLTextAreaElement>(".writing-guide-final-brief")?.value).toBe("故事想法：红色日记");
    confirmDiscard.mockReturnValue(true);
    await act(async () => back.click());
    expect(container.textContent).toContain("互动分支和结局怎么设计？");
    expect(container.textContent).not.toContain("一起梳理创作需求");
    expect(container.textContent).not.toContain("第 6 步");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    confirmDiscard.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("explains a failed request and preserves the brief and revision for retry", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  function Example() {
    const [value, setValue] = useState<WritingGuideDraft>({
      stage: "review", step: 5, answers: { premise: "蓝色日记" },
      revision: "改成红色", refinedBrief: "故事想法：蓝色日记",
    });
    return <WritingGuidePanel value={value} additionalPrompt="" onChange={setValue}
      onAdditionalPromptChange={() => {}} onRefine={async () => { throw new TypeError("Failed to fetch"); }} onConfirm={() => {}} onClose={() => {}} />;
  }
  try {
    await act(async () => root.render(<Example />));
    const refine = [...container.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("让 AI 更新需求稿"))!;
    await act(async () => refine.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("需求稿更新失败，请检查网络连接或服务状态后重试。");
    expect(container.querySelector<HTMLTextAreaElement>(".writing-guide-final-brief")?.value).toBe("故事想法：蓝色日记");
    expect(container.querySelector<HTMLTextAreaElement>('textarea[placeholder^="例如"]')?.value).toBe("改成红色");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
