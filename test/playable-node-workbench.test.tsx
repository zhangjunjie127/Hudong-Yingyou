// @vitest-environment happy-dom
import path from "node:path";
import { act, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { t, translateText } from "../src/renderer/i18n.js";
import { interactionTimingEditsAreUnchanged } from "../src/shared/playable-move.js";
import type { PlayableMotionConfig } from "../src/shared/playable-motion.js";
import type {
  NodePlayerDefinition,
  PlayableInteractionSelection,
} from "../src/shared/playable-player-protocol.js";
import type { LibraryAsset } from "../src/renderer/library-assets.js";

vi.hoisted(() => {
  localStorage.setItem("ohmygame:language", "zh-CN");
});

function LanguageProvider({ children }: { children: ReactNode }) {
  return children;
}

const getPlayableNodePreview = vi.fn();
const loadLibraryAssets = vi.fn<() => Promise<LibraryAsset[]>>();
const uploadLibraryAsset = vi.fn(async (file: File) => {
  const isVideo = /\.(mp4|mov|webm)$/i.test(file.name);
  const isAudio = /\.(mp3|wav)$/i.test(file.name);
  return {
    id: file.name,
    name: file.name,
    size: file.size,
    mediaType: isVideo
      ? ("video" as const)
      : isAudio
        ? ("audio" as const)
        : ("image" as const),
    contentType: isVideo
      ? "video/mp4"
      : isAudio
        ? file.name.endsWith(".mp3")
          ? "audio/mpeg"
          : "audio/wav"
        : "image/png",
    createdAt: new Date(0).toISOString(),
    origin: "uploaded" as const,
    saved: true,
  };
});
const readMediaFileDuration = vi.fn(async () => 1);

vi.doMock(path.resolve("src/renderer/api.ts"), async (original) => ({
  ...(await original<typeof import("../src/renderer/api.js")>()),
  getPlayableNodePreview,
  listLibrarySourceFolders: vi.fn(async () => ({})),
  uploadLibraryAsset,
}));

vi.doMock(path.resolve("src/renderer/library-assets.ts"), async (original) => ({
  ...(await original<typeof import("../src/renderer/library-assets.js")>()),
  loadLibraryAssets,
}));

vi.doMock(path.resolve("src/renderer/video-reference-files.ts"), async (original) => ({
  ...(await original<typeof import("../src/renderer/video-reference-files.js")>()),
  readMediaFileDuration,
}));

vi.doMock(path.resolve("src/renderer/browser-library-folders.ts"), async (original) => ({
  ...(await original<typeof import("../src/renderer/browser-library-folders.js")>()),
  browserLibraryFolderNames: vi.fn(async () => ({})),
}));

const {
  MediaMenu,
  PreviewToolbar,
  buttonImageTarget,
  defaultPickerCategory,
  useMediaChooser,
  usePlayablePreviewRuntime,
  withPlayablePreviewRefreshSkip,
} = await import("../src/renderer/playable-node-workbench.js");
const { LibraryAssetPicker, WorkbenchPreview, uploadLibraryFiles } =
  await import("../src/renderer/node-workbench.js");
const { LibrarySourceFoldersControl } =
  await import("../src/renderer/library-source-folders-control.js");

it("localizes motion controls in Chinese while keeping English source labels", () => {
  expect(
    translateText(
      "Animation applies only to the primary selected item.",
      "zh-CN",
    ),
  ).toBe("动效仅作用于当前主选项。");
  expect(translateText("Button text", "zh-CN")).toBe("按键文字");
  expect(translateText("Exit name", "zh-CN")).toBe("出口名称");
  expect(translateText("Could not save button text", "zh-CN")).toBe(
    "无法保存按键文字",
  );
  expect(translateText("Empty to full", "zh-CN")).toBe("从无到有逐渐显现");
  expect(translateText("Long press", "zh-CN")).toBe("长按");
  expect(translateText("Button presets", "zh-CN")).toBe("按键预设");
  expect(
    translateText("Swipe button (no background image)", "zh-CN"),
  ).toBe("无底图滑动");
  expect(
    translateText("Swipe button (no background image)", "en"),
  ).toBe("Swipe button (no background image)");
  expect(translateText("Start game button (rectangle)", "zh-CN")).toBe(
    "开始游戏按钮（长方形）",
  );
  expect(translateText("Start game button (circle)", "zh-CN")).toBe(
    "开始游戏按钮（圆形）",
  );
  expect(translateText("Change button style and animation", "zh-CN")).toBe(
    "更换按键样式与动效",
  );
  expect(translateText("Button assets", "zh-CN")).toBe("按键素材");
  expect(translateText("Not selected", "zh-CN")).toBe("未选择");
  expect(translateText("After playback", "zh-CN")).toBe("播放结束后");
  expect(
    translateText(
      "No connected exit. The button plays but cannot navigate.",
      "zh-CN",
    ),
  ).toBe("未连接剧情出口，按键可播放但不会跳转。");
  expect(translateText("Scene settings", "zh-CN")).toBe("场景设置");
  expect(translateText("Scene playback settings", "zh-CN")).toBe("场景播放设置");
  expect(t("playableWorkbench.buttonSound", { lng: "zh-CN" })).toBe("按钮音效");
  expect(t("playableWorkbench.previewButtonSound", { lng: "zh-CN" })).toBe("试听音效");
  expect(translateText("Button settings", "zh-CN")).toBe("按键设置");
  expect(translateText("Add video/image", "zh-CN")).toBe("添加视频/图片");
  expect(translateText("Add video/image (background video)", "zh-CN")).toBe(
    "添加视频/图片（背景视频）",
  );
  expect(translateText("Add reference video/image", "zh-CN")).toBe(
    "添加参考视频/图片",
  );
  expect(translateText("Tools", "zh-CN")).toBe("工具");
  expect(translateText("Adjustments", "zh-CN")).toBe("调整");
  expect(translateText("Tools", "en")).toBe("Tools");
  expect(translateText("Scene settings", "en")).toBe("Scene settings");
  expect(translateText("Add video/image", "en")).toBe("Add video/image");
  expect(translateText("Add reference video/image", "en")).toBe(
    "Add reference video/image",
  );
  expect(translateText("Adjustments", "en")).toBe("Adjustments");
  expect(translateText("Asset categories", "zh-CN")).toBe("素材分类");
  expect(translateText("Videos", "zh-CN")).toBe("视频");
  expect(translateText("Images", "zh-CN")).toBe("图片");
  expect(translateText("Custom", "zh-CN")).toBe("自定义");
  expect(translateText("Import", "zh-CN")).toBe("导入");
  expect(translateText("Import", "en")).toBe("Import");
  expect(
    translateText(
      "Local folder selection isn't available in this browser.",
      "zh-CN",
    ),
  ).toBe("当前浏览器不支持在此处选择本地文件夹。");
  expect(
    translateText(
      "Local folder selection isn't available in this browser.",
      "en",
    ),
  ).toBe("Local folder selection isn't available in this browser.");
  expect(translateText("Some files could not be imported", "zh-CN")).toBe(
    "部分文件导入失败",
  );
  expect(translateText("Built-in button presets", "zh-CN")).toBe("内置按键预设");
  expect(translateText("Click button", "zh-CN")).toBe("点击按键");
  expect(translateText("Circular bouncing click button", "zh-CN")).toBe(
    "圆形跳动按键",
  );
  expect(translateText("Circular bouncing click button", "en")).toBe(
    "Circular bouncing click button",
  );
  expect(translateText("Swipe button", "zh-CN")).toBe("滑动按键");
  expect(translateText("Swipe direction", "zh-CN")).toBe("滑动方向");
  expect(translateText("Button appearance", "zh-CN")).toBe("按钮外观");
  expect(translateText("With base image; scaling hint", "zh-CN")).toBe(
    "有底图，提示缩放",
  );
  expect(translateText("No base; scaling hint", "zh-CN")).toBe(
    "无底图，提示缩放",
  );
  expect(translateText("Choose a button base image", "zh-CN")).toBe(
    "选择按钮底图",
  );
  expect(translateText("Button state images", "zh-CN")).toBe("按钮状态图片");
  expect(translateText("Choose normal-state image", "zh-CN")).toBe(
    "选择普通态图片",
  );
  expect(translateText("Choose pressed-state image", "zh-CN")).toBe(
    "选择按下态图片",
  );
  expect(translateText("Choose a pressed-state image", "zh-CN")).toBe(
    "选择按下态图片",
  );
  expect(translateText("Shared answer exits", "zh-CN")).toBe("共用答题出口");
  expect(translateText("Button result exit", "zh-CN")).toBe("按钮结果出口");
  expect(
    translateText("Shared exits (shared by multiple options/clicks)", "zh-CN"),
  ).toBe("共用出口（多选项/多点击时公用一个出口）");
  expect(translateText("Correct", "zh-CN")).toBe("正确");
  expect(translateText("Incorrect", "zh-CN")).toBe("错误");
  expect(translateText("Choose a progress bar image", "zh-CN")).toBe(
    "选择进度条素材",
  );
  expect(translateText("No rotation", "zh-CN")).toBe("不旋转");
  expect(translateText("Action timeout (seconds)", "zh-CN")).toBe(
    "操作超时（秒）",
  );
  expect(translateText("Empty to full", "en")).toBe("Empty to full");
});

it("opens button appearance assets in Custom and chooses useful default categories", () => {
  expect(defaultPickerCategory("motion-base")).toBe("custom");
  expect(defaultPickerCategory("button-pressed")).toBe("custom");
  expect(defaultPickerCategory("motion-ring")).toBe("custom");
  expect(defaultPickerCategory("backdrop")).toBe("video");
  expect(defaultPickerCategory("chat")).toBe("image");
});

it("opens a remembered video and image picker for the backdrop and applies its selected file", async () => {
  const file = new File(["video"], "scene.mp4", { type: "video/mp4" });
  const showOpenFilePicker = vi.fn(async () => [
    { getFile: async () => file },
  ]);
  vi.stubGlobal("showOpenFilePicker", showOpenFilePicker);
  const onAsset = vi.fn();

  function Probe() {
    const chooser = useMediaChooser(onAsset, vi.fn());
    return (
      <>
        <button type="button" onClick={() => chooser.choose("backdrop")}>
          Choose background video
        </button>
        {chooser.fileInputs}
        {chooser.navigation}
        {chooser.elements}
      </>
    );
  }

  await act(async () => root.render(<Probe />));
  await act(async () => container.querySelector("button")?.click());

  expect(showOpenFilePicker).toHaveBeenCalledExactlyOnceWith({
    id: "backdrop-video",
    multiple: false,
    excludeAcceptAllOption: true,
    types: [
      {
        description: "视频和图片",
        accept: {
          "video/mp4": [".mp4"],
          "video/quicktime": [".mov"],
          "video/webm": [".webm"],
          "image/png": [".png"],
          "image/jpeg": [".jpg", ".jpeg"],
          "image/webp": [".webp"],
        },
      },
    ],
  });
  expect(loadLibraryAssets).not.toHaveBeenCalled();
  expect(container.querySelector(".story-video-picker")).toBeNull();
  expect(uploadLibraryAsset).toHaveBeenCalledWith(file, "video/mp4", 1);
  expect(onAsset).toHaveBeenCalledWith(
    expect.objectContaining({
      name: "scene.mp4",
      type: "video",
      source: { kind: "library", assetId: "scene.mp4" },
    }),
    "backdrop",
    file,
  );
});

it("accepts an image selected as a scene backdrop", async () => {
  const file = new File(["image"], "still.png", { type: "image/png" });
  vi.stubGlobal(
    "showOpenFilePicker",
    vi.fn(async () => [{ getFile: async () => file }]),
  );
  const onError = vi.fn();
  const onAsset = vi.fn();

  function Probe() {
    const chooser = useMediaChooser(onAsset, onError);
    return (
      <>
        <button type="button" onClick={() => chooser.choose("backdrop")}>
          Choose background video
        </button>
        {chooser.fileInputs}
        {chooser.elements}
      </>
    );
  }

  await act(async () => root.render(<Probe />));
  await act(async () => container.querySelector("button")?.click());

  expect(onError).not.toHaveBeenCalled();
  expect(uploadLibraryAsset).toHaveBeenCalledWith(file, "image/png", undefined);
  expect(onAsset).toHaveBeenCalledWith(expect.objectContaining({ name: "still.png", type: "image" }), "backdrop", file);
});

it("rejects unsupported scene background files before uploading", async () => {
  const file = new File(["document"], "notes.txt", { type: "text/plain" });
  vi.stubGlobal("showOpenFilePicker", vi.fn(async () => [{ getFile: async () => file }]));
  const onError = vi.fn();
  function Probe() {
    const chooser = useMediaChooser(vi.fn(), onError);
    return <><button onClick={() => chooser.choose("backdrop")}>Choose</button>{chooser.fileInputs}</>;
  }
  await act(async () => root.render(<Probe />));
  await act(async () => container.querySelector("button")?.click());
  expect(uploadLibraryAsset).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledWith(t("sceneWorkbench.notMedia", { name: file.name }));
});

it("falls back to a single media input and keeps general media targets in the Library", async () => {
  vi.stubGlobal("showOpenFilePicker", undefined);
  loadLibraryAssets.mockResolvedValue([]);

  function Probe() {
    const chooser = useMediaChooser(vi.fn(), vi.fn());
    return (
      <>
        <button type="button" onClick={() => chooser.choose("backdrop")}>
          Choose background video
        </button>
        <button type="button" onClick={() => chooser.choose("chat")}>
          Choose reference image
        </button>
        {chooser.fileInputs}
        {chooser.navigation}
        {chooser.elements}
      </>
    );
  }

  await act(async () => root.render(<Probe />));
  await act(async () => container.querySelectorAll("button")[0]?.click());
  const backdropInput = container.querySelector<HTMLInputElement>(
    'input[data-media-target="backdrop"]',
  );
  expect(backdropInput?.accept).toBe(".png,.jpg,.jpeg,.webp,.mp4,.mov,.webm");
  expect(backdropInput?.multiple).toBe(false);
  const click = vi.spyOn(backdropInput!, "click");
  await act(async () => container.querySelectorAll("button")[0]?.click());
  expect(click).toHaveBeenCalledOnce();
  expect(loadLibraryAssets).not.toHaveBeenCalled();

  await act(async () => container.querySelectorAll("button")[1]?.click());
  expect(loadLibraryAssets).toHaveBeenCalledOnce();
  expect(container.querySelector(".story-video-picker")).not.toBeNull();
});

it("opens a direct local file picker for button images and icons", async () => {
  loadLibraryAssets.mockResolvedValue([]);

  const targets = [
    ["button", ".png,.jpg,.jpeg,.webp"],
    ["button-pressed", ".png,.jpg,.jpeg,.webp"],
  ] as const;

  function Probe() {
    const chooser = useMediaChooser(vi.fn(), vi.fn());
    return (
      <>
        {targets.map(([target]) => (
          <button
            key={target}
            type="button"
            onClick={() => chooser.choose(target)}
          >
            {target}
          </button>
        ))}
        <PreviewToolbar
          tool="select"
          disabled={false}
          picks={0}
          motionSignals={[]}
          mediaState={{ currentTime: 0, duration: 0, paused: true }}
          onMediaCommand={vi.fn()}
          onInteractionTiming={vi.fn()}
          onApplyMotion={vi.fn(async () => {})}
          onTool={vi.fn()}
          pickerInputs={chooser.fileInputs}
          picker={chooser.elements}
          pickerOpen={chooser.isOpen}
        />
      </>
    );
  }

  await act(async () => root.render(<Probe />));
  const directInput = container.querySelector<HTMLInputElement>(
    'input[data-media-target="direct"]',
  );
  expect(directInput).not.toBeNull();
  const click = vi.spyOn(directInput!, "click");

  for (const [index, [target, accept]] of targets.entries()) {
    await act(async () =>
      [...container.querySelectorAll<HTMLButtonElement>("button")].find(
        (button) => button.textContent === target,
      )?.click(),
    );

    expect(click).toHaveBeenCalledTimes(index + 1);
    expect(directInput?.accept).toBe(accept);
    expect(directInput?.multiple).toBe(false);
    expect(loadLibraryAssets).not.toHaveBeenCalled();
    expect(container.querySelector(".story-video-picker")).toBeNull();
  }
});

const definition: NodePlayerDefinition = {
  version: 1,
  graph: {
    version: 1,
    title: "Preview",
    viewport: { width: 1280, height: 720 },
    entryNodeId: "start",
    initialState: {},
    assets: {},
    nodes: [
      {
        id: "start",
        title: "Start",
        source: {
          html: "nodes/start/index.html",
          css: "nodes/start/style.css",
          javascript: "nodes/start/node.js",
        },
        assets: [],
        signals: [],
      },
    ],
    edges: [],
  },
  graphSignature: "preview",
  compiled: {
    version: 1,
    nodes: {
      start: {
        id: "start",
        inputs: [],
        html: "<main>Start</main>",
        css: "",
        javascript: "",
      },
    },
  },
};

function Probe({
  revision,
  skip,
  force = 0,
  nodeId = definition.graph.entryNodeId,
}: {
  nodeId?: string;
  revision: number;
  skip: { current: number };
  force?: number;
}) {
  const runtime = usePlayablePreviewRuntime(
    "project",
    nodeId,
    revision,
    skip,
    force,
  );
  return (
    <output data-refresh={runtime.refreshToken}>{runtime.definition?.graph.title ?? "loading"}</output>
  );
}

let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useRealTimers();
  loadLibraryAssets.mockReset().mockResolvedValue([]);
  uploadLibraryAsset.mockClear();
  readMediaFileDuration.mockClear();
  getPlayableNodePreview.mockReset().mockResolvedValue({
    available: true,
    definition,
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("refreshes local assets while another media picker remains open", async () => {
  const firstAsset: LibraryAsset = {
    id: "first-video",
    assetId: "first-video",
    name: "first.png",
    path: "first.png",
    size: 10,
    mediaType: "image",
    contentType: "image/png",
    createdAt: new Date(0).toISOString(),
    origin: "local",
    category: "image",
  };
  const addedAsset: LibraryAsset = {
    ...firstAsset,
    id: "new-video",
    assetId: "new-video",
    name: "new.png",
    path: "new.png",
  };
  loadLibraryAssets
    .mockResolvedValueOnce([firstAsset])
    .mockResolvedValue([firstAsset, addedAsset]);

  function Probe() {
    const chooser = useMediaChooser(vi.fn(), vi.fn());
    return (
      <>
        <button type="button" onClick={() => chooser.choose("chat")}>Open picker</button>
        {chooser.fileInputs}
        {chooser.navigation}
        {chooser.elements}
      </>
    );
  }

  vi.useFakeTimers();
  await act(async () => root.render(<Probe />));
  await act(async () => container.querySelector("button")?.click());
  expect(container.textContent).toContain("first.png");
  expect(container.textContent).not.toContain("new.png");

  await act(async () => {
    await vi.advanceTimersByTimeAsync(2_000);
  });

  expect(container.textContent).toContain("new.png");
  expect(loadLibraryAssets).toHaveBeenCalledTimes(2);
});

it("uploads each selected file and reports individual failures", async () => {
  uploadLibraryAsset
    .mockResolvedValueOnce({
      id: "first.png",
      name: "first.png",
      size: 1,
      mediaType: "image",
      contentType: "image/png",
      createdAt: new Date(0).toISOString(),
      origin: "uploaded",
      saved: true,
    })
    .mockRejectedValueOnce(new Error("Upload failed"));
  const files = [
    new File(["a"], "first.png", { type: "image/png" }),
    new File(["b"], "second.png", { type: "image/png" }),
  ];

  const results = await uploadLibraryFiles(files);

  expect(uploadLibraryAsset).toHaveBeenCalledTimes(2);
  expect(results.map((result) => result.status)).toEqual([
    "fulfilled",
    "rejected",
  ]);
});

it("uploads large Library files without an application-level size limit", async () => {
  const file = new File(["x"], "large.png", { type: "image/png" });
  Object.defineProperty(file, "size", { value: 250 * 1024 * 1024 });

  const [result] = await uploadLibraryFiles([file]);

  expect(result?.status).toBe("fulfilled");
  expect(uploadLibraryAsset).toHaveBeenCalledWith(file, "image/png", undefined);
});

it("shows only video and image local-folder settings in the scene picker", async () => {
  const onChoose = vi.fn();
  await act(async () =>
    root.render(
      <LibrarySourceFoldersControl
        folders={{ video: "C:/videos", image: "C:/images" }}
        categories={["video", "image"]}
        onChoose={onChoose}
        onClear={vi.fn()}
      />,
    ),
  );
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(".library-folder-trigger")
      ?.click(),
  );
  expect(
    [...container.querySelectorAll(".library-folder-row strong")].map(
      (element) => element.textContent,
    ),
  ).toEqual(["视频文件夹", "图片文件夹"]);
  expect(
    [...container.querySelectorAll(".library-folder-status")].map(
      (element) => element.textContent,
    ),
  ).toEqual(["已设置", "已设置"]);
  expect(
    [...container.querySelectorAll(".library-folder-path > span")].map(
      (element) => element.textContent,
    ),
  ).toEqual(["C:/videos", "C:/images"]);
  expect(container.querySelectorAll(".library-folder-clear")).toHaveLength(0);
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(".library-folder-action")
      ?.click(),
  );
  expect(onChoose).toHaveBeenCalledExactlyOnceWith("video");
});

it("refreshes selected local folders from the compact picker control", async () => {
  const onRefresh = vi.fn(async () => {});
  await act(async () =>
    root.render(
      <LibrarySourceFoldersControl
        compact
        folders={{ video: "C:/videos" }}
        onChoose={vi.fn()}
        onClear={vi.fn()}
        onRefresh={onRefresh}
      />,
    ),
  );
  const refresh = container.querySelector<HTMLButtonElement>(".library-folder-refresh");
  expect(refresh).not.toBeNull();
  expect(refresh?.disabled).toBe(false);
  await act(async () => refresh?.click());
  expect(onRefresh).toHaveBeenCalledExactlyOnceWith();
  expect(container.querySelector(".library-folder-trigger")).not.toBeNull();
});

it("hides the redundant filter in the inline scene picker and keeps it in Library dialogs", async () => {
  await act(async () =>
    root.render(
      <LanguageProvider>
        <LibraryAssetPicker
          title="Choose a background"
          assets={[]}
          inline
          categoryFilter="image"
          sourceFolders={{ video: "C:/videos", image: "C:/images" }}
          onChooseSourceFolder={vi.fn()}
          onClearSourceFolder={vi.fn()}
          onClose={vi.fn()}
          onSelect={vi.fn()}
        />
      </LanguageProvider>,
    ),
  );
  expect(container.querySelector(".library-filter-trigger")).toBeNull();
  expect(container.querySelector(".library-folder-trigger")).not.toBeNull();

  await act(async () =>
    root.render(
      <LanguageProvider>
        <LibraryAssetPicker
          title="Choose an asset"
          assets={[]}
          inline
          categoryFilter="custom"
          sourceFolders={{ video: "C:/videos", image: "C:/images" }}
          onChooseSourceFolder={vi.fn()}
          onClearSourceFolder={vi.fn()}
          onClose={vi.fn()}
          onSelect={vi.fn()}
        />
      </LanguageProvider>,
    ),
  );
  expect(container.querySelector(".library-filter-trigger")).toBeNull();
  expect(document.body.querySelector(".library-folder-trigger")).toBeNull();

  await act(async () =>
    root.render(
      <LanguageProvider>
        <LibraryAssetPicker
          title="Choose an asset"
          assets={[]}
          onClose={vi.fn()}
          onSelect={vi.fn()}
        />
      </LanguageProvider>,
    ),
  );
  expect(document.body.querySelector(".library-filter-trigger")).not.toBeNull();
});

it("offers session-only removal from the Custom picker context menu", async () => {
  const asset = {
    id: "session-asset",
    assetId: "session-asset",
    name: "icon.png",
    path: "icon.png",
    size: 12,
    mediaType: "image" as const,
    contentType: "image/png",
    createdAt: new Date(0).toISOString(),
    origin: "uploaded" as const,
    saved: true,
  };
  const onRemoveFromSession = vi.fn();
  await act(async () =>
    root.render(
      <LanguageProvider>
        <LibraryAssetPicker
          title="Choose an asset"
          assets={[asset]}
          sessionImportedAssetIds={new Set([asset.id])}
          categoryFilter="custom"
          inline
          onRemoveFromSession={onRemoveFromSession}
          onClose={vi.fn()}
          onSelect={vi.fn()}
        />
      </LanguageProvider>,
    ),
  );

  const item = container.querySelector<HTMLButtonElement>(
    ".story-video-picker-list > button",
  )!;
  await act(async () => {
    item.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: 24, clientY: 30 }),
    );
  });
  expect(container.querySelector('[role="menuitem"]')?.textContent).toBe(
    "从当前列表移除",
  );
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[role="menuitem"]')?.click(),
  );
  expect(onRemoveFromSession).toHaveBeenCalledExactlyOnceWith(asset);

  await act(async () =>
    root.render(
      <LanguageProvider>
        <LibraryAssetPicker
          title="Choose an asset"
          assets={[asset]}
          sessionImportedAssetIds={new Set([asset.id])}
          categoryFilter="custom"
          inline
          onClose={vi.fn()}
          onSelect={vi.fn()}
        />
      </LanguageProvider>,
    ),
  );
  const itemWithoutRemoveHandler = container.querySelector<HTMLButtonElement>(
    ".story-video-picker-list > button",
  )!;
  await act(async () => {
    itemWithoutRemoveHandler.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: 24, clientY: 30 }),
    );
  });
  expect(container.querySelector('[role="menuitem"]')).toBeNull();
});

