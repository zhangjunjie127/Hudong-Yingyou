// @vitest-environment happy-dom
import path from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.hoisted(() => localStorage.setItem("ohmygame:language", "zh-CN"));
const openPreviewZip = vi.fn(async (_file: File, _signal: AbortSignal) => ({
  manifest: {},
  readFile: vi.fn(),
  close: vi.fn(async () => {}),
}));
vi.doMock(path.resolve("src/renderer/douyin-preview-zip.ts"), () => ({ openPreviewZip }));
vi.doMock(path.resolve("src/renderer/published-player.tsx"), () => ({
  PublishedNodePlayer: () => <div>作品画面</div>,
}));

const { default: DouyinWebPreview } = await import("../src/renderer/douyin-web-preview.js");
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("keeps the phone visible when choosing and opening a story", async () => {
  await act(async () => root.render(<DouyinWebPreview />));

  const phone = container.querySelector(".douyin-preview-device");
  const picker = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const choose = phone?.querySelector("button");
  expect(phone?.getAttribute("data-empty")).toBe("true");
  expect(choose?.textContent).toBe("打开导出 ZIP");
  const click = vi.spyOn(picker, "click");
  await act(async () => choose?.click());
  expect(click).toHaveBeenCalledOnce();

  const file = new File(["local zip"], "story.zip", { type: "application/zip" });
  Object.defineProperty(picker, "files", { configurable: true, value: [file] });
  await act(async () => picker.dispatchEvent(new Event("change", { bubbles: true })));
  expect(openPreviewZip).toHaveBeenCalledOnce();
  expect(openPreviewZip.mock.calls[0]?.[0]).toBe(file);
  expect(container.querySelector(".douyin-preview-device")).toBe(phone);
  expect(phone?.getAttribute("data-empty")).toBe("false");
  expect(phone?.textContent).toContain("作品画面");

  const rotate = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent?.includes("切换横屏"),
  )!;
  await act(async () => rotate.click());
  expect(phone?.getAttribute("data-landscape")).toBe("true");
});
