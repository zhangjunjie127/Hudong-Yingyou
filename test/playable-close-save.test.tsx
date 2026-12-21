// @vitest-environment happy-dom
import path from "node:path";
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createStarterCodebaseWithScene } from "./playable-fixture.js";
import type { ProjectState } from "../src/shared/contracts.js";
import type { NodeCodebaseUpdate } from "../src/shared/playable-codebase.js";
import type { ReactFlowInstance } from "@xyflow/react";
import { parsePlayableMotionConfig } from "../src/shared/playable-motion.js";

const codebase = createStarterCodebaseWithScene("Close save", { width: 1280, height: 720 });
const update = vi.fn(async (_projectId: string, _next: NodeCodebaseUpdate) => ({ revision: "saved" }));
const validate = vi.fn(async (): Promise<any> => ({ ok: true, issues: [], nodes: {} }));
let move!: (event: unknown, viewport: { x: number; y: number; zoom: number }) => void;
let viewport = { x: 32, y: 64, zoom: 1.2 };
let workbenchProps: Record<string, any> | undefined;
let editorCanvasProps: Record<string, any> | undefined;
let canvasNodeIdsChanged: ReturnType<typeof vi.fn>;
let flushCanvas: (() => Promise<void>) | undefined;
let htmlSource = "<main>Original</main>";
let persistedCodebase: NodeCodebaseUpdate | undefined;
vi.doMock(path.resolve("src/renderer/editor-canvas.tsx"), async original => ({
  ...(await original<typeof import("../src/renderer/editor-canvas.js")>()),
  EditorCanvas: (props: Record<string, any>) => {
    editorCanvasProps = props;
    move = props.onMoveEnd;
    useEffect(() => { props.onInit({ getViewport: () => viewport } as ReactFlowInstance); }, []);
    return <button type="button" data-open-scene onClick={() => props.onNodeDoubleClick?.({}, props.nodes[0]!)}>Open scene</button>;
  },
}));
vi.doMock(path.resolve("src/renderer/playable-node-workbench.js"), () => ({
  PlayableNodeWorkbench: (props: Record<string, any>) => {
    workbenchProps = props;
    return <div>
      <button type="button" data-save-button-assets onClick={() => {
        const pick = {
          nodeId: "start",
          source: "nodes/start/index.html:1:1",
          cssPath: "button",
          tag: "button",
          text: "Start",
          box: { x: 0, y: 0, width: 10, height: 10 },
        };
        void (async () => {
          const normal = await props.onReplaceButtonAsset(pick, {
            name: "Normal.png",
            type: "image",
            source: { kind: "library", assetId: "normal-asset" },
          });
          await props.onSetButtonPressedAsset(pick, {
            name: "Pressed.png",
            type: "image",
            source: { kind: "library", assetId: "pressed-asset" },
          });
          await props.onWriteMotion(pick, undefined, normal, false);
        })();
      }}>Save button assets</button>
      <button type="button" data-paste-scene-element onClick={() => void props.onWriteElementCopies([{
        pick: { nodeId: "start", source: "nodes/start/index.html:1:1", cssPath: "main", tag: "main", text: "Original", box: { x: 0, y: 0, width: 10, height: 10 } },
        html: '<main id="putenggame-copy-1">Copied</main>',
        previewHtml: '<main id="putenggame-copy-1">Copied</main>',
        ids: ["putenggame-copy-1"],
      }])}>Paste scene element</button>
    </div>;
  },
}));
vi.doMock(path.resolve("src/renderer/api.ts"), async original => ({
  ...(await original<typeof import("../src/renderer/api.js")>()),
  getNodeCodebase: async () => ({
    ...structuredClone(persistedCodebase ?? codebase),
    revision: "disk",
  }),
  getWorkspaceFile: vi.fn(async (_projectId: string, file: string) => ({
    path: file,
    content: htmlSource,
    truncated: false,
  })),
  getButtonAppearanceSources: async () => ({
    revision: persistedCodebase ? "saved" : "disk",
    sources: { "nodes/start/index.html": htmlSource },
    hashes: { "nodes/start/index.html": "before-appearance-sync" },
  }),
  listPlayablePresets: async () => ({ presets: [] }),
  listPlayableThumbnails: async () => ({}),
  getPlayableCanvasValidation: validate,
  updateNodeCodebase: update,
}));
const { PlayableEditorWorkspace } = await import("../src/renderer/playable-editor-workspace.js");
const { getNodeCodebase, getWorkspaceFile } = await import("../src/renderer/api.js");