it("switches to a Scene-specific request without running or restoring the previous Scene", async () => {
  const skip = { current: 0 };
  await act(async () => root.render(<Probe revision={0} skip={skip} />));
  expect(container.textContent).toBe("Preview");
  expect(getPlayableNodePreview).toHaveBeenCalledWith("project", "start", expect.any(AbortSignal));

  let finishMiddle!: (value: { available: true; definition: NodePlayerDefinition }) => void;
  getPlayableNodePreview.mockImplementationOnce(() => new Promise((resolve) => { finishMiddle = resolve; }));
  skip.current = 1;
  // An outstanding in-place edit on the old Scene must not swallow the new Scene's request.
  await act(async () => root.render(<Probe nodeId="middle" revision={1} skip={skip} />));
  expect(container.textContent).toBe("loading");
  const [projectId, nodeId, middleSignal] = getPlayableNodePreview.mock.calls.at(-1)!;
  expect([projectId, nodeId]).toEqual(["project", "middle"]);
  expect(middleSignal.aborted).toBe(false);

  const ending: NodePlayerDefinition = {
    ...definition,
    graph: {
      ...definition.graph, title: "Ending",
      nodes: [...definition.graph.nodes, { ...definition.graph.nodes[0]!, id: "end" }],
    },
    compiled: { version: 1, nodes: { end: { ...definition.compiled.nodes.start!, id: "end" } } },
  };
  getPlayableNodePreview.mockResolvedValueOnce({ available: true, definition: ending });
  await act(async () => root.render(<Probe nodeId="end" revision={1} skip={skip} />));
  expect(middleSignal.aborted).toBe(true);
  expect(container.textContent).toBe("Ending");
  await act(async () => finishMiddle({ available: true, definition }));
  expect(container.textContent).toBe("Ending");
});

it("skips each consecutive source-save revision without reloading the preview", async () => {
  const skip = { current: 0 };
  await act(async () => root.render(<Probe revision={0} skip={skip} />));
  expect(getPlayableNodePreview).toHaveBeenCalledTimes(1);

  skip.current = 2;
  await act(async () => root.render(<Probe revision={1} skip={skip} />));
  await act(async () => root.render(<Probe revision={2} skip={skip} />));

  expect(getPlayableNodePreview).toHaveBeenCalledTimes(1);
  expect(skip.current).toBe(0);

  await act(async () => root.render(<Probe revision={3} skip={skip} />));
  expect(getPlayableNodePreview).toHaveBeenCalledTimes(2);
});

it("consumes batched source-save skips without hiding the next external refresh", async () => {
  const skip = { current: 0 };
  await act(async () => root.render(<Probe revision={0} skip={skip} />));
  expect(getPlayableNodePreview).toHaveBeenCalledTimes(1);

  // Deleting multiple selected items saves each source edit, but React may
  // render the accumulated revision changes only once.
  skip.current = 2;
  await act(async () => root.render(<Probe revision={2} skip={skip} />));
  expect(getPlayableNodePreview).toHaveBeenCalledTimes(1);
  expect(skip.current).toBe(0);

  await act(async () => root.render(<Probe revision={3} skip={skip} />));
  expect(getPlayableNodePreview).toHaveBeenCalledTimes(2);
});

