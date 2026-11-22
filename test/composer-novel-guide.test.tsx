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

function renderComposer() {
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
});
