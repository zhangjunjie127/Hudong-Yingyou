// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { NodePlayerDefinition } from "../src/shared/playable-player-protocol.js";
import { isStoryDownloadFormat } from "../src/shared/story-download-formats.js";
import { demoClips, demoOutputSize, demoRoute, demoSourceFrames, writeDemoButtonSound } from "../src/renderer/demo-route.js";
import { BUTTON_SOUNDS, BUTTON_SOUND_RATE, buttonSoundSamples } from "../src/shared/playable-button-sound.js";
import { createNodeGraphFixture } from "./playable-fixture.js";

function story(menu: string, lobby = "", archive = ""): NodePlayerDefinition {
  const graph = createNodeGraphFixture();
  const nodes = Object.fromEntries([menu, lobby, archive].map((html, i) => {
    const id = graph.nodes[i]!.id;
    return [id, { id, html, css: "", javascript: "", inputs: [] }];
  }));
  return { version: 1, graph, compiled: { version: 1, nodes }, graphSignature: "test" };
}

const swipe = `<button data-signal="inspect" data-putenggame-motion="swipe-button"
  data-putenggame-motion-mode="interactive" data-putenggame-motion-duration="1"
  data-putenggame-motion-timeout="start" data-putenggame-motion-interaction="swipe-right"
  style="--putenggame-appear-at: 1500ms; --putenggame-disappear-at: 2s">Go</button>`;