function WorkspaceHarness() {
  return <PlayableEditorWorkspace
    project={{ id: "p", type: "interactive-story" } as ProjectState} agentBusy={false}
    onCanvasNodeIdsChange={canvasNodeIdsChanged}
    onCanvasSaveReady={(save) => { flushCanvas = save; }}
  />;
}

let root: ReturnType<typeof createRoot>, container: HTMLDivElement;
beforeEach(async () => {
  vi.useFakeTimers(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  update.mockReset().mockImplementation(async (_projectId, next) => {
    persistedCodebase = structuredClone(next);
    htmlSource = next.sources?.["nodes/start/index.html"] ?? htmlSource;
    return { revision: "saved" };
  });
  validate.mockReset().mockResolvedValue({ ok: true, issues: [], nodes: {} });
  htmlSource = "<main>Original</main>";
  persistedCodebase = undefined;
  workbenchProps = undefined;
  editorCanvasProps = undefined;
  canvasNodeIdsChanged = vi.fn();
  flushCanvas = undefined;
  viewport = { x: 32, y: 64, zoom: 1.2 };
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  await act(async () => root.render(<WorkspaceHarness />));
  await act(async () => move(null, { x: 32, y: 64, zoom: 1.2 }));
  expect(update).not.toHaveBeenCalled();
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove();
  vi.restoreAllMocks();
  vi.useRealTimers(); vi.unstubAllGlobals();
});

it("keeps the playable editor on the canvas without design or code tabs", () => {
  const editor = container.querySelector(".playable-editor-workspace");
  expect(editor?.getAttribute("data-active-tab")).toBe("canvas");
  expect(editor?.querySelector(".workspace-tabs")).toBeNull();
  expect(editor?.querySelector(".story-code-view")).toBeNull();
});

it("opens the phone window on click but waits for the canvas save before navigating", async () => {
  let finish!: () => void;
  update.mockImplementationOnce(() => new Promise((resolve) => {
    finish = () => resolve({ revision: "saved" });
  }));
  const popup = {
    location: { href: "about:blank", replace: vi.fn() },
    document: { body: { textContent: "" } },
    focus: vi.fn(),
    close: vi.fn(),
  };
  const open = vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
  await act(async () => move(null, { x: 44, y: 64, zoom: 1.2 }));
  await act(async () => {
    container.querySelector<HTMLButtonElement>(".phone-playtest-button")!.click();
    expect(open).toHaveBeenCalledWith("", "putenggame-playtest-p");
  });
  expect(popup.location.replace).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(popup.location.replace).toHaveBeenCalledWith(expect.stringContaining("#/playtest/p"));
  expect(popup.focus).toHaveBeenCalled();
});

it("explains how to open a blocked phone window", async () => {
  vi.spyOn(window, "open").mockReturnValue(null);
  await act(async () => container.querySelector<HTMLButtonElement>(".phone-playtest-button")!.click());
  expect(container.textContent).toContain("Allow popups");
});

it("does not expose a history browser when opening a scene", async () => {
  await act(async () =>
    container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click(),
  );

  expect(workbenchProps).toBeDefined();
  expect(workbenchProps).not.toHaveProperty("history");
  expect(workbenchProps).not.toHaveProperty("onRestoreHistory");
});

it("reads affection options and backdrop state together from the opened Scene", async () => {
  const config = { characters: [{ id: "a", name: "A", initial: 1 }], choices: [] };
  htmlSource = `<main><div data-media="backdrop"></div>
    <script type="application/json" data-affection-config>${JSON.stringify(config)}</script></main>`;
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  expect(workbenchProps?.backdrop).toBe("missing");
  expect(workbenchProps?.affectionConfig).toEqual(config);

  await act(async () => workbenchProps!.onClose());
  htmlSource = "<main>Original</main>";
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  expect(workbenchProps?.affectionConfig).toBeUndefined();
});

it("flushes the pending viewport when the browser page is hidden", async () => {
  viewport = { x: 12, y: 24, zoom: 1.44 };
  await act(async () => move(null, viewport));
  await act(async () => window.dispatchEvent(new Event("pagehide")));
  await vi.waitFor(() => expect(update).toHaveBeenCalledExactlyOnceWith(
    "p",
    expect.objectContaining({ editorLayout: expect.objectContaining({ viewport }) }),
  ));
});

it("persists canvas movement without revalidating or clearing card buttons", async () => {
  vi.mocked(getWorkspaceFile).mockClear();
  validate.mockResolvedValue({ issues: [], nodes: { start: { html: '<button data-signal="next">Next</button>' } } });
  await act(async () => root.render(<WorkspaceHarness key="layout-test" />));
  const validations = validate.mock.calls.length;
  viewport = { x: 40, y: 60, zoom: 1.5 };
  await act(async () => move(null, viewport));
  await act(async () => flushCanvas!());
  expect(persistedCodebase?.editorLayout.viewport).toEqual(viewport);
  expect(validate).toHaveBeenCalledTimes(validations);
  expect(editorCanvasProps!.nodes[0].data.buttonPreviews[0].label).toBe("Next");
  expect(getWorkspaceFile).not.toHaveBeenCalled();

  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  await act(async () => workbenchProps!.onClose());
  expect(validate).toHaveBeenCalledTimes(validations);
});

it("recovers missing swipe exits from validated HTML without re-reading every Scene", async () => {
  await act(async () => flushCanvas!());
  update.mockClear();
  const html = '<button data-signal="win" data-putenggame-motion="swipe-button" data-putenggame-motion-timeout="lose">Swipe</button>';
  validate.mockResolvedValue({ issues: [], nodes: { start: { html } } });
  vi.mocked(getWorkspaceFile).mockClear();
  await act(async () => root.render(<WorkspaceHarness key="recover-swipe" />));
  expect(persistedCodebase?.graph.nodes[0]?.signals.map(({ id }) => id)).toEqual(expect.arrayContaining(["win", "lose"]));
  expect(getWorkspaceFile).not.toHaveBeenCalled();
  expect(update).toHaveBeenCalledTimes(1);
});

it("keeps button artwork out of the scene cover after scene changes", async () => {
  const saved = structuredClone(codebase);
  saved.graph.assets = {
    normal: { type: "image", source: { kind: "library", assetId: "normal-image" } },
    pressed: { type: "image", source: { kind: "library", assetId: "pressed-image" } },
    scene: { type: "video", source: { kind: "library", assetId: "scene-video" } },
  };
  saved.graph.nodes[0]!.assets = ["normal", "pressed"];
  persistedCodebase = saved;
  const html = `<main><div data-media="backdrop"></div>
    <button data-signal="next" data-putenggame-button-asset="normal"
      data-putenggame-button-pressed-asset="pressed">Next</button></main>`;
  validate.mockResolvedValue({ issues: [], nodes: { start: { html } } });
  await act(async () => root.render(<WorkspaceHarness key="button-cover-test" />));
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  await vi.waitFor(() => expect(editorCanvasProps?.nodes[0].data.buttonPreviews).toHaveLength(1));
  expect(editorCanvasProps!.nodes[0].data.coverAsset).toBeUndefined();
  expect(editorCanvasProps!.nodes[0].data.buttonPreviews[0].asset).toEqual(saved.graph.assets.normal);

  const withBackdrop = html.replace('data-media="backdrop"', 'data-media="backdrop" data-asset="scene" data-type="video"');
  const beforeEdit = validate.mock.calls.length;
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  await act(async () => workbenchProps!.onRename("New Scene title"));
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  expect(persistedCodebase?.graph.nodes[0]?.title).toBe("New Scene title");
  expect(validate).toHaveBeenCalledTimes(beforeEdit);
  validate.mockResolvedValueOnce({ issues: [], nodes: { start: { html: withBackdrop } } });
  await act(async () => workbenchProps!.onClose());
  expect(validate).toHaveBeenCalledTimes(beforeEdit + 1);
  expect(editorCanvasProps!.nodes[0].data.coverAsset).toEqual(saved.graph.assets.scene);
});

it("reports deleted canvas nodes and flushes them before story-tree sync", async () => {
  expect(canvasNodeIdsChanged).toHaveBeenLastCalledWith(["start"]);
  expect(flushCanvas).toBeDefined();

  await act(async () => {
    editorCanvasProps!.onNodesDelete([{ id: "start" }]);
    await Promise.resolve();
  });

  expect(canvasNodeIdsChanged).toHaveBeenLastCalledWith([]);
  await act(async () => flushCanvas!());

  expect(update).toHaveBeenCalledExactlyOnceWith(
    "p",
    expect.objectContaining({
      graph: expect.objectContaining({ nodes: [] }),
    }),
  );
});

it("does not forward canvas selection changes to the story tree", async () => {
  await act(async () => {
    editorCanvasProps!.onNodesChange([
      { id: "start", type: "select", selected: true },
    ]);
  });

  expect(editorCanvasProps!.onSelectionChange).toBeUndefined();
});

it("pastes the newest canvas copy when its files arrive after Ctrl+V", async () => {
  await act(async () => editorCanvasProps!.onNodesChange([
    { id: "start", type: "select", selected: true },
  ]));
  const press = (key: string) =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: true, cancelable: true }));
  const read = vi.mocked(getWorkspaceFile);
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => { finish = resolve; });
  await act(async () => { press("c"); });
  read.mockImplementationOnce(async (_id, path) => {
    await gate;
    return { path, size: 10, binary: false, content: "New source" };
  });
  await act(async () => {
    press("c");
    press("v");
  });
  expect(update).not.toHaveBeenCalled();
  await act(async () => { finish(); });
  expect(update).toHaveBeenCalledTimes(1);
  expect(persistedCodebase?.sources?.["nodes/start-2/index.html"]).toBe("New source");
  expect(persistedCodebase?.graph.nodes.map(({ id }) => id)).toEqual(["start", "start-2"]);
});

