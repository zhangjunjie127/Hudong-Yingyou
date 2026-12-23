// @vitest-environment happy-dom
import path from "node:path";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/renderer/api.js";
import { createNodeGraphFixture } from "./playable-fixture.js";

vi.hoisted(() => {
  localStorage.setItem("ohmygame:language", "zh-CN");
});

const openProjectPreview = vi.fn<typeof import("../src/renderer/douyin-preview-source.js").openProjectPreview>();
vi.doMock(path.resolve("src/renderer/douyin-preview-source.ts"), () => ({ openProjectPreview }));
vi.doMock(path.resolve("src/renderer/published-player.tsx"), () => ({
  PublishedNodePlayer() {
    const [scene, setScene] = useState(1);
    return <button type="button" onClick={() => setScene(scene + 1)}>Scene {scene}</button>;
  },
}));

const { PlayableProjectSettingsDialog } = await import("../src/renderer/playable-project-settings-dialog.js");

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

function button(text: string): HTMLButtonElement {
  const match = Array.from(container.querySelectorAll("button")).find((el) => el.textContent === text);
  if (!match) throw new Error(`Missing button: ${text}`);
  return match;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  openProjectPreview.mockReset().mockRejectedValue(new Error("No preview fixture"));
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
  it("only shows actionable warnings on export and allows navigation or continuation", async () => {
    const graph = createNodeGraphFixture();
    graph.edges = graph.edges.filter(edge => edge.id !== "start-game");
    const onExport = vi.fn(async () => {});
    const onInspectNode = vi.fn();
    await act(async () => root.render(<PlayableProjectSettingsDialog
      beforeWebPreview={vi.fn(async () => {})} project={{ id: "sample", name: "Sample" } as never}
      graph={graph} scenes={{}} onInspectNode={onInspectNode}
      exporting={false} canExport onSave={vi.fn(async () => {})} onExport={onExport} onClose={vi.fn()} />));
    expect(container.textContent).not.toContain("项目检查");
    const start = container.querySelector<HTMLButtonElement>(".project-settings-browser")!;
    await act(async () => start.click());
    expect(onExport).not.toHaveBeenCalled();
    await act(async () => button("查看问题").click());
    await act(async () => container.querySelector<HTMLButtonElement>(".story-check-items button")!.click());
    expect(onInspectNode).toHaveBeenCalledWith("menu");
    await act(async () => start.click());
    await act(async () => button("继续导出").click());
    expect(onExport).toHaveBeenCalledOnce();
  });
  it("keeps short branch statistics out of settings and exports immediately", async () => {
    const graph = createNodeGraphFixture();
    graph.assets.film = { type: "video", source: { kind: "library", assetId: "sample" } };
    const scenes = { menu: { html: "" }, archive: { html: "" },
      lobby: { html: '<div data-media="backdrop" data-asset="film" data-type="video"></div>' } };
    const onExport = vi.fn(async () => {});
    const onInspectNode = vi.fn();
    const src = vi.spyOn(HTMLMediaElement.prototype, "src", "set").mockImplementation(function (this: HTMLMediaElement) {
      Object.defineProperty(this, "duration", { value: 18 });
      queueMicrotask(() => this.dispatchEvent(new Event("loadedmetadata")));
    });
    try {
      await act(async () => root.render(<PlayableProjectSettingsDialog
        beforeWebPreview={vi.fn(async () => {})} project={{ id: "sample", name: "Sample" } as never}
        graph={graph} scenes={scenes} onInspectNode={onInspectNode}
        exporting={false} canExport onSave={vi.fn(async () => {})} onExport={onExport} onClose={vi.fn()} />));
      expect(container.textContent).not.toContain("18 秒");
      expect(container.querySelector(".story-check-items")).toBeNull();
      await act(async () => container.querySelector<HTMLButtonElement>(".project-settings-browser")!.click());
      expect(onExport).toHaveBeenCalledOnce();
    } finally { src.mockRestore(); }
  });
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
      container.querySelector(".is-playable-project-settings > footer"),
    ).not.toBeNull();
    expect(
      container.querySelector(".project-settings-export-folder-button"),
    ).toBeNull();
    expect(
      Array.from(container.querySelectorAll("button")).some((item) =>
        /选择文件夹|更换文件夹|Choose folder|Change folder/i.test(
          `${item.textContent ?? ""} ${item.getAttribute("aria-label") ?? ""} ${item.getAttribute("title") ?? ""}`,
        ),
      ),
    ).toBe(false);
  });

  it.each(["video-assets", "ui-assets", "all-assets", "tomato-handoff", "web-playtest", "demo-video"] as const)(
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

  it("appends the walkthrough without changing the existing export order or default", async () => {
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
      "video-assets", "ui-assets", "all-assets", "tomato-handoff", "douyin-mini-app", "web-playtest", "demo-video",
    ]);
    expect(container.querySelector<HTMLInputElement>('[name="playable-export-format"]:checked')?.value).toBe("video-assets");
    expect(container.textContent).toContain("网页试玩包（ZIP）");
    expect(container.textContent).toContain("完整演示视频（MP4）");
    expect(container.textContent).toContain("start-game.bat");
  });

  it("keeps the export of unconnected exits opt-in and uses the same download flow", async () => {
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
    const download = button("导出小程序 ZIP");
    expect(container.textContent).toContain("抖音小程序 AppID");
    expect(container.querySelectorAll(".project-settings-browser")).toHaveLength(1);

    await act(async () => download.click());
    expect(onExport).toHaveBeenNthCalledWith(1, "douyin-mini-app", {});
    const blocker = container.querySelector(".playable-settings-export-blocker");
    expect(blocker).not.toBeNull();
    expect(blocker?.closest(".playable-settings-export-scroll")).toBeNull();
    expect(blocker?.textContent).toContain("没有下一场景");
    expect(download.disabled).toBe(true);

    await act(async () => button("导出抖音 ZIP 预览工程（保留未连接出口）").click());
    expect(onExport).toHaveBeenNthCalledWith(2, "douyin-mini-app", { previewUnconnected: true });
    expect(container.querySelector('footer [role="status"]')?.textContent).toContain("浏览器的下载列表");
  });

  it("exports the current Douyin project as a Windows EXE from the same simulator", async () => {
    const onExport=vi.fn(async()=>{});
    await act(async()=>root.render(<PlayableProjectSettingsDialog project={{id:"sample",name:"Sample"} as never} graph={createNodeGraphFixture()} canExport exporting={false} beforeWebPreview={async()=>{}} onSave={async()=>{}} onClose={()=>{}} onExport={onExport} />));
    await act(async()=>container.querySelector<HTMLInputElement>('input[value="douyin-mini-app"]')!.click());
    await act(async()=>button("导出一键导入 EXE").click());
    expect(onExport).toHaveBeenCalledWith("douyin-mini-app",{},"windows-exe");
    expect(container.querySelector('aside[aria-label="手机模拟器"]')).not.toBeNull();
  });

  it("shows segment progress and allows cancelling only the active walkthrough", async () => {
    const cancel = vi.fn();
    const render = (exporting: boolean) => root.render(
      <PlayableProjectSettingsDialog
        project={{ id: "sample", name: "Sample" } as never}
        graph={createNodeGraphFixture()}
        canExport={!exporting}
        exporting={exporting}
        exportStage={exporting ? { kind: "rendering", segment: { current: 2, total: 3, percent: 41 } } : undefined}
        beforeWebPreview={async () => {}}
        onSave={async () => {}}
        onExport={async () => { throw new DOMException("Aborted", "AbortError"); }}
        onCancelExport={cancel}
        onClose={() => {}}
      />,
    );
    await act(async () => render(false));
    await act(async () => container.querySelector<HTMLInputElement>('input[value="demo-video"]')!.click());
    await act(async () => button("导出所选格式").click());
    expect(container.querySelector('[role="alert"],[role="status"]')).toBeNull();
    await act(async () => render(true));
    expect(button("正在合成第 2 / 3 段 · 41%").disabled).toBe(true);
    await act(async () => button("取消导出").click());
    expect(cancel).toHaveBeenCalledOnce();
    await act(async () => render(false));
    expect(container.textContent).not.toContain("取消导出");
  });

  it("shows export stage progress only on the clicked Douyin export button", async () => {
    const onExport = vi.fn(async () => {});
    const renderWithStage = (
      exporting: boolean,
      exportStage?: Parameters<typeof PlayableProjectSettingsDialog>[0]["exportStage"],
    ) =>
      root.render(
        <PlayableProjectSettingsDialog
          project={{ id: "sample", name: "Sample" } as never}
          graph={createNodeGraphFixture()}
          canExport={!exporting}
          exporting={exporting}
          exportStage={exportStage}
          beforeWebPreview={async () => {}}
          onSave={async () => {}}
          onClose={() => {}}
          onExport={onExport}
        />,
      );

    await act(async () => renderWithStage(false));
    await act(async () => container.querySelector<HTMLInputElement>('input[value="douyin-mini-app"]')!.click());
    await act(async () => button("导出本机试玩 EXE").click());
    expect(onExport).toHaveBeenCalledWith("douyin-mini-app", {}, "windows-preview-exe");

    await act(async () => renderWithStage(true, { kind: "saving" }));
    expect(button("正在保存工程…").disabled).toBe(true);
    expect(button("导出一键导入 EXE").disabled).toBe(true);
    expect(button("导出小程序 ZIP").disabled).toBe(true);

    await act(async () =>
      renderWithStage(true, {
        kind: "writing",
        writtenBytes: 12 * 1024 ** 2,
        totalBytes: 24 * 1024 ** 2,
      }),
    );
    expect(button("正在写入（12 MB / 24 MB）…").disabled).toBe(true);
    expect(button("导出一键导入 EXE").textContent).toBe("导出一键导入 EXE");
    expect(button("导出小程序 ZIP").textContent).toBe("导出小程序 ZIP");

    await act(async () => renderWithStage(true, { kind: "preparing" }));
    expect(button("正在打包 Windows EXE…").disabled).toBe(true);
  });

  it("pins explicit preview actions for Douyin IDE EXE after unconnected exits block release export", async () => {
    const onExport = vi.fn(async () => {});
    onExport.mockRejectedValueOnce(new ApiError("Unconnected exits", 409, "export_unconnected_exits"));
    const graphWithExit = createNodeGraphFixture();
    graphWithExit.nodes[0]!.signals = [
      ...graphWithExit.nodes[0]!.signals,
      { id: "next", label: "继续剧情" },
    ];
    const renderDialog = (graph = graphWithExit, exporting = false) =>
      root.render(
        <PlayableProjectSettingsDialog
          project={{ id: "sample", name: "Sample" } as never}
          graph={graph}
          canExport={!exporting}
          exporting={exporting}
          beforeWebPreview={async () => {}}
          onSave={async () => {}}
          onClose={() => {}}
          onExport={onExport}
        />,
      );
    await act(async () => renderDialog());
    await act(async () => container.querySelector<HTMLInputElement>('input[value="douyin-mini-app"]')!.click());
    await act(async () => button("导出一键导入 EXE").click());
    expect(onExport).toHaveBeenNthCalledWith(1, "douyin-mini-app", {}, "windows-exe");
    const blocker = container.querySelector(".playable-settings-export-blocker")!;
    expect(blocker.textContent).toContain("Main menu / 继续剧情");
    expect(button("导出一键导入 EXE").disabled).toBe(true);
    expect(button("导出本机试玩 EXE").disabled).toBe(true);
    expect(button("导出小程序 ZIP").disabled).toBe(true);

    await act(async () => button("导出一键导入 EXE 预览工程（保留未连接出口）").click());
    expect(onExport).toHaveBeenNthCalledWith(2, "douyin-mini-app", { previewUnconnected: true }, "windows-exe");
    expect(container.querySelector(".playable-settings-export-blocker")).not.toBeNull();

    let finishZipPreview!: () => void;
    onExport.mockImplementationOnce(
      () => new Promise<void>((resolve) => {
        finishZipPreview = resolve;
      }),
    );
    const zipPreviewButton = button("导出抖音 ZIP 预览工程（保留未连接出口）");
    zipPreviewButton.focus();
    await act(async () => {
      zipPreviewButton.click();
      zipPreviewButton.click();
    });
    expect(onExport).toHaveBeenCalledTimes(3);
    await act(async () => renderDialog(graphWithExit, true));
    expect(zipPreviewButton.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(zipPreviewButton);
    await act(async () => zipPreviewButton.click());
    expect(onExport).toHaveBeenCalledTimes(3);

    await act(async () => {
      finishZipPreview();
    });
    await act(async () => renderDialog(graphWithExit, false));
    expect(onExport).toHaveBeenNthCalledWith(3, "douyin-mini-app", { previewUnconnected: true });
    expect(document.activeElement).toBe(zipPreviewButton);
    expect(zipPreviewButton.getAttribute("aria-disabled")).toBeNull();

    onExport.mockRejectedValueOnce(new Error("Preview compile failed"));
    await act(async () => zipPreviewButton.click());
    expect(container.querySelector(".playable-settings-export-blocker .project-settings-error")?.textContent).toContain("Preview compile failed");
    expect(container.querySelector(".playable-settings-export-blocker")).not.toBeNull();

    await act(async () => renderDialog(createNodeGraphFixture()));
    expect(container.querySelector(".playable-settings-export-blocker")).toBeNull();
    expect(button("导出一键导入 EXE").disabled).toBe(false);
    expect(button("导出本机试玩 EXE").disabled).toBe(false);
    expect(button("导出小程序 ZIP").disabled).toBe(false);

    await act(async () => button("导出小程序 ZIP").click());
    expect(onExport).toHaveBeenNthCalledWith(5, "douyin-mini-app", {});
  });

  it("exports a local playable EXE without a URL or AppID and keeps that choice when retrying an unfinished story", async () => {
    const onExport = vi.fn(async () => {});
    onExport.mockRejectedValueOnce(new ApiError("Unconnected exits", 409, "export_unconnected_exits"));
    await act(async () => root.render(<PlayableProjectSettingsDialog project={{id:"sample",name:"Sample"} as never} graph={createNodeGraphFixture()} canExport exporting={false} beforeWebPreview={async()=>{}} onSave={async()=>{}} onClose={()=>{}} onExport={onExport} />));
    await act(async () => container.querySelector<HTMLInputElement>('input[value="douyin-mini-app"]')!.click());
    await act(async () => button("导出本机试玩 EXE").click());
    expect(onExport).toHaveBeenNthCalledWith(1, "douyin-mini-app", {}, "windows-preview-exe");
    await act(async () => button("导出本机试玩 EXE 预览工程（保留未连接出口）").click());
    expect(onExport).toHaveBeenNthCalledWith(2, "douyin-mini-app", {previewUnconnected:true}, "windows-preview-exe");
    expect(container.textContent).toContain("双击 EXE 即可在手机画面中试玩");
  });

  it("opens the phone automatically, keeps the same story playable through export and releases it when switching formats", async () => {
    const close = vi.fn(async () => {});
    openProjectPreview.mockResolvedValue({
      manifest: {
        version: 1,
        runtime: "playable-nodes",
        scope: "test",
        graphSignature: "0".repeat(64),
        definition: { path: "./playable.json", integrity: "" },
        assets: {},
      },
      readFile: vi.fn(),
      close,
    });
    const onExport = vi.fn(async () => {});
    const props = {
      project: { id: "story-id", name: "Test story" } as never,
      graph: createNodeGraphFixture(),
      onSave: vi.fn(async () => {}),
      onExport,
      onClose: vi.fn(),
    };
    const render = (exporting: boolean) =>
      root.render(
        <PlayableProjectSettingsDialog
          {...props}
          beforeWebPreview={async () => {}}
          canExport={!exporting}
          exporting={exporting}
        />,
      );
    await act(async () => render(false));
    expect(container.querySelector("aside")).toBeNull();
    await act(async () => {
      container
        .querySelector<HTMLInputElement>('input[value="douyin-mini-app"]')!
        .click();
      await vi.dynamicImportSettled();
    });
    expect(container.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(
      container
        .querySelector('aside[aria-label="手机模拟器"]')
        ?.contains(button("Scene 1")),
    ).toBe(true);
    await act(async () => button("Scene 1").click());
    const appId = container.querySelector<HTMLInputElement>(
      'input[placeholder="tt…"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(appId, "tt12345678");
      appId.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("导出小程序 ZIP").click());
    expect(onExport).toHaveBeenCalledWith("douyin-mini-app", {
      appId: "tt12345678",
    });
    await act(async () => render(true));
    expect(button("正在准备项目文件…").disabled).toBe(true);
    await act(async () => button("Scene 2").click());
    await act(async () => render(false));
    expect(button("Scene 3")).toBeDefined();
    expect(openProjectPreview).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    await act(async () =>
      container
        .querySelector<HTMLInputElement>('input[value="all-assets"]')!
        .click(),
    );
    expect(close).toHaveBeenCalledTimes(1);
    expect(container.querySelector("aside")).toBeNull();
  });
});
