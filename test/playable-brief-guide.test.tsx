// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatPlayableBriefPrompt, PlayableBriefGuide, playableBriefSteps } from "../src/renderer/playable-brief-guide.js";

vi.hoisted(() => {
  localStorage.setItem("ohmygame:language", "zh-CN");
});

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const button = (label: string) =>
  [...container.querySelectorAll("button")].find((element) => element.textContent?.trim() === label);

const question = () => container.querySelector(".brief-guide-question")?.textContent?.trim();

describe("PlayableBriefGuide", () => {
  it("asks the ten confirmed brief questions in order", () => {
    const steps = playableBriefSteps();
    expect(steps.map((step) => step.field)).toEqual([
      "genre",
      "idea",
      "lead",
      "tone",
      "length",
      "branching",
      "platform",
      "aspect",
      "resolution",
      "visualStyle",
    ]);
    expect(steps[0].options.map((option) => option.label)).toContain("爱情");
    expect(steps.find((step) => step.field === "length")?.options.map((option) => option.label))
      .toEqual(expect.arrayContaining(["第 1–3 集", "第 1–6 集", "完整剧本"]));
  });

  it("advances one question per answer and shows the progress", () => {
    act(() => root.render(createElement(PlayableBriefGuide, { open: true, onClose: () => {}, onConfirm: () => {} })));
    expect(question()).toBe("剧本类型");
    expect(container.textContent).toContain("第 1/10 步");

    act(() => button("爱情")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(question()).toBe("故事想法");
    expect(container.textContent).toContain("第 2/10 步");
  });

  it("lets the AI decide a free-text question", () => {
    act(() => root.render(createElement(PlayableBriefGuide, { open: true, onClose: () => {}, onConfirm: () => {} })));
    act(() => button("爱情")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    act(() => button("交给 AI 决定")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(question()).toBe("主角");
  });

  it("confirms the brief and hands the prompt to the composer", () => {
    const onConfirm = vi.fn();
    act(() => root.render(createElement(PlayableBriefGuide, { open: true, onClose: () => {}, onConfirm })));
    const picks = ["爱情", "交给 AI 决定", "交给 AI 决定", "紧张悬疑", "短篇 · 6-10 集", "设置几条主要路线，走向不同结局", "抖音", "9:16", "720P", "2D日漫"];
    for (const label of picks) {
      act(() => button(label)?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    }

    expect(container.textContent).toContain("已确认的创作简报");
    expect(container.textContent).toContain("9:16");
    expect(container.textContent).toContain("2D日漫");

    act(() => button("确认并开始")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    const [prompt, brief] = onConfirm.mock.calls[0] as [string, { platform: string; visualStyle: string }];
    expect(prompt).toContain("已确认的创作简报");
    expect(prompt).toContain("目标平台：抖音");
    expect(prompt).toContain("画面比例：9:16");
    expect(brief.platform).toBe("抖音");
    expect(brief.visualStyle).toBe("2D日漫");
  });

  it("uses defined theme variables so the guide text stays legible in both appearances", () => {
    const styles = readFileSync(resolve("src/renderer/styles.css"), "utf8");
    const start = styles.indexOf(".brief-guide-backdrop");
    const end = styles.indexOf(".composer-writing-guide-trigger", start);
    const section = styles.slice(start, end);

    expect(section).not.toContain("var(--color-");
    expect(section).toContain("background: var(--surface-raised)");
    expect(section).toMatch(/\.brief-guide \{[^}]*color: var\(--text\)/s);
    expect(section).toContain("color: var(--accent-ink)");
  });

  it("falls back to the AI decision for anything left unanswered", () => {
    const brief = {
      genre: "爱情",
      idea: "",
      lead: "",
      tone: "",
      length: "",
      branching: "",
      platform: "",
      aspect: "",
      resolution: "",
      visualStyle: "",
    } as unknown as Parameters<typeof formatPlayableBriefPrompt>[0];
    const prompt = formatPlayableBriefPrompt(brief);
    expect(prompt).toContain("故事想法：交给 AI 决定");
    expect(prompt).toContain("剧本类型：爱情");
  });
});