it("flushes a pending scene edit when the page is refreshed before autosave", async () => {
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  await act(async () => workbenchProps!.onRename("Saved before refresh"));

  await act(async () => {
    window.dispatchEvent(new Event("pagehide"));
    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledExactlyOnceWith(
        "p",
        expect.objectContaining({
          graph: expect.objectContaining({
            nodes: [expect.objectContaining({ id: "start", title: "Saved before refresh" })],
          }),
        }),
      ),
    );
  });
});

it("records a pasted scene element and undo restores only the source before that paste", async () => {
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  expect(workbenchProps).toBeDefined();

  await act(async () => container.querySelector<HTMLButtonElement>("[data-paste-scene-element]")!.click());

  expect(htmlSource).toContain('id="putenggame-copy-1"');

  await act(async () => workbenchProps!.onHistoryCommand("undo"));

  expect(htmlSource).toBe("<main>Original</main>");
  expect(htmlSource).not.toContain("putenggame-copy-1");
});

it("persists both button image states when motion is saved immediately after them", async () => {
  htmlSource = "<button>Start</button>";
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());

  await act(async () => {
    container.querySelector<HTMLButtonElement>("[data-save-button-assets]")!.click();
    await vi.waitFor(() => expect(persistedCodebase?.sources).toBeDefined());
  });

  const saved = await getNodeCodebase("p");
  const node = saved.graph.nodes.find(({ id }) => id === "start")!;
  const html = persistedCodebase?.sources?.["nodes/start/index.html"] ?? "";
  const normal = Object.entries(saved.graph.assets).find(([, asset]) =>
    asset.source.kind === "library" && asset.source.assetId === "normal-asset",
  )?.[0];
  const pressed = Object.entries(saved.graph.assets).find(([, asset]) =>
    asset.source.kind === "library" && asset.source.assetId === "pressed-asset",
  )?.[0];

  expect(normal).toBeDefined();
  expect(pressed).toBeDefined();
  expect(node.assets).toEqual(expect.arrayContaining([normal, pressed]));
  expect(html).toContain(`data-putenggame-button-asset="${normal}"`);
  expect(html).toContain(`data-putenggame-button-pressed-asset="${pressed}"`);
});

