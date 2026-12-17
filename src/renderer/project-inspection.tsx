import { useEffect, useState } from "react";
import type { NodeGraph, PlayableEdge } from "../shared/playable-nodes.js";
import { playableBackdropAsset } from "../shared/playable-backdrop.js";
import { apiUrl } from "./api.js";
import { readControls } from "./demo-route.js";
import { t } from "./i18n.js";
import { navigatePlayableBack, navigatePlayableSignal } from "../shared/playable-navigation.js";
import { testedExits } from "./story-coverage.js";

export type SceneSources = Record<string, { html: string }>;
type Notice = { id: string; text: string };

function measure(url: string, signal: AbortSignal): Promise<number | undefined> {
  return new Promise(resolve => {
    const video = document.createElement("video");
    const stop = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      video.onloadedmetadata = video.onerror = null;
      video.removeAttribute("src");
      video.load();
      resolve(undefined);
    };
    const timer = setTimeout(stop, 8000);
    signal.addEventListener("abort", stop, { once: true });
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) resolve(video.duration);
      stop();
    };
    video.onerror = stop;
    video.src = url;
  });
}

async function measureScenes(projectId: string, graph: NodeGraph, scenes: SceneSources, signal: AbortSignal) {
  const urls = new Map<string, string[]>();
  for (const node of graph.nodes) {
    const backdrop = playableBackdropAsset(scenes[node.id]?.html ?? "");
    if (backdrop?.type !== "video") continue;
    const source = graph.assets[backdrop.assetId]?.source;
    if (!source) continue;
    const url = source.kind === "library"
      ? apiUrl(`/library/assets/${encodeURIComponent(source.assetId)}/content`)
      : apiUrl(`/projects/${encodeURIComponent(projectId)}/files/raw?path=${encodeURIComponent(source.path)}`);
    const ids = urls.get(url) ?? [];
    ids.push(node.id);
    urls.set(url, ids);
  }
  const durations = new Map<string, number>();
  const queue = urls.entries();
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (!signal.aborted) {
      const entry = queue.next();
      if (entry.done) break;
      const [url, ids] = entry.value;
      const seconds = await measure(url, signal);
      if (seconds !== undefined) for (const id of ids) durations.set(id, seconds);
    }
  }));
  return durations;
}

export function inspectScenes(graph: NodeGraph, scenes: SceneSources, durations: Map<string, number>) {
  const notices: Notice[] = [];
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const outgoing = new Map<string, PlayableEdge[]>();
  const incoming = new Map<string, number>();
  const times = new Map<string, number>();
  const simulated: PlayableEdge[] = [];
  const reachable = new Set([graph.entryNodeId]);
  for (const id of reachable)
    for (const edge of graph.edges) if (edge.source.nodeId === id) reachable.add(edge.targetNodeId);
  for (const node of graph.nodes) {
    const { id, title: name } = node;
    if (!reachable.has(id)) notices.push({ id, text: t("storySettings.unreachableNode", { name }) });
    const edges = graph.edges.filter(e => e.source.nodeId === id &&
      !node.signals.some(s => s.id === e.source.signal && s.role === "navigation"));
    outgoing.set(id, edges);
    for (const edge of edges) {
      incoming.set(edge.targetNodeId, (incoming.get(edge.targetNodeId) ?? 0) + 1);
      try {
        const target = navigatePlayableSignal(graph, { currentNodeId: id, backStack: [] }, edge.source.signal);
        if (target.currentNodeId !== edge.targetNodeId ||
          (edge.mode === "push" && navigatePlayableBack(target).currentNodeId !== id)) throw new Error();
        simulated.push(edge);
      } catch {
        notices.push({ id, text: t("storySettings.routeFailed", { name, label: edge.source.signal }) });
      }
    }
    for (const s of node.signals)
      if (!s.role && !edges.some(edge => edge.source.signal === s.id))
        notices.push({ id, text: t("storySettings.missingRoute", { name, label: s.label }) });
    const seconds = durations.get(id);
    if (seconds === undefined) {
      if (playableBackdropAsset(scenes[id]?.html ?? "")?.type === "video")
        notices.push({ id, text: t("storySettings.unreadableMovie", { name }) });
      continue;
    }
    const { controls } = readControls(node, scenes[id]?.html ?? "");
    for (const control of controls) {
      if (control.start > seconds) notices.push({ id, text: t("storySettings.lateButton",
        { name, label: control.label, start: control.start, seconds: seconds.toFixed(2) }) });
    }
    for (const edge of edges) {
      let at = seconds;
      if (!node.videoEndAutoAdvance) for (const c of controls) {
        if (c.signal === edge.source.signal) at = Math.min(at, c.start);
        if (c.failure === edge.source.signal && c.end !== undefined) at = Math.min(at, c.end);
      }
      times.set(edge.id, at);
    }
  }
  // Only independent footage counts. Shared tails and returns to the decision are excluded.
  const totals = new Map<string, number | undefined>();
  function shortest(id: string, visiting: Set<string>): number | undefined {
    if (visiting.has(id) || (incoming.get(id) ?? 0) > 1) return 0;
    if (totals.has(id)) return totals.get(id);
    if (!durations.has(id)) return undefined;
    const edges = outgoing.get(id) ?? [];
    visiting.add(id);
    let min = Infinity;
    let unknown = false;
    for (const edge of edges) {
      const rest = shortest(edge.targetNodeId, visiting);
      if (rest === undefined) unknown = true;
      else min = Math.min(min, times.get(edge.id)! + rest);
    }
    visiting.delete(id);
    const total = !edges.length ? durations.get(id) : unknown ? undefined : min;
    totals.set(id, total);
    return total;
  }
  let branches = 0;
  for (const [parent, edges] of outgoing) {
    if (edges.length < 2) continue;
    for (const edge of edges) {
      branches++;
      const id = edge.targetNodeId;
      const node = nodes.get(parent)!;
      const name = `${node.title} / ${node.signals.find(s => s.id === edge.source.signal)?.label ?? edge.source.signal}`;
      const seconds = shortest(id, new Set([parent]));
      if (seconds === undefined) notices.push({ id, text: t("storySettings.unknownBranch", { name }) });
      else if (seconds < 30) notices.push({ id, text: t("storySettings.shortBranch", { name, seconds: Math.floor(seconds * 100) / 100 }) });
    }
  }
  return { notices, branches, videos: durations.size, simulated };
}