it("keeps the preview running across every save in one composite button edit", async () => {
  const skip = { current: 0 };
  await act(async () => root.render(<Probe revision={0} skip={skip} />));
  expect(getPlayableNodePreview).toHaveBeenCalledTimes(1);

  const writes = [
    vi.fn(async () => true),
    vi.fn(async () => true),
    vi.fn(async () => true),
  ];
  for (const write of writes)
    await withPlayablePreviewRefreshSkip(skip, write, Boolean);
  expect(writes.map((write) => write.mock.calls.length)).toEqual([1, 1, 1]);

  expect(skip.current).toBe(3);
  await act(async () => root.render(<Probe revision={3} skip={skip} />));
  expect(getPlayableNodePreview).toHaveBeenCalledTimes(1);
  expect(skip.current).toBe(0);
});

it("reloads restored source even when an earlier live edit skipped its revision", async () => {
  const skip = { current: 0 };
  await act(async () => root.render(<Probe revision={0} skip={skip} />));
  expect(getPlayableNodePreview).toHaveBeenCalledTimes(1);
  skip.current = 1;
  await act(async () => root.render(<Probe revision={1} skip={skip} />));
  expect(getPlayableNodePreview).toHaveBeenCalledTimes(1);
  await act(async () => root.render(<Probe revision={1} skip={skip} force={1} />));
  expect(getPlayableNodePreview).toHaveBeenCalledTimes(2);
  expect(container.querySelector("output")?.getAttribute("data-refresh")).toBe("1");
});

it("releases a preview-refresh skip when an element save fails", async () => {
  const skip = { current: 0 };
  await expect(
    withPlayablePreviewRefreshSkip(skip, async () => false, Boolean),
  ).resolves.toBe(false);
  expect(skip.current).toBe(0);

  await expect(
    withPlayablePreviewRefreshSkip(
      skip,
      async () => {
        throw new Error("save failed");
      },
      Boolean,
    ),
  ).rejects.toThrow("save failed");
  expect(skip.current).toBe(0);
});

it("places the open asset picker beside the inspector instead of inside it", async () => {
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={0}
        motionSignals={[]}
        mediaState={{ currentTime: 0, duration: 0, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onTool={vi.fn()}
        pickerOpen
        picker={<section data-testid="asset-picker" />}
      />,
    ),
  );

  const picker = container.querySelector('[data-testid="asset-picker"]');
  const libraryColumn = container.querySelector(".playable-preview-library");
  const inspector = container.querySelector(".playable-preview-inspector");
  expect(libraryColumn?.contains(picker)).toBe(true);
  expect(inspector?.contains(picker)).toBe(false);
});

it("keeps only selection and movement preview tools", async () => {
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={0}
        motionSignals={[]}
        mediaState={{
          currentTime: 0,
          duration: 0,
          paused: true,
          backdropAssetId: "backdrop-video",
        }}
        onMediaCommand={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onTool={vi.fn()}
      />,
    ),
  );

  const toolButtons = container.querySelectorAll(
    ".playable-preview-tool-buttons button",
  );
  expect(toolButtons).toHaveLength(2);
  expect(
    [...toolButtons].every(
      (button) => button.getAttribute("aria-label") && !button.textContent?.trim(),
    ),
  ).toBe(true);
  const groups = container.querySelectorAll<HTMLElement>(
    ".playable-preview-tool-group",
  );
  expect(groups).toHaveLength(0);
  expect(container.querySelectorAll(".playable-preview-tool-group details")).toHaveLength(0);
  expect(container.querySelector(".playable-preview-guide-tools")).toBeNull();
  expect(container.querySelector(".playable-preview-alignment-tools")).toBeNull();
  expect(container.textContent).not.toContain("完整画面");
  expect(container.textContent).not.toContain("左眼");
  expect(container.textContent).not.toContain("右眼");
});

it("switches preview tools and toggles video playback before the preview is ready", async () => {
  const onTool = vi.fn();
  const onMediaCommand = vi.fn();
  const renderToolbar = async (paused: boolean) =>
    act(async () =>
      root.render(
        <PreviewToolbar
          tool="select"
          disabled
          picks={0}
          motionSignals={[]}
          mediaState={{ currentTime: 0, duration: 30, paused }}
          onMediaCommand={onMediaCommand}
          onInteractionTiming={vi.fn()}
          onApplyMotion={vi.fn(async () => {})}
          onTool={onTool}
        />,
      ),
    );
  await renderToolbar(true);

  expect(container.querySelector(".playable-preview-tool-buttons kbd")).toBeNull();
  expect(container.querySelector(".playable-preview-shortcut-hint")).toBeNull();

  const focusedButton = document.createElement("button");
  document.body.append(focusedButton);
  focusedButton.focus();
  const focusedSpaceEvent = new KeyboardEvent("keydown", {
    key: " ",
    bubbles: true,
    cancelable: true,
  });
  await act(async () => focusedButton.dispatchEvent(focusedSpaceEvent));
  expect(onMediaCommand).toHaveBeenLastCalledWith({ command: "play" });
  expect(focusedSpaceEvent.defaultPrevented).toBe(true);
  await renderToolbar(false);
  const focusedPauseEvent = new KeyboardEvent("keydown", {
    key: " ",
    bubbles: true,
    cancelable: true,
  });
  await act(async () => focusedButton.dispatchEvent(focusedPauseEvent));
  expect(onMediaCommand).toHaveBeenLastCalledWith({ command: "pause" });
  expect(focusedPauseEvent.defaultPrevented).toBe(true);
  focusedButton.remove();

  for (const [key, tool] of [
    ["s", "select"],
    ["m", "move"],
  ] as const) {
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
    });
    await act(async () => window.dispatchEvent(event));
    expect(onTool).toHaveBeenLastCalledWith(tool);
    expect(event.defaultPrevented).toBe(true);
  }

  for (const key of ["t", "d"]) {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    await act(async () => window.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(false);
  }

  const input = document.createElement("input");
  document.body.append(input);
  const typingEvent = new KeyboardEvent("keydown", {
    key: "t",
    bubbles: true,
    cancelable: true,
  });
  await act(async () => input.dispatchEvent(typingEvent));
  expect(onTool).toHaveBeenCalledTimes(4);
  expect(typingEvent.defaultPrevented).toBe(false);
  input.remove();

  const playEvent = new KeyboardEvent("keydown", {
    key: " ",
    bubbles: true,
    cancelable: true,
  });
  await act(async () => window.dispatchEvent(playEvent));
  expect(onTool).toHaveBeenLastCalledWith("play");
  expect(onMediaCommand).toHaveBeenLastCalledWith({ command: "pause" });
  expect(playEvent.defaultPrevented).toBe(true);
});

it("places category tabs in the dedicated edge column beside the inline picker", async () => {
  vi.stubGlobal("getComputedStyle", () => ({
    paddingLeft: "0px",
    paddingRight: "0px",
    paddingTop: "0px",
    paddingBottom: "0px",
  }));
  await act(async () =>
    root.render(
      <WorkbenchPreview
        ariaLabel="Scene preview"
        viewport={{ width: 1280, height: 720 }}
        layout="side-panels"
        pickerOpen
        pickerNavigation={<nav role="tablist"><button role="tab">UI</button></nav>}
      >
        <div>Preview</div>
      </WorkbenchPreview>,
    ),
  );

  const navigation = container.querySelector(".playable-preview-library-navigation");
  expect(navigation?.querySelector('[role="tab"]')?.textContent).toBe("UI");
  expect(navigation?.previousElementSibling?.classList.contains("story-workbench-preview-frame")).toBe(true);
});

it("keeps a disappearance-time draft editable until the full value is committed", async () => {
  const onInteractionTiming = vi.fn();
  const onPreviewDraft = vi.fn();
  const selection: PlayableInteractionSelection = {
    pick: {
      nodeId: "start",
      source: "nodes/start/index.html:1:1",
      cssPath: "button",
      tag: "button",
      text: "Choice",
      box: { x: 0, y: 0, width: 100, height: 40 },
    },
    delaySeconds: 10,
    inPlace: true,
  };
  const motionSelection = { ...selection.pick };

  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        interactionSelection={selection}
        motionSelection={motionSelection}
        motionSignals={[]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onPreviewDraft={onPreviewDraft}
        onInteractionTiming={onInteractionTiming}
        onApplyMotion={vi.fn(async () => {})}
        onTool={vi.fn()}
      />,
    ),
  );

  const settings = container.querySelector(".playable-preview-motion-library")!;
  expect(
    settings.querySelector('[aria-label="出现时间（分钟）"]'),
  ).not.toBeNull();
  expect(
    settings.querySelector('[aria-label="消失时间（秒）"]'),
  ).not.toBeNull();
  expect(
    container
      .querySelector(".playable-preview-toolbar")
      ?.querySelector('[aria-label="出现时间（分钟）"]'),
  ).toBeNull();

  const appearSeconds = container.querySelector<HTMLInputElement>(
    '[aria-label="出现时间（秒）"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(appearSeconds, "12.5");
    appearSeconds.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    appearSeconds.dispatchEvent(new FocusEvent("focusout", { bubbles: true })),
  );
  expect(onInteractionTiming).not.toHaveBeenCalled();

  const endSeconds = container.querySelector<HTMLInputElement>(
    '[aria-label="消失时间（秒）"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(endSeconds, "2");
    endSeconds.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(endSeconds.value).toBe("2");
  expect(onInteractionTiming).not.toHaveBeenCalled();

  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(endSeconds, "20");
    endSeconds.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(endSeconds.value).toBe("20");
  expect(onPreviewDraft).toHaveBeenLastCalledWith(expect.objectContaining({
    previewWindow: { start: 12.5, end: 20 },
  }));
  expect(onInteractionTiming).not.toHaveBeenCalled();

  await act(async () =>
    endSeconds.dispatchEvent(new FocusEvent("focusout", { bubbles: true })),
  );
  expect(onInteractionTiming).not.toHaveBeenCalled();
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        ".playable-preview-motion-apply-button",
      )
      ?.click(),
  );
  expect(onInteractionTiming).toHaveBeenCalledWith("both", 12.5, 20);
});

it.each([
  ["0", "0", undefined],
  ["", "", undefined],
  ["", "0", undefined],
  ["2", "0", 120],
  ["1", "20.5", 80.5],
] as const)("applies a choice at 1:19 with hide time %s:%s", async (minutes, seconds, end) => {
  const pick = {
    nodeId: "start", source: "nodes/start/index.html:1:1",
    cssPath: "button", tag: "button", text: "Choice",
    box: { x: 0, y: 0, width: 100, height: 40 },
  };
  const onInteractionTiming = vi.fn(async () => true);
  const onApplyMotion = vi.fn(async () => {});
  await act(async () => root.render(
    <PreviewToolbar
      tool="select" disabled={false} picks={1}
      interactionSelection={{ pick, delaySeconds: 79, endSeconds: 82, inPlace: true }}
      motionSelection={pick} motionSignals={[]}
      mediaState={{ currentTime: 82, duration: 125, paused: true }}
      onMediaCommand={vi.fn()} onTool={vi.fn()}
      onInteractionTiming={onInteractionTiming} onApplyMotion={onApplyMotion}
    />,
  ));
  for (const [unit, value] of [["分钟", minutes], ["秒", seconds]]) {
    const input = container.querySelector<HTMLInputElement>(`[aria-label="消失时间（${unit}）"]`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
  }
  expect(onInteractionTiming).not.toHaveBeenCalled();
  await act(async () => container.querySelector<HTMLButtonElement>(".playable-preview-motion-apply-button")!.click());
  expect(onInteractionTiming).toHaveBeenCalledExactlyOnceWith("both", 79, end);
  expect(onApplyMotion).toHaveBeenCalledOnce();
});

it("does not submit unchanged timing fields when they lose focus", async () => {
  const onInteractionTiming = vi.fn();
  const selection: PlayableInteractionSelection = {
    pick: {
      nodeId: "start",
      source: "nodes/start/index.html:1:1",
      cssPath: "div",
      tag: "div",
      text: "Choice",
      box: { x: 0, y: 0, width: 100, height: 40 },
    },
    delaySeconds: 10,
    inPlace: true,
  };

  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        interactionSelection={selection}
        motionSelection={selection.pick}
        motionSignals={[]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onInteractionTiming={onInteractionTiming}
        onApplyMotion={vi.fn(async () => {})}
        onTool={vi.fn()}
      />,
    ),
  );

  expect(container.querySelector(".playable-preview-motion-exit")).not.toBeNull();
  expect(container.querySelector('[aria-label="按钮结果出口"]')).toBeNull();
  for (const input of container.querySelectorAll<HTMLInputElement>(
    ".playable-preview-motion-timing input",
  ))
    await act(async () =>
      input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })),
    );

  expect(onInteractionTiming).not.toHaveBeenCalled();
});

it("treats unchanged appearance times as a successful no-op", () => {
  const current = [
    { delaySeconds: 0 },
    { delaySeconds: 10, endSeconds: 12 },
  ];

  expect(
    interactionTimingEditsAreUnchanged(current, [
      { delaySeconds: 0 },
      { delaySeconds: 10, endSeconds: 12 },
    ]),
  ).toBe(true);
  expect(
    interactionTimingEditsAreUnchanged(current, [
      { delaySeconds: 0 },
      { delaySeconds: 10, endSeconds: 13 },
    ]),
  ).toBe(false);
});

