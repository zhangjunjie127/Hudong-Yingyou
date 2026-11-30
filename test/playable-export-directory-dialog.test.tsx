// @vitest-environment happy-dom
import path from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createNodeGraphFixture } from "./playable-fixture.js";

vi.hoisted(() => localStorage.setItem("ohmygame:language", "zh-CN"));
const permission = vi.fn(async () => "granted" as PermissionState);
const selected = { name: "测试文件夹", requestPermission: permission };
const choose = vi.fn(async () => selected);
vi.doMock(path.resolve("src/renderer/browser-export-folder.ts"), () => ({
  supportsExportFolder: () => true,
  rememberedExportFolder: async () => undefined,
  chooseExportFolder: choose,
  clearExportFolder: async () => {},
}));
const { PlayableProjectSettingsDialog } = await import("../src/renderer/playable-project-settings-dialog.js");

it("requests write permission and exports into the chosen folder", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const onExport = vi.fn(async () => {});
  try {
    await act(async () => root.render(<PlayableProjectSettingsDialog
      beforeWebPreview={vi.fn(async () => {})}
      project={{ name: "test" } as never} graph={createNodeGraphFixture()}
      exporting={false} canExport onSave={vi.fn(async () => {})}
      onExport={onExport} onClose={vi.fn()} />));
    const button = (text: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent?.includes(text) || item.getAttribute("aria-label") === text)!;
    await act(async () => button("选择文件夹").click());
    expect(button("更换文件夹").title).toContain("测试文件夹");
    await act(async () => button("导出所选格式").click());
    expect(permission).toHaveBeenCalledWith({ mode: "readwrite" });
    expect(onExport).toHaveBeenCalledWith("video-assets", undefined, selected);
    expect(container.textContent).toContain("导出文件已保存到“测试文件夹”");
    permission.mockResolvedValueOnce("denied");
    await act(async () => button("导出所选格式").click());
    expect(container.textContent).toContain("未获得文件夹写入权限");
    expect(onExport).toHaveBeenCalledTimes(1);

    let resolvePermission!: (value: PermissionState) => void;
    permission.mockImplementationOnce(() => new Promise<PermissionState>((resolve) => {
      resolvePermission = resolve;
    }));
    await act(async () => {
      button("导出所选格式").click();
      button("导出所选格式").click();
    });
    expect(permission).toHaveBeenCalledTimes(3);
    expect(onExport).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolvePermission("granted");
    });
    expect(onExport).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
