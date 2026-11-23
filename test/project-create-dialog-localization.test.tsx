// @vitest-environment happy-dom
import path from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.hoisted(() => {
  localStorage.setItem("ohmygame:language", "zh-CN");
});
const createProject = vi.fn(async () => ({ id: "test" }));
vi.doMock(path.resolve("src/renderer/api.ts"), () => ({ createProject }));
const { ProjectCreateDialog } = await import("../src/renderer/project-create-dialog.js");

it("uses the localized default name when creating an unnamed story", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <ProjectCreateDialog fixedType="interactive-story" onClose={vi.fn()} onCreated={vi.fn()} />,
    ));
    expect(container.querySelector("input")?.placeholder).toBe("未命名影游");
    await act(async () => {
      container.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(createProject).toHaveBeenCalledWith({ name: "未命名影游", type: "interactive-story" });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