it("offers motion presets and applies the chosen interaction mode", async () => {
  const onApplyMotion = vi.fn(async () => {});
  const selection = {
    nodeId: "start",
    source: "nodes/start/index.html:1:1",
    cssPath: "button",
    signal: "success",
    tag: "button",
    text: "Continue",
    box: { x: 0, y: 0, width: 100, height: 40 },
  };

  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="move"
        disabled={false}
        picks={1}
        motionSelection={selection}
        motionSignals={[
          { id: "success", label: "成功" },
          { id: "timeout", label: "超时" },
        ]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={onApplyMotion}
        onTool={vi.fn()}
      />,
    ),
  );

  expect(container.querySelector(".playable-preview-motion-library")).not.toBeNull();
  expect(container.querySelector(".playable-preview-motion-exit")).toBeNull();
  expect(container.querySelector('[aria-label="按钮结果出口"]')).not.toBeNull();
  expect(container.textContent).toContain("倒计时");
  expect(container.textContent).not.toContain("倒计时按键（圆形）");
  expect(container.textContent).not.toContain("倒计时按键（长方形）");
  expect(container.textContent).toContain("长按蓄力");
  expect(container.textContent).toContain("点击按键");
  expect(container.textContent).not.toContain("Hover and press feedback");
  expect(
    container.querySelector(
      'select[aria-label="按键预设"] option[value="builtin:button-feedback"]',
    ),
  ).not.toBeNull();
  expect(
    container.querySelectorAll(
      'select[aria-label="按键预设"] option[value^="builtin:button-feedback"]',
    ),
  ).toHaveLength(2);
  expect(
    container.querySelector(
      'select[aria-label="按键预设"] option[value="builtin:button-feedback"]',
    )?.textContent,
  ).toBe("点击按键");
  expect(
    container.querySelector(
      'select[aria-label="按钮动效库"] option[value="idle-pulse-hover-press"]',
    ),
  ).toBeNull();
  expect(container.querySelector('[aria-label="按钮动效库"]')).toBeNull();
  expect(container.querySelector('[aria-label="Animation type"]')).toBeNull();
  expect(container.querySelector('[aria-label="Button feedback"]')).toBeNull();
  expect(
    container.querySelectorAll(
      'select[aria-label="按键预设"] option[value="builtin:swipe-button"]',
    ),
  ).toHaveLength(1);

  const choose = async (selector: string, value: string) => {
    const control = container.querySelector<HTMLSelectElement | HTMLInputElement>(
      selector,
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        control instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLSelectElement.prototype,
        "value",
      )!.set!.call(control, value);
      control.dispatchEvent(new Event("input", { bubbles: true }));
      control.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  await choose('select[aria-label="按键预设"]', "builtin:hold-charge");
  expect(onApplyMotion).not.toHaveBeenCalled();
  await choose('[aria-label="播放方式"]', "interactive");
  await choose('[aria-label="持续时间（秒）"]', "4");
  await choose('[aria-label="超时出口"]', "timeout");
  expect(container.querySelector('[aria-label="超时出口"]')).not.toBeNull();
  const apply = container.querySelector<HTMLButtonElement>(
    ".playable-preview-motion-apply-button",
  )!;
  await act(async () => apply.click());
  expect(onApplyMotion).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "hold-charge",
      mode: "interactive",
      duration: 4,
      feedback: "bounce-hover-press",
      signal: "success",
      timeoutSignal: "timeout",
    }),
    true,
  );

  await choose('select[aria-label="按键预设"]', "builtin:swipe-button");
  await choose('[aria-label="滑动按键外观"]', "floating");
  const disappearAfterSwipe = container.querySelector<HTMLInputElement>(
    '[aria-label="滑动成功后消失"]',
  )!;
  await act(async () => disappearAfterSwipe.click());
  await act(async () => apply.click());
  expect(onApplyMotion).toHaveBeenLastCalledWith(
    expect.objectContaining({
      kind: "swipe-button",
      buttonShape: "rectangle",
      swipeStyle: "floating",
      disappearAfterSwipe: true,
      interaction: "swipe-left",
      signal: "success",
    }),
    true,
  );
});

it("removes global font controls while keeping shared exits and scene controls", async () => {
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="move"
        disabled={false}
        picks={0}
        motionSignals={[]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onTool={vi.fn()}
        media={
          <MediaMenu
            disabled={false}
            uploading={false}
            canSetBackdrop
            canRemoveBackdrop
            onChoose={vi.fn()}
            onRemoveBackdrop={vi.fn()}
          />
        }
      />,
    ),
  );

  expect(container.querySelector(".playable-preview-motion-library")).not.toBeNull();
  expect(container.querySelector(".playable-preview-motion-library")?.getAttribute("open")).not.toBeNull();
  expect(container.querySelector(".playable-preview-inspector > .playable-preview-panel-title")).toBeNull();
  expect(container.querySelector(".playable-preview-media")?.getAttribute("aria-label")).toBe("场景设置");
  expect(container.querySelector(".playable-preview-media")?.textContent).toContain("场景设置");
  expect(container.querySelector('[aria-label="全局字体"]')).toBeNull();
  expect(container.querySelector('[aria-label="扫描系统字体"]')).toBeNull();
  const sceneSettings = container.querySelector<HTMLDetailsElement>(
    ".playable-preview-media",
  );
  expect(sceneSettings?.open).toBe(true);
  await act(async () => sceneSettings?.querySelector("summary")?.click());
  expect(sceneSettings?.open).toBe(false);
  await act(async () => sceneSettings?.querySelector("summary")?.click());
  expect(sceneSettings?.open).toBe(true);
  expect(
    [...container.querySelectorAll(".playable-preview-secondary-text")].map(
      (item) => item.textContent,
    ),
  ).toEqual(["（秒）"]);
  expect(container.textContent).not.toContain("无需操作播放");
  expect(container.textContent).not.toContain("等待操作播放");
  expect(container.querySelector<HTMLSelectElement>('[aria-label="按钮音效"]')?.value).toBe("");
  expect(container.textContent).not.toContain("全局按键音效");
  expect(container.querySelector('[aria-label="背景视频播放"]')).toBeNull();
  expect(container.querySelector('.playable-video-end-auto-advance')).toBeNull();
  expect(container.querySelector('.playable-scene-advance-advanced')).toBeNull();
  expect(container.querySelector(".playable-preview-motion-library")?.getAttribute("aria-label")).toBe("游戏功能设置");
  expect(container.querySelector(".playable-preview-motion-library")?.textContent).toContain("游戏功能设置");
  expect(container.querySelector(".playable-preview-motion-library")?.textContent).not.toContain("添加完整按键");
  expect(container.querySelector(".playable-preview-tool-buttons")).not.toBeNull();
  expect(container.querySelector(".playable-preview-tool-buttons kbd")).toBeNull();
  expect(container.querySelector(".playable-preview-shortcut-hint")).toBeNull();
  expect(container.textContent).not.toContain("添加参考视频/图片");
  expect(container.textContent).not.toContain("画中画");
  const mediaPopover = container.querySelector(
    ".playable-preview-popover.is-media",
  );
  const mediaGroups = [
    ...(mediaPopover?.querySelectorAll<HTMLElement>(
      ".playable-preview-media-group",
    ) ?? []),
  ];
  expect(mediaGroups).toHaveLength(1);
  expect(
    mediaGroups.map(
      (group) =>
        group.querySelector<HTMLElement>(
          ".playable-preview-media-group-title",
        )?.textContent,
    ),
  ).toEqual(["背景素材"]);
  expect(container.textContent).toContain("共用现有出口");
  const removeBackgroundButton = [
    ...container.querySelectorAll<HTMLButtonElement>(
      ".playable-preview-media button",
    ),
  ].find((button) => button.textContent?.includes("移除背景"));
  expect(removeBackgroundButton?.parentElement).toBe(mediaGroups[0]);
  const backgroundVideoButton =
    mediaGroups[0].querySelector<HTMLButtonElement>("button");
  expect(backgroundVideoButton?.nextElementSibling).toBe(removeBackgroundButton);
  expect(container.querySelector('[aria-label="互动方式"]')).toBeNull();
});

it("omits interaction mode even without a background video", async () => {
  await act(async () =>
    root.render(
      <MediaMenu
        disabled={false}
        uploading={false}
        canSetBackdrop
        canRemoveBackdrop={false}
        onChoose={vi.fn()}
        onRemoveBackdrop={vi.fn()}
      />,
    ),
  );

  expect(container.querySelector('[aria-label="背景视频播放"]')).toBeNull();
  expect(container.querySelector('[aria-label="互动方式"]')).toBeNull();
  expect(container.querySelector(".playable-no-input-hint")).toBeNull();
});

it("configures a source-backed ring countdown and offers the shared asset picker", async () => {
  const onApplyMotion = vi.fn(async () => {});
  const onChooseMotionRing = vi.fn();
  const selection = {
    nodeId: "start",
    source: "nodes/start/index.html:1:1",
    cssPath: "button",
    tag: "button",
    text: "Continue",
    box: { x: 0, y: 0, width: 100, height: 40 },
  };
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        motionSelection={selection}
        motionSignals={[{ id: "success", label: "Success" }]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={onApplyMotion}
        onChooseMotionRing={onChooseMotionRing}
        motionRingAssetId="ring-asset"
        onTool={vi.fn()}
      />,
    ),
  );
  expect(container.querySelector(".playable-preview-motion-library")).not.toBeNull();
  const choose = async (selector: string, value: string) => {
    const control = container.querySelector<HTMLSelectElement>(selector)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
        .set!.call(control, value);
      control.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  await choose(
    'select[aria-label="按键预设"]',
    "builtin:progress-ring",
  );
  expect(onApplyMotion).not.toHaveBeenCalled();
  await choose('[aria-label="圆环进度"]', "reveal");
  expect(
    container.querySelector('[aria-label="圆环旋转"]'),
  ).toBeNull();
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find(
        (button) =>
          button.getAttribute("aria-label") === translateText("Replace ring asset", "zh-CN"),
      )
      ?.click(),
  );
  expect(onChooseMotionRing).toHaveBeenCalledOnce();
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        ".playable-preview-motion-apply-button",
      )
      ?.click(),
  );
  expect(onApplyMotion).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "progress-ring",
      ringAssetId: "ring-asset",
      ringFill: "reveal",
      ringRotation: "clockwise",
    }),
    true,
  );
});

it("configures consecutive clicks and an exit for the bouncing click preset", async () => {
  const onApplyMotion = vi.fn(async () => {});
  const selection = {
    nodeId: "start",
    source: "nodes/start/index.html:1:1",
    cssPath: "button",
    tag: "button",
    text: "Continue",
    signal: "continue",
    box: { x: 0, y: 0, width: 100, height: 40 },
  };
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        motionSelection={selection}
        motionSignals={[
          { id: "continue", label: "Continue" },
          { id: "story-map", label: "Story map" },
        ]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={onApplyMotion}
        onWriteButtonSignal={vi.fn(async () => true)}
        onTool={vi.fn()}
      />,
    ),
  );
  const choose = async (selector: string, value: string) => {
    const control = container.querySelector<HTMLSelectElement>(selector)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
        .set!.call(control, value);
      control.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  await choose('select[aria-label="按键预设"]', "builtin:button-feedback");
  await choose('[aria-label="按钮动效库"]', "bounce-hover-press");
  const count = container.querySelector<HTMLInputElement>(
    '[aria-label="所需点击次数"]',
  )!;
  expect(count.value).toBe("3");
  expect(container.querySelector('[aria-label="按钮结果出口"]')).not.toBeNull();

  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!
      .set!.call(count, "5");
    count.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(".playable-preview-motion-apply-button")
      ?.click(),
  );
  expect(onApplyMotion).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "button-feedback",
      mode: "interactive",
      interaction: "multi-click",
      requiredCount: 5,
      signal: "continue",
      feedback: "bounce-hover-press",
    }),
    true,
  );
});

it("stages built-in sounds independently and restores or clears each button's selection", async () => {
  const onApply = vi.fn(async (_motion: PlayableMotionConfig) => {});
  function renderButton(id: string, sound?: PlayableMotionConfig["buttonSound"]) {
    return root.render(<PreviewToolbar
      tool="select" disabled={false} picks={1}
      motionSelection={{
        nodeId: "start", source: "nodes/start/index.html:1:1", cssPath: `button#${id}`,
        tag: "button", text: id, signal: "next", box: { x: 0, y: 0, width: 100, height: 40 },
        motion: { kind: "button-feedback", mode: "visual", duration: 0.1, feedback: "hover-press", buttonSound: sound },
      }}
      motionSignals={[{ id: "next", label: "Next" }]}
      mediaState={{ currentTime: 0, duration: 30, paused: true }}
      onMediaCommand={vi.fn()} onDeleteSelected={vi.fn()} onInteractionTiming={vi.fn()}
      onApplyMotion={onApply} onTool={vi.fn()}
    />);
  }
  await act(async () => renderButton("first"));
  const select = () => container.querySelector<HTMLSelectElement>('select[aria-label="按钮音效"]')!;
  const preview = container.querySelector<HTMLButtonElement>('button[aria-label="试听音效"]')!;
  const choose = (id: string) => act(async () => {
    select().value = id;
    select().dispatchEvent(new Event("change", { bubbles: true }));
  });
  const apply = () => act(async () => container.querySelector<HTMLButtonElement>(".playable-preview-motion-apply-button")!.click());
  expect([...select().options].map((option) => option.textContent)).toEqual(
    ["无音效", "轻触", "气泡", "机械开关", "清铃", "确认"],
  );
  expect(preview.disabled).toBe(true);
  await choose("chime");
  expect(preview.disabled).toBe(false);
  expect(onApply).not.toHaveBeenCalled();
  await apply();
  expect(onApply.mock.calls.at(-1)![0].buttonSound).toBe("chime");
  await act(async () => renderButton("second"));
  expect(select().value).toBe("");
  await act(async () => renderButton("first", "chime"));
  expect(select().value).toBe("chime");
  await choose("");
  await apply();
  expect(onApply.mock.calls.at(-1)![0].buttonSound).toBeUndefined();
});

it("stages a button feedback preset until it is applied to the selection", async () => {
  const onApplyMotion = vi.fn(async () => {});
  const selection = {
    nodeId: "start",
    source: "nodes/start/index.html:1:1",
    cssPath: "button",
    tag: "button",
    text: "Continue",
    box: { x: 0, y: 0, width: 100, height: 40 },
  };
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        motionSelection={selection}
        motionSignals={[]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={onApplyMotion}
        onTool={vi.fn()}
      />,
    ),
  );
  expect(container.querySelector(".playable-preview-motion-library")).not.toBeNull();
  expect(container.querySelector('[aria-label="按键形状"]')).toBeNull();
  const preset = container.querySelector<HTMLSelectElement>(
    'select[aria-label="按键预设"]',
  )!;
  const choose = async (selector: string, value: string) => {
    const control = container.querySelector<HTMLSelectElement>(selector)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
        .set!.call(control, value);
      control.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  expect(preset.value).toBe("");
  await choose('select[aria-label="按键预设"]', "builtin:button-feedback");
  expect(container.querySelector('[aria-label="按键形状"]')).toBeNull();
  expect(onApplyMotion).not.toHaveBeenCalled();
  expect(
    container.querySelectorAll(
      'select[aria-label="按钮动效库"] option[value^="idle-"], select[aria-label="按钮动效库"] option[value="hover-lift"], select[aria-label="按钮动效库"] option[value="success-check"], select[aria-label="按钮动效库"] option[value="error-shake"], select[aria-label="按钮动效库"] option[value="selected-toggle"]',
    ),
  ).toHaveLength(7);
  expect(container.querySelector('select[aria-label="点击特效库"]')).toBeNull();
  const apply = container.querySelector<HTMLButtonElement>(
    ".playable-preview-motion-apply-button",
  )!;
  await act(async () => apply.click());
  expect(onApplyMotion).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "button-feedback",
      mode: "visual",
      duration: 0.1,
      feedback: "hover-press",
    }),
    true,
  );
  expect(
    container.querySelector('[aria-label="持续时间（秒）"]'),
  ).toBeNull();
  expect(
    container.querySelector('[aria-label="成功或自动继续出口"]'),
  ).toBeNull();
  await choose(
    '[aria-label="按钮动效库"]',
    "idle-pulse-hover-press",
  );
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        ".playable-preview-motion-apply-button",
      )
      ?.click(),
  );
  expect(onApplyMotion).toHaveBeenLastCalledWith(
    expect.objectContaining({
      kind: "button-feedback",
      mode: "visual",
      buttonShape: "rectangle",
      feedback: "idle-pulse-hover-press",
    }),
    true,
  );
  await choose('[aria-label="按钮动效库"]', "bounce-hover-press");
  expect(onApplyMotion).toHaveBeenCalledTimes(2);
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        ".playable-preview-motion-apply-button",
      )
      ?.click(),
  );
  expect(onApplyMotion).toHaveBeenLastCalledWith(
    expect.objectContaining({
      kind: "button-feedback",
      mode: "interactive",
      duration: 0.1,
      feedback: "bounce-hover-press",
      interaction: "multi-click",
      requiredCount: 3,
    }),
    true,
  );
});

