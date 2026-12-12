import { describe, expect, it } from "vitest";
import {
  addPlayableGraphAsset,
  addPlayableNodeAsset,
  deletePlayableButtonSignals,
  deletePlayableSignal,
  describePlayableValue,
  mergePlayableAffectionSignals,
  removeOrphanedPlayableButtonSignals,
  repairPlayableSwipeOutcomeSignals,
  restorePlayableBackdropDeclaration,
  playableAssetId,
  playableAssetType,
  playableRuntimeKey,
  playableThumbnailHash,
  removePlayableNodeAsset,
  renamePlayableSignal,
  playableEdgeId,
  setPlayableSignalLabel,
  setPlayableSignalRole,
  togglePlayableButtonSignalRole,
} from "../src/shared/playable-editor.js";
import { rebasePlayableCodebase, samePlayableGraph, type NodeCodebase } from "../src/shared/playable-codebase.js";
import type { NodePlayerDefinition } from "../src/shared/playable-player-protocol.js";
import { createNodeGraphFixture } from "./playable-fixture.js";

describe("Playable editor graph changes", () => {
  it("renames a Signal and preserves its connected Edge", () => {
    const graph = createNodeGraphFixture();
    const renamed = renamePlayableSignal(graph, "menu", "start", "begin");

    expect(renamed.nodes.find((node) => node.id === "menu")?.signals)
      .toContainEqual({ id: "begin", label: "Start" });
    expect(renamed.edges.find((edge) => edge.source.nodeId === "menu")?.source.signal)
      .toBe("begin");
    expect(graph.nodes.find((node) => node.id === "menu")?.signals)
      .toContainEqual({ id: "start", label: "Start" });
  });

  it("removes an Edge only when its Signal is explicitly deleted", () => {
    const graph = createNodeGraphFixture();
    const updated = deletePlayableSignal(graph, "menu", "start");

    expect(updated.nodes.find((node) => node.id === "menu")?.signals).not.toContainEqual(
      expect.objectContaining({ id: "start" }),
    );
    expect(updated.edges.some((edge) => edge.source.nodeId === "menu" && edge.source.signal === "start"))
      .toBe(false);
  });

  it("removes only deleted generated-button exits and their connections", () => {
    const graph = createNodeGraphFixture();
    graph.nodes[0]!.signals.push(
      { id: "button-1", label: "New button" },
      { id: "button-1-failure", label: "New button failed" },
      { id: "button-2", label: "Another button" },
    );
    graph.edges.push(
      {
        id: "menu-button-1",
        source: { nodeId: "menu", signal: "button-1" },
        targetNodeId: "lobby",
        mode: "push",
      },
      {
        id: "menu-button-2",
        source: { nodeId: "menu", signal: "button-2" },
        targetNodeId: "archive",
        mode: "push",
      },
    );

    const repaired = removeOrphanedPlayableButtonSignals(
      graph,
      "menu",
      '<main><button data-signal="button-1" data-putenggame-motion-timeout="button-1-failure">Keep</button></main>',
    );

    expect(
      repaired.nodes[0]!.signals.map((signal) => signal.id),
    ).toEqual(["start", "inspect", "button-1", "button-1-failure"]);
    expect(repaired.edges.some((edge) => edge.id === "menu-button-1")).toBe(
      true,
    );
    expect(repaired.edges.some((edge) => edge.id === "menu-button-2")).toBe(
      false,
    );
    expect(graph.nodes[0]!.signals).toHaveLength(5);

    const withoutFailureLogic = removeOrphanedPlayableButtonSignals(
      graph,
      "menu",
      '<main><button data-signal="button-1">Keep</button></main>',
    );
    expect(
      withoutFailureLogic.nodes[0]!.signals.map((signal) => signal.id),
    ).not.toContain("button-1-failure");
  });

  it("removes a generated button's success and failure exits together", () => {
    const graph = createNodeGraphFixture();
    graph.nodes[0]!.signals.push(
      { id: "button-1", label: "Charge" },
      { id: "button-1-failure", label: "Charge failed" },
    );
    graph.edges.push(
      {
        id: "menu-button-1",
        source: { nodeId: "menu", signal: "button-1" },
        targetNodeId: "lobby",
        mode: "push",
      },
      {
        id: "menu-button-1-failure",
        source: { nodeId: "menu", signal: "button-1-failure" },
        targetNodeId: "archive",
        mode: "push",
      },
    );

    const updated = deletePlayableButtonSignals(graph, "menu", "button-1");
    expect(updated.nodes[0]!.signals.map((signal) => signal.id)).toEqual([
      "start",
      "inspect",
    ]);
    expect(updated.edges.map((edge) => edge.id)).not.toContain(
      "menu-button-1-failure",
    );
  });

  it("removes an orphaned failure exit from a button without a numbered signal", () => {
    const graph = createNodeGraphFixture();
    graph.nodes[0]!.signals.push({
      id: "button-failure",
      label: "Continue game",
    });

    const repaired = removeOrphanedPlayableButtonSignals(
      graph,
      "menu",
      '<main><button data-putenggame-button-action="continue">Continue</button></main>',
    );

    expect(
      repaired.nodes[0]!.signals.map((signal) => signal.id),
    ).not.toContain("button-failure");
  });

  it("restores generated button exits that exist in HTML but not in the graph", () => {
    const graph = createNodeGraphFixture();
    const repaired = removeOrphanedPlayableButtonSignals(
      graph,
      "menu",
      '<main><button data-signal="button-1" data-putenggame-motion-timeout="button-1-failure">Continue</button></main>',
    );

    expect(repaired.nodes[0]!.signals).toEqual([
      { id: "start", label: "Start" },
      { id: "inspect", label: "Inspect archive" },
      { id: "button-1", label: "按钮" },
      { id: "button-1-failure", label: "按钮失败" },
    ]);
    expect(graph.nodes[0]!.signals).toHaveLength(2);
  });

  it("repairs swipe outcomes that were hidden as in-scene interactions", () => {
    const graph = createNodeGraphFixture();
    graph.nodes[0]!.signals.push(
      { id: "button-1", label: "正确", role: "interaction" },
      { id: "button-1-failure", label: "错误", role: "interaction" },
    );

    const repaired = repairPlayableSwipeOutcomeSignals(
      graph,
      "menu",
      '<button data-putenggame-motion="swipe-button" data-signal="button-1" data-putenggame-motion-timeout="button-1-failure"></button>',
    );

    expect(
      repaired.nodes[0]!.signals.filter((signal) =>
        signal.id.startsWith("button-1"),
      ),
    ).toEqual([
      { id: "button-1", label: "正确" },
      { id: "button-1-failure", label: "错误" },
    ]);
    expect(graph.nodes[0]!.signals.at(-1)?.role).toBe("interaction");
  });

  it("restores a missing swipe failure output from the button markup", () => {
    const graph = createNodeGraphFixture();
    graph.nodes[0]!.signals.push({
      id: "button-1",
      label: "正确",
      role: "interaction",
    });

    const repaired = repairPlayableSwipeOutcomeSignals(
      graph,
      "menu",
      '<button data-putenggame-motion="swipe-button" data-signal="button-1" data-putenggame-motion-timeout="button-1-failure"></button>',
    );

    expect(
      repaired.nodes[0]!.signals.filter((signal) =>
        signal.id.startsWith("button-1"),
      ),
    ).toEqual([
      { id: "button-1", label: "正确" },
      { id: "button-1-failure", label: "错误" },
    ]);
  });

  it("relabels a Signal without touching its ID or Edge", () => {
    const graph = createNodeGraphFixture();
    const updated = setPlayableSignalLabel(graph, "menu", "start", "  Begin  ");

    expect(updated.nodes[0]!.signals[0]).toEqual({ id: "start", label: "Begin" });
    expect(updated.edges).toEqual(graph.edges);
    expect(setPlayableSignalLabel(graph, "menu", "start", "   ")).toBe(graph);
  });

  it("derives readable, unique Asset IDs", () => {
    expect(playableAssetId("Rainy Street.PNG", new Set())).toBe("rainy-street");
    expect(playableAssetId("_bg.webp", new Set(["bg"]))).toBe("bg-2");
    expect(playableAssetId("???.mp3", new Set())).toBe("asset");
    expect(playableAssetType("image/webp")).toBe("image");
    expect(playableAssetType("audio")).toBe("audio");
    expect(playableAssetType("model")).toBeUndefined();
  });

  it("declares a Library Asset once and adds it to the Node", () => {
    const graph = createNodeGraphFixture();
    const added = addPlayableNodeAsset(graph, "lobby", {
      name: "Door.png",
      type: "image",
      source: { kind: "library", assetId: "library-door" },
    });

    expect(added.assetId).toBe("door");
    expect(added.graph.assets.door).toEqual({ type: "image", source: { kind: "library", assetId: "library-door" } });
    expect(added.graph.nodes.find((node) => node.id === "lobby")?.assets).toEqual(["theme", "door"]);

    const reused = addPlayableNodeAsset(added.graph, "archive", {
      name: "theme.mp3",
      type: "audio",
      source: { kind: "library", assetId: "library-theme" },
    });
    expect(reused.assetId).toBe("theme");
    expect(Object.keys(reused.graph.assets)).toEqual(["background", "theme", "door"]);
    expect(graph.nodes.find((node) => node.id === "lobby")?.assets).toEqual(["theme"]);
  });

  it("restores only the single typed background on its own scene", () => {
    const graph = createNodeGraphFixture();
    const id = "2-1-2-3";
    graph.assets[id] = { type: "video", source: { kind: "library", assetId: "existing-video" } };
    const tag = `<div data-media="backdrop" data-asset="${id}" data-type="video"></div>`;
    const repaired = restorePlayableBackdropDeclaration(graph, "lobby", tag);
    expect(repaired.nodes.find(node => node.id === "lobby")?.assets).toEqual(["theme", id]);
    expect(repaired.nodes.find(node => node.id === "archive")).toBe(graph.nodes.find(node => node.id === "archive"));
    expect(restorePlayableBackdropDeclaration(repaired, "lobby", tag)).toBe(repaired);
    for (const html of [tag + tag, tag.replace("video", "image"), tag.replace(id, "unknown")]) {
      expect(restorePlayableBackdropDeclaration(graph, "lobby", html)).toBe(graph);
    }
  });

  it("declares a graph-wide Asset without adding it to a Scene", () => {
    const graph = createNodeGraphFixture();
    const added = addPlayableGraphAsset(graph, {
      name: "settings.png",
      type: "image",
      source: { kind: "library", assetId: "library-settings" },
    });
    expect(added.assetId).toBe("settings");
    expect(added.graph.assets.settings).toEqual({
      type: "image",
      source: { kind: "library", assetId: "library-settings" },
    });
    expect(added.graph.nodes).toEqual(graph.nodes);
    expect(addPlayableGraphAsset(added.graph, {
      name: "duplicate.png",
      type: "image",
      source: { kind: "library", assetId: "library-settings" },
    })).toMatchObject({ assetId: "settings" });
  });

  it("drops an Asset from the graph only when nothing declares it", () => {
    const graph = createNodeGraphFixture();
    const removed = removePlayableNodeAsset(graph, "menu", "background");
    expect(removed.nodes[0]!.assets).toEqual([]);
    expect(removed.assets.background).toBeUndefined();

    const shared = addPlayableNodeAsset(graph, "archive", { name: "theme", ...graph.assets.theme! }).graph;
    const kept = removePlayableNodeAsset(shared, "lobby", "theme");
    expect(kept.assets.theme).toBeDefined();
    expect(removePlayableNodeAsset(graph, "lobby", "theme").assets.theme).toBeUndefined();
  });

  it("keeps the preview running across title and label edits", () => {
    const graph = createNodeGraphFixture();
    const definition = { version: 1, graph, compiled: {}, graphSignature: "a" } as unknown as NodePlayerDefinition;
    const renamed = setPlayableSignalLabel({ ...graph, title: "Renamed", nodes: graph.nodes.map((node) => ({ ...node, title: `${node.title}!` })) }, "menu", "start", "Go");

    expect(playableRuntimeKey({ ...definition, graph: renamed, graphSignature: "b" })).toBe(playableRuntimeKey(definition));
    const retargeted = { ...graph, edges: graph.edges.map((edge) => edge.source.signal === "start" ? { ...edge, targetNodeId: "archive" } : edge) };
    expect(playableRuntimeKey({ ...definition, graph: retargeted })).not.toBe(playableRuntimeKey(definition));
  });

  it("keeps the preview running when only the global font changes", () => {
    const graph = createNodeGraphFixture();
    const definition = { version: 1, graph, compiled: {}, graphSignature: "a" } as unknown as NodePlayerDefinition;

    expect(
      playableRuntimeKey({
        ...definition,
        graph: { ...graph, globalFontFamily: "Example UI" },
      }),
    ).toBe(playableRuntimeKey(definition));
  });

  it("hashes what a Node thumbnail shows", () => {
    const graph = createNodeGraphFixture();
    const surface = (id: string) => ({ id, html: `<main>${id}</main>`, css: "main {}", javascript: "export function mount() {}", inputs: [] });
    const definition = {
      version: 1,
      graph,
      compiled: { nodes: { menu: surface("menu"), lobby: surface("lobby") } },
      graphSignature: "a",
    } as unknown as NodePlayerDefinition;
    const hash = playableThumbnailHash(definition, "menu")!;

    expect(hash).toMatch(/^[0-9a-f]{14}$/);
    expect(playableThumbnailHash(definition, "archive")).toBeUndefined();
    expect(playableThumbnailHash(definition, "lobby")).not.toBe(hash);
    const renamed = { ...graph, title: "Renamed", nodes: graph.nodes.map((node) => ({ ...node, title: `${node.title}!` })) };
    expect(playableThumbnailHash({ ...definition, graph: renamed, graphSignature: "b" }, "menu")).toBe(hash);
    const edited = { ...definition, compiled: { ...definition.compiled, nodes: { ...definition.compiled.nodes, menu: { ...surface("menu"), css: "main { color: red; }" } } } };
    expect(playableThumbnailHash(edited, "menu")).not.toBe(hash);
    const otherNode = { ...definition, compiled: { ...definition.compiled, nodes: { ...definition.compiled.nodes, lobby: { ...surface("lobby"), html: "<nav>New</nav>" } } } };
    expect(playableThumbnailHash(otherNode, "menu")).toBe(hash);
    const background = { ...graph, assets: { ...graph.assets, background: { type: "image" as const, source: { kind: "workspace" as const, path: "assets/other.webp" } } } };
    expect(playableThumbnailHash({ ...definition, graph: background }, "menu")).not.toBe(hash);
    expect(playableThumbnailHash({ ...definition, graph: { ...graph, viewport: { width: 720, height: 1280 } } }, "menu")).not.toBe(hash);
  });
});

