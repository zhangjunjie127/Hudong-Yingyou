// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { NodePlayerDefinition } from "../src/shared/playable-player-protocol.js";
import {
  createMemoryStorage,
  NodePlayer,
} from "../src/renderer/playable-player.js";
import { t } from "../src/renderer/i18n.js";
import { stubPlayerFontRequests } from "./playable-player-font-fixture.js";

const definition: NodePlayerDefinition = {
  version: 1,
  graph: {
    version: 1,
    title: "Settings test",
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
  graphSignature: "settings-test",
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

let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;
let storage: Storage;

beforeEach(() => {
  stubPlayerFontRequests();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  storage = createMemoryStorage();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("grants fullscreen and autoplay to the sandboxed player without broadening its sandbox", async () => {
  await act(async () =>
    root.render(
      <NodePlayer
        definition={definition}
        assets={{}}
        onLoadAssets={async () => ({ assets: {} })}
        saveKey="fullscreen-permission-test"
        storage={storage}
        frameUrl="about:blank"
      />,
    ),
  );

  const iframe = container.querySelector<HTMLIFrameElement>("iframe")!;
  expect(iframe.getAttribute("sandbox")).toBe("allow-scripts");
  expect(iframe.getAttribute("allow")).toBe("fullscreen; autoplay");
  expect(iframe.hasAttribute("allowfullscreen")).toBe(true);
});

it("clears retired seen-scene storage and no longer exchanges it with the sandbox", async () => {
  const saveKey = "retired-seen-record";
  const seenKey = `${saveKey}:seen`;
  storage.setItem(
    seenKey,
    JSON.stringify({ version: 1, nodes: { start: "2026-10-01" }, edges: {} }),
  );
  await act(async () =>
    root.render(
      <NodePlayer
        definition={definition}
        assets={{}}
        saveKey={saveKey}
        storage={storage}
        frameUrl="about:blank"
      />,
    ),
  );

  const iframe = container.querySelector<HTMLIFrameElement>("iframe")!;
  const messages: Record<string, unknown>[] = [];
  Object.defineProperty(iframe.contentWindow!, "postMessage", {
    configurable: true,
    value: (message: Record<string, unknown>) => messages.push(message),
  });
  await act(async () => {
    iframe.dispatchEvent(new Event("load"));
    await Promise.resolve();
  });

  const init = messages.find(
    (message) => message.kind === "putenggame:playable:init",
  )!;
  expect(init).not.toHaveProperty("seen");
  expect(storage.getItem(seenKey)).toBeNull();

  await act(async () =>
    window.dispatchEvent(
      new MessageEvent("message", {
        data: {
          kind: "putenggame:playable:seen",
          instanceId: init.instanceId,
          seen: { version: 1, nodes: { start: "2026-10-01" }, edges: {} },
        },
      }),
    ),
  );
  expect(storage.getItem(seenKey)).toBeNull();
});

it("removes scene-level buttons while keeping player settings in the pause menu", async () => {
  const legacyDefinition = {
    ...definition,
    graph: {
      ...definition.graph,
      settingsButton: { x: 0.8, y: 0.1 },
      returnButton: { x: 0.2, y: 0.1, size: 42 },
    },
  } as unknown as NodePlayerDefinition;
  await act(async () =>
    root.render(
      <NodePlayer
        definition={legacyDefinition}
        assets={{}}
        saveKey="scene-controls-removed"
        storage={storage}
        frameUrl="about:blank"
        showPauseMenu
      />,
    ),
  );

  const iframe = container.querySelector<HTMLIFrameElement>("iframe")!;
  const messages: Record<string, unknown>[] = [];
  Object.defineProperty(iframe.contentWindow!, "postMessage", {
    configurable: true,
    value: (message: Record<string, unknown>) => messages.push(message),
  });
  await act(async () => {
    iframe.dispatchEvent(new Event("load"));
    await Promise.resolve();
  });
  const instanceId = messages.find(
    (message) => message.kind === "putenggame:playable:init",
  )!.instanceId as string;
  await act(async () =>
    window.dispatchEvent(
      new MessageEvent("message", {
        data: {
          kind: "putenggame:playable:snapshot",
          instanceId,
          snapshot: {
            status: "running",
            policy: "published",
            currentNodeId: "game",
            backStack: ["start"],
            state: {},
            recentSignals: [],
            reports: [],
            stateAccess: {},
            errors: [],
            save: { present: false },
          },
        },
      }),
    ),
  );

  expect(
    container.querySelector(".playable-player-settings-trigger"),
  ).toBeNull();
  expect(
    container.querySelector(".playable-player-return-trigger"),
  ).toBeNull();

  const pauseMenuButton = container.querySelector<HTMLButtonElement>(
    ".playable-player-pause-menu-trigger",
  )!;
  expect(pauseMenuButton).not.toBeNull();
  await act(async () => pauseMenuButton.click());
  const settingsItem = [
    ...container.querySelectorAll<HTMLButtonElement>(
      ".playable-pause-menu-item",
    ),
  ].find((button) => button.textContent?.includes(t("pauseMenu.settings")))!;
  await act(async () => settingsItem.click());
  expect(container.querySelector(".playable-game-settings-dialog")).not.toBeNull();

  const musicEnabled = container.querySelector<HTMLInputElement>(
    '.playable-game-settings-dialog input[type="checkbox"]',
  )!;
  await act(async () => musicEnabled.click());
  expect(messages.at(-1)).toMatchObject({
    kind: "putenggame:playable:settings-command",
    instanceId,
    action: "patch",
    settings: { musicEnabled: false },
  });
});

it("keeps the pause menu accessible with Escape while its settings are open", async () => {
  await act(async () =>
    root.render(
      <NodePlayer
        definition={definition}
        assets={{}}
        saveKey="pause-menu-test"
        storage={storage}
        frameUrl="about:blank"
        showPauseMenu
      />,
    ),
  );

  const iframe = container.querySelector<HTMLIFrameElement>("iframe")!;
  const messages: Record<string, unknown>[] = [];
  Object.defineProperty(iframe.contentWindow!, "postMessage", {
    configurable: true,
    value: (message: Record<string, unknown>) => messages.push(message),
  });
  await act(async () => {
    iframe.dispatchEvent(new Event("load"));
    await Promise.resolve();
  });
  const init = messages.find(
    (message) => message.kind === "putenggame:playable:init",
  )!;
  expect(init.pauseMenuEnabled).toBe(true);

  // A paused playhead must not leave the whole runtime frozen after Escape.
  await act(async () => {
    window.dispatchEvent(new MessageEvent("message", {
      data: {
        kind: "putenggame:playable:media-state",
        instanceId: init.instanceId,
        state: { currentTime: 5, duration: 30, paused: true },
      },
    }));
  });
  await act(async () =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(container.querySelector(".playable-pause-menu")).not.toBeNull();
  const settingsItem = [
    ...container.querySelectorAll<HTMLButtonElement>(
      ".playable-pause-menu-item",
    ),
  ].find((button) => button.textContent?.includes(t("pauseMenu.settings")))!;
  await act(async () => settingsItem.click());
  expect(container.querySelector(".playable-game-settings-dialog")).not.toBeNull();

  await act(async () =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(container.querySelector(".playable-game-settings-dialog")).toBeNull();
  expect(container.querySelector(".playable-pause-menu")).not.toBeNull();

  await act(async () =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(container.querySelector(".playable-pause-menu")).toBeNull();
  expect(messages.at(-1)).toMatchObject({
    kind: "putenggame:playable:settings-command",
    instanceId: init.instanceId,
    action: "resume",
  });
});

it("updates the global font without restarting the preview iframe", async () => {
  await act(async () =>
    root.render(
      <NodePlayer
        definition={definition}
        assets={{}}
        saveKey="global-font-test"
        storage={storage}
        frameUrl="about:blank"
      />,
    ),
  );
  const iframe = container.querySelector<HTMLIFrameElement>("iframe")!;
  const messages: Record<string, unknown>[] = [];
  Object.defineProperty(iframe.contentWindow!, "postMessage", {
    configurable: true,
    value: (message: Record<string, unknown>) => messages.push(message),
  });
  await act(async () => {
    iframe.dispatchEvent(new Event("load"));
    await Promise.resolve();
  });
  const init = messages.find(
    (message) => message.kind === "putenggame:playable:init",
  )!;
  await act(async () =>
    window.dispatchEvent(
      new MessageEvent("message", {
        data: {
          kind: "putenggame:playable:snapshot",
          instanceId: init.instanceId,
          snapshot: {
            status: "running",
            policy: "published",
            currentNodeId: "start",
            backStack: [],
            state: {},
            recentSignals: [],
            reports: [],
            stateAccess: {},
            errors: [],
            save: { present: false },
          },
        },
      }),
    ),
  );

  const updatedDefinition: NodePlayerDefinition = {
    ...definition,
    graph: { ...definition.graph, globalFontFamily: "Example UI" },
  };
  await act(async () =>
    root.render(
      <NodePlayer
        definition={updatedDefinition}
        assets={{}}
        saveKey="global-font-test"
        storage={storage}
        frameUrl="about:blank"
      />,
    ),
  );

  expect(container.querySelector("iframe")).toBe(iframe);
  expect(
    messages.filter((message) => message.kind === "putenggame:playable:init"),
  ).toHaveLength(1);
  expect(messages).toContainEqual(
    expect.objectContaining({
      kind: "putenggame:playable:global-font",
      family: "Example UI",
    }),
  );
});