it.each([
  ["click", "builtin:button-feedback", "button-feedback"],
  ["hold", "builtin:hold-charge", "hold-charge"],
  ["swipe", "builtin:swipe-button", "swipe-button"],
] as const)(
  "combines the %s interaction preset with the selected button appearance",
  async (_interaction, presetValue, expectedKind) => {
    const onApplyMotion = vi.fn(async () => {});
    const selection = {
      nodeId: "start",
      source: "nodes/start/index.html:1:1",
      cssPath: "button.choice",
      tag: "button",
      text: "Continue",
      motion: {
        kind: "button-feedback" as const,
        mode: "visual" as const,
        duration: 0.1,
        feedback: "hover-press" as const,
      },
      box: { x: 0, y: 0, width: 100, height: 40 },
    };
    await act(async () =>
      root.render(
        <PreviewToolbar
          tool="select"
          disabled={false}
          picks={1}
          motionSelection={selection}
          motionSignals={[]}
          mediaState={{ currentTime: 0, duration: 30, paused: true }}
          onMediaCommand={vi.fn()}
          onDeleteSelected={vi.fn()}
          onInteractionTiming={vi.fn()}
          onApplyMotion={onApplyMotion}
          onTool={vi.fn()}
        />,
      ),
    );

    const choose = async (selector: string, value: string) => {
      const control = container.querySelector<HTMLSelectElement>(selector)!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
          .set!.call(control, value);
        control.dispatchEvent(new Event("change", { bubbles: true }));
      });
    };
    const theme = container.querySelector<HTMLSelectElement>(
      'select[aria-label="按钮风格"]',
    )!;
    expect(
      [...theme.options].map((option) => option.textContent?.trim()),
    ).toEqual(["系统", "古风", "现代", "工业"]);
    await choose('select[aria-label="按钮风格"]', "ancient");
    await choose('select[aria-label="按键预设"]', presetValue);
    expect(
      container.querySelector('select[aria-label="按键预设"]')?.textContent,
    ).toContain("古风");
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(
          ".playable-preview-motion-apply-button",
        )
        ?.click(),
    );

    expect(onApplyMotion).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: expectedKind,
        buttonTheme: "ancient",
      }),
      true,
    );
  },
);

it("lets button base and progress bar images be selected independently", async () => {
  const onApplyMotion = vi.fn(async () => {});
  const onAddButtonPreset = vi.fn(async () => {});
  const onChooseMotionBar = vi.fn();
  const onChooseMotionBase = vi.fn();
  const onChooseButtonPressed = vi.fn();
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={0}
        motionSignals={[{ id: "success", label: "Continue" }]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={onApplyMotion}
        onAddButtonPreset={onAddButtonPreset}
        onChooseMotionBase={onChooseMotionBase}
        onChooseButtonPressed={onChooseButtonPressed}
        onChooseMotionBar={onChooseMotionBar}
        motionBaseAssetId="base-image"
        motionPressedAssetId="pressed-image"
        motionBarAssetId="bar-image"
        onTool={vi.fn()}
      />,
    ),
  );
  expect(container.querySelector(".playable-preview-motion-library")).not.toBeNull();
  expect(container.textContent).toContain("按键素材");
  expect(container.textContent).toContain("按键图片");
  const buttonImageControls = container.querySelector(
    ".playable-preview-motion-button-state-assets",
  )!;
  expect(buttonImageControls.firstElementChild?.textContent).toContain(
    "按键图片",
  );
  expect(buttonImageControls.querySelectorAll("button")).toHaveLength(2);
  expect(container.textContent).toContain(translateText("Selected", "zh-CN"));
  expect(container.textContent).not.toContain("未选择");
  await act(async () => {
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find(
        (button) =>
          button.getAttribute("aria-label") === translateText("Replace normal-state image", "zh-CN"),
      )
      ?.click();
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find(
        (button) =>
          button.getAttribute("aria-label") ===
            translateText("Replace progress bar image", "zh-CN"),
      )
      ?.click();
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find(
        (button) =>
          button.getAttribute("aria-label") === translateText("Replace pressed-state image", "zh-CN"),
      )
      ?.click();
  });
  expect(onChooseMotionBase).toHaveBeenCalledOnce();
  expect(onChooseMotionBar).toHaveBeenCalledOnce();
  expect(onChooseButtonPressed).toHaveBeenCalledOnce();
  expect(
    container.querySelector(
      'select[aria-label="按键预设"] option[value="builtin:progress-bar"]',
    ),
  ).toBeNull();
  expect(onAddButtonPreset).not.toHaveBeenCalled();
});

it("passes the edited progress image placement to its replacement picker", async () => {
  const onChooseMotionBar = vi.fn();
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        motionSelection={{
          nodeId: "start",
          source: "nodes/start/index.html:1:1",
          cssPath: "button.choice",
          tag: "button",
          text: "",
          box: { x: 0, y: 0, width: 120, height: 48 },
          motion: {
            kind: "hold-charge",
            mode: "interactive",
            duration: 4,
            buttonShape: "circle",
            barAssetId: "bar-image",
            barAssetScale: 163,
            barAssetOffsetX: 14,
            barAssetOffsetY: -9,
          },
        }}
        motionSignals={[]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onChooseMotionBar={onChooseMotionBar}
        onTool={vi.fn()}
      />,
    ),
  );

  await act(async () => {
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find(
        (button) =>
          button.getAttribute("aria-label") ===
          translateText("Replace progress bar image", "zh-CN"),
      )
      ?.click();
  });
  expect(onChooseMotionBar).toHaveBeenCalledWith(163, 14, -9, true, "top");
});

it("places one restore button after the two image controls for the selected button", async () => {
  const onResetButtonImages = vi.fn();
  const props = {
    tool: "select" as const, disabled: false, picks: 1,
    motionSelection: {
      nodeId: "start", source: "nodes/start/index.html:1:1", cssPath: "button#selected",
      tag: "button", text: "A", buttonAssetId: "normal", buttonPressedAssetId: "pressed",
      box: { x: 0, y: 0, width: 120, height: 48 },
    },
    motionSignals: [], mediaState: { currentTime: 0, duration: 0, paused: true },
    onMediaCommand: vi.fn(), onInteractionTiming: vi.fn(), onApplyMotion: vi.fn(async () => {}),
    onChooseButtonNormal: vi.fn(), onChooseButtonPressed: vi.fn(), onResetButtonImages,
    onTool: vi.fn(),
  };
  await act(async () => root.render(<PreviewToolbar {...props} />));
  const row = container.querySelector(".playable-preview-motion-button-state-assets.has-reset")!;
  const buttons = Array.from(row.querySelectorAll<HTMLButtonElement>("button"));
  expect(buttons.map((button) => button.textContent?.trim())).toEqual([
    "替换普通态图片", "替换按下态图片", "恢复默认",
  ]);
  await act(async () => buttons[2]!.click());
  expect(onResetButtonImages).toHaveBeenCalledOnce();
  await act(async () => root.render(<PreviewToolbar {...props} resetButtonDisabled />));
  expect(row.querySelectorAll<HTMLButtonElement>("button")[2]!.disabled).toBe(true);
});

it("edits a selected button's label without overriding its preset shape", async () => {
  const onPreviewDraft = vi.fn();
  const onApplyMotion = vi.fn(async (..._args: unknown[]) => {});
  const waitForPreviewWrites = vi.fn(async () => {});
  const onApplyButtonAppearance = vi.fn(async () => ({ matchedButtons: 3, updatedButtons: 2 }));
  const onAddFontDirectory = vi.fn(async () => {});
  const onEditButtonLabel = vi.fn(async () => true);
  const onWriteButtonSignal = vi.fn(async () => true);
  const selection = {
    nodeId: "start",
    source: "nodes/start/index.html:1:1",
    cssPath: "button.choice",
    signal: "next",
    tag: "button",
    text: "Continue",
    fontFamily: "Arial",
    motion: {
      kind: "button-feedback" as const,
      mode: "visual" as const,
      duration: 0.1,
      buttonShape: "circle" as const,
      feedback: "hover-press" as const,
      pressEffect: "green-particle-burst" as const,
      effectColor: "#00ff00",
      effectAnchorX: 25,
      effectAnchorY: 75,
      effectOffsetX: 4,
      effectOffsetY: -6,
    },
    box: { x: 0, y: 0, width: 120, height: 48 },
  };
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        motionSelection={selection}
        motionSignals={[]}
        buttonSignals={[
          { id: "next", label: "Continue" },
          { id: "retry", label: "Retry" },
        ]}
        mediaState={{ currentTime: 0, duration: 0, paused: true }}
        onMediaCommand={vi.fn()}
        onEditButtonLabel={onEditButtonLabel}
        onWriteButtonSignal={onWriteButtonSignal}
        onInteractionTiming={vi.fn()}
        onApplyMotion={onApplyMotion}
        onPreviewDraft={onPreviewDraft}
        waitForPreviewWrites={waitForPreviewWrites}
        onApplyButtonAppearance={onApplyButtonAppearance}
        onTool={vi.fn()}
      />,
    ),
  );

  expect(container.querySelector('[aria-label="按键形状"]')).toBeNull();
  expect(container.querySelector('[aria-label="点击特效库"]')).toBeNull();
  expect(container.querySelector('[aria-label="特效颜色"]')).toBeNull();
  expect(container.textContent).toContain("更换按键样式与动效");
  const applyAppearance = [...container.querySelectorAll<HTMLButtonElement>("button")]
    .find((button) => button.textContent?.includes("应用外观到相同类型按钮"));
  expect(applyAppearance).toBeDefined();
  await act(async () => applyAppearance?.click());
  expect(onApplyButtonAppearance).toHaveBeenCalledExactlyOnceWith(selection);
  expect(container.querySelector('[role="status"]')?.textContent).toContain("已更新 2 个其他按钮");
  onApplyButtonAppearance.mockRejectedValueOnce(new Error("HTTP 429"));
  await act(async () => applyAppearance!.click());
  expect(container.querySelector('[role="status"]')?.textContent).toContain("同步外观失败：HTTP 429");
  expect(applyAppearance!.disabled).toBe(false);
  expect(container.textContent).not.toContain("移除动效");
  expect(container.textContent).not.toContain("删除按键");
  expect(
    container.querySelector<HTMLSelectElement>(
      'select[aria-label="按键预设"]',
    )?.value,
  ).toBe("builtin:button-feedback");
  const buttonPresetLabel = container
    .querySelector<HTMLSelectElement>('select[aria-label="按键预设"]')!
    .closest("label")!;
  const buttonMaterials = container.querySelector(
    ".playable-preview-motion-material-section",
  )!;
  const stateImages = buttonMaterials.querySelector(
    ".playable-preview-motion-assets",
  )!;
  expect(
    Boolean(
      buttonPresetLabel.compareDocumentPosition(buttonMaterials) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ),
  ).toBe(true);
  expect(buttonMaterials.contains(stateImages)).toBe(true);
  const label = container.querySelector<HTMLTextAreaElement>(
    '[aria-label="按键文字"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!
      .set!.call(label, "Start");
    label.dispatchEvent(new Event("input", { bubbles: true }));
    label.dispatchEvent(new Event("change", { bubbles: true }));
    label.dispatchEvent(new Event("focusout", { bubbles: true }));
  });
  expect(onApplyMotion).not.toHaveBeenCalled();
  expect(onEditButtonLabel).not.toHaveBeenCalled();
  expect(onPreviewDraft).toHaveBeenLastCalledWith(expect.objectContaining({ buttonText: "Start" }));
  expect(
    container.querySelector('[aria-label="按键字体"]'),
  ).toBeNull();
  expect(container.querySelector(".playable-font-folder-button")).toBeNull();
  expect(onAddFontDirectory).not.toHaveBeenCalled();
  const route = container.querySelector<HTMLSelectElement>(
    '[aria-label="按钮结果出口"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(route, "retry");
    route.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onWriteButtonSignal).not.toHaveBeenCalled();
  const applyButton = container.querySelector<HTMLButtonElement>(
    ".playable-preview-motion-apply-button",
  )!;
  expect(applyButton.textContent).toContain("应用到当前选项");
  let finishStyleWrite!: () => void;
  waitForPreviewWrites.mockReturnValueOnce(new Promise<void>(resolve => { finishStyleWrite = resolve; }));
  await act(async () => applyButton.click());
  expect(onEditButtonLabel).not.toHaveBeenCalled();
  expect(onWriteButtonSignal).not.toHaveBeenCalled();
  expect(onApplyMotion).not.toHaveBeenCalled();
  await act(async () => finishStyleWrite());
  expect(onEditButtonLabel).toHaveBeenCalledWith(selection, "Start");
  expect(onWriteButtonSignal).toHaveBeenCalledWith(selection, "retry");
  expect(onApplyMotion).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "button-feedback",
      buttonShape: "circle",
    }),
    true,
    "Start",
  );
  for (const field of [
    "pressEffect",
    "effectColor",
    "effectAnchorX",
    "effectAnchorY",
    "effectOffsetX",
    "effectOffsetY",
  ])
    expect(onApplyMotion.mock.calls[0]![0]).not.toHaveProperty(field);

  onEditButtonLabel.mockClear();
  onApplyMotion.mockClear();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!
      .set!.call(label, "");
    label.dispatchEvent(new Event("input", { bubbles: true }));
    label.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => applyButton.click());
  expect(onEditButtonLabel).toHaveBeenCalledWith(selection, "");
  expect(onApplyMotion).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "button-feedback" }),
    true,
    "",
  );

  onEditButtonLabel.mockClear();
  onApplyMotion.mockClear();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!
      .set!.call(label, "Again\nNext");
    label.dispatchEvent(new Event("input", { bubbles: true }));
    label.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => applyButton.click());
  expect(onEditButtonLabel).toHaveBeenCalledWith(selection, "Again\nNext");
  expect(onApplyMotion).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "button-feedback" }),
    true,
    "Again\nNext",
  );
});

