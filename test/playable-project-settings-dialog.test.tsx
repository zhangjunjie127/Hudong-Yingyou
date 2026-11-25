// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/renderer/api.js";
import { PlayableProjectSettingsDialog } from "../src/renderer/playable-project-settings-dialog.js";
import { createNodeGraphFixture } from "./playable-fixture.js";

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

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("Playable project settings dialog", () => {
  it.each([
    [new TypeError("Failed to fetch"), "导出请求未完成，请检查网络连接或服务状态后重试。"],
    [new Error("Build service unavailable"), "Build service unavailable"],
  ])("shows an understandable export error while preserving other details", async (failure, expected) => {
    await act(async () =>
      root.render(
        <PlayableProjectSettingsDialog
          beforeWebPreview={vi.fn(async () => {})}
          project={{ name: "Test project" } as never}
          graph={createNodeGraphFixture()}
          exporting={false}
          canExport
          onSave={vi.fn(async () => {})}
          onExport={vi.fn(async () => { throw failure; })}
          onClose={vi.fn()}
        />,
      ),
    );
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".project-settings-browser")!.click();
    });
    expect(container.textContent).toContain(expected);
  });

  it("keeps variable management in the editor instead of project settings", async () => {
    await act(async () =>
      root.render(
        <PlayableProjectSettingsDialog
          beforeWebPreview={vi.fn(async () => {})}
          project={{ name: "Test project" } as never}
          graph={createNodeGraphFixture()}
          exporting={false}
          canExport
          onSave={vi.fn(async () => {})}
          onExport={vi.fn(async () => {})}
          onClose={vi.fn()}
        />,
      ),
    );

    expect(container.querySelector(".playable-variables-fold")).toBeNull();
    expect(
      container.querySelector(".project-settings-dialog.is-playable-project-settings"),
    ).not.toBeNull();
    expect(container.querySelector(".playable-settings-fixed")).not.toBeNull();
    expect(container.querySelector(".playable-settings-export-scroll")).not.toBeNull();
    expect(
      container.querySelectorAll(".playable-settings-fixed fieldset"),
    ).toHaveLength(1);
    expect(
      container.querySelectorAll(".playable-settings-export-scroll fieldset"),
    ).toHaveLength(1);
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
    expect(container.textContent).not.toContain("Background appearance");
    expect(container.textContent).not.toContain("Vignette");
    expect(container.textContent).not.toContain("Grain texture");
    expect(container.textContent).not.toContain("背景外观");
    expect(container.textContent).not.toContain("暗角");
    expect(container.textContent).not.toContain("颗粒纹理");
    expect(
      container.querySelector(".playable-settings-export-scroll > footer"),
    ).toBeNull();
    expect(
      container.querySelector(".playable-project-settings-form > footer"),
    ).not.toBeNull();
  });

  it.each(["video-assets", "ui-assets", "all-assets", "tomato-handoff"] as const)(
    "exports the selected %s format",
    async (format) => {
    const onExport = vi.fn(async () => {});
    await act(async () =>
      root.render(
        <PlayableProjectSettingsDialog
          beforeWebPreview={vi.fn(async () => {})}
          project={{ name: "Test project" } as never}
          graph={createNodeGraphFixture()}
          exporting={false}
          canExport
          onSave={vi.fn(async () => {})}
          onExport={onExport}
          onClose={vi.fn()}
        />,
      ),
    );
    const option = container.querySelector<HTMLInputElement>(
      `input[type="radio"][value="${format}"]`,
    );
    expect(option).not.toBeNull();

    await act(async () => {
      option!.click();
      container.querySelector<HTMLButtonElement>(".project-settings-browser")!.click();
    });

    expect(onExport).toHaveBeenCalledWith(format);
    },
  );

  it("offers the asset, Tomato handoff and Douyin exports in order", async () => {
    await act(async () =>
      root.render(
        <PlayableProjectSettingsDialog
          beforeWebPreview={vi.fn(async () => {})}
          project={{ name: "Test project" } as never}
          graph={createNodeGraphFixture()}
          exporting={false}
          canExport
          onSave={vi.fn(async () => {})}
          onExport={vi.fn(async () => {})}
          onClose={vi.fn()}
        />,
      ),
    );
    expect(Array.from(container.querySelectorAll<HTMLInputElement>('.playable-settings-export-scroll input[type="radio"]'), (input) => input.value)).toEqual([
      "video-assets", "ui-assets", "all-assets", "tomato-handoff", "douyin-mini-app",
    ]);
  });

  it("keeps Douyin preview opt-in and uses the same download flow", async () => {
    const onExport = vi.fn(async () => {});
    onExport.mockRejectedValueOnce(new ApiError("Unconnected exits", 409, "export_unconnected_exits"));
    await act(async () =>
      root.render(
        <PlayableProjectSettingsDialog
          beforeWebPreview={vi.fn(async () => {})}
          project={{ name: "Test project" } as never}
          graph={createNodeGraphFixture()}
          exporting={false}
          canExport
          onSave={vi.fn(async () => {})}
          onExport={onExport}
          onClose={vi.fn()}
        />,
      ),
    );
    await act(async () => {
      container.querySelector<HTMLInputElement>('input[value="douyin-mini-app"]')!.click();
    });
    const download = container.querySelector<HTMLButtonElement>(".project-settings-browser")!;
    expect(container.textContent).toContain("抖音小程序 AppID");
    expect(container.querySelectorAll(".project-settings-browser")).toHaveLength(1);

    await act(async () => download.click());
    expect(onExport).toHaveBeenNthCalledWith(1, "douyin-mini-app", {});
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("没有下一场景");

    const preview = Array.from(container.querySelectorAll<HTMLButtonElement>(".project-settings-browser"))[1]!;
    expect(preview.textContent).toContain("导出预览工程");
    await act(async () => preview.click());
    expect(onExport).toHaveBeenNthCalledWith(2, "douyin-mini-app", { previewUnconnected: true });
    expect(container.querySelector('[role="status"]')?.textContent).toContain("浏览器的下载列表");
  });
});