it("keeps the underlying button style when applying a custom normal image", async () => {
  htmlSource = '<button id="choice" style="background: rgb(12, 34, 56); scale: 1.5">Start</button>';
  const beforeStyle = 'background: rgb(12, 34, 56); scale: 1.5';
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  await act(async () => {
    const id = await workbenchProps!.onReplaceButtonAsset({
      nodeId: "start", source: "nodes/start/index.html:1:1", cssPath: "button#choice",
      tag: "button", text: "Start", box: { x: 0, y: 0, width: 10, height: 10 },
    }, { name: "Normal.png", type: "image", source: { kind: "library", assetId: "normal" } });
    expect(id).toBeDefined();
  });
  expect(new DOMParser().parseFromString(htmlSource, "text/html").querySelector("button")?.getAttribute("style"))
    .toBe(beforeStyle);
});

it("clears the retired loop setting when replacing a scene background", async () => {
  htmlSource =
    '<main><div class="backdrop" data-media="backdrop" data-asset="opening" data-type="video" data-loop="true"></div></main>';
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  await act(async () => {
    await vi.waitFor(() => expect(workbenchProps?.backdrop).toBe("set"));
  });

  await act(async () => {
    await workbenchProps!.onSetBackdrop({
      name: "new.mp4",
      type: "video",
      source: { kind: "library", assetId: "new-video" },
    });
  });

  expect(
    persistedCodebase?.sources?.["nodes/start/index.html"],
  ).not.toContain("data-loop");
});