it("edits a button exit name without editing the button text", async () => {
  const onEditButtonLabel = vi.fn(async () => true);
  const onWriteButtonSignalLabel = vi.fn(async () => true);
  const selection = {
    nodeId: "start",
    source: "nodes/start/index.html:1:1",
    cssPath: "button.choice",
    signal: "next",
    tag: "button",
    text: "",
    box: { x: 0, y: 0, width: 120, height: 48 },
  };

  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        motionSelection={selection}
        motionSignals={[]}
        buttonSignals={[{ id: "next", label: "Continue" }]}
        mediaState={{ currentTime: 0, duration: 0, paused: true }}
        onMediaCommand={vi.fn()}
        onEditButtonLabel={onEditButtonLabel}
        onWriteButtonSignalLabel={onWriteButtonSignalLabel}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onTool={vi.fn()}
      />,
    ),
  );

  const exitName = container.querySelector<HTMLInputElement>(
    '[aria-label="出口名称"]',
  )!;
  expect(exitName.value).toBe("Continue");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!
      .set!.call(exitName, "Proceed");
    exitName.dispatchEvent(new Event("input", { bubbles: true }));
    exitName.dispatchEvent(new Event("change", { bubbles: true }));
    exitName.dispatchEvent(new Event("focusout", { bubbles: true }));
  });

  expect(onWriteButtonSignalLabel).toHaveBeenCalledWith(
    selection,
    "next",
    "Proceed",
  );
  expect(onEditButtonLabel).not.toHaveBeenCalled();
  expect(exitName.value).toBe("Proceed");
});

it("resizes or removes the selected progress image without removing its motion", async () => {
  const onApplyMotion = vi.fn(async () => {});
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        motionSelection={{
          nodeId: "start",
          source: "nodes/start/index.html:1:1",
          cssPath: "button.choice",
          tag: "button",
          text: "Continue",
          motion: {
            kind: "progress-bar",
            mode: "visual",
            duration: 5,
            barAssetId: "progress-image",
            barAssetScale: 150,
            barLayer: "bottom",
          },
          box: { x: 0, y: 0, width: 100, height: 40 },
        }}
        motionSignals={[{ id: "success", label: "Continue" }]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={onApplyMotion}
        onTool={vi.fn()}
      />,
    ),
  );
  const assetRow = container.querySelector(
    ".playable-preview-motion-asset-row",
  )!;
  expect(assetRow.querySelector('button[aria-label="进度条移至底层"]')).toBeNull();
  expect(assetRow.querySelector('button[aria-label="进度条移至顶层"]')).toBeNull();
  expect(container.querySelector(".playable-preview-motion-layer-actions")).toBeNull();
  const size = container.querySelector<HTMLInputElement>(
    '[aria-label="进度图片大小"]',
  )!;
  expect(size.value).toBe("150");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!
      .set!.call(size, "180");
    size.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        ".playable-preview-motion-apply-button",
      )
      ?.click(),
  );
  expect(onApplyMotion).toHaveBeenLastCalledWith(
    expect.objectContaining({
      kind: "progress-bar",
      barAssetId: "progress-image",
      barAssetScale: 180,
      barLayer: "bottom",
    }),
    true,
  );
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        'button[aria-label="移除进度条图片"]',
      )
      ?.click(),
  );
  expect(onApplyMotion).toHaveBeenLastCalledWith(
    expect.objectContaining({
      kind: "progress-bar",
      barAssetId: undefined,
      barAssetScale: undefined,
    }),
    true,
  );
});

it("moves normal and pressed button image replacement into button presets", async () => {
  const onChooseButtonNormal = vi.fn();
  const onChooseButtonPressed = vi.fn();
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        motionSelection={{
          nodeId: "start",
          source: "nodes/start/index.html:1:1",
          cssPath: "button.choice",
          tag: "button",
          text: "Choice",
          buttonAssetId: "normal-asset",
          buttonPressedAssetId: "pressed-asset",
          box: { x: 0, y: 0, width: 100, height: 40 },
        }}
        motionSignals={[]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onChooseButtonNormal={onChooseButtonNormal}
        onChooseButtonPressed={onChooseButtonPressed}
        onTool={vi.fn()}
      />,
    ),
  );
  expect(container.querySelector(".playable-preview-motion-library")).not.toBeNull();
  expect(container.textContent).toContain(translateText("Replace normal-state image", "zh-CN"));
  expect(container.textContent).toContain(translateText("Replace pressed-state image", "zh-CN"));
  await act(async () => {
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes(translateText("Replace normal-state image", "zh-CN")))
      ?.click();
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes(translateText("Replace pressed-state image", "zh-CN")))
      ?.click();
  });
  expect(onChooseButtonNormal).toHaveBeenCalledOnce();
  expect(onChooseButtonPressed).toHaveBeenCalledOnce();
});

it("maps a selected option button to a shared result exit", async () => {
  const onWriteButtonSignal = vi.fn(async () => true);
  const selection = {
    nodeId: "start",
    source: "nodes/start/index.html:1:1",
    cssPath: "button.choice-a",
    signal: "option-a",
    tag: "button",
    text: "Choice A",
    box: { x: 0, y: 0, width: 100, height: 40 },
  };
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        motionSelection={selection}
        buttonSignals={[
          { id: "option-a", label: "Choice A" },
          { id: "answer-correct", label: "Correct" },
          { id: "answer-incorrect", label: "Incorrect" },
        ]}
        motionSignals={[]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onWriteButtonSignal={onWriteButtonSignal}
        onTool={vi.fn()}
      />,
    ),
  );
  expect(container.querySelector(".playable-preview-motion-library")).not.toBeNull();
  const route = container.querySelector<HTMLSelectElement>(
    '[aria-label="按钮结果出口"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(route, "answer-correct");
    route.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onWriteButtonSignal).not.toHaveBeenCalled();
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        ".playable-preview-motion-apply-button",
      )
      ?.click(),
  );
  expect(onWriteButtonSignal).toHaveBeenCalledWith(
    selection,
    "answer-correct",
  );
});

it("creates shared outcomes and uses them for a new QTE preset when selected", async () => {
  const onAddButtonPreset = vi.fn(async () => {});
  const onCreateSharedAnswerSignals = vi.fn(async () => true);
  const onDeleteSharedAnswerSignals = vi.fn(async () => true);
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={0}
        buttonSignals={[
          { id: "answer-correct", label: "Correct" },
          { id: "answer-incorrect", label: "Incorrect" },
        ]}
        motionSignals={[
          { id: "answer-correct", label: "Correct" },
          { id: "answer-incorrect", label: "Incorrect" },
        ]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onAddButtonPreset={onAddButtonPreset}
        onCreateSharedAnswerSignals={onCreateSharedAnswerSignals}
        onDeleteSharedAnswerSignals={onDeleteSharedAnswerSignals}
        onTool={vi.fn()}
      />,
    ),
  );
  expect(container.querySelector(".playable-preview-motion-library")).not.toBeNull();
  expect(
    container.querySelector(".playable-preview-motion-shared-exits .playable-preview-secondary-text")?.textContent,
  ).toBe("（多选项/多点击时公用一个出口）");
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) =>
        button.textContent?.includes("创建正确/错误出口"),
      )
      ?.click(),
  );
  expect(onCreateSharedAnswerSignals).toHaveBeenCalledOnce();
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) =>
        button.textContent?.includes("删除正确/错误出口"),
      )
      ?.click(),
  );
  expect(onDeleteSharedAnswerSignals).toHaveBeenCalledOnce();
  const mode = container.querySelector<HTMLSelectElement>(
    '[aria-label="按键出口设置"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(mode, "shared");
    mode.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const route = container.querySelector<HTMLSelectElement>(
    '[aria-label="按键出口"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(route, "answer-correct");
    route.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const preset = container.querySelector<HTMLSelectElement>(
    'select[aria-label="按键预设"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(preset, "builtin:hold-charge");
    preset.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onAddButtonPreset).not.toHaveBeenCalled();
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("确定添加"))
      ?.click(),
  );
  expect(onAddButtonPreset).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "hold-charge",
      feedback: "bounce-hover-press",
      signal: "answer-correct",
      timeoutSignal: "answer-incorrect",
    }),
    undefined,
    true,
    "answer-correct",
    undefined,
    "长按蓄力",
    undefined,
    undefined,
  );
});

it("explains why a new button cannot be added until its shared exit is selected", async () => {
  const onAddButtonPreset = vi.fn(async () => {});
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={0}
        buttonSignals={[{ id: "next", label: "Continue" }]}
        motionSignals={[]}
        mediaState={{ currentTime: 0, duration: 0, paused: true }}
        onMediaCommand={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onAddButtonPreset={onAddButtonPreset}
        onTool={vi.fn()}
      />,
    ),
  );
  const choose = async (selector: string, value: string) => {
    const select = container.querySelector<HTMLSelectElement>(selector)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
        .set!.call(select, value);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  await choose('[aria-label="按键出口设置"]', "shared");

  const tooltip = container.querySelector<HTMLElement>(
    ".playable-preview-disabled-button-tooltip",
  )!;
  const addButton = tooltip.querySelector<HTMLButtonElement>("button")!;
  expect(addButton.disabled).toBe(true);
  expect(tooltip.getAttribute("data-tooltip")).toBe(
    "请选择一个已有出口，或改为创建独立出口。",
  );
  expect(tooltip.getAttribute("role")).toBe("note");
  expect(tooltip.tabIndex).toBe(0);
  expect(onAddButtonPreset).not.toHaveBeenCalled();

  await choose('[aria-label="按键出口"]', "next");
  expect(addButton.disabled).toBe(false);
  expect(tooltip.hasAttribute("data-tooltip")).toBe(false);
});

it("adds a start-game button preset with an automatic shape", async () => {
  const label = "开始游戏";
  const onAddButtonPreset = vi.fn(async () => {});
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={0}
        motionSignals={[{ id: "start", label: "Start" }]}
        mediaState={{ currentTime: 0, duration: 0, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onAddButtonPreset={onAddButtonPreset}
        onTool={vi.fn()}
      />,
    ),
  );
  const preset = container.querySelector<HTMLSelectElement>(
    'select[aria-label="按键预设"]',
  )!;
  const option = preset.querySelector<HTMLOptionElement>(
    'option[value="builtin:button-new-game"]',
  );
  expect(option?.textContent).toBe(label);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(preset, "builtin:button-new-game");
    preset.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(container.querySelector('[aria-label="按键形状"]')).toBeNull();
  expect(
    container.querySelector<HTMLInputElement>('[aria-label="按键文字"]')
      ?.value,
  ).toBe("开始游戏");
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("确定添加"))
      ?.click(),
  );
  expect(onAddButtonPreset).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "button-feedback",
      buttonShape: "rectangle",
    }),
    undefined,
    false,
    undefined,
    undefined,
    "开始游戏",
    undefined,
    "new-game",
  );
});

it("adds one back-button preset that appears after the scene video ends", async () => {
  const onAddButtonPreset = vi.fn(async () => {});
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={0}
        motionSignals={[{ id: "choice-a", label: "Option A" }]}
        mediaState={{ currentTime: 0, duration: 20, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onAddButtonPreset={onAddButtonPreset}
        onTool={vi.fn()}
      />,
    ),
  );
  const preset = container.querySelector<HTMLSelectElement>(
    'select[aria-label="按键预设"]',
  )!;
  const backOption = preset.querySelector<HTMLOptionElement>(
    'option[value="builtin:button-back"]',
  );
  expect(backOption?.textContent).toBe("返回按钮（视频结束后显示）");
  expect(
    preset.querySelector('option[value="builtin:button-back:circle"]'),
  ).toBeNull();

  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(preset, "builtin:button-back");
    preset.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(
    container.querySelector<HTMLInputElement>('[aria-label="按键文字"]')
      ?.value,
  ).toBe("返回");
  expect(
    container.querySelector('[aria-label="选择普通态图片"]'),
  ).not.toBeNull();
  expect(
    container.querySelector('[aria-label="选择按下态图片"]'),
  ).not.toBeNull();

  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("确定添加"))
      ?.click(),
  );
  expect(onAddButtonPreset).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "button-feedback",
      mode: "visual",
      feedback: "hover-press",
    }),
    undefined,
    false,
    undefined,
    undefined,
    "返回",
    undefined,
    "back",
  );
});

