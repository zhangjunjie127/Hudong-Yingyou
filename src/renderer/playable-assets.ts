import { playableBrowserAssetSource, type NodeGraph, type PlayableAssetSource } from "../shared/playable-nodes.js";
import { ApiError, getLibraryAsset, getWorkspaceAsset } from "./api.js";

/**
 * Loads every Asset the graph declares, keyed by Asset ID. A cache keyed by
 * source lets a preview reload after an edit without downloading files again.
 */
export async function loadPlayableAssets(
  projectId: string,
  graph: NodeGraph,
  cache?: Map<string, Blob>,
  assetIds?: readonly string[],
  signal?: AbortSignal,
): Promise<Record<string, Blob>> {
  const entries = assetIds
    ? assetIds.flatMap((id) => graph.assets[id] ? [[id, graph.assets[id]!] as const] : [])
    : Object.entries(graph.assets);
  const assets = await mapConcurrent(entries, 4, async ([id, asset]) => {
    signal?.throwIfAborted();
    const source = playableBrowserAssetSource(asset);
    const key = sourceKey(source);
    const cached = cache?.get(key);
    if (cached) return [id, cached] as const;
    try {
      const blob = source.kind === "library"
        ? await getLibraryAsset(source.assetId, signal)
        : await getWorkspaceAsset(projectId, source.path, signal);
      signal?.throwIfAborted();
      cache?.set(key, blob);
      return [id, blob] as const;
    } catch (cause) {
      signal?.throwIfAborted();
      if (cause instanceof ApiError && cause.code === "runtime_unavailable") throw cause;
      throw new Error(`Could not load Asset "${id}": ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  });
  return Object.fromEntries(assets);
}

function sourceKey(source: PlayableAssetSource): string {
  return source.kind === "library" ? `library:${source.assetId}` : `workspace:${source.path}`;
}

async function mapConcurrent<T, R>(
  values: readonly T[],
  concurrency: number,
  operation: (value: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, async () => {
    while (next < values.length) {
      const index = next++;
      results[index] = await operation(values[index]!);
    }
  }));
  return results;
}