it("undoes and redoes button position and independent scale in order", async () => {
  htmlSource = '<button id="choice" style="scale: 1">Choice</button>';
  const pick = {
    nodeId: "start", source: "nodes/start/index.html:1:1", cssPath: "button#choice",
    tag: "button", text: "Choice", box: { x: 0, y: 0, width: 10, height: 10 },
  };
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  await act(async () => {
    expect(await workbenchProps!.onWriteMove({ pick, translate: { x: 12, y: 8 }, inPlace: true })).toBe(true);
    expect(await workbenchProps!.onWriteTransform({
      pick, transform: { scale: 1.5, scaleX: 2, scaleY: 1, rotation: 0 }, inPlace: true,
    })).toBe(true);
  });
  expect(htmlSource).toContain("translate: 12cqw 8cqh");
  expect(htmlSource).toContain("scale: 2 1");
  await act(async () => { expect(await workbenchProps!.onHistoryCommand("undo")).toBe(true); });
  expect(htmlSource).toContain("translate: 12cqw 8cqh");
  expect(htmlSource).toContain("scale: 1");
  await act(async () => { expect(await workbenchProps!.onHistoryCommand("undo")).toBe(true); });
  expect(htmlSource).not.toContain("translate:");
  await act(async () => { expect(await workbenchProps!.onHistoryCommand("redo")).toBe(true); });
  expect(htmlSource).toContain("translate: 12cqw 8cqh");
  await act(async () => { expect(await workbenchProps!.onHistoryCommand("redo")).toBe(true); });
  expect(htmlSource).toContain("scale: 2 1");
});

it("restores only the selected button images and supports undo", async () => {
  const saved = structuredClone(codebase);
  saved.graph.assets = {
    normal: { type: "image", source: { kind: "library", assetId: "shared-normal" } },
    pressed: { type: "image", source: { kind: "library", assetId: "shared-pressed" } },
  };
  saved.graph.nodes[0]!.assets = ["normal", "pressed"];
  persistedCodebase = saved;
  htmlSource = `<main><button id="chosen" data-signal="next" data-putenggame-button-asset="normal" data-putenggame-button-pressed-asset="pressed" data-putenggame-button-theme="ancient" data-putenggame-motion="button-feedback" style="scale:2;translate:3px 4px">11\n111</button><button id="other" data-putenggame-button-asset="normal" data-putenggame-button-pressed-asset="pressed">Other</button></main>`;
  const before = htmlSource;
  const pick = {
    nodeId: "start", source: "nodes/start/index.html:1:999", cssPath: "button#chosen",
    tag: "button", text: "11\n111", signal: "next", buttonAssetId: "normal",
    buttonPressedAssetId: "pressed", box: { x: 0, y: 0, width: 10, height: 10 },
  };
  await act(async () => root.render(<WorkspaceHarness key="reset-button-images" />));
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  await act(async () => {
    expect(await workbenchProps!.onResetButtonImages({ ...pick, buttonAssetId: "stale" })).toBe(false);
    expect(htmlSource).toBe(before);
    expect(await workbenchProps!.onResetButtonImages(pick)).toBe(true);
  });
  const doc = new DOMParser().parseFromString(htmlSource, "text/html");
  const chosen = doc.querySelector("#chosen")!;
  const other = doc.querySelector("#other")!;
  expect(chosen.hasAttribute("data-putenggame-button-asset")).toBe(false);
  expect(chosen.hasAttribute("data-putenggame-button-pressed-asset")).toBe(false);
  expect(chosen.getAttribute("data-putenggame-button-theme")).toBe("ancient");
  expect(chosen.getAttribute("data-putenggame-motion")).toBe("button-feedback");
  expect(chosen.getAttribute("data-signal")).toBe("next");
  expect(chosen.getAttribute("style")).toBe("scale:2;translate:3px 4px");
  expect(chosen.textContent).toBe("11\n111");
  expect(other.getAttribute("data-putenggame-button-asset")).toBe("normal");
  expect(other.getAttribute("data-putenggame-button-pressed-asset")).toBe("pressed");
  expect(persistedCodebase?.graph.assets).toEqual(saved.graph.assets);
  expect(persistedCodebase?.graph.nodes[0]?.assets).toEqual(["normal", "pressed"]);
  await act(async () => { expect(await workbenchProps!.onHistoryCommand("undo")).toBe(true); });
  expect(htmlSource).toBe(before);
});

it("restores the selected button when it has no id and shares image assets", async () => {
  htmlSource = '<main><button data-putenggame-button-asset="same">First</button><button data-putenggame-button-asset="same" data-putenggame-button-pressed-asset="pressed">Second</button></main>';
  const pick = {
    nodeId: "start", source: "nodes/start/index.html:1:1", cssPath: "main > button:nth-of-type(2)",
    tag: "button", text: "Second", buttonAssetId: "same", buttonPressedAssetId: "pressed",
    box: { x: 0, y: 0, width: 10, height: 10 },
  };
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  await act(async () => expect(await workbenchProps!.onResetButtonImages(pick)).toBe(true));
  const buttons = new DOMParser().parseFromString(htmlSource, "text/html").querySelectorAll("button");
  expect(buttons[0]!.getAttribute("data-putenggame-button-asset")).toBe("same");
  expect(buttons[1]!.hasAttribute("data-putenggame-button-asset")).toBe(false);
  expect(buttons[1]!.hasAttribute("data-putenggame-button-pressed-asset")).toBe(false);
});