describe("MP4 walkthrough", () => {
  it("keeps the built-in tones distinct and aligned with presses across audio blocks", () => {
    const rate = BUTTON_SOUND_RATE;
    const tones = BUTTON_SOUNDS.map(buttonSoundSamples);
    expect(new Set(tones.map((pcm) => pcm[100])).size).toBe(tones.length);
    for (const pcm of tones) {
      expect(pcm.some((value) => Math.abs(value) > 0.1)).toBe(true);
      expect(pcm.every((value) => Math.abs(value) < 1)).toBe(true);
    }
    const game = story(swipe.replace("<button", '<button data-putenggame-button-sound="confirm"'));
    const action = demoRoute(game)[0]!.exit!;
    expect(action.buttonSound).toBe("confirm");
    const full = new Float32Array(rate * 2);
    writeDemoButtonSound(action, 0, full);
    expect(full.slice(0, rate * 0.55).every((sample) => sample === 0)).toBe(true);
    expect(full.slice(rate * 0.55).some((sample) => sample !== 0)).toBe(true);
    const partial = new Float32Array(rate);
    writeDemoButtonSound(action, rate * 0.6, partial);
    expect(partial.every((v, i) => v === full[i + rate * 0.6])).toBe(true);
    const muted = new Float32Array(rate);
    writeDemoButtonSound({ ...action, buttonSound: undefined }, 0, muted);
    expect(muted.every((sample) => sample === 0)).toBe(true);
  });

  it("keeps the sharpest visible movie resolution while preserving the scene framing", () => {
    const scene = { width: 1280, height: 720 };
    expect(demoOutputSize(scene, [scene, { width: 2560, height: 1440 }, { width: 1920, height: 1080 }]))
      .toEqual({ width: 2560, height: 1440 });
    expect(demoOutputSize(scene, [{ width: 1080, height: 1920 }])).toEqual(scene);
    expect(demoOutputSize({ width: 721, height: 1281 }, [])).toEqual({ width: 722, height: 1282 });
  });

  it("does not round a movie's end or a choice cut to the animation frame rate", () => {
    const segment = demoRoute(story(swipe))[0]!;
    const [lead] = demoClips(segment, 96.56);
    expect(lead.duration).toBe(1.95);
    const [movie] = demoClips({ ...segment, exit: undefined }, 96.56);
    expect(movie.duration).toBe(96.56);
  });

  it.each([24, 25, 30, 30000 / 1001])("presents every %s fps movie frame once at its own time", async (fps) => {
    const count = Math.round(8 * fps);
    const samples = Array.from({ length: count }, (_, i) => ({ timestamp: 1 + i / fps, close() {} }));
    let index = 0;
    for await (const frame of demoSourceFrames(samples, 1, count / fps)) {
      expect(frame.sample).toBe(samples[index]);
      expect(frame.elapsed).toBeCloseTo(index / fps, 8);
      expect(frame.duration).toBeCloseTo(1 / fps, 8);
      index++;
    }
    expect(index).toBe(count);
  });

  it("clips partial frames around an interaction without flattening variable timestamps", async () => {
    const closed: number[] = [];
    const samples = [0, 0.04, 0.12, 0.15].map((timestamp) => ({ timestamp, close: () => closed.push(timestamp) }));
    const times = [];
    for await (const frame of demoSourceFrames(samples, 0.015, 0.135)) {
      times.push([Math.round(frame.elapsed * 1000), Math.round(frame.duration * 1000)]);
    }
    expect(times).toEqual([[0, 25], [25, 80], [105, 30]]);
    expect(closed).toEqual([0, 0.04, 0.12, 0.15]);
  });

  it("releases the current and queued video frames on cancellation", async () => {
    const closed: number[] = [];
    const samples = [0, 0.04, 0.08].map((timestamp) => ({ timestamp, close: () => closed.push(timestamp) }));
    for await (const frame of demoSourceFrames(samples, 0, 0.12)) {
      expect(frame.elapsed).toBe(0);
      break;
    }
    expect(closed).toEqual([0, 0.04]);
  });

  it("keeps MP4 out of the daemon's ZIP format list", () => {
    expect(isStoryDownloadFormat("demo-video")).toBe(false);
    expect(isStoryDownloadFormat("web-playtest")).toBe(true);
  });

  it("operates distinct buttons wired to one exit before following the shared destination", () => {
    const game = story('<button data-signal="inspect">A</button><button data-signal="inspect">B</button>');
    game.graph.edges = game.graph.edges.filter((e) => e.id === "inspect-archive");
    const route = demoRoute(game);
    expect(route.map((s) => [s.node.id, s.exit?.label])).toEqual([
      ["menu", "A"], ["menu", "B"], ["archive", undefined],
    ]);
  });

  it("shows the failed swipe even when its route is longer and plays the shared ending only once", () => {
    const game = story(swipe);
    game.graph.edges.reverse();
    const before = JSON.stringify(game);
    const route = demoRoute(game);
    expect(route.map((s) => s.node.id)).toEqual(["menu", "lobby", "menu", "archive"]);
    expect(route[0]!.exit).toMatchObject({ gesture: "swipe", failed: true, start: 1.5, end: 2 });
    expect(route[2]!.exit).toMatchObject({ gesture: "swipe", failed: false });
    const first = demoClips(route[0]!, 95);
    const revisit = demoClips(route[2]!, 95);
    expect(first[0]!.moving).toBe(true);
    expect(first[1]!.time).toBeGreaterThanOrEqual(1.5);
    expect(first[1]!.time).toBeLessThan(2);
    expect(revisit).toHaveLength(1);
    expect(revisit[0]!.moving).toBe(false);
    expect(revisit[0]!.time).toBe(first[1]!.time);
    expect(JSON.stringify(game)).toBe(before);
  });

  it("performs a terminal Back after the movie ends and does not chase menu navigation or loops", () => {
    const game = story(
      `<button data-putenggame-button-action="continue">Continue</button>
       <button data-signal="start">Start</button><button data-signal="inspect">Inspect</button>`,
      `<button data-signal="home">Home</button>`,
      `<button data-putenggame-button-action="back" style="--putenggame-disappear-at: 2s">Back</button>`,
    );
    game.graph.edges.find((e) => e.id === "lobby-archive")!.targetNodeId = "menu";
    game.graph.nodes[0]!.signals[1]!.label = "错误";
    const route = demoRoute(game);
    expect(route.map((s) => s.node.id)).toEqual(["menu", "archive", "menu", "lobby"]);
    expect(route[0]!.local).toEqual([]);
    expect(route[0]!.exit?.label).toBe("Inspect");
    expect(route[3]!.local).toEqual([]);
    expect(demoClips(route[1]!, 12.5).at(-1)).toMatchObject({
      time: 12.5, action: { back: true }, moving: false,
    });
  });

  it("keeps in-scene operations, ignores disconnected nodes and preserves the full hold", () => {
    const game = story(`<main data-putenggame-no-input-mode="wait">
      <button data-putenggame-motion="hold-charge" data-putenggame-motion-mode="interactive"
        data-putenggame-motion-duration="2.4" data-signal="hold">Charge</button>
      <button disabled>Disabled</button>
      <button data-signal="inspect" style="--putenggame-appear-at: 3s">Next</button></main>`);
    game.graph.edges = game.graph.edges.filter((e) => e.id === "inspect-archive");
    const route = demoRoute(game);
    expect(route.map((s) => s.node.id)).toEqual(["menu", "archive"]);
    expect(route[0]!.local).toMatchObject([{ gesture: "hold", duration: 2.4 }]);
    const clips = demoClips(route[0]!, 20);
    expect(clips[1]!.duration).toBeGreaterThan(2.4);
    expect(clips.at(-1)!.time).toBe(3.6);
  });
});
