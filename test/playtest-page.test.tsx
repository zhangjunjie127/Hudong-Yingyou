// @vitest-environment happy-dom
import path from "node:path";
import { act, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_BACKDROP_OVERLAY } from "../src/shared/playable-backdrop.js";
import type { NodePlayerDefinition } from "../src/shared/playable-player-protocol.js";
import type { NodeRuntimeSnapshot } from "../src/shared/playable-runtime.js";
import type { ProjectShell } from "../src/renderer/project-shell.js";
import type { NodePlayerProps } from "../src/renderer/playable-player.js";
import { createNodeGraphFixture } from "./playable-fixture.js";

const getNodeRuntime = vi.fn();
const loadPlayableAssets = vi.fn();
let loadScene: NonNullable<NodePlayerProps["onLoadAssets"]>;
const listProjectActivity = vi.fn(async () => ({
  activity: [] as { projectId: string; status: "running" | "cancelling" }[],
  names: [],
}));
let previewCss: string[];
let chat: NonNullable<Parameters<typeof ProjectShell>[0]["playtest"]>;

vi.doMock(path.resolve("src/renderer/api.ts"), async (original) => ({
  ...(await original<typeof import("../src/renderer/api.js")>()),
  getNodeRuntime,
  listProjectActivity,
}));
vi.doMock(path.resolve("src/renderer/playable-assets.ts"), () => ({
  loadPlayableAssets,
}));
vi.doMock(path.resolve("src/renderer/project-shell.tsx"), () => ({
  ProjectShell: ({ playtest }: Parameters<typeof ProjectShell>[0]) => {
    chat = playtest!;
    return <div data-testid="chat">{playtest?.surface?.context.label}</div>;
  },
}));
vi.doMock(path.resolve("src/renderer/playable-player.tsx"), () => ({
  createMemoryStorage: () => window.localStorage,
  NodePlayer: ({
    definition,
    showPlaybackControls,
    onLoadAssets,
    onSnapshot,
    onDiagnostic,
  }: {
    definition: NodePlayerDefinition;
    showPlaybackControls?: boolean;
    onLoadAssets: NonNullable<NodePlayerProps["onLoadAssets"]>;
    onSnapshot: (value: NodeRuntimeSnapshot) => void;
    onDiagnostic: (message: string) => void;
  }) => {
    loadScene = onLoadAssets;
    previewCss = Object.values(definition.compiled.nodes).map((scene) => scene.css);
    const [node, setNode] = useState("menu");
    useEffect(() => {
      onSnapshot({
        status: "running",
        policy: "follow",
        currentNodeId: node,
        backStack: [],
        state: {},
        recentSignals: [],
        reports: [],
        stateAccess: {},
        errors: [],
        save: { present: true },
      });
    }, [node, onSnapshot]);
    return (
      <div data-testid="player" data-node={node} data-timeline={showPlaybackControls}>
        {definition.graph.title}
        <button onClick={() => setNode("lobby")}>Go to lobby</button>
        <button onClick={() => onDiagnostic("A test error")}>
          Trigger error
        </button>
      </div>
    );
  },
}));

const { PlaytestPage } = await import("../src/renderer/playtest.js");
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const button = (label: string) =>
  [...container.querySelectorAll("button")].find(
    (item) =>
      (item.getAttribute("aria-label") ?? item.textContent?.trim()) === label,
  )!;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  getNodeRuntime.mockReset();
  loadPlayableAssets.mockReset().mockResolvedValue({});
  listProjectActivity
    .mockReset()
    .mockResolvedValue({ activity: [], names: [] });
});

it("removes only the built-in film effect from all scenes in the Playtest window", async () => {
  const stock = DEFAULT_BACKDROP_OVERLAY.replace("ellipse at center,", "ellipse at center,\n  ");
  const custom = stock.replace("transparent 45%", "transparent 70%");
  const caption = ".caption { color: white; }";
  getNodeRuntime.mockResolvedValue({
    available: true,
    definition: {
      graph: createNodeGraphFixture(),
      compiled: {
        nodes: {
          menu: { css: `${stock}\n${caption}` },
          lobby: { css: `${stock}\n${custom}` },
        },
      },
    },
  });
  await act(async () =>
    root.render(<PlaytestPage projectId="project" conversationId="conversation" />),
  );
  await settle();
  expect(previewCss.map((css) => css.trim())).toEqual([caption, custom]);
});

