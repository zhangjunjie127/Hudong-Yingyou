import type { NodePlayerDefinition } from "../shared/playable-player-protocol.js";
import type { PlayableNode } from "../shared/playable-nodes.js";
import { PLAYABLE_MOTION_ATTRIBUTES as attrs, parsePlayableMotionConfig, playableNoInputMode } from "../shared/playable-motion.js";
import { BUTTON_SOUND_RATE, buttonSoundSamples, type ButtonSound } from "../shared/playable-button-sound.js";
import { DEFAULT_PLAYABLE_GAME_SETTINGS } from "../shared/playable-settings.js";
import { parseDelaySeconds, parseOptionalTimingSeconds } from "../shared/playable-sandbox.js";

export const demoSelector = 'button, [role="button"], [data-signal], [data-putenggame-motion-mode="interactive"]';

export interface DemoControl {
  index: number;
  label: string;
  signal: string;
  failure?: string;
  back: boolean;
  start: number;
  end?: number;
  gesture: "tap" | "swipe" | "hold";
  buttonSound?: ButtonSound;
  count: number;
  duration: number;
}

export interface DemoAction extends DemoControl {
  failed?: boolean;
}

export interface DemoSegment {
  node: PlayableNode;
  revisit: boolean;
  local: DemoControl[];
  exit?: DemoAction;
  wait: boolean;
}

export function readControls(node: PlayableNode, html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const controls: DemoControl[] = [];
  for (const [index, button] of template.content.querySelectorAll<HTMLElement>(demoSelector).entries()) {
    const action = button.getAttribute(attrs.buttonAction);
    const motion = parsePlayableMotionConfig(button);
    const signal = button.getAttribute("data-signal") || motion?.signal || "";
    if (button.closest("[hidden], [disabled], [aria-disabled=true]") ||
        action === "continue" || action === "story-map" ||
        node.signals.some((s) => s.id === signal && s.role === "navigation" && action !== "new-game")) continue;
    const back = action === "back";
    const gesture = motion?.kind === "swipe-button" || motion?.interaction?.startsWith("swipe-") ? "swipe"
      : motion?.kind === "hold-charge" || motion?.interaction === "hold" ? "hold" : "tap";
    const count = motion?.interaction === "double-click" ? 2 :
      motion?.interaction === "multi-click" ? motion.requiredCount ?? 3 : 1;
    const timing = button.closest<HTMLElement>("[style*='--putenggame-appear-at'], [style*='--putenggame-disappear-at']")?.style;
    controls.push({
      index, signal, back, gesture, count,
      buttonSound: motion?.buttonSound,
      label: button.textContent?.trim() || button.getAttribute("aria-label") || signal,
      failure: motion?.timeoutSignal,
      start: back ? 0 : parseDelaySeconds(timing?.getPropertyValue("--putenggame-appear-at") ?? ""),
      end: back ? undefined : parseOptionalTimingSeconds(timing?.getPropertyValue("--putenggame-disappear-at") ?? ""),
      duration: gesture === "hold" ? motion?.duration ?? 1 : gesture === "swipe" ? 0.85 : count * 0.34,
    });
  }
  return { controls, wait: playableNoInputMode(html) !== "continue" };
}

