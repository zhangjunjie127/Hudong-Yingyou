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

function renderComposer(initialDraft?: { prompt: string; mentions: [] }) {
  return root.render(
    <Composer
      projectId={crypto.randomUUID()}
      conversationId="novel-conversation"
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
      initialDraft={initialDraft}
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

describe("novel writing guide in chat", () => {
  it("keeps guided writing active across messages and attaches the guide context", async () => {
    await act(async () => renderComposer({ prompt: "科幻悬疑", mentions: [] }));
    const guide = container.querySelector<HTMLButtonElement>(".composer-novel-guide");

    expect(guide).toBeDefined();
    await act(async () => guide!.click());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(guide!.getAttribute("aria-pressed")).toBe("true");
    expect(guide!.classList.contains("is-active")).toBe(true);

    await act(async () => container.querySelector<HTMLButtonElement>(".send-button")!.click());

    const [submittedPrompt, mentions, images, mode, attachments, references, contexts] = onSubmit.mock.calls[0]!;
    expect(String(submittedPrompt)).toContain("科幻悬疑");
    expect(String(submittedPrompt).length).toBeLessThan(100);
    expect(String(submittedPrompt).toLowerCase()).not.toContain("topic and theme");
    expect([mentions, images, mode, attachments, references]).toEqual([[], [], "normal", [], []]);
    const guideContext = (contexts as Array<{ kind: string; label: string; text: string }>)[0]!;
    expect(guideContext.kind).toBe("novel-writing-guide");
    expect(guideContext.label).toBeTruthy();
    expect(guideContext.text.toLowerCase()).toContain("topic and theme");
    expect(guideContext.text.toLowerCase()).toContain("characters");
    expect(guideContext.text.toLowerCase()).toContain("world");
    expect(guideContext.text.toLowerCase()).toContain("outline");
    expect(guideContext.text.toLowerCase()).toContain("chapter plan");
    expect(guideContext.text.toLowerCase()).toContain("prose");
    expect(guideContext.text.toLowerCase()).toContain("why it helps");
    expect(guideContext.text.toLowerCase()).toContain("stay on that step until the user confirms");
    expect(guideContext.text.toLowerCase()).toContain("3-5 numbered story directions");
    expect(guideContext.text.toLowerCase()).toContain("tailored to details the user already gave");
    expect(guideContext.text.toLowerCase()).toContain("other idea");
    expect(guideContext.text.toLowerCase()).toContain("wait for their choice");
    expect(guideContext.text.toLowerCase()).toContain("do not begin drafting");
    expect(container.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("");
    expect(guide!.getAttribute("aria-pressed")).toBe("true");

    const input = container.querySelector<HTMLTextAreaElement>("textarea")!;
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    await act(async () => {
      valueSetter.call(input, "继续讨论人物");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => container.querySelector<HTMLButtonElement>(".send-button")!.click());
    expect((onSubmit.mock.calls[1]?.[6] as Array<{ kind: string }>)[0]?.kind).toBe("novel-writing-guide");

    await act(async () => guide!.click());
    expect(guide!.getAttribute("aria-pressed")).toBe("false");
    expect(guide!.classList.contains("is-active")).toBe(false);
    await act(async () => {
      valueSetter.call(input, "切回普通聊天");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => container.querySelector<HTMLButtonElement>(".send-button")!.click());
    expect(onSubmit.mock.calls[2]?.[0]).toBe("切回普通聊天");
    expect(onSubmit.mock.calls[2]?.[6]).toEqual([]);
  });

  it("can start the guide with no initial idea", async () => {
    await act(async () => renderComposer());
    await act(async () => container.querySelector<HTMLButtonElement>(".composer-novel-guide")!.click());

    const send = container.querySelector<HTMLButtonElement>(".send-button")!;
    expect(send.disabled).toBe(false);
    await act(async () => send.click());

    expect(String(onSubmit.mock.calls[0]?.[0])).toContain("一步步写小说");
    expect((onSubmit.mock.calls[0]?.[6] as Array<{ kind: string }>)[0]?.kind).toBe("novel-writing-guide");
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
    expect(container.querySelector<HTMLButtonElement>(".composer-novel-guide")?.getAttribute("aria-pressed")).toBe("false");
  });
});