it("keeps button presets available with no selection and creates a full button", async () => {
  const onApplyMotion = vi.fn(async () => {});
  const onAddButtonPreset = vi.fn(async () => {});
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={0}
        motionSignals={[
          { id: "success", label: "Continue" },
          { id: "failure", label: "Failed" },
        ]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={onApplyMotion}
        onAddButtonPreset={onAddButtonPreset}
        onTool={vi.fn()}
      />,
    ),
  );
  expect(container.querySelector(".playable-preview-motion-library")).not.toBeNull();
  expect(container.querySelector('[aria-label="按键形状"]')).toBeNull();
  expect(container.textContent).not.toContain("保存为预设");
  expect(container.querySelector('option[value^="saved:"]')).toBeNull();
  expect(
    container.querySelector(".playable-preview-motion-material-section"),
  ).not.toBeNull();
  expect(
    container.querySelector(".playable-preview-motion-exit"),
  ).toBeNull();
  expect(container.querySelector('[aria-label="按键出口设置"]')).not.toBeNull();
  expect(
    container.querySelector(".playable-preview-motion-command-actions"),
  ).not.toBeNull();
  const preset = container.querySelector<HTMLSelectElement>(
    'select[aria-label="按键预设"]',
  )!;
  const builtInOptions = [
    ...preset.querySelectorAll<HTMLOptionElement>('option[value^="builtin:"]'),
  ];
  expect(
    builtInOptions.some(
      (option) => option.value === "builtin:button-new-game",
    ),
  ).toBe(true);
  expect(
    builtInOptions.some(
      (option) => /^builtin:button-new-game:(rectangle|circle)$/.test(option.value),
    ),
  ).toBe(false);
  expect(
    builtInOptions.filter((option) => option.value === "builtin:countdown"),
  ).toHaveLength(1);
  expect(builtInOptions.some((option) => option.value.endsWith(":circle"))).toBe(false);
  expect(builtInOptions.filter((option) => option.value === "builtin:button-feedback")).toHaveLength(1);
  expect(builtInOptions.filter((option) => option.value === "builtin:button-option")).toHaveLength(1);
  expect(builtInOptions.filter((option) => option.value === "builtin:button-prompt")).toHaveLength(1);
  expect(builtInOptions.some((option) => option.value.includes("prompt:"))).toBe(false);
  expect(builtInOptions.some((option) => option.value.includes("bounce"))).toBe(false);
  expect(builtInOptions.filter((option) => option.value === "builtin:swipe-button")).toHaveLength(1);
  expect(builtInOptions.some((option) => option.value.includes("disappear"))).toBe(false);
  expect(
    builtInOptions.some((option) =>
      option.value.startsWith("builtin:progress-ring"),
    ),
  ).toBe(false);
  expect(
    builtInOptions.some((option) =>
      option.value.startsWith("builtin:progress-bar"),
    ),
  ).toBe(false);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(preset, "builtin:countdown");
    preset.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const choose = async (selector: string, value: string) => {
    const control = container.querySelector<HTMLSelectElement>(selector)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
        .set!.call(control, value);
      control.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  expect(onAddButtonPreset).not.toHaveBeenCalled();
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("确定添加"))
      ?.click(),
  );
  expect(onAddButtonPreset).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "countdown",
      buttonShape: "rectangle",
      signal: "success",
    }),
    undefined,
    false,
    undefined,
    undefined,
    "倒计时",
    undefined,
    undefined,
  );
  await choose('select[aria-label="按键预设"]', "builtin:button-feedback");
  await choose('[aria-label="按钮动效库"]', "idle-pulse-hover-press");
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("确定添加"))
      ?.click(),
  );
  expect(onAddButtonPreset).toHaveBeenLastCalledWith(
    expect.objectContaining({
      kind: "button-feedback",
      buttonShape: "rectangle",
      mode: "visual",
      feedback: "idle-pulse-hover-press",
    }),
    undefined,
    false,
    undefined,
    undefined,
    "新按钮",
    undefined,
    undefined,
  );
  await choose('[aria-label="按钮动效库"]', "bounce-hover-press");
  expect(onAddButtonPreset).toHaveBeenCalledTimes(2);
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("确定添加"))
      ?.click(),
  );
  expect(onAddButtonPreset).toHaveBeenLastCalledWith(
    expect.objectContaining({
      kind: "button-feedback",
      buttonShape: "rectangle",
      mode: "interactive",
      feedback: "bounce-hover-press",
      interaction: "multi-click",
      requiredCount: 3,
      duration: 0.1,
    }),
    undefined,
    false,
    undefined,
    undefined,
    "新按钮",
    undefined,
    undefined,
  );
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(preset, "builtin:button-feedback-ripple");
    preset.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(container.querySelector('[aria-label="按键文字"]')).toBeNull();
  expect(container.querySelector('[aria-label="选择普通态图片"]')).toBeNull();
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("确定添加"))
      ?.click(),
  );
  expect(onAddButtonPreset).toHaveBeenLastCalledWith(
    expect.objectContaining({
      kind: "button-feedback",
      buttonShape: "rectangle",
      mode: "visual",
      feedback: "ripple-hint",
    }),
    undefined,
    false,
    undefined,
    undefined,
    "",
    undefined,
    undefined,
  );
  expect(onApplyMotion).not.toHaveBeenCalled();
  await choose('[aria-label="按钮风格"]', "industrial");
  await choose('select[aria-label="按键预设"]', "builtin:button-option");
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("确定添加"))
      ?.click(),
  );
  expect(onAddButtonPreset).toHaveBeenLastCalledWith(
    expect.objectContaining({
      kind: "button-feedback",
      buttonTheme: "industrial",
      buttonVariant: "option",
      feedback: "hover-press",
    }),
    undefined,
    false,
    undefined,
    undefined,
    "新按钮",
    undefined,
    undefined,
  );
  await choose('select[aria-label="按键预设"]', "builtin:button-prompt");
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("确定添加"))
      ?.click(),
  );
  expect(onAddButtonPreset).toHaveBeenLastCalledWith(
    expect.objectContaining({
      kind: "button-feedback",
      buttonTheme: "industrial",
      buttonVariant: "prompt",
      feedback: "idle-pulse-hover-press",
    }),
    undefined,
    false,
    undefined,
    undefined,
    "新按钮",
    undefined,
    undefined,
  );
});

it("keeps built-in buttons rectangular without changing interaction presets", async () => {
  const onAddButtonPreset = vi.fn(async () => {});
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={0}
        motionSignals={[{ id: "success", label: "Continue" }]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onAddButtonPreset={onAddButtonPreset}
        onTool={vi.fn()}
      />,
    ),
  );
  const preset = container.querySelector<HTMLSelectElement>(
    'select[aria-label="按键预设"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(preset, "builtin:countdown");
    preset.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(container.querySelector('[aria-label="按键形状"]')).toBeNull();
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("确定添加"))
      ?.click(),
  );
  expect(onAddButtonPreset).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "countdown",
      buttonShape: "rectangle",
      feedback: "hover-press",
    }),
    undefined,
    false,
    undefined,
    undefined,
    "倒计时",
    undefined,
    undefined,
  );
});

it("sets the text on a new button preset without a per-button font control", async () => {
  const onAddButtonPreset = vi.fn(async () => {});
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={0}
        motionSignals={[{ id: "next", label: "Continue" }]}
        mediaState={{ currentTime: 0, duration: 0, paused: true }}
        onMediaCommand={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onAddButtonPreset={onAddButtonPreset}
        onTool={vi.fn()}
      />,
    ),
  );
  const preset = container.querySelector<HTMLSelectElement>(
    'select[aria-label="按键预设"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(preset, "builtin:countdown");
    preset.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const text = container.querySelector<HTMLTextAreaElement>(
    '[aria-label="按键文字"]',
  )!;
  expect(text.value).toBe("倒计时");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!
      .set!.call(text, "开始");
    text.dispatchEvent(new Event("input", { bubbles: true }));
    text.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(container.querySelector('[aria-label="按键字体"]')).toBeNull();
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("确定添加"))
      ?.click(),
  );
  expect(onAddButtonPreset).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "countdown" }),
    undefined,
    false,
    undefined,
    undefined,
    "开始",
    undefined,
    undefined,
  );
});

it("allows clearing and editing the default text before adding a button", async () => {
  const onAddButtonPreset = vi.fn(async () => {});
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={0}
        motionSignals={[{ id: "next", label: "Continue" }]}
        mediaState={{ currentTime: 0, duration: 0, paused: true }}
        onMediaCommand={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onAddButtonPreset={onAddButtonPreset}
        onTool={vi.fn()}
      />,
    ),
  );
  const preset = container.querySelector<HTMLSelectElement>(
    'select[aria-label="按键预设"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(preset, "builtin:countdown");
    preset.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const text = container.querySelector<HTMLTextAreaElement>('[aria-label="按键文字"]')!;
  const setText = async (value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!
        .set!.call(text, value);
      text.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  await setText("自定义按钮");
  expect(text.value).toBe("自定义按钮");
  await setText("");
  expect(text.value).toBe("");
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("确定添加"))
      ?.click(),
  );
  expect(onAddButtonPreset).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "countdown" }),
    undefined,
    false,
    undefined,
    undefined,
    "",
    undefined,
    undefined,
  );
});

it("configures all parts of the swipe button before adding it", async () => {
  const onAddButtonPreset = vi.fn(async () => {});
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={0}
        motionSignals={[
          { id: "success", label: "Success" },
          { id: "failure", label: "Failure" },
        ]}
        mediaState={{ currentTime: 0, duration: 0, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onAddButtonPreset={onAddButtonPreset}
        onTool={vi.fn()}
      />,
    ),
  );
  expect(container.querySelector(".playable-preview-motion-library")).not.toBeNull();
  const choose = async (selector: string, value: string) => {
    const select = container.querySelector<HTMLSelectElement>(selector)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
        .set!.call(select, value);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  await choose('select[aria-label="按键预设"]', "builtin:swipe-button");
  expect(onAddButtonPreset).not.toHaveBeenCalled();
  await choose('[aria-label="滑动方向"]', "swipe-up");
  expect(
    container.querySelector('[aria-label="滑动按键外观"]'),
  ).not.toBeNull();
  expect(
    container.querySelector<HTMLInputElement>(
      '[aria-label="滑动成功后消失"]',
    )?.checked,
  ).toBe(false);
  await choose('[aria-label="滑动按键外观"]', "floating");
  expect(container.textContent).not.toContain("方向图片");
  const addButton = [...container.querySelectorAll<HTMLButtonElement>("button")]
    .find((button) =>
      button.textContent?.includes("确定添加"),
    )!;
  await act(async () => addButton.click());
  expect(onAddButtonPreset).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "swipe-button",
      mode: "interactive",
      interaction: "swipe-up",
      swipeBehavior: "two-way",
      buttonShape: "rectangle",
      swipeStyle: "floating",
      signal: "success",
      timeoutSignal: "failure",
    }),
    undefined,
    false,
    undefined,
    undefined,
    "滑动按钮",
    undefined,
    undefined,
  );
});

it("routes new and existing button images to the matching picker targets", () => {
  expect(buttonImageTarget(undefined, "normal")).toBe("motion-base");
  expect(buttonImageTarget(undefined, "pressed")).toBe("motion-pressed");
  expect(buttonImageTarget("button", "normal")).toBe("button");
  expect(buttonImageTarget("button", "pressed")).toBe("button-pressed");
});

it("retains the normal image after choosing the pressed image for a new swipe button", async () => {
  const onAdd = vi.fn(async (..._args: unknown[]) => {});
  function Editor() {
    const [normal, setNormal] = useState<string>();
    const [pressed, setPressed] = useState<string>();
    return <PreviewToolbar tool="select" disabled={false} picks={0}
      motionSignals={[{ id: "success", label: "Success" }]}
      mediaState={{ currentTime: 0, duration: 30, paused: true }}
      motionBaseAssetId={normal} motionPressedAssetId={pressed}
      onChooseButtonNormal={() => setNormal("normal-image")}
      onChooseButtonPressed={() => setPressed("pressed-image")}
      onMediaCommand={vi.fn()} onDeleteSelected={vi.fn()} onInteractionTiming={vi.fn()}
      onApplyMotion={vi.fn(async () => {})} onAddButtonPreset={onAdd} onTool={vi.fn()} />;
  }
  await act(async () => root.render(<Editor />));
  const select = container.querySelector<HTMLSelectElement>('select[aria-label="按键预设"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "builtin:swipe-button");
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const row = container.querySelector(".playable-preview-motion-swipe-layer")!;
  await act(async () => row.querySelectorAll<HTMLButtonElement>("button")[0]!.click());
  await act(async () => row.querySelectorAll<HTMLButtonElement>("button")[1]!.click());
  await act(async () => [...container.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("确定添加"))!.click());
  expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ kind: "swipe-button" }), "normal-image", false, undefined, "pressed-image", expect.any(String), undefined, undefined);
});

it("saves cleared swipe layers and replaces each layer independently when reopened", async () => {
  const initialMotion = {
    kind: "swipe-button" as const,
    mode: "interactive" as const,
    duration: 5,
    interaction: "swipe-left" as const,
    signal: "success",
    swipeAssetId: "rail-old",
    swipeThumbAssetId: "thumb-old",
  };
  const onApply = vi.fn(async (_motion: PlayableMotionConfig) => {});
  function Editor({ motion }: { motion: PlayableMotionConfig }) {
    const [rail, setRail] = useState<string | undefined>(motion.swipeAssetId);
    const [thumb, setThumb] = useState<string | undefined>(motion.swipeThumbAssetId);
    return <PreviewToolbar
      tool="select" disabled={false} picks={1}
      motionSelection={{ nodeId: "start", source: "nodes/start/index.html:1:1", cssPath: "button", tag: "button", text: "Continue", signal: "success", motion, box: { x: 0, y: 0, width: 100, height: 40 } }}
      motionSignals={[{ id: "success", label: "Success" }]}
      mediaState={{ currentTime: 0, duration: 30, paused: true }}
      motionSwipeAssetId={rail} motionSwipeThumbAssetId={thumb}
      onClearMotionSwipe={() => setRail(undefined)}
      onClearMotionSwipeThumb={() => setThumb(undefined)}
      onChooseMotionSwipe={() => setRail("rail-new")}
      onChooseMotionSwipeThumb={() => setThumb("thumb-new")}
      onMediaCommand={vi.fn()} onDeleteSelected={vi.fn()}
      onInteractionTiming={vi.fn()} onApplyMotion={onApply} onTool={vi.fn()}
    />;
  }
  await act(async () => root.render(<Editor motion={initialMotion} />));
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="移除滑轨图片"]')!.click());
  await act(async () => container.querySelector<HTMLButtonElement>(".playable-preview-motion-apply-button")!.click());
  const saved = onApply.mock.calls.at(-1)![0];
  expect(saved.swipeAssetId).toBeUndefined();
  expect(saved.swipeThumbAssetId).toBe("thumb-old");

  await act(async () => root.render(<Editor key="reopen" motion={saved} />));
  expect(container.querySelector('[aria-label="移除滑轨图片"]')).toBeNull();
  expect(container.querySelector('[aria-label="移除滑块图片"]')).not.toBeNull();
  const rows = container.querySelectorAll(".playable-preview-motion-swipe-layers .playable-preview-motion-asset-status");
  await act(async () => rows[0]!.parentElement!.querySelector<HTMLButtonElement>("button")!.click());
  await act(async () => container.querySelector<HTMLButtonElement>(".playable-preview-motion-apply-button")!.click());
  expect(onApply.mock.calls.at(-1)![0]).toEqual(expect.objectContaining({ swipeAssetId: "rail-new", swipeThumbAssetId: "thumb-old" }));
  await act(async () => rows[1]!.parentElement!.querySelector<HTMLButtonElement>("button")!.click());
  await act(async () => container.querySelector<HTMLButtonElement>(".playable-preview-motion-apply-button")!.click());
  expect(onApply.mock.calls.at(-1)![0]).toEqual(expect.objectContaining({ swipeAssetId: "rail-new", swipeThumbAssetId: "thumb-new" }));
});

