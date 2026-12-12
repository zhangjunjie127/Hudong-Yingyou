import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isCompiledNodeGraph } from "../shared/playable-compiled.js";
import { isNodeGraph } from "../shared/playable-graph-validation.js";
import { PlayableStateHistory, playableDebugRecord } from "../shared/playable-debug.js";
import type { NodePlayerDefinition } from "../shared/playable-player-protocol.js";
import type { NodeRuntimeSnapshot } from "../shared/playable-runtime.js";
import { isPublishedNodeManifest, PLAYTEST_SCOPE_PREFIX, type PublishedNodeManifest } from "../shared/playable-publish.js";
import { NodePlayer } from "./playable-player.js";
import { t } from "./i18n.js";
import "./playable-player.css";

export function PublishedPlayer() {
  const [manifest, setManifest] = useState<PublishedNodeManifest>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let disposed = false;
    void fetch("./manifest.json").then(requireJson).then((value) => {
      if (!isPublishedNodeManifest(value)) {
        throw new Error(t("publishedPlayer.invalidManifest"));
      }
      if (!disposed) setManifest(value);
    }).catch((cause) => {
      if (!disposed) setError(errorMessage(cause));
    });
    return () => { disposed = true; };
  }, []);

  if (error) return <PublishedState error={error} />;
  if (!manifest) return <PublishedState />;
  return <PublishedNodePlayer manifest={manifest} />;
}

export type ReadPublishedFile = (path: string, maxBytes: number) => Promise<ArrayBuffer>;
export interface EmbeddedPublishedPlayer {
  readFile: ReadPublishedFile;
  storage: Storage;
  frameUrl: string;
  onTitle: (title: string) => void;
}

export function PublishedNodePlayer({ manifest, embedded }: { manifest: PublishedNodeManifest; embedded?: EmbeddedPublishedPlayer }) {
  const [state, setState] = useState<
    | { loading: true }
    | { loading: false; definition: NodePlayerDefinition; assets: Record<string, Blob> }
    | { loading: false; error: string }
  >({ loading: true });

  const loadAssets = useCallback(async (ids: readonly string[]): Promise<Record<string, Blob>> => {
    const entries = await mapConcurrent(ids, 4, async (id) => {
      const asset = manifest.assets[id];
      if (!asset) throw new Error(t("publishedPlayer.definitionMismatch"));
      const bytes = await fetchVerified(asset.path, asset.integrity, t("publishedPlayer.asset", { id }), asset.size, embedded?.readFile);
      if (bytes.byteLength !== asset.size) throw new Error(t("publishedPlayer.invalidAssetSize", { id }));
      return [id, new Blob([bytes], { type: asset.contentType })] as const;
    });
    return Object.fromEntries(entries);
  }, [manifest, embedded]);

  useEffect(() => {
    let disposed = false;
    void Promise.all([
      fetchVerified(
        manifest.definition.path,
        manifest.definition.integrity,
        t("publishedPlayer.definition"),
        64 * 1024 * 1024, embedded?.readFile,
      )
        .then((bytes) => JSON.parse(new TextDecoder().decode(bytes)) as unknown),
      manifest.mediaLoading === "scene" ? {} : loadAssets(Object.keys(manifest.assets)),
    ]).then(([definition, assets]) => {
      if (disposed) return;
      if (!isPublishedNodeDefinition(definition, manifest)) {
        throw new Error(t("publishedPlayer.definitionMismatch"));
      }
      if (embedded) embedded.onTitle(definition.graph.title);
      else document.title = definition.graph.title;
      setState({ loading: false, definition, assets });
    }).catch((cause) => {
      if (!disposed) setState({ loading: false, error: errorMessage(cause) });
    });
    return () => { disposed = true; };
  }, [manifest, loadAssets, embedded]);

  const saveKey = `ohmygame:playable:${manifest.scope}`;
  const [session, setSession] = useState(0);
  const onSnapshot = usePlaytestBridge(embedded ? undefined : manifest, state.loading || "error" in state ? undefined : state.definition, () => {
    window.localStorage.removeItem(saveKey);
    setSession((value) => value + 1);
  });

  if (state.loading) return <PublishedState />;
  if ("error" in state) return <PublishedState error={state.error} />;
  return <NodePlayer
    key={session}
    definition={state.definition}
    assets={state.assets}
    onLoadAssets={manifest.mediaLoading === "scene" ? async (ids) => ({ assets: await loadAssets(ids) }) : undefined}
    saveKey={saveKey}
    storage={embedded?.storage}
    frameUrl={embedded?.frameUrl}
    showPauseMenu
    showPlaybackControls
    onSnapshot={onSnapshot}
  />;
}

