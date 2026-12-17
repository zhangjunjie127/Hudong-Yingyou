// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { inspectScenes } from "../src/renderer/project-inspection.js";
import { createNodeGraphFixture } from "./playable-fixture.js";
import { recordExits, testedExits } from "../src/renderer/story-coverage.js";
import type { NodeRuntimeSnapshot } from "../src/shared/playable-runtime.js";

it("distinguishes simulated transitions from observed exits and invalidates rewired edges", () => {
  const graph = createNodeGraphFixture();
  expect(inspectScenes(graph, {}, new Map()).simulated).toHaveLength(3);
  expect(testedExits("fixture", graph).size).toBe(0);
  recordExits("fixture", graph, { status: "running", currentNodeId: "lobby",
    recentSignals: [{ nodeId: "menu", signal: "start", edgeId: "start-game", targetNodeId: "lobby", at: "1" }] } as NodeRuntimeSnapshot);
  expect([...testedExits("fixture", graph)]).toEqual(["start-game"]);
  graph.edges[0]!.targetNodeId = "archive";
  expect(testedExits("fixture", graph).size).toBe(0);
});

it("warns below 30s without counting shared footage or modifying the playable graph", () => {
  const graph = createNodeGraphFixture();
  const saved = structuredClone(graph);
  const durations = new Map([["lobby", 29.99], ["archive", 90]]);
  const report = inspectScenes(graph, {}, durations);
  expect(report.branches).toBe(2);
  expect(report.notices.map(n => n.id)).toEqual(["lobby", "archive"]);
  expect(report.notices[0]?.text).toContain("29.99");
  durations.set("lobby", 30);
  expect(inspectScenes(graph, {}, durations).notices.map(n => n.id)).toEqual(["archive"]);
  expect(graph).toEqual(saved);
});

it("counts only footage before an early exit and flags a button beyond the end", () => {
  const graph = createNodeGraphFixture();
  const scenes = { lobby: { html: `<button data-signal="archive" style="--putenggame-appear-at: 18s">Go</button>
    <button data-signal="other" style="--putenggame-appear-at: 60s">Late</button>` } };
  const result = inspectScenes(graph, scenes, new Map([["lobby", 42]]));
  expect(result.notices.map(n => n.text)).toEqual(expect.arrayContaining([expect.stringContaining("18"), expect.stringContaining("Late")]));
  expect(inspectScenes(graph, {}, new Map()).notices[0]?.text).toMatch(/待核实|unverified/);
});