it.each([false, true])("keeps swipe settings when a graph write recreates connected exits (editing: %s)", async (editing) => {
  const motion = { kind: "swipe-button" as const, mode: "interactive" as const, duration: 5, interaction: "swipe-left" as const, signal: "success" };
  const selection = editing ? { nodeId: "start", source: "nodes/start/index.html:1:1", cssPath: "button", tag: "button", text: "Continue", signal: "success", motion, box: { x: 0, y: 0, width: 100, height: 40 } } : undefined;
  const render = (pickerOpen: boolean) => <PreviewToolbar
    tool="select" disabled={false} picks={editing ? 1 : 0} motionSelection={selection}
    motionSignals={[{ id: "success", label: "Success" }]}
    mediaState={{ currentTime: 0, duration: 30, paused: true }} pickerOpen={pickerOpen}
    onMediaCommand={vi.fn()} onDeleteSelected={vi.fn()} onInteractionTiming={vi.fn()}
    onApplyMotion={vi.fn(async () => {})} onAddButtonPreset={vi.fn(async () => {})} onTool={vi.fn()}
  />;
  await act(async () => root.render(render(false)));
  const choose = async (selector: string, value: string) => {
    const control = container.querySelector<HTMLSelectElement>(selector)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(control, value);
      control.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  if (!editing) await choose('select[aria-label="按键预设"]', "builtin:swipe-button");
  await choose('[aria-label="滑动方向"]', "swipe-up");
  await act(async () => root.render(render(true)));
  await act(async () => root.render(render(false)));
  expect(container.querySelector<HTMLSelectElement>('select[aria-label="按键预设"]')?.value).toBe("builtin:swipe-button");
  expect(container.querySelector<HTMLSelectElement>('[aria-label="滑动方向"]')?.value).toBe("swipe-up");
});

it("removes button background-image sizing controls and keeps element scaling", async () => {
  const pick = {
    nodeId: "start",
    source: "nodes/start/index.html:1:1",
    cssPath: "button",
    tag: "button",
    text: "Continue",
    buttonAssetId: "button-image",
    buttonAssetScaleX: 345,
    buttonAssetScaleY: 100,
    box: { x: 0, y: 0, width: 180, height: 48 },
  };
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        motionSelection={pick}
        motionSignals={[]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onTool={vi.fn()}
      />,
    ),
  );

  expect(
    container.querySelector('[aria-label="调整按钮背景图大小"]'),
  ).toBeNull();
  expect(
    container.querySelector('[aria-label="按钮背景图大小"]'),
  ).toBeNull();
  expect(container.querySelector(".playable-preview-element-scale")).not.toBeNull();
});

it("sizes only the selected text, independently of button scaling", async () => {
  const onTextStyle = vi.fn();
  const select = async (tag: string, text: string, fontSize?: string) => {
    const pick = {
      nodeId: "start", source: "nodes/start/index.html:1:1",
      cssPath: tag, tag, text, fontSize,
      box: { x: 0, y: 0, width: 180, height: 48 },
    };
    await act(async () =>
      root.render(
        <PreviewToolbar
          tool="select"
          disabled={false}
          picks={1}
          motionSelection={pick}
          motionSignals={[]}
          mediaState={{ currentTime: 0, duration: 30, paused: true }}
          onMediaCommand={vi.fn()}
          onDeleteSelected={vi.fn()}
          onInteractionTiming={vi.fn()}
          onApplyMotion={vi.fn(async () => {})}
          onTextStyle={onTextStyle}
          onTool={vi.fn()}
        />,
      ),
    );
    return pick;
  };
  const size = () => container.querySelector<HTMLSelectElement>('select[aria-label="选择字号"]');
  const button = await select("button", "Continue", "");
  expect(size()?.value).toBe("");
  await act(async () => {
    size()!.value = "32px";
    size()!.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onTextStyle).toHaveBeenCalledExactlyOnceWith(button, "fontSize", "32px");
  const title = await select("h1", "Title", "42px");
  expect(size()?.value).toBe("42px");
  await act(async () => {
    size()!.value = "";
    size()!.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onTextStyle).toHaveBeenLastCalledWith(title, "fontSize", "");
  await select("p", "Subtitle", "20px");
  expect(size()?.value).toBe("20px");
  await select("img", "");
  expect(size()).toBeNull();
  await select("main", "All text inside the scene");
  expect(size()).toBeNull();
});

it("edits font, text color and outline of only the selected text", async () => {
  const onTextStyle = vi.fn();
  const pick = {
    nodeId: "start", source: "nodes/start/index.html:1:1",
    cssPath: "h1", tag: "h1", text: "Title", fontSize: "24px",
    fontFamily: "serif", textColor: "#ff0000",
    textStroke: "2px", textStrokeColor: "#000000",
    box: { x: 0, y: 0, width: 180, height: 48 },
  };
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        motionSelection={pick}
        motionSignals={[]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onTextStyle={onTextStyle}
        onTool={vi.fn()}
      />,
    ),
  );
  const font = () => container.querySelector<HTMLSelectElement>('select[aria-label="选择字体"]');
  expect(font()?.value).toBe("serif");
  expect(font()?.querySelector('option[value="Puteng Sans SC, sans-serif"]')?.textContent).toBe("思源黑体");
  expect(font()?.querySelector('option[value="Puteng Serif SC, serif"]')?.textContent).toBe("思源宋体");
  expect(font()?.querySelector('option[value="Puteng Kai SC, serif"]')?.textContent).toBe("霞鹜文楷");
  await act(async () => {
    font()!.value = "monospace";
    font()!.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onTextStyle).toHaveBeenLastCalledWith(pick, "fontFamily", "monospace");

  const setColor = (input: HTMLInputElement, value: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const color = () => container.querySelector<HTMLInputElement>('input[aria-label="选择字色"]');
  expect(color()?.value).toBe("#ff0000");
  await act(async () => {
    setColor(color()!, "#00ff00");
  });
  expect(onTextStyle).toHaveBeenLastCalledWith(pick, "textColor", "#00ff00");

  const width = () => container.querySelector<HTMLSelectElement>('select[aria-label="描边粗细"]');
  expect(width()?.value).toBe("2px");
  await act(async () => {
    width()!.value = "4px";
    width()!.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onTextStyle).toHaveBeenLastCalledWith(pick, "textStroke", "4px");

  const strokeColor = () => container.querySelector<HTMLInputElement>('input[aria-label="选择描边颜色"]');
  await act(async () => {
    setColor(strokeColor()!, "#ffffff");
  });
  expect(onTextStyle).toHaveBeenLastCalledWith(pick, "textStrokeColor", "#ffffff");
  const toggles = container.querySelectorAll<HTMLInputElement>('.playable-text-effect input[type="checkbox"]');
  expect(toggles).toHaveLength(3);
  await act(async () => toggles[0]!.click());
  expect(onTextStyle).toHaveBeenLastCalledWith(pick, "textGlow", "#7dd3fc 80 10");

  await act(async () => {
    container.querySelector<HTMLButtonElement>('button[aria-label="恢复默认"]')!.click();
  });
  expect(onTextStyle).toHaveBeenLastCalledWith(pick, "textColor", "");
});

it("keeps the selected element's proportional scale visible and commits it", async () => {
  const pick = {
    nodeId: "start",
    source: "nodes/start/index.html:1:1",
    cssPath: "button",
    tag: "button",
    text: "Continue",
    transformScale: 1.25,
    transformRotation: 12,
    transformOriginX: 50,
    transformOriginY: 50,
    box: { x: 0, y: 0, width: 180, height: 48 },
  };
  const onPreviewElementScale = vi.fn();
  const onCommitElementScale = vi.fn(async () => true);
  const onHistoryCommand = vi.fn();
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        motionSelection={pick}
        motionSignals={[]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onDeleteSelected={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onPreviewElementScale={onPreviewElementScale}
        onCommitElementScale={onCommitElementScale}
        onHistoryCommand={onHistoryCommand}
        onTool={vi.fn()}
      />,
    ),
  );

  const slider = container.querySelector<HTMLInputElement>(
    'input[aria-label="元素整体缩放"]',
  )!;
  expect(slider.value).toBe("6.25");
  expect(container.querySelector(".playable-preview-element-scale")).not.toBeNull();
  const functionSettings = container.querySelector(
    ".playable-preview-motion-library",
  );
  const scaleGroup = container.querySelector(
    ".playable-preview-selected-element-scale",
  );
  expect(functionSettings?.querySelector("summary")?.textContent).toBe(
    "游戏功能设置",
  );
  expect(
    scaleGroup?.querySelector(".playable-preview-selected-element-name")
      ?.textContent,
  ).toBe("Continue");
  expect(functionSettings!.querySelector("select")!.compareDocumentPosition(scaleGroup!)
    & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await act(async () => {
    Object.defineProperty(slider, "value", {
      configurable: true,
      get: () => "18.75",
    });
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(onPreviewElementScale).toHaveBeenCalledWith(pick, 1.75);

  await act(async () =>
    slider.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })),
  );
  expect(onCommitElementScale).toHaveBeenCalledWith(pick, 1.75);
  await act(async () => slider.dispatchEvent(new KeyboardEvent("keydown", {
    key: "z", ctrlKey: true, bubbles: true, cancelable: true,
  })));
  expect(onHistoryCommand).toHaveBeenCalledExactlyOnceWith("undo");

  const scaleInput = container.querySelector<HTMLInputElement>(
    'input[type="number"][aria-label="元素整体缩放"]',
  )!;
  expect(scaleInput.getAttribute("step")).toBe("1");
  expect(
    scaleInput
      .closest(".playable-preview-element-scale-number")
      ?.children,
  ).toHaveLength(1);
  expect(
    scaleInput
      .closest(".playable-preview-element-scale-number")
      ?.parentElement?.textContent,
  ).toContain("%");
  expect(scaleInput.value).toBe("175");
  await act(async () => scaleInput.dispatchEvent(new KeyboardEvent("keydown", {
    key: "z", ctrlKey: true, bubbles: true, cancelable: true,
  })));
  expect(onHistoryCommand).toHaveBeenCalledTimes(1);
  const textInput = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="按键文字"]')!;
  expect(textInput).toBeTruthy();
  await act(async () => textInput.dispatchEvent(new KeyboardEvent("keydown", {
    key: "z", ctrlKey: true, bubbles: true, cancelable: true,
  })));
  expect(onHistoryCommand).toHaveBeenCalledTimes(1);
  onPreviewElementScale.mockClear();
  onCommitElementScale.mockClear();
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(scaleInput, "220");
    scaleInput.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onPreviewElementScale).toHaveBeenCalledWith(pick, 2.2);
  expect(
    container.querySelector<HTMLInputElement>(
      'input[type="range"][aria-label="元素整体缩放"]',
    )?.getAttribute("aria-valuetext"),
  ).toBe("220%");
  await act(async () => {
    scaleInput.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  expect(onCommitElementScale).toHaveBeenCalledWith(pick, 2.2);
  onPreviewElementScale.mockClear();
  await act(async () => {
    Object.defineProperty(slider, "value", {
      configurable: true,
      get: () => "-50",
    });
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(onPreviewElementScale).toHaveBeenCalledWith(pick, 0.53);
});

it("adds a button without click effect preset controls", async () => {
  const onAddButtonPreset = vi.fn(async () => {});
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={0}
        motionSignals={[{ id: "next", label: "Continue" }]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onAddButtonPreset={onAddButtonPreset}
        onTool={vi.fn()}
      />,
    ),
  );

  const preset = container.querySelector<HTMLSelectElement>(
    'select[aria-label="按键预设"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(preset, "builtin:button-feedback");
    preset.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(container.querySelector('[aria-label="按键形状"]')).toBeNull();
  expect(container.querySelector('[aria-label="点击特效库"]')).toBeNull();
  expect(container.querySelector('[aria-label="特效颜色"]')).toBeNull();

  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("确定添加"))
      ?.click(),
  );
  expect(onAddButtonPreset).toHaveBeenCalledWith(
    expect.not.objectContaining({ pressEffect: expect.any(String) }),
    undefined,
    false,
    undefined,
    undefined,
    "新按钮",
    undefined,
    undefined,
  );
});

it("creates an in-scene interaction button and toggles stays-in-scene on unconnected exits", async () => {
  const onAddButtonPreset = vi.fn(async () => {});
  const onWriteButtonSignalRole = vi.fn(async () => true);
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={0}
        motionSignals={[{ id: "next", label: "Continue" }]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onAddButtonPreset={onAddButtonPreset}
        onTool={vi.fn()}
      />,
    ),
  );

  const exitsSelect = container.querySelector<HTMLSelectElement>('select[aria-label="按键出口设置"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(exitsSelect, "interaction");
    exitsSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("确定添加"))
      ?.click(),
  );
  expect(onAddButtonPreset).toHaveBeenCalledWith(
    expect.any(Object),
    undefined,
    false,
    undefined,
    undefined,
    expect.any(String),
    undefined,
    undefined,
    "interaction",
  );

  const localSelection = {
    nodeId: "scene-1",
    source: "nodes/scene-1/index.html:1:1",
    cssPath: "button.inspect",
    signal: "action-1",
    tag: "button",
    text: "Inspect",
    box: { x: 0, y: 0, width: 120, height: 48 },
  };
  await act(async () =>
    root.render(
      <PreviewToolbar
        tool="select"
        disabled={false}
        picks={1}
        motionSelection={localSelection}
        motionSignals={[]}
        buttonSignals={[
          { id: "action-1", label: "都略懂", connected: false },
          { id: "choice-1", label: "已连线", connected: true },
        ]}
        mediaState={{ currentTime: 0, duration: 30, paused: true }}
        onMediaCommand={vi.fn()}
        onWriteButtonSignalRole={onWriteButtonSignalRole}
        onInteractionTiming={vi.fn()}
        onApplyMotion={vi.fn(async () => {})}
        onTool={vi.fn()}
      />,
    ),
  );

  const toggle = container.querySelector<HTMLInputElement>(
    'input[aria-label="场景内互动（停留在当前场景，无需连线）"]',
  )!;
  expect(toggle.checked).toBe(false);
  expect(toggle.disabled).toBe(false);
  await act(async () => {
    toggle.click();
  });
  expect(onWriteButtonSignalRole).toHaveBeenCalledWith(localSelection, "action-1", "interaction");

  const outputSelect = container.querySelector<HTMLSelectElement>('select[aria-label="按钮结果出口"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
      .set!.call(outputSelect, "choice-1");
    outputSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(toggle.disabled).toBe(true);
});