describe("Playable project editing", () => {
  it("gives new edges IDs that graph.json accepts", () => {
    expect(playableEdgeId([], "menu", "start")).toBe("menu-start");
    expect(playableEdgeId([{ id: "menu-start" }], "menu", "start")).toBe("menu-start-2");
    expect(playableEdgeId([], "archive", "missing-signal")).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
  });

  it("edits the Signals a shared component emits on the Node that shows it", () => {
    const graph = createNodeGraphFixture();
    const renamed = setPlayableSignalLabel(graph, "lobby", "home", "Menu");
    expect(renamed.nodes.find((node) => node.id === "lobby")?.signals.find((signal) => signal.id === "home")?.label).toBe("Menu");
    expect(renamed.nodes.find((node) => node.id === "archive")?.signals.find((signal) => signal.id === "home")?.label).toBe("Home");
  });

});

describe("rebasePlayableCodebase", () => {
  function codebase(): NodeCodebase {
    const graph = createNodeGraphFixture();
    return {
      graph,
      editorLayout: {
        version: 1,
        nodes: Object.fromEntries(graph.nodes.map((node, index) => [node.id, { x: index * 100, y: 0 }])),
        viewport: { x: 0, y: 0, zoom: 1 },
        view: "canvas",
      },
    };
  }

  it("keeps what the editor moved on the graph that changed on disk", () => {
    const base = codebase();
    const local = structuredClone(base);
    local.editorLayout.nodes.menu = { x: 640, y: 480 };
    local.editorLayout.viewport = { x: -200, y: 40, zoom: 0.5 };
    // The Agent renamed a Scene, removed one, and added one with its own position.
    const remote = structuredClone(base);
    const removed = remote.graph.nodes.at(-1)!;
    remote.graph.nodes = remote.graph.nodes.filter((node) => node !== removed);
    remote.graph.edges = remote.graph.edges.filter((edge) => edge.source.nodeId !== removed.id && edge.targetNodeId !== removed.id);
    delete remote.editorLayout.nodes[removed.id];
    remote.graph.nodes[0] = { ...remote.graph.nodes[0]!, title: "Renamed by the Agent" };
    remote.graph.nodes.push({ ...removed, id: "added", title: "Added by the Agent" });
    remote.editorLayout.nodes.added = { x: 900, y: 900 };
    remote.editorLayout.nodes.lobby = { x: 5, y: 5 };

    const rebased = rebasePlayableCodebase(base, local, remote);

    expect(rebased?.graph).toEqual(remote.graph);
    expect(rebased?.editorLayout).toEqual({
      ...local.editorLayout,
      nodes: { ...remote.editorLayout.nodes, menu: { x: 640, y: 480 } },
    });
  });

  it("compares graphs by what they hold, not by how the file is written", () => {
    const graph = createNodeGraphFixture();
    const reordered = JSON.parse(JSON.stringify(graph, Object.keys(flattenKeys(graph)).sort().reverse()));
    const renamed = { ...graph, title: `${graph.title}!` };

    expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(graph));
    expect(samePlayableGraph(graph, reordered)).toBe(true);
    expect(samePlayableGraph(graph, { ...graph, variables: undefined })).toBe(true);
    expect(samePlayableGraph(graph, renamed)).toBe(false);
    expect(samePlayableGraph(graph, { ...graph, nodes: graph.nodes.slice(1) })).toBe(false);
  });

  it("carries nothing when the editor changed the graph too", () => {
    const base = codebase();
    const local = structuredClone(base);
    local.graph.title = "Renamed in the editor";
    const remote = structuredClone(base);
    remote.graph.nodes[0] = { ...remote.graph.nodes[0]!, title: "Renamed by the Agent" };

    expect(rebasePlayableCodebase(base, local, remote)).toBeUndefined();
  });

  it("keeps remote layout changes when the editor only changes the graph", () => {
    const base = codebase(), local = structuredClone(base), remote = structuredClone(base);
    local.graph.title = "Local title";
    remote.editorLayout.nodes.menu = { x: 900, y: 700 };
    remote.editorLayout.viewport = { x: -40, y: 20, zoom: 0.5 };
    remote.editorLayout.view = "code";
    expect(rebasePlayableCodebase(base, local, remote)).toEqual({ graph: local.graph, editorLayout: remote.editorLayout });
  });

  it("combines independent layout changes even when the graph stays unchanged", () => {
    const base = codebase(), local = structuredClone(base), remote = structuredClone(base);
    local.editorLayout.nodes.menu = { x: 400, y: 400 };
    remote.editorLayout.nodes.lobby = { x: 900, y: 700 };
    remote.editorLayout.viewport = { x: -40, y: 20, zoom: 0.5 };
    const rebased = rebasePlayableCodebase(base, local, remote)!;
    expect(rebased.editorLayout.nodes.menu).toEqual(local.editorLayout.nodes.menu);
    expect(rebased.editorLayout.nodes.lobby).toEqual(remote.editorLayout.nodes.lobby);
    expect(rebased.editorLayout.viewport).toEqual(remote.editorLayout.viewport);
  });
});