/** Reserve later routes' shared tails until all the alternatives have played. */
export function demoRoute({ graph, compiled }: NodePlayerDefinition): DemoSegment[] {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const exits = new Map(graph.nodes.map((node) => [node.id, graph.edges.filter((edge) =>
    edge.source.nodeId === node.id && !node.signals.some((s) => s.id === edge.source.signal && s.role === "navigation"),
  )]));
  const seen = new Set<string>();
  const result: DemoSegment[] = [];
  function reachable(id: string, reserved: Set<string>) {
    const pending = [id];
    const found = new Set<string>();
    while (pending.length) {
      const next = pending.pop()!;
      if (seen.has(next) || found.has(next) || reserved.has(next)) continue;
      found.add(next);
      for (const edge of exits.get(next) ?? []) pending.push(edge.targetNodeId);
    }
    return found;
  }
  function visit(id: string, reserved: Set<string>) {
    const node = nodes.get(id);
    if (!node || seen.has(id) || reserved.has(id)) return;
    seen.add(id);
    const { controls, wait } = readControls(node, compiled.nodes[id]!.html);
    const edges = exits.get(id)!;
    const local = controls.filter((button) => !edges.some((e) => e.source.signal === button.signal))
      .sort((a, b) => Number(a.back) - Number(b.back) || a.start - b.start);
    if (!edges.length) {
      result.push({ node, revisit: false, local, wait });
      return;
    }
    const routes = edges.flatMap((edge) => {
      const signal = edge.source.signal;
      const label = node.signals.find((s) => s.id === signal)?.label ?? "";
      const buttons = controls.filter((b) => b.failure === signal || b.signal === signal);
      const tail = edges.length > 1 || buttons.length > 1 ? reachable(edge.targetNodeId, reserved) : new Set<string>();
      const isFailure = [signal, label].some((text) =>
        /错误|失败|不正确|不达标|(?:^|[-_ ])(?:fail(?:ure)?|wrong|incorrect|timeout)$/i.test(text));
      const isSuccess = [signal, label].some((text) => /^(正确|成功|correct|success)$/i.test(text));
      const hasBack = /data-putenggame-button-action=["']back["']/.test(compiled.nodes[edge.targetNodeId]?.html ?? "");
      return (buttons.length ? buttons : [undefined]).map((button) => {
        const failed = button?.failure === signal;
        const priority = failed || isFailure ? -2 : isSuccess ? 1 : hasBack ? -1 : 0;
        return { id: edge.targetNodeId, priority, tail, exit: button && { ...button, failed } };
      });
    }).sort((a, b) => a.priority - b.priority || a.tail.size - b.tail.size);
    routes.forEach((route, i) => {
      result.push({ node, revisit: i > 0, local: i ? [] : local, exit: route.exit, wait });
      const later = i + 1 === routes.length ? reserved : new Set(reserved);
      for (const other of routes.slice(i + 1)) for (const next of other.tail) later.add(next);
      visit(route.id, later);
    });
  }
  visit(graph.entryNodeId, new Set());
  return result;
}

export const DEMO_ANIMATION_FPS = 30;
export const DEMO_PRESS_DELAY = 0.55;

/** Gesture clips freeze the movie audio. Align each tap with its pressed frame. */
export function writeDemoButtonSound(action: DemoAction, blockOffset: number, channel: Float32Array): void {
  if (!action.buttonSound) return;
  const pcm = buttonSoundSamples(action.buttonSound);
  const taps = action.gesture === "tap" ? action.count : 1;
  for (let i = 0; i < taps; i++) {
    const press = DEMO_PRESS_DELAY + i * action.duration / taps;
    const start = Math.round(press * BUTTON_SOUND_RATE) - blockOffset;
    const end = Math.min(channel.length, start + pcm.length);
    for (let j = Math.max(0, start); j < end; j++)
      channel[j] = pcm[j - start] * DEFAULT_PLAYABLE_GAME_SETTINGS.uiSoundVolume;
  }
}
type Size = { width: number; height: number };

/** Match the largest visible source crop without changing the project's cover framing. */
export function demoOutputSize(viewport: Size, movies: Size[]): Size {
  const scale = movies.reduce((max, movie) =>
    Math.max(max, Math.min(movie.width / viewport.width, movie.height / viewport.height)), 1);
  return {
    width: Math.ceil(viewport.width * scale / 2) * 2,
    height: Math.ceil(viewport.height * scale / 2) * 2,
  };
}

export interface DemoClip {
  time: number;
  duration: number;
  action?: DemoAction;
  moving: boolean;
}

/** Freeze at the actual choice while demonstrating the gesture, including very short windows. */
export function demoClips(segment: DemoSegment, videoDuration?: number): DemoClip[] {
  const clips: DemoClip[] = [];
  let playhead = 0;
  const actions = segment.exit ? [...segment.local, segment.exit] : segment.local;
  const duration = videoDuration ?? (actions.length ? 1.2 : 3);
  const playTo = (end: number) => {
    if (end > playhead && !segment.revisit) {
      clips.push({ time: playhead, duration: end - playhead, moving: true });
    }
    playhead = end;
  };
  for (const action of actions) {
    const lastVisible = action.end === undefined ? duration : action.end - 0.05;
    const preferred = action.back || (action === segment.exit && !segment.wait) ? duration : action.start + 0.6;
    const at = Math.max(action.start, Math.min(lastVisible, Math.max(playhead, Math.min(duration, preferred))));
    playTo(at);
    const frames = Math.ceil((DEMO_PRESS_DELAY + action.duration + 0.22) * DEMO_ANIMATION_FPS);
    clips.push({ action, time: at, duration: frames / DEMO_ANIMATION_FPS, moving: false });
  }
  if (!segment.exit && !segment.revisit) playTo(duration);
  return clips;
}

// A range can start inside an existing frame. Use the next presentation time
// rather than a nominal FPS (or decode duration) to bound each visible frame.
export async function* demoSourceFrames<T extends { timestamp: number; close(): void }>(
  samples: AsyncIterable<T> | Iterable<T>, start: number, duration: number,
) {
  let current: T | undefined;
  let elapsed = 0;
  try {
    for await (const next of samples) {
      const sample = current;
      current = next;
      if (!sample) continue;
      const end = Math.min(duration, next.timestamp - start);
      try {
        if (end > elapsed + 1e-6) {
          yield { sample, elapsed, duration: end - elapsed };
          elapsed = end;
        }
      } finally {
        sample.close();
      }
    }
    if (current && duration > elapsed + 1e-6) yield { sample: current, elapsed, duration: duration - elapsed };
  } finally {
    current?.close();
  }
}
