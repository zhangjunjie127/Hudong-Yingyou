// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

  it.each(["editable", "pico-web", "video-assets", "ui-assets", "all-assets"] as const)(
    "exports the selected %s format",
    async (format) => {
    const onExport = vi.fn(async () => {});
    await act(async () =>
      root.render(
        <PlayableProjectSettingsDialog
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

  it("keeps the legacy PICO APK option visible but blocks export", async () => {
    const onExport = vi.fn(async () => {});
    await act(async () =>
      root.render(
        <PlayableProjectSettingsDialog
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
      'input[type="radio"][value="pico-apk"]',
    )!;
    await act(async () => option.click());

    expect(container.textContent).toContain("暂不支持");
    expect(container.querySelector<HTMLButtonElement>(".project-settings-browser")?.disabled)
      .toBe(true);
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".project-settings-browser")!.click();
    });
    expect(onExport).not.toHaveBeenCalled();
  });

  it("shows the general Android APK separately and blocks export while unsupported", async () => {
    const onExport = vi.fn(async () => {});
    await act(async () =>
      root.render(
        <PlayableProjectSettingsDialog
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
      'input[type="radio"][value="android-apk"]',
    )!;
    await act(async () => option.click());

    expect(container.textContent).toContain("安卓通用安装包（APK）");
    expect(container.textContent).toContain("不依赖 PICO 浏览器");
    expect(container.textContent).toContain("暂不支持");
    expect(container.querySelector<HTMLButtonElement>(".project-settings-browser")?.disabled)
      .toBe(true);
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".project-settings-browser")!.click();
    });
    expect(onExport).not.toHaveBeenCalled();
  });

  it("exports a platform with a completed local builder", async () => {
    const onExport = vi.fn(async () => {});
    await act(async () =>
      root.render(
        <PlayableProjectSettingsDialog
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

    const platformMode = container.querySelector<HTMLInputElement>(
      'input[name="playable-export-mode"][value="platform"]',
    );
    expect(platformMode).not.toBeNull();

    await act(async () => {
      platformMode!.click();
    });
    const platformSelect = container.querySelector<HTMLSelectElement>(
      ".project-settings-export-target select",
    );
    expect(platformSelect?.options.length).toBe(17);

    await act(async () => {
      platformSelect!.value = "itch";
      platformSelect!.dispatchEvent(new Event("change", { bubbles: true }));
      container.querySelector<HTMLButtonElement>(".project-settings-browser")!.click();
    });

    expect(onExport).toHaveBeenCalledWith("platform", "itch");
  });

  it("keeps WeChat visible but blocks export until its adapter is implemented", async () => {
    const onExport = vi.fn(async () => {});
    await act(async () =>
      root.render(
        <PlayableProjectSettingsDialog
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
      container.querySelector<HTMLInputElement>(
        'input[name="playable-export-mode"][value="platform"]',
      )!.click();
    });
    const platformSelect = container.querySelector<HTMLSelectElement>(
      ".project-settings-export-target select",
    )!;
    const wechatOption = platformSelect.querySelector<HTMLOptionElement>(
      'option[value="wechat-mini-game"]',
    )!;
    expect(wechatOption.disabled).toBe(false);
    expect(wechatOption.textContent).toContain("暂不支持");

    await act(async () => {
      platformSelect.value = "wechat-mini-game";
      platformSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(container.querySelector(".project-settings-export-target-info")?.textContent)
      .toContain("暂不支持");
    expect(container.querySelector<HTMLButtonElement>(".project-settings-browser")?.disabled)
      .toBe(true);
    expect(onExport).not.toHaveBeenCalled();
  });

  it("keeps Douyin visible but blocks submission export with its current requirements", async () => {
    const onExport = vi.fn(async () => {});
    await act(async () =>
      root.render(
        <PlayableProjectSettingsDialog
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
      container.querySelector<HTMLInputElement>(
        'input[name="playable-export-mode"][value="platform"]',
      )!.click();
    });
    const platformSelect = container.querySelector<HTMLSelectElement>(
      ".project-settings-export-target select",
    )!;
    const douyinOption = platformSelect.querySelector<HTMLOptionElement>(
      'option[value="douyin-mini-game"]',
    )!;
    expect(douyinOption.disabled).toBe(false);
    expect(douyinOption.textContent).toContain("暂不支持");

    await act(async () => {
      platformSelect.value = "douyin-mini-game";
      platformSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const details = container.querySelector(
      ".project-settings-export-target-info",
    )?.textContent ?? "";
    expect(details).toContain("HTML/CSS/DOM");
    expect(details).toContain("HTTPS");
    expect(details).toContain("红果");
    expect(container.querySelector<HTMLButtonElement>(".project-settings-browser")?.disabled)
      .toBe(true);
    expect(onExport).not.toHaveBeenCalled();
  });

  it.each(["google-play", "china-android-stores"] as const)(
    "keeps %s visible but blocks Android export until automatic setup is implemented",
    async (target) => {
      const onExport = vi.fn(async () => {});
      await act(async () =>
        root.render(
          <PlayableProjectSettingsDialog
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
        container.querySelector<HTMLInputElement>(
          'input[name="playable-export-mode"][value="platform"]',
        )!.click();
      });
      const platformSelect = container.querySelector<HTMLSelectElement>(
        ".project-settings-export-target select",
      )!;
      await act(async () => {
        platformSelect.value = target;
        platformSelect.dispatchEvent(new Event("change", { bubbles: true }));
      });

      expect(platformSelect.value).toBe(target);
      expect(
        platformSelect.querySelector<HTMLOptionElement>(`option[value="${target}"]`)?.textContent,
      ).toContain("暂不支持");
      expect(container.querySelector(".project-settings-export-target-info")?.textContent)
        .toContain("暂不支持");
      expect(container.querySelector('input[name="android-story-export-format"]')).toBeNull();
      expect(container.querySelector<HTMLButtonElement>(".project-settings-browser")?.disabled)
        .toBe(true);
      await act(async () => {
        container.querySelector<HTMLButtonElement>(".project-settings-browser")!.click();
      });
      expect(onExport).not.toHaveBeenCalled();
    },
  );
});