/**
 * When an agent plays a draft through game_use, the page exposes the
 * Runtime's debug record as the playtest bridge: the current Node, back
 * stack, followed Signals, State changes, and errors. `reset()` starts a new
 * game without the save. An exported game never exposes it.
 */
function usePlaytestBridge(
  manifest: PublishedNodeManifest | undefined,
  definition: NodePlayerDefinition | undefined,
  reset: () => void,
): ((snapshot: NodeRuntimeSnapshot) => void) | undefined {
  const enabled = useMemo(() => manifest?.scope.startsWith(PLAYTEST_SCOPE_PREFIX)
    && new URLSearchParams(window.location.search).get("ohmygamePlaytest") === "1", [manifest]);
  const latest = useRef<NodeRuntimeSnapshot | undefined>(undefined);
  const history = useRef(new PlayableStateHistory());
  const resetRef = useRef(reset);
  resetRef.current = reset;

  useEffect(() => {
    if (!enabled || !definition) return;
    const bridge = {
      snapshot: () => latest.current
        ? playableDebugRecord(latest.current, definition.graph, history.current.changes)
        : { status: "loading" },
      reset: () => {
        latest.current = undefined;
        history.current.reset();
        resetRef.current();
      },
    };
    Object.assign(globalThis, { __OHMYGAME_PLAYTEST__: bridge });
    return () => {
      if ((globalThis as { __OHMYGAME_PLAYTEST__?: unknown }).__OHMYGAME_PLAYTEST__ === bridge) {
        delete (globalThis as { __OHMYGAME_PLAYTEST__?: unknown }).__OHMYGAME_PLAYTEST__;
      }
    };
  }, [enabled, definition]);

  const onSnapshot = useCallback((snapshot: NodeRuntimeSnapshot) => {
    latest.current = snapshot;
    history.current.record(snapshot);
  }, []);
  return enabled ? onSnapshot : undefined;
}

function isPublishedNodeDefinition(
  value: unknown,
  manifest: PublishedNodeManifest,
): value is NodePlayerDefinition {
  if (!isRecord(value) || value.version !== 1 || value.graphSignature !== manifest.graphSignature ||
    !isNodeGraph(value.graph) || !isCompiledNodeGraph(value.compiled, value.graph)) return false;
  const graphAssets = Object.entries(value.graph.assets).sort(([left], [right]) => left.localeCompare(right));
  const manifestAssets = Object.entries(manifest.assets).sort(([left], [right]) => left.localeCompare(right));
  return graphAssets.length === manifestAssets.length && graphAssets.every(([id, asset], index) => (
    id === manifestAssets[index]?.[0] && asset.type === manifestAssets[index]?.[1].type
  ));
}

async function fetchPublishedFile(url: string, label: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok)
    throw new Error(
      t("publishedPlayer.resourceLoadFailed", {
        resource: label,
        status: response.status,
      }),
    );
  return response.arrayBuffer();
}

async function fetchVerified(url: string, integrity: string, label: string, maxBytes: number, read?: ReadPublishedFile): Promise<ArrayBuffer> {
  if (!globalThis.crypto?.subtle) throw new Error(t("publishedPlayer.secureOrigin"));
  const bytes = await (read ? read(url, maxBytes) : fetchPublishedFile(url, label));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const actual = `sha256-${bytesToBase64(new Uint8Array(digest))}`;
  if (actual !== integrity)
    throw new Error(t("publishedPlayer.integrityFailed", { resource: label }));
  return bytes;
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

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function PublishedState({ error }: { error?: string }) {
  return <main className="playable-player-page">
    <div className="playable-player-page-state" role={error ? "alert" : undefined}>{error ?? t("publishedPlayer.loading")}</div>
  </main>;
}

function errorMessage(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}

async function requireJson(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error(t("publishedPlayer.loadFailed"));
  return response.json();
}
