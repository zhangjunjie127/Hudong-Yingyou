import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getNodeRuntime, listProjectActivity, playableSandboxUrl } from "./api.js";
import { createMemoryStorage, NodePlayer, type NodePlayerProps } from "./playable-player.js";
import { PlaytestOverlay, playtestSaveKey, takePlaytestStart, usePlaytestStartRequests, type PlaytestStart } from "./playable-playtest.js";
import { recordExits } from "./story-coverage.js";
import { DEFAULT_BACKDROP_OVERLAY } from "../shared/playable-backdrop.js";
import { PlayableStateHistory, playableDebugRecord } from "../shared/playable-debug.js";
import { playableNodeContext, playableNodeReferences } from "../shared/playable-chat-context.js";
import { loadPlayableAssets } from "./playable-assets.js";
import { prepareSceneVideo, previewVideo } from "./playable-preview-video.js";
import type { NodeRuntimeSnapshot } from "../shared/playable-runtime.js";
import { ArrowLeft, RefreshCw, RotateCcw, Smartphone } from "./icons.js";
import { ProjectShell } from "./project-shell.js";
import { conversationHash, parseAppRoute, playtestHash, projectHash } from "./routes.js";
import { t } from "./i18n.js";
import "./playtest.css";

const EMPTY_ASSETS = {};
type Playable =
  | { status: "loading" }
  | { status: "ready"; definition: NodePlayerProps["definition"]; loadAssets: NonNullable<NodePlayerProps["onLoadAssets"]> }
  | { status: "error"; error: string };

