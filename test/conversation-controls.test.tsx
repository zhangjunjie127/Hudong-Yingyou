// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ConversationMenu } from "../src/renderer/conversation-menu.js";
import { ConversationImage } from "../src/renderer/image-attachments.js";

it("confirms before deleting and disables deletion of an active conversation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const remove = vi.fn(async () => {});
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const conversations = ["one", "two"].map((id) => ({ id, title: id, projectId: "project", createdAt: "", updatedAt: "", messageCount: 0 }));
  try {
    await act(async () => root.render(<ConversationMenu conversations={conversations} activeConversationId="two" disabled={false} onDelete={remove} onRename={vi.fn()} onSelect={vi.fn()} />));
    await act(async () => container.querySelector<HTMLButtonElement>(".conversation-trigger")!.click());
    const buttons = container.querySelectorAll<HTMLButtonElement>(".conversation-delete-button");
    expect(buttons[1]!.disabled).toBe(true);
    await act(async () => buttons[0]!.click());
    expect(remove).not.toHaveBeenCalled();
    await act(async () => buttons[0]!.click());
    expect(remove).toHaveBeenCalledWith("one");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    confirm.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("opens an uploaded image and closes its preview with Escape", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ConversationImage image={{ mediaType: "image/png", data: "YWJj" }} alt="Example" />));
    const trigger = container.querySelector<HTMLButtonElement>(".conversation-image-button")!;
    await act(async () => trigger.click());
    expect(document.querySelector("[role=dialog] img")?.getAttribute("src")).toBe(container.querySelector("img")?.getAttribute("src"));
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