it("persists independent font sizes without changing sibling text, exits or artwork", async () => {
  htmlSource = '<main><h1>Title</h1><p>Line</p><p>Line</p><button style="font: inherit; scale: 2" data-signal="next" data-putenggame-button-asset="base">Go</button></main>';
  const title = {
    nodeId: "start", source: "nodes/start/index.html:1:7", cssPath: "main > h1",
    tag: "h1", text: "Title", box: { x: 0, y: 0, width: 10, height: 10 },
  };
  const caption = { ...title, tag: "p", text: "Line", cssPath: "main > p:nth-of-type(2)" };
  const button = { ...title, tag: "button", text: "Go", cssPath: "main > button" };
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  await act(async () => {
    const write = (
      pick: Parameters<NonNullable<typeof workbenchProps>["onWriteTextStyle"]>[0],
      value: string,
    ) => workbenchProps!.onWriteTextStyle(pick, "fontSize", value);
    expect(await write(title, "48px")).toBe(true);
    expect(await write(caption, "26px")).toBe(true);
    expect(await write(button, "20px")).toBe(true);
    expect(await write({ ...caption, cssPath: "main > p" }, "12px")).toBe(false);
    expect(await write({ ...caption, tag: "main", cssPath: "main" }, "12px")).toBe(false);
    expect(await write({ ...caption, nodeId: "other" }, "12px")).toBe(false);
    expect(await write(caption, "32px; opacity: 0")).toBe(false);
  });
  const saved = htmlSource;
  expect(saved).toContain('<h1 style="--putenggame-text-size: 48px">Title</h1><p>Line</p><p style="--putenggame-text-size: 26px">Line</p>');
  expect(saved).toContain('<button style="font: inherit; scale: 2; --putenggame-text-size: 20px" data-signal="next" data-putenggame-button-asset="base">Go</button>');
  await act(async () => { expect(await workbenchProps!.onWriteTextStyle(caption, "fontSize", "")).toBe(true); });
  expect(htmlSource).toContain("<p>Line</p><p>Line</p>");
  await act(async () => { expect(await workbenchProps!.onHistoryCommand("undo")).toBe(true); });
  expect(htmlSource).toBe(saved);
});

it("persists font, text color and outline overrides on one text element only", async () => {
  htmlSource = '<main><h1 style="color: inherit">Title</h1><p>Line</p></main>';
  const title = {
    nodeId: "start", source: "nodes/start/index.html:1:7", cssPath: "main > h1",
    tag: "h1", text: "Title", box: { x: 0, y: 0, width: 10, height: 10 },
  };
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  await act(async () => {
    const write = workbenchProps!.onWriteTextStyle;
    expect(await write(title, "fontFamily", "Microsoft YaHei, sans-serif")).toBe(true);
    expect(await write(title, "textColor", "#ff0000")).toBe(true);
    expect(await write(title, "textStroke", "2px")).toBe(true);
    expect(await write(title, "textStrokeColor", "#000000")).toBe(true);
    expect(await write(title, "textColor", "red; opacity: 0")).toBe(false);
    expect(await write(title, "textStroke", "2em")).toBe(false);
    expect(await write(title, "textGlow", "#abcdef 80 10")).toBe(true);
    expect(await write(title, "textShadow", "#000000 65 180 4 6")).toBe(true);
    expect(await write(title, "textGradient", "#abcdef #ffffff 90")).toBe(true);
    expect(await write(title, "textGradient", "#abcdef #ffffff 90; color:red")).toBe(false);
    expect(await write(title, "textGlow", "#abcdef 101 10")).toBe(false);
  });
  expect(htmlSource).toContain(
    '<h1 style="color: inherit; font-family: Microsoft YaHei, sans-serif; ' +
    '--putenggame-text-color: #ff0000; --putenggame-text-stroke: 2px; ' +
    '--putenggame-text-stroke-color: #000000; --putenggame-text-glow: #abcdef 80 10; ' +
    '--putenggame-text-shadow: #000000 65 180 4 6; --putenggame-text-gradient: #abcdef #ffffff 90">Title</h1><p>Line</p>',
  );
});

