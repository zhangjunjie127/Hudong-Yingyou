import type { NodeGraph, PlayableEdge } from "../shared/playable-nodes.js";
import type { NodeRuntimeSnapshot } from "../shared/playable-runtime.js";
import { workspaceStorageKey } from "./local-tenant-session.js";

const key = (projectId: string) => workspaceStorageKey(`story-exits:${projectId}`);
const edgeKey = (e: PlayableEdge) => JSON.stringify([e.id, e.source.nodeId, e.source.signal, e.targetNodeId, e.mode]);
export function testedExits(projectId: string, graph: NodeGraph): Set<string> {
  try {
    const stored = new Set<string>(JSON.parse(localStorage.getItem(key(projectId)) ?? "[]"));
    return new Set(graph.edges.filter(e => stored.has(edgeKey(e))).map(e => e.id));
  } catch { return new Set(); }
}

export function recordExits(projectId: string, graph: NodeGraph, snapshot: NodeRuntimeSnapshot) {
  const latest = snapshot.recentSignals?.at(-1);
  if (!latest?.edgeId || latest.targetNodeId !== snapshot.currentNodeId || snapshot.status !== "running") return;
  if (!graph.edges.some(e => e.id === latest.edgeId && e.source.nodeId === latest.nodeId &&
    e.source.signal === latest.signal && e.targetNodeId === latest.targetNodeId)) return;
  const tested = testedExits(projectId, graph);
  if (tested.has(latest.edgeId)) return;
  tested.add(latest.edgeId);
  try {
    localStorage.setItem(key(projectId), JSON.stringify(graph.edges.filter(e => tested.has(e.id))
      .map(edgeKey)));
  } catch { /* Playback works even when storage is disabled. */ }
}