export function PlaytestPage({ projectId, conversationId: initialConversationId }: { projectId: string; conversationId?: string }) {
  const [conversationId, setConversationId] = useState(initialConversationId);
  const [snapshot, setSnapshot] = useState<NodeRuntimeSnapshot>();
  const [diagnostics, setDiagnostics] = useState<string[]>([]);
  const [session, setSession] = useState(0);
  const [start, setStart] = useState<PlaytestStart>();
  const [storage, setStorage] = useState(createMemoryStorage);
  const [playable, setPlayable] = useState<Playable>({ status: "loading" });
  const [landscape, setLandscape] = useState(false);
  const [request, setRequest] = useState<{ id: number; text: string }>();
  const [agentBusy, setAgentBusy] = useState(false);
  const [changesReady, setChangesReady] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string>();
  const history = useRef(new PlayableStateHistory());
  const mounted = useRef(false);
  const busy = useRef(false);
  const refreshInFlight = useRef(false);
  const changesRevision = useRef(0);
  const saveKey = playtestSaveKey(projectId);

  useEffect(() => {
    mounted.current = true;
    setStart(takePlaytestStart(projectId));
    void loadDefinition(projectId).then((result) => {
      if (!mounted.current) return;
      document.title = `${result.definition.graph.title} - Playtest`;
      setLandscape(result.definition.graph.viewport.width > result.definition.graph.viewport.height);
      setPlayable({ status: "ready", ...result });
    }).catch((cause) => {
      if (mounted.current) setPlayable({ status: "error", error: errorMessage(cause) });
    });
    return () => { mounted.current = false; };
  }, [projectId]);

  // A named Playtest window can be reopened from a different conversation.
  useEffect(() => {
    function onHashChange() {
      const route = parseAppRoute(window.location.hash);
      if (route.page === "playtest" && route.projectId === projectId) setConversationId(route.conversationId);
    }
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [projectId]);

  const onSnapshot = useCallback((next: NodeRuntimeSnapshot) => {
    history.current.record(next);
    setSnapshot(next);
  }, []);
  const onDiagnostic = useCallback((message: string) => setDiagnostics((current) => [...current.slice(-19), message]), []);
  const onBusyChange = useCallback((next: boolean) => {
    busy.current = next;
    setAgentBusy(next);
  }, []);
  const onChanges = useCallback(() => {
    changesRevision.current += 1;
    setChangesReady(true);
  }, []);

  const graph = playable.status === "ready" ? playable.definition.graph : undefined;
  useEffect(() => {
    if (graph && snapshot) recordExits(projectId, graph, snapshot);
  }, [graph, projectId, snapshot]);
  const nodeId = snapshot?.currentNodeId;
  const surface = useMemo(() => {
    if (!graph || !nodeId) return undefined;
    const context = playableNodeContext(graph, nodeId, "playtest");
    if (!context) return undefined;
    const key = `node:${nodeId}`;
    return {
      key,
      chip: { key, kind: "playable-node" as const, label: context.label, detail: t("playtest.scene") },
      context,
      references: playableNodeReferences(graph, nodeId),
    };
  }, [graph, nodeId]);

  usePlaytestStartRequests(projectId, (next) => restart(next, false));

  /** Starts another Runtime session; a chosen start never touches the saved game. */
  function restart(nextStart: PlaytestStart | undefined, clearSave: boolean): void {
    if (clearSave) window.localStorage.removeItem(saveKey);
    history.current.reset();
    setSnapshot(undefined);
    setDiagnostics([]);
    setStart(nextStart);
    setStorage(createMemoryStorage());
    setSession((current) => current + 1);
  }

  async function refreshPreview(): Promise<void> {
    if (refreshInFlight.current || busy.current) return;
    refreshInFlight.current = true;
    setRefreshing(true);
    setRefreshError(undefined);
    const revision = changesRevision.current;
    try {
      if ((await listProjectActivity()).activity.some((item) => item.projectId === projectId)) throw new Error(t("playtest.waitForAgent"));
      const result = await loadDefinition(projectId);
      if (!mounted.current) return;
      const activity = await listProjectActivity();
      if (busy.current || activity.activity.some((item) => item.projectId === projectId)) throw new Error(t("playtest.waitForAgent"));
      if (revision !== changesRevision.current) throw new Error(t("playtest.changedDuringRefresh"));
      // Only replace the running session after the new definition is ready.
      setPlayable({ status: "ready", ...result });
      restart(start, false);
      setChangesReady(false);
    } catch (cause) {
      if (mounted.current) setRefreshError(errorMessage(cause));
    } finally {
      refreshInFlight.current = false;
      if (mounted.current) setRefreshing(false);
    }
  }

  function openConversation(nextId: string): void {
    setConversationId(nextId);
    window.history.replaceState(window.history.state, "", playtestHash(projectId, nextId));
  }

  function openEditor(): void {
    window.location.hash = conversationId ? conversationHash(projectId, conversationId) : projectHash(projectId);
    window.location.reload();
  }

  const record = graph && snapshot ? playableDebugRecord(snapshot, graph, history.current.changes) : undefined;
  return (
    <main className="playtest-page">
      <section className="playtest-preview" aria-label={t("playtest.title")}>
        <header className="playtest-toolbar">
          <button type="button" className="playtest-back" onClick={openEditor} title={t("playtest.backToEditor")}>
            <ArrowLeft size={16} /><span>{t("playtest.backToEditor")}</span>
          </button>
          <div className="playtest-toolbar-title"><Smartphone size={16} /><strong>{t("playtest.title")}</strong></div>
          <div className="playtest-toolbar-actions">
            <button type="button" className="playtest-tool" onClick={() => setLandscape((current) => !current)} title={t("playtest.rotate")} aria-label={t("playtest.rotate")}>
              <RotateCcw size={15} /><span>{t(landscape ? "playtest.landscape" : "playtest.portrait")}</span>
            </button>
            <button type="button" className="playtest-tool playtest-refresh" disabled={agentBusy || refreshing || playable.status === "loading"} onClick={() => void refreshPreview()} title={agentBusy ? t("playtest.waitForAgent") : t("playtest.refreshHint")}>
              <RefreshCw size={15} /><span>{t(refreshing ? "playtest.refreshing" : "playtest.refresh")}</span>
            </button>
          </div>
        </header>
        <div className="playtest-phone-stage">
          <div className={`playtest-phone${landscape ? " is-landscape" : ""}`}>
            <div className="playtest-phone-screen">
              <div className="playtest-phone-status" aria-hidden="true"><span>9:41</span><span className="playtest-phone-camera" /><span>▮▮ ▰</span></div>
              <div className="playtest-game">
                {playable.status === "ready" ? <>
                  <NodePlayer
                    key={session}
                    definition={playable.definition}
                    frameUrl={playableSandboxUrl()}
                    assets={EMPTY_ASSETS}
                    onLoadAssets={playable.loadAssets}
                    saveKey={saveKey}
                    showPauseMenu
                    showPlaybackControls
                    {...(start ? { storage, preview: { policy: "follow" as const, startNodeId: start.nodeId } } : {})}
                    onSnapshot={onSnapshot}
                    onDiagnostic={onDiagnostic}
                  />
                  <PlaytestOverlay graph={playable.definition.graph} record={record} diagnostics={diagnostics}
                    onRestart={() => restart(undefined, !start)} addedLabel={t("playtest.addedHere")}
                    onAskAgent={(text) => setRequest((previous) => ({ id: (previous?.id ?? 0) + 1, text }))} />
                </> : <div className="playable-player-page-state" role={playable.status === "error" ? "alert" : undefined}>
                  {playable.status === "error" ? playable.error : t("sceneWorkbench.loadingPlaytest")}
                </div>}
              </div>
              <div className="playtest-phone-home" aria-hidden="true"><span /></div>
            </div>
          </div>
        </div>
        <div className="playtest-status" aria-live="polite">
          {refreshError ? <span role="alert">{refreshError}</span> : changesReady ? t("playtest.changesReady") : t("playtest.refreshHint")}
        </div>
      </section>
      <aside className="playtest-chat" aria-label={t("playtest.assistant")}>
        <ProjectShell projectId={projectId} conversationId={conversationId} onOpenConversation={openConversation} onHome={openEditor}
          playtest={{ surface, request, onBusyChange, onChanges }} />
      </aside>
    </main>
  );
}

// The compiler reflows gradients. Only skip the original template rule, never
// an author's own ::after, and leave the workspace and exported player intact.
const defaultOverlay = DEFAULT_BACKDROP_OVERLAY.replace(/\s+/g, "");
function playtestCss(css: string): string {
  return css.replace(/^\.backdrop::after\s*\{[^{}]*\}/gm, (rule) =>
    rule.replace(/\s+/g, "") === defaultOverlay ? "" : rule,
  );
}

async function loadDefinition(projectId: string) {
  const result = await getNodeRuntime(projectId);
  if (!result.available) throw new Error(t("sceneWorkbench.noScenes"));
  for (const scene of Object.values(result.definition.compiled.nodes)) {
    scene.css = playtestCss(scene.css);
  }
  // The Runtime requests each Scene on entry and retains the loaded URLs.
  // A missing video on another branch must not block the opening Scene.
  const { definition } = result;
  const loadAssets = async (ids: readonly string[], signal: AbortSignal, nodeId?: string) => {
    try {
      const backdrop = nodeId ? previewVideo(definition, nodeId) : undefined;
      const stream = backdrop && ids.includes(backdrop.id) ? backdrop : undefined;
      const assets = await loadPlayableAssets(
        projectId, definition.graph, undefined, ids.filter((id) => id !== stream?.id), signal,
        nodeId ? definition.compiled.nodes[nodeId] : undefined,
      );
      if (!stream) return { assets };
      const connect = await prepareSceneVideo(stream, signal);
      return { assets, video: { id: stream.id, connect } };
    } catch (cause) {
      signal.throwIfAborted();
      throw new Error(`${t("playtest.assetUnavailable")} ${errorMessage(cause)}`);
    }
  };
  return { definition, loadAssets };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