export function ProjectInspection({ projectId, graph, scenes, disabled, onOpen }: {
  projectId: string; graph: NodeGraph; scenes?: SceneSources; disabled: boolean; onOpen: (id: string) => void;
}) {
  const [report, setReport] = useState<ReturnType<typeof inspectScenes>>();
  const [failed, setFailed] = useState(false);
  const [tested, setTested] = useState(() => testedExits(projectId, graph));
  useEffect(() => {
    const refresh = () => setTested(testedExits(projectId, graph));
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [projectId, graph]);
  const untested = report?.simulated.filter(e => !tested.has(e.id)) ?? [];
  useEffect(() => {
    setReport(undefined);
    setFailed(false);
    if (!scenes || graph.nodes.some(node => !scenes[node.id])) {
      setFailed(true);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    void measureScenes(projectId, graph, scenes, signal).then(durations => {
      if (!signal.aborted) setReport(inspectScenes(graph, scenes, durations));
    }).catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [projectId, graph, scenes]);
  return <fieldset className="project-settings-section" disabled={disabled}>
    <legend>{t("storySettings.inspection")}</legend>
    <p role="status" className="project-settings-hint">{failed || !scenes ? t("storySettings.checkWaiting") :
      !report ? t("storySettings.inspecting") : t("storySettings.checkSummary", {
        total: graph.nodes.length, videos: report.videos, branches: report.branches, count: report.notices.length,
      })}</p>
    {report && <details>
      <summary className="project-settings-hint">{t("storySettings.routeProgress", {
        simulated: report.simulated.length, tested: report.simulated.length - untested.length, remaining: untested.length,
      })}</summary>
      <div className="story-check-items">
        {untested.map(e => {
          const node = graph.nodes.find(n => n.id === e.source.nodeId)!;
          return <button type="button" key={e.id} onClick={() => onOpen(node.id)}>
            {node.title} / {node.signals.find(s => s.id === e.source.signal)?.label ?? e.source.signal}
          </button>;
        })}
      </div>
    </details>}
    {!!report?.notices.length && <details open>
      <summary className="project-settings-hint">{t("storySettings.checkHint")}</summary>
      <div className="story-check-items">
        {report.notices.map(({ id, text }, i) => <button key={i} type="button"
          onClick={() => onOpen(id)}>{text}</button>)}
      </div>
    </details>}
  </fieldset>;
}