it("only copies a size to other buttons on explicit appearance sync after an earlier edit", async () => {
  htmlSource = "<main><button>A</button><button>B</button></main>";
  const first = {
    nodeId: "start", source: "nodes/start/index.html:1:7", cssPath: "main > button:nth-of-type(1)",
    tag: "button", text: "A", box: { x: 0, y: 0, width: 10, height: 10 },
  };
  const second = {
    ...first, source: `nodes/start/index.html:1:${htmlSource.lastIndexOf("<button>") + 1}`,
    cssPath: "main > button:nth-of-type(2)", text: "B",
  };
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  await act(async () => {
    expect(await workbenchProps!.onWriteTextStyle(first, "fontSize", "24px")).toBe(true);
    expect(await workbenchProps!.onWriteTextStyle(second, "fontSize", "32px")).toBe(true);
    expect(htmlSource).toContain('24px">A</button>');
    expect(await workbenchProps!.onApplyButtonAppearance(second)).toEqual({
      matchedButtons: 1, updatedButtons: 1,
    });
  });
  expect(persistedCodebase?.expectedSourceHashes).toEqual({
    "nodes/start/index.html": "before-appearance-sync",
  });
  expect(htmlSource).toContain('32px">A</button>');
  expect(htmlSource).toContain('32px">B</button>');
});

it("saves text and button style even when an earlier edit shifts its source location", async () => {
  htmlSource = '<main><button id="first">A</button><button id="second">B</button></main>';
  const first = {
    nodeId: "start", source: "nodes/start/index.html:1:7", cssPath: "button#first",
    tag: "button", text: "A", box: { x: 0, y: 0, width: 10, height: 10 },
  };
  const second = {
    ...first, source: `nodes/start/index.html:1:${htmlSource.indexOf('<button id="second"') + 1}`,
    cssPath: "button#second", text: "B",
  };
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  await act(async () => {
    expect(await workbenchProps!.onWriteText({ pick: first, before: "A", after: "Longer first button", inPlace: true })).toBe(true);
    expect(await workbenchProps!.onWriteText({ pick: second, before: "B", after: "Second\nline", inPlace: true })).toBe(true);
    expect(await workbenchProps!.onWriteMotion(second, {
      kind: "button-feedback", mode: "visual", duration: 0.1,
      feedback: "hover-press", buttonShape: "rectangle", buttonTheme: "ancient",
    }, undefined, true)).toBe(true);
  });
  const root = document.createElement("div");
  root.innerHTML = htmlSource;
  expect(root.querySelector("#first")?.textContent).toBe("Longer first button");
  const saved = root.querySelector("#second")!;
  expect(saved.textContent).toBe("Second\nline");
  expect(saved.getAttribute("data-putenggame-button-theme")).toBe("ancient");
});

it("removes legacy button particle effects when updating its motion", async () => {
  htmlSource = [
    '<button data-putenggame-motion="button-feedback"',
    ' data-putenggame-motion-mode="visual"',
    ' data-putenggame-motion-duration="0.1"',
    ' data-putenggame-motion-feedback="hover-press"',
    ' data-putenggame-motion-press-effect="green-particle-burst"',
    ' data-putenggame-motion-effect-color="#00ff00">Start</button>',
  ].join("");
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());

  await act(async () => {
    await workbenchProps!.onWriteMotion(
      {
        nodeId: "start",
        source: "nodes/start/index.html:1:1",
        cssPath: "button",
        tag: "button",
        text: "Start",
        box: { x: 0, y: 0, width: 10, height: 10 },
      },
      {
        kind: "button-feedback",
        mode: "visual",
        duration: 0.1,
        feedback: "hover-press",
      },
      undefined,
      false,
    );
  });

  const parsedButton = document.createElement("div");
  parsedButton.innerHTML = htmlSource;
  expect(htmlSource).not.toMatch(/data-putenggame-motion-(?:press-effect|effect-)/);
  expect(
    parsePlayableMotionConfig(parsedButton.querySelector("button")!),
  ).toEqual(
    expect.objectContaining({
      kind: "button-feedback",
      feedback: "hover-press",
    }),
  );
});

it("undoes and redoes a scene connection one step at a time without moving the canvas", async () => {
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  const currentViewport = { x: 91, y: 37, zoom: 1.6 };
  await act(async () => move(null, currentViewport));
  await act(async () => workbenchProps!.onRename("Renamed"));
  await act(async () => editorCanvasProps!.onConnect({
    source: "start",
    sourceHandle: "next",
    target: "start",
  }));
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  expect(editorCanvasProps!.edges).toHaveLength(1);

  await act(async () => workbenchProps!.onHistoryCommand("undo"));
  expect(editorCanvasProps!.edges).toHaveLength(0);
  expect(editorCanvasProps!.defaultViewport).toEqual(currentViewport);
  expect(editorCanvasProps!.nodes[0].data.node.title).toBe("Renamed");

  await act(async () => workbenchProps!.onHistoryCommand("undo"));
  expect(editorCanvasProps!.nodes[0].data.node.title).toBe("Node 1");

  await act(async () => workbenchProps!.onHistoryCommand("redo"));
  expect(editorCanvasProps!.nodes[0].data.node.title).toBe("Renamed");

  await act(async () => workbenchProps!.onHistoryCommand("redo"));
  expect(editorCanvasProps!.edges).toHaveLength(1);
  expect(editorCanvasProps!.defaultViewport).toEqual(currentViewport);
});