it("can play the opening Scene even when another branch has missing media", async () => {
  const graph = createNodeGraphFixture();
  getNodeRuntime.mockResolvedValue({
    available: true,
    definition: { graph, compiled: { nodes: {} } },
  });
  loadPlayableAssets.mockImplementation(async (_project, _graph, _cache, ids?: string[]) => {
    if (!ids || ids.includes("theme")) throw new Error("Missing theme");
    return { background: new Blob(["opening"]) };
  });
  await act(async () => root.render(<PlaytestPage projectId="project" />));
  await settle();
  expect(container.querySelector('[data-testid="player"]')).not.toBeNull();
  expect(loadPlayableAssets).not.toHaveBeenCalled();
  const signal = new AbortController().signal;
  const first = await loadScene(["background"], signal, "menu");
  expect(await first.assets.background!.text()).toBe("opening");
  await expect(loadScene(["theme"], signal, "lobby")).rejects.toThrow(/Scene.*Missing theme/);
});

it("does not reload while another conversation is changing the project", async () => {
  getNodeRuntime.mockResolvedValue({
    available: true,
    definition: { graph: createNodeGraphFixture(), compiled: { nodes: {} } },
  });
  await act(async () =>
    root.render(
      <PlaytestPage projectId="project" conversationId="conversation" />,
    ),
  );
  await settle();
  listProjectActivity.mockResolvedValueOnce({
    activity: [{ projectId: "project", status: "running" }],
    names: [],
  });
  await act(async () => button("Update preview").click());
  await settle();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "Wait for the AI to finish",
  );
  expect(getNodeRuntime).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[data-testid="player"]')).not.toBeNull();
});

it("puts a playtest error into the adjacent conversation as a draft", async () => {
  getNodeRuntime.mockResolvedValue({
    available: true,
    definition: { graph: createNodeGraphFixture(), compiled: { nodes: {} } },
  });
  await act(async () =>
    root.render(
      <PlaytestPage projectId="project" conversationId="conversation" />,
    ),
  );
  await settle();
  await act(async () => button("Trigger error").click());
  await act(async () => button("Ask AI to fix").click());
  expect(chat.request?.text).toContain("A test error");
  expect(chat.request?.text).toContain("Main menu");
  expect(container.textContent).toContain("Added to the chat");
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("keeps the running scene through rotation and failed updates, then loads changes without clearing the save", async () => {
  const graph = createNodeGraphFixture();
  graph.viewport = { width: 390, height: 844 };
  const first = { available: true, definition: { graph, compiled: { nodes: {} } } };
  const next = {
    available: true,
    definition: { graph: { ...graph, title: "Updated story" }, compiled: { nodes: {} } },
  };
  getNodeRuntime
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(new Error("Cannot build"))
    .mockResolvedValueOnce(next);
  window.localStorage.setItem(
    "putenggame:playable:project:project",
    "saved-game",
  );
  await act(async () =>
    root.render(
      <PlaytestPage projectId="project" conversationId="conversation" />,
    ),
  );
  await settle();
  expect(container.querySelector('[data-testid="player"]')?.getAttribute("data-timeline")).toBe("true");
  expect(chat.surface?.context.text).toContain("Playtest preview");
  expect(chat.surface?.references.map((reference) => reference.path)).toContain(
    "nodes/menu/index.html",
  );

  await act(async () => button("Go to lobby").click());
  expect(chat.surface?.context.label).toBe("Lobby");
  await act(async () => button("Rotate phone").click());
  expect(
    container.querySelector(".playtest-phone.is-landscape"),
  ).not.toBeNull();
  expect(
    container
      .querySelector('[data-testid="player"]')
      ?.getAttribute("data-node"),
  ).toBe("lobby");

  await act(async () => {
    chat.onChanges();
    chat.onBusyChange(true);
  });
  expect(button("Update preview").disabled).toBe(true);
  await act(async () => chat.onBusyChange(false));
  await act(async () => button("Update preview").click());
  await settle();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "Cannot build",
  );
  expect(
    container
      .querySelector('[data-testid="player"]')
      ?.getAttribute("data-node"),
  ).toBe("lobby");
  expect(
    window.localStorage.getItem("putenggame:playable:project:project"),
  ).toBe("saved-game");

  await act(async () => button("Update preview").click());
  await settle();
  expect(
    container.querySelector('[data-testid="player"]')?.textContent,
  ).toContain("Updated story");
  expect(
    container
      .querySelector('[data-testid="player"]')
      ?.getAttribute("data-node"),
  ).toBe("menu");
  expect(
    window.localStorage.getItem("putenggame:playable:project:project"),
  ).toBe("saved-game");
});