/** Every key used anywhere in a JSON value. */
function flattenKeys(value: unknown, keys: Record<string, true> = {}): Record<string, true> {
  if (typeof value !== "object" || value === null) return keys;
  for (const [key, child] of Object.entries(value)) {
    if (!Array.isArray(value)) keys[key] = true;
    flattenKeys(child, keys);
  }
  return keys;
}

describe("describePlayableValue", () => {
  it("shows starting values in author words", () => {
    expect(describePlayableValue(true)).toBe("Yes");
    expect(describePlayableValue(false)).toBe("No");
    expect(describePlayableValue(3)).toBe("3");
    expect(describePlayableValue("")).toBe("empty");
    expect(describePlayableValue("Ada")).toBe('"Ada"');
    expect(describePlayableValue([])).toBe("empty");
    expect(describePlayableValue(["key"])).toBe("1 item");
    expect(describePlayableValue(["key", "map", "coin"])).toBe("3 items");
    expect(describePlayableValue({})).toBe("empty");
    expect(describePlayableValue({ name: "" })).toBe("1 field");
    expect(describePlayableValue(null)).toBe("nothing");
  });

  it("toggles in-scene interaction role without touching navigation signals", () => {
    const graph = createNodeGraphFixture();
    graph.nodes[0]!.signals.push(
      { id: "action-1", label: "Interact" },
      { id: "story-map", label: "Story map", role: "navigation" },
    );

    const marked = setPlayableSignalRole(graph, graph.nodes[0]!.id, "action-1", "interaction");
    expect(marked.nodes[0]!.signals.find((signal) => signal.id === "action-1")?.role).toBe("interaction");
    expect(setPlayableSignalRole(marked, graph.nodes[0]!.id, "action-1", "interaction")).toBe(marked);

    const cleared = setPlayableSignalRole(marked, graph.nodes[0]!.id, "action-1", undefined);
    expect(cleared.nodes[0]!.signals.find((signal) => signal.id === "action-1")?.role).toBeUndefined();
    expect(setPlayableSignalRole(cleared, graph.nodes[0]!.id, "story-map", "interaction")).toBe(cleared);
    expect(setPlayableSignalRole(cleared, graph.nodes[0]!.id, "story-map", undefined)).toBe(cleared);
  });

  it("preserves navigation, interaction, and unrelated manual exits when updating affection choices", () => {
    const merged = mergePlayableAffectionSignals(
      [
        { id: "old_choice_met", label: "Old" },
        { id: "manual-exit", label: "手工普通出口" },
        { id: "inspect", label: "查看名片", role: "interaction" },
        { id: "home", label: "Home", role: "navigation" },
      ],
      [{ id: "comfort_met", label: "安慰 · Threshold met" }],
      new Set(["old_choice_met", "old_choice_fallback"]),
    );
    expect(merged).toEqual([
      { id: "comfort_met", label: "安慰 · Threshold met" },
      { id: "manual-exit", label: "手工普通出口" },
      { id: "inspect", label: "查看名片", role: "interaction" },
      { id: "home", label: "Home", role: "navigation" },
    ]);
  });

  it("propagates interaction role to an unconnected auto-failure timeout signal while preserving wired failure exits", () => {
    const graph = createNodeGraphFixture();
    graph.nodes[0]!.signals.push(
      { id: "button-1", label: "Hold" },
      { id: "button-1-failure", label: "Hold失败" },
      { id: "custom-fail", label: "Custom fail" },
    );

    const toggledOn = togglePlayableButtonSignalRole(
      graph,
      graph.nodes[0]!.id,
      "button-1",
      "interaction",
      "button-1-failure",
    );
    expect(toggledOn.blocked).toBe(false);
    expect(toggledOn.graph.nodes[0]!.signals.find((s) => s.id === "button-1")?.role).toBe("interaction");
    expect(toggledOn.graph.nodes[0]!.signals.find((s) => s.id === "button-1-failure")?.role).toBe("interaction");

    const toggledOff = togglePlayableButtonSignalRole(
      toggledOn.graph,
      graph.nodes[0]!.id,
      "button-1",
      undefined,
      "button-1-failure",
    );
    expect(toggledOff.graph.nodes[0]!.signals.find((s) => s.id === "button-1")?.role).toBeUndefined();
    expect(toggledOff.graph.nodes[0]!.signals.find((s) => s.id === "button-1-failure")?.role).toBeUndefined();

    // Wired auto-failure signal stays an exit; unrelated custom-fail stays untouched.
    graph.edges.push({
      id: "e-fail",
      source: { nodeId: graph.nodes[0]!.id, signal: "button-1-failure" },
      targetNodeId: graph.nodes[1]!.id,
      mode: "replace",
    });
    const wiredFail = togglePlayableButtonSignalRole(
      graph,
      graph.nodes[0]!.id,
      "button-1",
      "interaction",
      "button-1-failure",
    );
    expect(wiredFail.graph.nodes[0]!.signals.find((s) => s.id === "button-1")?.role).toBe("interaction");
    expect(wiredFail.graph.nodes[0]!.signals.find((s) => s.id === "button-1-failure")?.role).toBeUndefined();
    expect(
      togglePlayableButtonSignalRole(graph, graph.nodes[0]!.id, "button-1", "interaction", "custom-fail")
        .graph.nodes[0]!.signals.find((s) => s.id === "custom-fail")?.role,
    ).toBeUndefined();
  });
});