it("keeps canvas panning separate from undoable scene edits", async () => {
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  await act(async () => move(null, { x: 180, y: -42, zoom: 0.8 }));
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  await act(async () => workbenchProps!.onRename("Renamed"));
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });

  await act(async () => workbenchProps!.onHistoryCommand("undo"));
  expect(editorCanvasProps!.nodes[0].data.node.title).toBe("Node 1");

  await act(async () => workbenchProps!.onHistoryCommand("redo"));
  expect(editorCanvasProps!.nodes[0].data.node.title).toBe("Renamed");
});

it("does not resurrect the first exit when a selection removes both answer buttons", async () => {
  const saved = structuredClone(codebase);
  const start = saved.graph.nodes[0]!;
  const signals = ["answer-correct", "answer-incorrect"];
  start.signals = [...signals, "next"].map((id) => ({ id, label: id }));
  persistedCodebase = saved;
  htmlSource = [
    '<main>',
    '<button id="correct" data-signal="answer-correct">A</button>',
    '<button id="incorrect" data-signal="answer-incorrect">B</button>',
    '</main>',
  ].join("\n");
  await act(async () => root.render(<WorkspaceHarness key="delete-selection" />));
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  // The Workbench handles one selection with a single callback, bottom up.
  const remove = workbenchProps!.onWriteDelete;
  for (const index of [1, 0]) {
    await act(async () => {
      expect(await remove({
        inPlace: true,
        pick: {
          nodeId: start.id, tag: "button", signal: signals[index],
          source: `${start.source.html}:${index + 2}:1`,
          cssPath: index ? "button#incorrect" : "button#correct",
        },
      })).toBe(true);
    });
  }
  expect(htmlSource).not.toContain("<button");
  expect(persistedCodebase!.graph.nodes[0]!.signals.map((s) => s.id)).toEqual(["next"]);
});

it("copies the live theme, saved font and pending image together and undoes only the bulk edit", async () => {
  htmlSource = '<main><button id="a" style="font:inherit">甲</button><button id="b" data-putenggame-button-sound="pop" style="translate:12px 3px;--putenggame-appear-at:5s">乙</button></main>';
  const pick = {
    nodeId: "start", source: "nodes/start/index.html:1:7", cssPath: "button#a",
    tag: "button", text: "甲", box: { x: 0, y: 0, width: 10, height: 10 },
  };
  await act(async () => container.querySelector<HTMLButtonElement>("[data-open-scene]")!.click());
  await act(async () => {
    expect(await workbenchProps!.onWriteTextStyle(pick, "fontFamily", "Puteng Kai SC, serif")).toBe(true);
  });
  const before = htmlSource;
  await act(async () => {
    expect(await workbenchProps!.onApplyButtonAppearance(pick, {
      config: {
        kind: "button-feedback", duration: 0.1, mode: "visual",
        buttonTheme: "modern", feedback: "error-shake", buttonSound: "chime",
      },
      normal: { name: "sample.png", type: "image", source: { kind: "library", assetId: "sample" } },
    })).toMatchObject({ matchedButtons: 1, updatedButtons: 1 });
  });
  const buttons = [...new DOMParser().parseFromString(htmlSource, "text/html").querySelectorAll("button")];
  expect(buttons.map(button => button.textContent)).toEqual(["甲", "乙"]);
  for (const button of buttons) {
    expect(button.getAttribute("data-putenggame-button-theme")).toBe("modern");
    expect(button.getAttribute("style")).toContain("font-family: Puteng Kai SC, serif");
    expect(button.getAttribute("data-putenggame-button-asset")).toBeTruthy();
    expect(button.hasAttribute("data-putenggame-motion-feedback")).toBe(false);
  }
  expect(buttons[1]!.getAttribute("data-putenggame-button-sound")).toBe("pop");
  expect(buttons[1]!.getAttribute("style")).toContain("--putenggame-appear-at:5s");
  expect(buttons[1]!.getAttribute("style")).toContain("translate:12px 3px");
  await act(async () => { expect(await workbenchProps!.onHistoryCommand("undo")).toBe(true); });
  expect(htmlSource).toBe(before);
});
