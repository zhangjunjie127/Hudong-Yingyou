// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Composer } from "../src/renderer/composer.js";

vi.hoisted(() => {
  localStorage.setItem("ohmygame:language", "zh-CN");
});

let root: ReturnType<typeof createRoot>, container: HTMLDivElement;
const onSubmit = vi.fn(async (..._args: unknown[]) => true);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  onSubmit.mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function renderComposer(projectId = crypto.randomUUID(), initialPrompt = "") {
  return root.render(
    <Composer
      projectId={projectId}
      conversationId="novel-conversation"
      initialDraft={{ prompt: initialPrompt, mentions: [] }}
      conversationReady
      running={false}
      stopping={false}
      pendingPrompts={[]}
      planMode="normal"
      models={[]}
      modelStatus="ready"
      modelChanging={false}
      promptHistory={[]}
      capabilities={{ plugins: [], skills: [] }}
      onSubmit={onSubmit}
      onCompact={async () => {}}
      onContextUsage={async () => undefined}
      onCancelPlan={async () => true}
      onModelChange={() => {}}
      onReasoningChange={() => {}}
      onStop={() => {}}
      onRemovePending={async () => true}
      onSteerPending={async () => true}
      onEditPending={async () => true}
    />,
  );
}

describe("removed novel writing guide entry", () => {
  it("removes the novel guide while preserving the creative guide and adjacent shortcut", async () => {
    await act(async () => renderComposer());

    expect(container.querySelector(".composer-novel-guide")).toBeNull();
    expect(container.querySelector(".composer-writing-guide-trigger")).not.toBeNull();
    expect(container.querySelector(".composer-brief-guide")).not.toBeNull();
  });

  it("leaves ordinary chat messages on the existing send path", async () => {
    await act(async () => renderComposer());
    const input = container.querySelector<HTMLTextAreaElement>("textarea")!;
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    await act(async () => {
      valueSetter.call(input, "普通聊天内容");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => container.querySelector<HTMLButtonElement>(".send-button")!.click());

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit.mock.calls[0]?.[0]).toBe("普通聊天内容");
    expect(onSubmit.mock.calls[0]?.[6]).toEqual([]);
    expect(container.querySelector(".composer-novel-guide")).toBeNull();
  });

  it("starts the guide in the regular conversation without consuming the unsent draft", async () => {
    await act(async () => renderComposer(undefined, "尚未发送的想法"));
    await act(async () => container.querySelector<HTMLButtonElement>(".composer-writing-guide-trigger")!.click());

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit.mock.calls[0]?.[0]).toContain("自然对话");
    expect(onSubmit.mock.calls[0]?.[0]).toContain("可以点击的参考选项");
    expect(onSubmit.mock.calls[0]?.[0]).toContain("两到三个");
    expect(onSubmit.mock.calls[0]?.[0]).toContain("等我明确确认后再开始创作");
    expect(onSubmit.mock.calls[0]?.slice(1)).toEqual([[], [], "normal", [], [], []]);
    expect(container.querySelector(".writing-guide-options")).toBeNull();
    expect(container.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("尚未发送的想法");
    expect(container.querySelector(".composer-writing-guide-trigger")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("marks a restored guide as active and turns it off without sending", async () => {
    const projectId = crypto.randomUUID();
    const storageKey = `ohmygame:composer-draft:v1:${projectId}:novel-conversation`;
    localStorage.setItem(storageKey, JSON.stringify({
      version: 1, prompt: "", mentions: [], planning: false,
      writingGuide: { stage: "questions", step: 1, answers: { genre: "suspense" }, revision: "背景设在海边", orderVersion: 3 },
    }));
    try {
      await act(async () => renderComposer(projectId));
      const start = container.querySelector<HTMLButtonElement>(".composer-writing-guide-trigger")!;
      expect(start.getAttribute("aria-pressed")).toBe("true");
      expect(start.title).toContain("关闭一起梳理");

      await act(async () => start.click());

      expect(onSubmit).not.toHaveBeenCalled();
      expect(JSON.parse(localStorage.getItem(storageKey) ?? "{}").writingGuide).toBeUndefined();
      expect(start.getAttribute("aria-pressed")).toBe("false");
    } finally {
      localStorage.removeItem(storageKey);
    }
  });

  it("returns to the inactive state when the guide prompt fails to send", async () => {
    onSubmit.mockResolvedValueOnce(false);
    await act(async () => renderComposer());
    const start = container.querySelector<HTMLButtonElement>(".composer-writing-guide-trigger")!;

    await act(async () => start.click());

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(start.getAttribute("aria-pressed")).toBe("false");
    expect(start.getAttribute("aria-label")).toBe("一起梳理");
  });
});
