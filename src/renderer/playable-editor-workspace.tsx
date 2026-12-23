import { effectVariables, validTextEffect } from "../shared/playable-text-effects.js";
import {
  ArrowDownUp,
  House,
  LoaderCircle,
  PanelToggle,
  Smartphone,
  Settings,
} from "./icons.js";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type NodeChange,
  type ReactFlowInstance,
  useNodesInitialized,
  useReactFlow,
  useStore,
} from "@xyflow/react";
import { snapCanvasPosition } from "./canvas-alignment.js";
import {
  EditorCanvas,
  isTextEntry,
  undoShortcut,
  type CanvasContextMenuState,
} from "./editor-canvas.js";
import type { ProjectState, PromptContext } from "../shared/contracts.js";
import {
  affectionSignalIds,
  readPlayableAffectionConfig,
  writePlayableAffectionConfig,
  type PlayableAffectionConfig,
} from "../shared/playable-affection.js";
import {
  rebasePlayableCodebase,
  samePlayableGraph,
  type NodeCodebase,
  type NodeCodebaseUpdate,
  type NodeEditorLayout,
} from "../shared/playable-codebase.js";
import {
  arrangePlayableNodes,
  fitPlayableCanvasToAllNodes,
  unconnectedPlayableNodeIds,
} from "./playable-flow.js";
import {
  type NodeGraph,
  type PlayableNode,
  type PlayableSignal,
} from "../shared/playable-nodes.js";
import type {
  PlayableStoryTreeCanvasEdge,
  PlayableStoryTreeCanvasStatus,
} from "../shared/playable-story-tree.js";
import {
  playableTranslateValue,
  PLAYABLE_TEXT_COLOR,
  PLAYABLE_TEXT_SIZE,
  PLAYABLE_TEXT_STROKE,
  PLAYABLE_TEXT_STROKE_COLOR,
  type PlayableElementStyleProperty,
  setPlayableElementStyle,
  setPlayableElementTiming,
  setPlayableElementTransform,
  setPlayableElementTranslate,
} from "../shared/playable-move.js";
import {
  insertPlayableButtonPreset,
  PLAYABLE_BUTTON_ASSET_SCALE_MAX,
  PLAYABLE_BUTTON_ASSET_SCALE_MIN,
  PLAYABLE_BUTTON_PRESET_STYLE,
  PLAYABLE_MOTION_ATTRIBUTES,
  clearPlayableButtonImages,
  isIndustrialPrompt,
  removePlayableSignalAttributes,
  type PlayableButtonAction,
  setPlayableElementAttributes,
  type PlayableMotionConfig,
} from "../shared/playable-motion.js";
import type { PlayablePickResult } from "../shared/playable-picker.js";
import { applyPlayableButtonAppearance } from "../shared/playable-button-appearance.js";
import {
  isPlayableStoryEnding,
  withPlayableStoryOption,
} from "../shared/playable-story-map.js";
import type {
  PlayableDeleteEdit,
  PlayableElementClipboardCommand,
  PlayableElementCopy,
  PlayableInteractionTimingEdit,
  PlayableMove,
  PlayableTextEdit,
  PlayableTextStyleProperty,
  PlayableTransformEdit,
} from "../shared/playable-player-protocol.js";

import {
  parsePlayableSourceLocation,
  playableSourceLocationByCssPath,
  insertPlayableElementCopies,
  removePlayableElement,
  removePlayableElementByCssPath,
  removePlayableTextPart,
  replacePlayableElementText,
} from "../shared/playable-text-edit.js";
import {
  annotatePlayableSourceLocations,
  PLAYABLE_SOURCE_ATTRIBUTE,
} from "../shared/playable-source-locations.js";
import {
  clearPlayableBackdrop,
  playableBackdrop,
  setPlayableBackdrop,
} from "../shared/playable-backdrop.js";
import {
  addPlayableGraphAsset,
  addPlayableNodeAsset,
  deletePlayableButtonSignals,
  deletePlayableSignal,
  mergePlayableAffectionSignals,
  playableEdgeId,
  removeOrphanedPlayableButtonSignals,
  repairPlayableSwipeOutcomeSignals,
  restorePlayableBackdropDeclaration,
  setPlayableSignalLabel,
  togglePlayableButtonSignalRole,
  type PlayableCanvasValidation,
  type PlayablePresetSummary,
  type PlayableProjectValidationIssue,
} from "../shared/playable-editor.js";
import type { DouyinMiniAppOptions, StoryExportFormat } from "../shared/story-download-formats.js";
import type { WindowsStoryContainer } from "./windows-workbench-export.js";
import {
  addPlayableNode,
  ApiError,
  prepareDouyinWindowsDownload,
  prepareStoryDownload,
  getNodeCodebase,
  getPlayableCanvasValidation,
  getButtonAppearanceSources,
  getWorkspaceFile,
  listPlayablePresets,
  updateNodeCodebase,
} from "./api.js";
import { playtestHash } from "./routes.js";
import {
  PlayableNodeWorkbench,
  type ButtonAppearanceDraft,
  type PlayableAssetRequest,
  type PlaytestStart,
} from "./playable-node-workbench.js";
import { PlayableEdge } from "./playable-edge.js";
import {
  PlayableProjectSettingsDialog,
  type StoryExportStage,
} from "./playable-project-settings-dialog.js";
import { useProjectWarning } from "./project-inspection.js";
import { requestPlaytestStart } from "./playable-playtest.js";
import type { PlayableChatState } from "./playable-chat.js";
import {
  buildCodebase,
  createFlowNode,
  nodeIdForIssuePath,
  shouldHidePlayableCanvasEdge,
  toFlowEdge,
  toFlowNode,
  uniqueNodeId,
  type GraphMeta,
  type PlayableFlowData,
  type PlayableFlowNode,
} from "./playable-flow.js";
import {
  playableEditorHistoryKey,
  preservePlayableEditorView,
  samePlayableEditorHistoryState,
} from "./playable-editor-history.js";
import {
  createPlayableClipboard,
  duplicatePlayableSelection,
  parsePlayableClipboard,
  type CopiedPlayableSelection,
} from "./playable-canvas-clipboard.js";
import {
  PLAYABLE_NODE_TYPES,
  PlayableCanvasContext,
} from "./playable-node-card.js";
import { getPlayableNodeButtonPreviews } from "./playable-node-button-preview.js";
import { playableNodeCoverAsset } from "./playable-node-cover.js";
import { routePlayableClipboardShortcut } from "./playable-editor-shortcuts.js";
import {
  PlayableAddControl,
  PlayableCanvasContextMenu,
} from "./playable-canvas-menus.js";
import { t, translateText } from "./i18n.js";

const DEFAULT_CANVAS_VIEWPORT = { x: 64, y: 32, zoom: 1 };
const NO_CANVAS_ISSUES: PlayableProjectValidationIssue[] = [];

const HISTORY_LIMIT = 50;
const SAVE_ATTEMPTS = 3;
const PROJECT_CHANGED = translateText(
  "The project changed while you were editing, so its latest version was loaded. Make your last change again.",
);

function sourceLocationForPick(
  html: string,
  pick: PlayablePickResult,
): ReturnType<typeof parsePlayableSourceLocation> {
  const original = pick.source
    ? parsePlayableSourceLocation(pick.source)
    : undefined;
  if (!original) return undefined;
  if (!new RegExp(`^${pick.tag}#[a-z][\\w-]*$`, "i").test(pick.cssPath))
    return original;
  const current = playableSourceLocationByCssPath(
    html,
    pick.cssPath,
    pick.tag,
  );
  return current ? { ...original, ...current } : undefined;
}

/** Earlier live edits can shift the columns of adjacent elements on the same line. */
function selectedSourceLocation(
  html: string,
  pick: PlayablePickResult,
  check?: (element: Element) => boolean,
): ReturnType<typeof parsePlayableSourceLocation> {
  const source = pick.source
    ? parsePlayableSourceLocation(pick.source)
    : undefined;
  if (!source) return undefined;
  try {
    const annotated = annotatePlayableSourceLocations(html, source.file);
    const document = new DOMParser().parseFromString(annotated, "text/html");
    const matches = document.querySelectorAll(pick.cssPath);
    const element = matches[0];
    if (
      matches.length !== 1 ||
      !element ||
      element.tagName.toLowerCase() !== pick.tag.toLowerCase() ||
      (check && !check(element))
    ) return undefined;
    const current = element.getAttribute(PLAYABLE_SOURCE_ATTRIBUTE);
    const location = current ? parsePlayableSourceLocation(current) : undefined;
    return location?.file === source.file ? location : undefined;
  } catch {
    return undefined;
  }
}

function sourceLocationForButtonReset(html: string, pick: PlayablePickResult) {
  if (pick.tag.toLowerCase() !== "button") return undefined;
  return selectedSourceLocation(html, pick, (button) =>
    (button.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset) || undefined) === pick.buttonAssetId &&
    (button.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.pressedAsset) || undefined) === pick.buttonPressedAssetId,
  );
}

/** A step to undo or redo: the codebase, and the source files as they were, when the step wrote any. */
interface HistoryEntry {
  id: number;
  label: string;
  createdAt: number;
  codebase: NodeCodebase;
  sources?: Record<string, string>;
}

/**
 * The editor for a Playable Nodes project: one canvas of Nodes, one edge per
 * Signal.
 * It speaks the editor's words (Scene, Exit, Variables); code and
 * graph.json keep the engine's (Node, Signal, State).
 */
export function PlayableEditorWorkspace({
  project,
  conversationId,
  agentBusy,
  workspaceRevision = 0,
  chatOnRight = false,
  chatCollapsed = false,
  onHome,
  onToggleChat,
  storyTreeCollapsed = false,
  onToggleStoryTreePanel,
  onChatContextChange,
  onStoryTreeVisibilityChange,
  onCanvasNodeIdsChange,
  onCanvasEndingNodeIdsChange,
  onCanvasEdgesChange,
  storyTreeCanvasStatus,
  storyTreeCanvasSyncProgress,
  storyTreeCanvasFitAfterRevision,
  onAskAgent,
  onSendToAgent,
  onCanvasSaveReady,
}: {
  project: ProjectState;
  conversationId?: string;
  agentBusy: boolean;
  workspaceRevision?: number;
  chatOnRight?: boolean;
  chatCollapsed?: boolean;
  onHome?: () => void;
  onToggleChat?: () => void;
  storyTreeCollapsed?: boolean;
  onToggleStoryTreePanel?: () => void;
  /** Receives what the open Workbench adds to the next chat message. */
  onChatContextChange?: (state: PlayableChatState | undefined) => void;
  onStoryTreeVisibilityChange?: (visible: boolean) => void;
  onCanvasNodeIdsChange?: (nodeIds: readonly string[]) => void;
  onCanvasEndingNodeIdsChange?: (nodeIds: readonly string[]) => void;
  onCanvasEdgesChange?: (
    edges: readonly PlayableStoryTreeCanvasEdge[],
  ) => void;
  storyTreeCanvasStatus?: PlayableStoryTreeCanvasStatus;
  storyTreeCanvasSyncProgress?: "generate" | "update" | "videos";
  storyTreeCanvasFitAfterRevision?: number;
  /** Puts a request in the chat prompt. */
  onAskAgent?: (text: string) => void;
  onCanvasSaveReady?: (save: (() => Promise<void>) | undefined) => void;
  /** Sends a request to the AI now, with the open Node as context. */
  onSendToAgent?: (text: string, contexts: PromptContext[]) => Promise<boolean>;
}) {
  const projectId = project.id;
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [loadedWorkspaceRevision, setLoadedWorkspaceRevision] =
    useState<number>();
  const [notice, setNotice] = useState<string>();
  const [graphMeta, setGraphMeta] = useState<GraphMeta>();
  const [nodes, setNodes] = useState<PlayableFlowNode[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [editorLayout, setEditorLayout] = useState<NodeEditorLayout>({
    version: 1,
    nodes: {},
    viewport: DEFAULT_CANVAS_VIEWPORT,
    view: "canvas",
  });
  const [codeRevision, setCodeRevision] = useState(0);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string>();
  const [openedNodeId, setOpenedNodeId] = useState<string>();
  const [elementClipboardCommand, setElementClipboardCommand] =
    useState<PlayableElementClipboardCommand>();
  const elementClipboardSequence = useRef(0);
  const [canvasContextMenu, setCanvasContextMenu] =
    useState<CanvasContextMenuState>();
  const canvasCopy = useRef<Promise<CopiedPlayableSelection | undefined>>(undefined);
  const [canPaste, setCanPaste] = useState(false);
  const insertCopy = useRef(insertNodeCopy);
  useLayoutEffect(() => {
    insertCopy.current = insertNodeCopy;
  });
  const [presets, setPresets] = useState<PlayablePresetSummary[]>([]);
  const contentVersion = useMemo(
    () => ({ projectId, workspaceRevision, codeRevision }),
    [projectId, workspaceRevision, codeRevision],
  );
  const [canvasVersion, setCanvasVersion] = useState<typeof contentVersion>();
  const [validatedCanvas, setValidatedCanvas] = useState<{
    version: typeof contentVersion;
    result: PlayableCanvasValidation;
  }>();
  // Keep the last validated buttons on the canvas while a local save is revalidated.
  const canvasResult =
    validatedCanvas?.version.projectId === projectId &&
    validatedCanvas.version.workspaceRevision === workspaceRevision
      ? validatedCanvas.result
      : undefined;
  const issues = validatedCanvas?.version === contentVersion ? validatedCanvas.result.issues : NO_CANVAS_ISSUES;
  const previewNodes = canvasResult?.nodes;
  const currentPreviewNodes =
    validatedCanvas?.version === contentVersion ? previewNodes : undefined;
  const [projectSettingsOpen, setProjectSettingsOpen] = useState(false);
  const [building, setBuilding] = useState(false);
  const [exportStage, setExportStage] = useState<StoryExportStage>();
  const demoExport = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => demoExport.current?.abort(), []);
  const [playtesting, setPlaytesting] = useState(false);
  const [writing, setWriting] = useState(false);
  const latestCodebase = useRef<NodeCodebase | undefined>(undefined);
  const repairingSceneSources = useRef(new Set<string>());
  const canvas = useRef<ReactFlowInstance<PlayableFlowNode, Edge>>(null);
  /** What the editor last read from or wrote to disk, and the revision a save has to start from. */
  const diskCodebase = useRef<
    { codebase: NodeCodebase; revision: string } | undefined
  >(undefined);
  /** Counts the versions loaded from disk, so a save queued before a load is not written over it. */
  const diskGeneration = useRef(0);
  const queuedCodebase = useRef<string | undefined>(undefined);
  const saveChain = useRef(Promise.resolve());
  const undoHistory = useRef<HistoryEntry[]>([]);
  const redoHistory = useRef<HistoryEntry[]>([]);
  const pendingSceneWrites = useRef(new Set<Promise<unknown>>());
  /** What the editor last wrote to each source file it changed, for undo to swap back. */
  const writtenSources = useRef<Record<string, string>>({});
  const historyObserved = useRef<NodeCodebase | undefined>(undefined);
  const historyObservedJson = useRef<string | undefined>(undefined);
  const historyPendingBase = useRef<NodeCodebase | undefined>(undefined);
  const historyPendingLabel = useRef<string | undefined>(undefined);
  const historyNextLabel = useRef<string | undefined>(undefined);
  const historyTimer = useRef<number | undefined>(undefined);
  const historyGestureBase = useRef<NodeCodebase | undefined>(undefined);
  const historySequence = useRef(0);
  const [, setUndoRedoRevision] = useState(0);
  const handledStoryTreeCanvasFitRevision = useRef<number | undefined>(
    undefined,
  );

  const codebase = useMemo(
    () =>
      graphMeta
        ? buildCodebase(graphMeta, nodes, edges, editorLayout, "canvas")
        : undefined,
    [graphMeta, nodes, edges, editorLayout],
  );
  const inspection = useProjectWarning(projectId, codebase?.graph, currentPreviewNodes, openNode, "play");
  const canvasNodeIdsKey = useMemo(
    () => nodes.map((node) => node.id).join("\u0000"),
    [nodes],
  );
  const canvasEndingNodeIdsKey = useMemo(
    () =>
      nodes
        .filter((node) => isPlayableStoryEnding(node.data.node, codebase?.graph.edges))
        .map((node) => node.id)
        .join("\u0000"),
    [codebase?.graph.edges, nodes],
  );
  latestCodebase.current = codebase;
  const playerViewport = graphMeta?.viewport ?? { width: 1280, height: 720 };
  const playerViewportAspect = playerViewport.width / playerViewport.height;
  const canvasStageWidth = 440 * Math.min(1, playerViewportAspect);
  const canvasStageHeight = 440 / Math.max(1, playerViewportAspect);
  const canUndo = Boolean(
    historyPendingBase.current || undoHistory.current.length,
  );
  const canRedo = !historyPendingBase.current && redoHistory.current.length > 0;
  const openedNode =
    phase === "ready"
      ? nodes.find((node) => node.id === openedNodeId)?.data.node
      : undefined;

  useEffect(() => {
    onStoryTreeVisibilityChange?.(!openedNodeId);
  }, [onStoryTreeVisibilityChange, openedNodeId]);

  const saveCanvasViewport = useCallback(
    (viewport: { x: number; y: number; zoom: number }) => {
      setEditorLayout((current) => ({ ...current, viewport }));
    },
    [],
  );

  useEffect(() => {
    if (phase === "ready")
      onCanvasNodeIdsChange?.(
        canvasNodeIdsKey ? canvasNodeIdsKey.split("\u0000") : [],
      );
  }, [canvasNodeIdsKey, onCanvasNodeIdsChange, phase]);

  useEffect(() => {
    if (phase === "ready")
      onCanvasEndingNodeIdsChange?.(
        canvasEndingNodeIdsKey
          ? canvasEndingNodeIdsKey.split("\u0000")
          : [],
      );
  }, [canvasEndingNodeIdsKey, onCanvasEndingNodeIdsChange, phase]);

  useEffect(() => {
    if (phase !== "ready") return;
    onCanvasEdgesChange?.(
      edges.flatMap((edge) =>
        edge.sourceHandle
          ? [
              {
                sourceNodeId: edge.source,
                sourceSignalId: edge.sourceHandle,
                targetNodeId: edge.target,
              },
            ]
          : [],
      ),
    );
  }, [edges, onCanvasEdgesChange, phase]);

  // Whether the open Scene has a background the editor can set, and whether it shows anything yet.
  const [backdrop, setBackdrop] = useState<"missing" | "set">();
  const [affectionConfig, setAffectionConfig] = useState<PlayableAffectionConfig>();
  const openedHtml = openedNode?.source.html;
  const [sceneRetry, setSceneRetry] = useState(0);
  useEffect(() => {
    setBackdrop(undefined);
    setAffectionConfig(undefined);
  }, [projectId, openedHtml, openedNode?.id, workspaceRevision]);

  useEffect(() => {
    if (!openedHtml) return;
    const controller = new AbortController();
    void getWorkspaceFile(projectId, openedHtml, controller.signal).then(
      (file) => {
        if (!controller.signal.aborted) {
          const html =
            file.content !== undefined && !file.truncated
              ? file.content
              : undefined;
          setBackdrop(html !== undefined ? playableBackdrop(html) : undefined);
          setAffectionConfig(html ? readPlayableAffectionConfig(html) : undefined);
          const current = latestCodebase.current;
          const currentNode = current?.graph.nodes.find(
            (node) => node.id === openedNode?.id,
          );
          if (html && current && currentNode) {
            const withBackdrop = restorePlayableBackdropDeclaration(current.graph, currentNode.id, html);
            const repairedGraph = removeOrphanedPlayableButtonSignals(
              withBackdrop,
              currentNode.id,
              html,
            );
            if (repairedGraph !== current.graph) {
              const repairedNode = repairedGraph.nodes.find(
                (node) => node.id === currentNode.id,
              );
              const retainedSignals = new Set(
                repairedNode?.signals.map((signal) => signal.id),
              );
              const removedSignals = currentNode.signals
                .filter((signal) => !retainedSignals.has(signal.id))
                .map((signal) => signal.id);
              const repairKey = `${currentNode.id}:${repairedNode?.assets.join(",")}:${removedSignals.join(",")}`;
              if (!repairingSceneSources.current.has(repairKey)) {
                repairingSceneSources.current.add(repairKey);
                void writeSources(
                  repairedGraph,
                  {},
                  {},
                  withBackdrop === current.graph ? t("playableWorkbench.historyCleanupButtonExits") : t("playableWorkbench.historyRestoreBackdrop"),
                ).then(
                  () => repairingSceneSources.current.delete(repairKey),
                  () => repairingSceneSources.current.delete(repairKey),
                );
              }
            }
          }
        }
      },
      () => {
        if (!controller.signal.aborted) setAffectionConfig(undefined);
      },
    );
    return () => controller.abort();
  }, [projectId, openedHtml, openedNode?.id, workspaceRevision, codeRevision, sceneRetry]);

  useEffect(() => {
    // Canvas validation already returns the HTML for this content revision.
    // A drag or selection updates the graph but must not re-fetch every Scene.
    const original = latestCodebase.current?.graph;
    if (phase !== "ready" || !original || !currentPreviewNodes) return;
    if (!original.nodes.every(({ id }) => currentPreviewNodes[id]?.html !== undefined)) return;
    const repaired = original.nodes.reduce(
      (graph, { id }) =>
        repairPlayableSwipeOutcomeSignals(graph, id, currentPreviewNodes[id]!.html),
      original,
    );
    if (repaired === original) return;
    const key = `graph:${projectId}:${workspaceRevision}:${codeRevision}`;
    if (repairingSceneSources.current.has(key)) return;
    repairingSceneSources.current.add(key);
    void writeSources(
      repaired,
      {},
      {},
      t("playableWorkbench.historyCleanupButtonExits"),
    ).then(
      () => repairingSceneSources.current.delete(key),
      () => repairingSceneSources.current.delete(key),
    );
  }, [projectId, phase, currentPreviewNodes, workspaceRevision, codeRevision]);

  // An undo or an Agent edit can remove the open Node; go back to the canvas.
  useEffect(() => {
    if (
      phase === "ready" &&
      openedNodeId &&
      !nodes.some((node) => node.id === openedNodeId)
    )
      setOpenedNodeId(undefined);
  }, [phase, nodes, openedNodeId]);

  useEffect(() => {
    let disposed = false;
    setPhase("loading");
    setLoadedWorkspaceRevision(undefined);
    canvas.current = null;
    resetHistory();
    setCanvasContextMenu(undefined);
    canvasCopy.current = undefined;
    setCanPaste(false);
    void Promise.all([
      getNodeCodebase(projectId),
      listPlayablePresets().catch(() => ({
        presets: [] as PlayablePresetSummary[],
      })),
    ])
      .then(([loaded, catalog]) => {
        if (disposed) return;
        applyCodebase(loaded, { diskRevision: loaded.revision });
        setLoadedWorkspaceRevision(workspaceRevision);
        setPresets(catalog.presets);
        setPhase("ready");
      })
      .catch((error) => {
        if (disposed) return;
        setNotice(errorMessage(error));
        setPhase("error");
      });
    return () => {
      disposed = true;
      canvasCopy.current = undefined;
    };
  }, [projectId, workspaceRevision]);

  useEffect(() => {
    // The Scene workbench previews its own node. Coalesce edits made there
    // into one canvas validation when the author returns to the cards.
    if (phase === "ready" && loadedWorkspaceRevision === workspaceRevision && !openedNodeId)
      setCanvasVersion(contentVersion);
  }, [phase, loadedWorkspaceRevision, workspaceRevision, openedNodeId, contentVersion]);

  useEffect(() => {
    if (!canvasVersion) return;
    const controller = new AbortController();
    void getPlayableCanvasValidation(canvasVersion.projectId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setValidatedCanvas({ version: canvasVersion, result });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [canvasVersion]);

  /**
   * Adopts a whole codebase into the editor. `diskRevision` says it is what
   * the files hold, which makes the serialized form the save baseline, so
   * opening a project does not write it straight back; an undo has to save,
   * so it passes nothing.
   */
  function applyCodebase(
    loaded: NodeCodebase,
    options: { diskRevision?: string } = {},
  ): NodeCodebase {
    const { nodes: graphNodes, edges: graphEdges, ...meta } = loaded.graph;
    const layout = { ...loaded.editorLayout, view: "canvas" as const };
    const flowNodes = graphNodes.map((node) =>
      toFlowNode(node, layout),
    );
    const flowEdges = graphEdges.map(toFlowEdge);
    setGraphMeta(meta);
    setNodes(flowNodes);
    setEdges(flowEdges);
    setEditorLayout(layout);
    const applied = buildCodebase(
      meta,
      flowNodes,
      flowEdges,
      layout,
      "canvas",
    );
    latestCodebase.current = applied;
    if (options.diskRevision !== undefined) {
      queuedCodebase.current = JSON.stringify(applied);
      diskCodebase.current = {
        codebase: applied,
        revision: options.diskRevision,
      };
      diskGeneration.current += 1;
    }
    observeHistory(applied);
    setSelectedEdgeId(undefined);
    return applied;
  }

  /** History steps are whole codebases, so none may outlive the version on disk they were taken from. */
  function resetHistory(): void {
    window.clearTimeout(historyTimer.current);
    undoHistory.current = [];
    redoHistory.current = [];
    writtenSources.current = {};
    historyObserved.current = undefined;
    historyObservedJson.current = undefined;
    historyPendingBase.current = undefined;
    historyPendingLabel.current = undefined;
    historyNextLabel.current = undefined;
    historyGestureBase.current = undefined;
    historySequence.current = 0;
  }

  /** Loads a version that reached disk while the editor was open, as reopening the project would. */
  function adoptDiskCodebase(loaded: NodeCodebase, revision: string): void {
    const previous = diskCodebase.current?.codebase;
    resetHistory();
    applyCodebase(loaded, { diskRevision: revision });
    if (!previous || !samePlayableGraph(previous.graph, loaded.graph))
      setCodeRevision((current) => current + 1);
    updateUndoRedoControls();
  }

  /**
   * Writes a codebase from the revision the editor last saw, and resolves
   * with whether it was written. graph.json and editor/layout.json are not
   * written over a version the editor has not seen: when the Agent changed
   * the graph since, moved Scenes, the viewport, and edited source files are
   * saved on its graph, and a change to the graph itself is given up for it.
   */
  async function writeCodebase(
    next: NodeCodebaseUpdate,
    queuedGeneration: number,
  ): Promise<boolean> {
    let generation = queuedGeneration;
    let outgoing = next;
    /** The save baseline while a carried layout is on its way, to drop if it does not arrive. */
    let carriedBaseline: string | undefined;
    try {
      for (let attempt = 1; ; attempt += 1) {
        const disk = diskCodebase.current;
        if (generation !== diskGeneration.current || !disk) {
          // A newer version was loaded since this save was queued. Its graph is
          // the one to keep; only a save that would not have changed it is let go quietly.
          if (
            !outgoing.sources &&
            !outgoing.sourceDeletions &&
            disk &&
            samePlayableGraph(outgoing.graph, disk.codebase.graph)
          )
            return false;
          throw new Error(PROJECT_CHANGED);
        }
        try {
          const saved = await updateNodeCodebase(projectId, {
            ...outgoing,
            revision: disk.revision,
          });
          if (generation === diskGeneration.current) {
            diskCodebase.current = {
              codebase: {
                graph: outgoing.graph,
                editorLayout: outgoing.editorLayout,
              },
              revision: saved.revision,
            };
            // Canvas positions, viewport and guides are persisted for the editor;
            // none of them change the running Scene or its compiler diagnostics.
            if (
              Object.keys(outgoing.sources ?? {}).length > 0 ||
              (outgoing.sourceDeletions?.length ?? 0) > 0 ||
              !samePlayableGraph(disk.codebase.graph, outgoing.graph)
            )
              setCodeRevision((current) => current + 1);
          }
          return true;
        } catch (cause) {
          if (!(cause instanceof ApiError) || cause.status !== 409) throw cause;
          if (outgoing.expectedSourceHashes) throw cause;
          if (attempt === SAVE_ATTEMPTS)
            throw new Error(
              "The project keeps changing. Try again in a moment.",
            );
        }
        const remote = await getNodeCodebase(projectId);
        if (generation !== diskGeneration.current) continue;
        if (
          samePlayableGraph(remote.graph, disk.codebase.graph) &&
          JSON.stringify(remote.editorLayout) ===
            JSON.stringify(disk.codebase.editorLayout)
        ) {
          // Formatting changed, so retry without resetting the editor or its history.
          diskCodebase.current = {
            codebase: disk.codebase,
            revision: remote.revision,
          };
          continue;
        }
        // Rebase the request first (a copy is not shown until its sources are saved),
        // then carry edits made on the canvas while it waited.
        const pending = rebasePlayableCodebase(disk.codebase, outgoing, remote);
        const carried = pending
          ? rebasePlayableCodebase(
              disk.codebase,
              latestCodebase.current ?? outgoing,
              pending,
            )
          : undefined;
        adoptDiskCodebase(remote, remote.revision);
        if (!carried) throw new Error(PROJECT_CHANGED);
        // Shown before it is saved, so what the author does meanwhile is done to the graph from disk.
        const shown = applyCodebase(carried);
        carriedBaseline = JSON.stringify(shown);
        queuedCodebase.current = carriedBaseline;
        generation = diskGeneration.current;
        outgoing = { ...outgoing, ...shown };
      }
    } catch (cause) {
      // The carried layout is shown but not on disk; let the next change save it.
      if (
        carriedBaseline !== undefined &&
        queuedCodebase.current === carriedBaseline
      )
        queuedCodebase.current = undefined;
      throw cause;
    }
  }

  function updateUndoRedoControls(): void {
    setUndoRedoRevision((revision) => revision + 1);
  }

  function observeHistory(next: NodeCodebase): void {
    historyObserved.current = structuredClone(next);
    historyObservedJson.current = playableEditorHistoryKey(next);
  }

  function beginHistoryAction(label: string): void {
    commitPendingHistory();
    historyNextLabel.current = label;
  }

  function createHistoryEntry(
    snapshot: NodeCodebase,
    sources?: Record<string, string>,
    label = t("playableWorkbench.historyEdit"),
  ): HistoryEntry {
    return {
      id: ++historySequence.current,
      label,
      createdAt: Date.now(),
      codebase: structuredClone(snapshot),
      ...(sources ? { sources } : {}),
    };
  }

  function pushUndoSnapshot(
    snapshot: NodeCodebase,
    sources?: Record<string, string>,
    label = t("playableWorkbench.historyEdit"),
  ): HistoryEntry {
    const entry = createHistoryEntry(snapshot, sources, label);
    undoHistory.current.push(entry);
    if (undoHistory.current.length > HISTORY_LIMIT) undoHistory.current.shift();
    return entry;
  }

  function commitPendingHistory(): void {
    window.clearTimeout(historyTimer.current);
    historyTimer.current = undefined;
    const pending = historyPendingBase.current;
    if (!pending) return;
    pushUndoSnapshot(pending, undefined, historyPendingLabel.current);
    historyPendingBase.current = undefined;
    historyPendingLabel.current = undefined;
    updateUndoRedoControls();
  }

  /**
   * Puts the editor back to a history entry, and the source files it names
   * back to what they held then. The entry for the other stack keeps what
   * the files hold now, so the step can be taken again.
   */
  function restoreHistory(
    entry: HistoryEntry,
    current: NodeCodebase,
  ): { entry: HistoryEntry; saved: Promise<void> } {
    const sources = entry.sources;
    const reverse: HistoryEntry = {
      id: ++historySequence.current,
      label: entry.label,
      createdAt: Date.now(),
      codebase: structuredClone(current),
    };
    if (sources) {
      reverse.sources = Object.fromEntries(
        Object.keys(sources).map((path) => [
          path,
          writtenSources.current[path] ?? "",
        ]),
      );
      writtenSources.current = { ...writtenSources.current, ...sources };
    }
    const target = preservePlayableEditorView(entry.codebase, current);
    applyCodebase(target);
    const saved = sources
      ? save({ ...target, sources })
      : Promise.resolve();
    updateUndoRedoControls();
    return { entry: reverse, saved };
  }

  function undoEditorChange(): Promise<void> | undefined {
    const current = latestCodebase.current ?? codebase;
    if (!current) return undefined;
    historyNextLabel.current = undefined;
    window.clearTimeout(historyTimer.current);
    historyTimer.current = undefined;
    const pending = historyPendingBase.current;
    const next = pending
      ? createHistoryEntry(pending, undefined, historyPendingLabel.current)
      : undoHistory.current.pop();
    if (!next) return undefined;
    historyPendingBase.current = undefined;
    historyPendingLabel.current = undefined;
    historyNextLabel.current = undefined;
    const restored = restoreHistory(next, current);
    redoHistory.current.push(restored.entry);
    return restored.saved;
  }

  function redoEditorChange(): Promise<void> | undefined {
    const current = latestCodebase.current ?? codebase;
    if (!current || historyPendingBase.current) return undefined;
    historyNextLabel.current = undefined;
    const next = redoHistory.current.pop();
    if (!next) return undefined;
    const restored = restoreHistory(next, current);
    undoHistory.current.push(restored.entry);
    return restored.saved;
  }

  function trackSceneWrite<T>(operation: Promise<T>): Promise<T> {
    pendingSceneWrites.current.add(operation);
    void operation.then(() => pendingSceneWrites.current.delete(operation), () => pendingSceneWrites.current.delete(operation));
    return operation;
  }

  async function sceneHistoryCommand(command: "undo" | "redo"): Promise<boolean> {
    await Promise.allSettled([...pendingSceneWrites.current]);
    const operation = command === "undo" ? undoEditorChange() : redoEditorChange();
    if (!operation) return false;
    await operation;
    return true;
  }

  function beginHistoryGesture(): void {
    if (!codebase) return;
    commitPendingHistory();
    historyNextLabel.current = undefined;
    historyGestureBase.current = structuredClone(codebase);
  }

  function finishHistoryGesture(): void {
    window.setTimeout(() => {
      const base = historyGestureBase.current;
      const current = latestCodebase.current;
      historyGestureBase.current = undefined;
      if (!base || !current || samePlayableEditorHistoryState(base, current))
        return;
      pushUndoSnapshot(base, undefined, t("playableWorkbench.historyMoveScene"));
      redoHistory.current = [];
      observeHistory(current);
      updateUndoRedoControls();
    }, 0);
  }

  function arrangeStoryNodes(): void {
    const instance = canvas.current;
    if (!instance || nodes.length < 2 || !codebase) return;
    const positions = arrangePlayableNodes(
      instance.getNodes(),
      instance.getEdges(),
      codebase.graph.entryNodeId,
    );
    if (
      nodes.every((node) => {
        const position = positions[node.id];
        return (
          position?.x === node.position.x && position?.y === node.position.y
        );
      })
    )
      return;

    beginHistoryGesture();
    redoHistory.current = [];
    setNodes((current) =>
      current.map((node) => ({
        ...node,
        position: positions[node.id] ?? node.position,
      })),
    );
    window.requestAnimationFrame(() => {
      const fit = canvas.current?.fitView({ padding: 0.2, duration: 200 });
      if (fit) void fit.then(finishHistoryGesture, finishHistoryGesture);
      else finishHistoryGesture();
    });
  }

  useEffect(() => {
    if (phase !== "ready" || !codebase) return;
    const serialized = playableEditorHistoryKey(codebase);
    if (!historyObserved.current || historyObservedJson.current === undefined) {
      observeHistory(codebase);
      updateUndoRedoControls();
      return;
    }
    if (serialized === historyObservedJson.current) return;
    if (historyGestureBase.current) {
      observeHistory(codebase);
      return;
    }
    if (!historyPendingBase.current) {
      historyPendingBase.current = structuredClone(historyObserved.current);
      historyPendingLabel.current =
        historyNextLabel.current ?? t("playableWorkbench.historyEditScene");
      historyNextLabel.current = undefined;
    }
    redoHistory.current = [];
    observeHistory(codebase);
    window.clearTimeout(historyTimer.current);
    historyTimer.current = window.setTimeout(commitPendingHistory, 450);
    updateUndoRedoControls();
  }, [codebase, phase]);

  useEffect(() => () => window.clearTimeout(historyTimer.current), []);

  useEffect(() => {
    if (projectSettingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        isTextEntry(event.target) ||
        event.altKey ||
        !(event.metaKey || event.ctrlKey)
      )
        return;
      if (
        routePlayableClipboardShortcut(
          event,
          Boolean(openedNodeId),
          (action) =>
            setElementClipboardCommand({
              action,
              sequence: ++elementClipboardSequence.current,
            }),
          (action) => {
            if (action === "copy") {
              if (!nodes.some((node) => node.selected)) return false;
              event.preventDefault();
              copySelection();
              return true;
            }
            event.preventDefault();
            void pasteSelectionAt(pastePosition());
            return true;
          },
        )
      )
        return;
      const step = undoShortcut(event);
      if (!step) return;
      if (openedNodeId) return;
      event.preventDefault();
      void (step === "redo" ? redoEditorChange() : undoEditorChange())?.catch(
        () => {},
      );
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    codebase,
    writing,
    nodes,
    projectSettingsOpen,
    openedNodeId,
  ]);

  // A hidden navigation Exit has no line to select, so its row can select the
  // connection for deletion; visible navigation lines use the same handler.
  const selectedNavigation = Boolean(
    selectedEdgeId &&
    edges.some(
      (edge) =>
        edge.id === selectedEdgeId &&
        nodes
          .find((node) => node.id === edge.source)
          ?.data.node.signals.some(
            (signal) =>
              signal.id === edge.sourceHandle && signal.role === "navigation",
          ),
    ),
  );
  useEffect(() => {
    if (!selectedNavigation || openedNodeId || projectSettingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.key !== "Delete" && event.key !== "Backspace") ||
        isTextEntry(event.target)
      )
        return;
    beginHistoryAction(t("playableWorkbench.historyDeleteConnection"));
      setEdges((current) =>
        current.filter((edge) => edge.id !== selectedEdgeId),
      );
      setSelectedEdgeId(undefined);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedNavigation, selectedEdgeId, openedNodeId, projectSettingsOpen]);

  const save = useCallback(
    (next: NodeCodebaseUpdate): Promise<void> => {
      const serialized = JSON.stringify(next);
      if (serialized === queuedCodebase.current) return saveChain.current;
      queuedCodebase.current = serialized;
      const generation = diskGeneration.current;
      const written = saveChain.current
        .catch(() => undefined)
        .then(() => writeCodebase(next, generation));
      const operation = written.then(() => undefined);
      saveChain.current = operation;
      void written.then(
        (saved) => {
          // A save let go for a newer version on disk leaves that version's notice in place.
          if (!saved) return;
          setNotice(undefined);
          // Source edits also update the in-memory codebase. Keep the queued
          // value in the same shape as the later autosave, otherwise that
          // autosave writes the same graph a second time and refreshes the
          // live preview unnecessarily.
          if (queuedCodebase.current === serialized)
            queuedCodebase.current = JSON.stringify({
              graph: next.graph,
              editorLayout: next.editorLayout,
            });
        },
        (error) => {
          if (queuedCodebase.current === serialized)
            queuedCodebase.current = undefined;
          setNotice(`Could not save your changes: ${errorMessage(error)}`);
        },
      );
      return operation;
    },
    [projectId],
  );

  const flushCurrentCanvas = useCallback(async () => {
    const pending = latestCodebase.current;
    if (!pending) return saveChain.current;
    // React Flow delays onMoveEnd while scrolling; read the displayed view on close.
    const viewport = canvas.current?.getViewport();
    await save(
      viewport
        ? { ...pending, editorLayout: { ...pending.editorLayout, viewport } }
        : pending,
    );
  }, [save]);

  useEffect(() => {
    if (phase !== "ready") return;
    onCanvasSaveReady?.(flushCurrentCanvas);
    return () => onCanvasSaveReady?.(undefined);
  }, [flushCurrentCanvas, onCanvasSaveReady, phase]);

  useEffect(() => {
    if (phase !== "ready" || !codebase) return;
    const timeout = window.setTimeout(() => {
      void save(codebase).catch(() => {});
    }, 350);
    return () => window.clearTimeout(timeout);
  }, [codebase, phase, save]);

  useEffect(() => {
    if (phase !== "ready") return;
    const flushPendingCodebase = () => {
      const pending = latestCodebase.current;
      const disk = diskCodebase.current?.codebase;
      if (
        !pending ||
        (disk &&
          JSON.stringify({
            graph: pending.graph,
            editorLayout: pending.editorLayout,
          }) === JSON.stringify(disk))
      )
        return;
      const viewport = canvas.current?.getViewport();
      const outgoing = viewport
        ? {
            ...pending,
            editorLayout: { ...pending.editorLayout, viewport },
          }
        : pending;
      void save(outgoing).catch(() => {});
    };
    window.addEventListener("pagehide", flushPendingCodebase);
    return () => window.removeEventListener("pagehide", flushPendingCodebase);
  }, [phase, save]);

  useEffect(
    () => () => {
      const pending = latestCodebase.current;
      if (pending) void save(pending).catch(() => {});
    },
    [save],
  );

  const onNodesChange = useCallback(
    (changes: NodeChange<PlayableFlowNode>[]) => {
      setNodes((current) => applyNodeChanges(changes, current));
    },
    [],
  );

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    if (changes.some((change) => change.type === "remove"))
      beginHistoryAction(t("playableWorkbench.historyDeleteConnection"));
    setEdges((current) => applyEdgeChanges(changes, current));
  }, []);

  /** One Signal leads to one Node, so a new edge replaces the Signal's old one. */
  function onConnect(connection: Connection): void {
    const { source, target, sourceHandle } = connection;
    if (!source || !target || !sourceHandle) return;
    if (
      edges.some(
        (edge) =>
          edge.source === source &&
          edge.sourceHandle === sourceHandle &&
          edge.target === target &&
          edge.data?.mode !== "push",
      )
    )
      return;
    beginHistoryAction(t("playableWorkbench.historyConnectExit"));
    setEdges((current) => {
      const kept = current.filter(
        (edge) => edge.source !== source || edge.sourceHandle !== sourceHandle,
      );
      return [
        ...kept,
        toFlowEdge({
          id: playableEdgeId(kept, source, sourceHandle),
          source: { nodeId: source, signal: sourceHandle },
          targetNodeId: target,
          mode: "replace",
        }),
      ];
    });
  }

  /** Selects a connection, as clicking its line does. */
  function selectEdge(edgeId: string): void {
    setCanvasContextMenu(undefined);
    setNodes((current) =>
      current.map((node) =>
        node.selected ? { ...node, selected: false } : node,
      ),
    );
    setSelectedEdgeId(edgeId);
  }

  function renameNode(nodeId: string, title: string): void {
    setNodes((current) =>
      current.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: { ...node.data, node: { ...node.data.node, title } },
            }
          : node,
      ),
    );
  }

  function setStoryOption(
    nodeId: string,
    option: "hidden" | "ending",
    value: boolean,
  ): void {
    const existing = nodes.find((node) => node.id === nodeId)?.data.node;
    if (!existing || existing.story?.[option] === value) return;
    beginHistoryAction(
      option === "ending"
        ? t("playableWorkbench.historySetEndingScene")
        : t("playableWorkbench.historyHideScene"),
    );
    setNodes((current) =>
      current.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                node: withPlayableStoryOption(
                  node.data.node,
                  option,
                  value,
                  codebase?.graph.edges,
                ),
              },
            }
          : node,
      ),
    );
  }

  /**
   * Adopts a graph edited as a whole (by the Workbench inspector) while
   * keeping canvas positions and selection.
   */
  function applyGraph(next: NodeGraph): void {
    const current = latestCodebase.current ?? codebase;
    if (current) latestCodebase.current = { ...current, graph: next };
    const { nodes: graphNodes, edges: graphEdges, ...meta } = next;
    setGraphMeta(meta);
    setNodes((current) =>
      current.map((node) => {
        const updated = graphNodes.find(
          (candidate) => candidate.id === node.id,
        );
        return updated
          ? { ...node, data: { ...node.data, node: updated } }
          : node;
      }),
    );
    setEdges((current) =>
      graphEdges.map((edge) => {
        const flow = toFlowEdge(edge);
        return current.find((candidate) => candidate.id === edge.id)?.selected
          ? { ...flow, selected: true }
          : flow;
      }),
    );
  }

  /** Adopts a graph and saves it now, instead of on the next autosave. */
  async function writeGraph(
    graph: NodeGraph,
    label = t("playableWorkbench.historyAddSceneAsset"),
  ): Promise<void> {
    const current = latestCodebase.current ?? codebase;
    if (!current) return;
    beginHistoryAction(label);
    applyGraph(graph);
    await save({ graph, editorLayout: current.editorLayout });
  }

  /**
   * Adopts a graph and writes source files with it as one undoable step.
   * `before` holds what the files held, for undo to put back.
   */
  async function writeSources(
    graph: NodeGraph,
    sources: Record<string, string>,
    before: Record<string, string>,
    label = t("playableWorkbench.historyEditScene"),
    expectedSourceHashes?: Record<string, string>,
  ): Promise<HistoryEntry | undefined> {
    const current = latestCodebase.current ?? codebase;
    if (!current) return undefined;
    commitPendingHistory();
    // The base stops the graph change from being recorded as a separate step.
    const base = structuredClone(current);
    historyGestureBase.current = base;
    const generation = diskGeneration.current;
    try {
      if (!expectedSourceHashes) applyGraph(graph);
      await save({ graph, editorLayout: current.editorLayout, sources, ...(expectedSourceHashes ? { expectedSourceHashes } : {}) });
      if (expectedSourceHashes && generation === diskGeneration.current) applyGraph(graph);
    } finally {
      if (historyGestureBase.current === base)
        historyGestureBase.current = undefined;
    }
    // The save loaded the Agent's changes; undoing to `base` would take them back.
    if (generation !== diskGeneration.current) return undefined;
    writtenSources.current = { ...writtenSources.current, ...sources };
    const entry = pushUndoSnapshot(base, before, label);
    redoHistory.current = [];
    if (latestCodebase.current) observeHistory(latestCodebase.current);
    updateUndoRedoControls();
    return entry;
  }

  /**
   * Writes a text edit from the preview back to the surface HTML that holds
   * it, and renames the Exit it labels. False when it cannot be done in place.
   */
  async function writeText(edit: PlayableTextEdit): Promise<boolean> {
    const graph = codebase?.graph;
    const location = edit.pick.source
      ? parsePlayableSourceLocation(edit.pick.source)
      : undefined;
    const node = graph?.nodes.find(
      (candidate) => candidate.id === edit.pick.nodeId,
    );
    if (!graph || !location || !node || node.source.html !== location.file)
      return false;
    const file = await getWorkspaceFile(projectId, location.file);
    const before = file.truncated ? undefined : file.content;
    const currentLocation = before === undefined
      ? undefined
      : sourceLocationForPick(before, edit.pick);
    const html =
      before === undefined || !currentLocation
        ? undefined
        : replacePlayableElementText(
            before,
            currentLocation,
            edit.sourceBefore ?? edit.before,
            edit.after,
          );
    if (before === undefined || html === undefined) return false;
    const signal = node.signals.find(
      (candidate) => candidate.id === edit.pick.signal,
    );
    const originalText = edit.sourceBefore ?? edit.before;
    const next =
      signal && signal.label.trim() === originalText.trim()
        ? setPlayableSignalLabel(graph, node.id, signal.id, edit.after.trim())
        : graph;
    await writeSources(
      next,
      { [location.file]: html },
      { [location.file]: before },
      t("playableWorkbench.historyEditText"),
    );
    return true;
  }

  async function writeTextStyle(
    pick: PlayablePickResult,
    property: PlayableTextStyleProperty,
    value: string,
  ): Promise<boolean> {
    const graph = latestCodebase.current?.graph;
    const node = graph?.nodes.find((item) => item.id === pick.nodeId);
    if (
      !graph || !node || node.id !== openedNodeId || !pick.source ||
      parsePlayableSourceLocation(pick.source)?.file !== node.source.html
    ) return false;
    let cssProperty: PlayableElementStyleProperty;
    switch (property) {
      case "textGlow":
      case "textShadow":
      case "textGradient":
        if (value && !validTextEffect(property, value)) return false;
        cssProperty = effectVariables[property];
        break;
      case "fontFamily":
        if (value && (value.length > 120 || /[;{}<>]/.test(value))) return false;
        cssProperty = "font-family";
        break;
      case "fontSize":
        if (value && !/^\d+px$/.test(value)) return false;
        cssProperty = PLAYABLE_TEXT_SIZE;
        break;
      case "textColor":
        if (value && !/^#[0-9a-fA-F]{6}$/.test(value)) return false;
        cssProperty = PLAYABLE_TEXT_COLOR;
        break;
      case "textStroke":
        if (value && !/^\d+px$/.test(value)) return false;
        cssProperty = PLAYABLE_TEXT_STROKE;
        break;
      case "textStrokeColor":
        if (value && !/^#[0-9a-fA-F]{6}$/.test(value)) return false;
        cssProperty = PLAYABLE_TEXT_STROKE_COLOR;
        break;
      default:
        return false;
    }
    const path = node.source.html;
    const file = await getWorkspaceFile(projectId, path);
    if (file.truncated || file.content === undefined) return false;
    const location = selectedSourceLocation(file.content, pick, (element) =>
      element.matches('button, [role="button"]') ||
      Array.from(element.childNodes).some((child) => child.nodeType === 3 && child.textContent?.trim()),
    );
    if (!location) return false;
    const html = setPlayableElementStyle(
      file.content, location, pick.tag, cssProperty, value || undefined,
    );
    if (html === undefined) return false;
    return Boolean(await writeSources(
      graph, { [path]: html }, { [path]: file.content },
      t("playableWorkbench.historyChangeTextStyle"),
    ));
  }

  async function writeElementCopies(
    copies: PlayableElementCopy[],
  ): Promise<Record<string, string> | undefined> {
    const graph = codebase?.graph;
    const node = graph?.nodes.find(
      (candidate) => candidate.id === openedNodeId,
    );
    if (
      !graph ||
      !node ||
      copies.some(
        (copy) =>
          copy.pick.nodeId !== node.id ||
          !copy.pick.source ||
          copy.pick.mediaSlot === "backdrop",
      )
    )
      return undefined;
    const source = node.source.html;
    const file = await getWorkspaceFile(projectId, source);
    if (file.content === undefined || file.truncated) return undefined;
    const inserted = insertPlayableElementCopies(
      file.content,
      source,
      copies.map((copy) => {
        const location = parsePlayableSourceLocation(copy.pick.source!);
        if (!location || location.file !== source)
          throw new Error(t("playableWorkbench.errorAssetSourceChanged"));
        return {
          location,
          tag: copy.pick.tag,
          html: copy.html,
          ids: copy.ids,
        };
      }),
    );
    if (!inserted) throw new Error(t("playableWorkbench.errorCannotCopyAssets"));
    await writeSources(
      graph,
      { [source]: inserted.html },
      { [source]: file.content },
      t("playableWorkbench.historyPasteAssets"),
    );
    return inserted.sources;
  }

  /** Writes a non-video element's appearance delay back to its source element. */
  async function writeInteractionTimings(
    edits: PlayableInteractionTimingEdit[],
  ): Promise<boolean> {
    const graph = codebase?.graph;
    if (!graph || !edits.length) return false;
    const resolved = edits.map((edit) => {
      const location = edit.pick.source
        ? parsePlayableSourceLocation(edit.pick.source)
        : undefined;
      const node = graph.nodes.find(
        (candidate) => candidate.id === edit.pick.nodeId,
      );
      return location &&
        node &&
        node.source.html === location.file &&
        edit.inPlace &&
        edit.pick.tag !== "video"
        ? { edit, location }
        : undefined;
    });
    if (resolved.some((entry) => !entry)) return false;
    const items = resolved.filter(
      (entry): entry is NonNullable<(typeof resolved)[number]> =>
        entry !== undefined,
    );
    const grouped = new Map<string, (typeof items)[number][]>();
    for (const item of items) {
      const group = grouped.get(item.location.file) ?? [];
      group.push(item);
      grouped.set(item.location.file, group);
    }
    const sources: Record<string, string> = {};
    const before: Record<string, string> = {};
    for (const [sourceFile, group] of grouped) {
      const file = await getWorkspaceFile(projectId, sourceFile);
      const original = file.truncated ? undefined : file.content;
      if (original === undefined) return false;
      const located = group.map(({ edit }) => {
        const location = sourceLocationForPick(original, edit.pick);
        return location?.file === sourceFile
          ? { edit, location }
          : undefined;
      });
      if (located.some((item) => !item)) return false;
      let html = original;
      for (const { edit, location } of located
        .filter(
          (item): item is NonNullable<(typeof located)[number]> =>
            item !== undefined,
        )
        .sort(
          (first, second) =>
            second.location.line - first.location.line ||
            second.location.column - first.location.column,
        )) {
        const updated = setPlayableElementTiming(
          html,
          location,
          edit.pick.tag,
          edit.delaySeconds,
          edit.endSeconds,
        );
        if (updated === undefined) return false;
        html = updated;
      }
      sources[sourceFile] = html;
      before[sourceFile] = original;
    }
    await writeSources(
      graph,
      sources,
      before,
      t("playableWorkbench.historyAdjustAssetTiming"),
    );
    return true;
  }

  async function writeMotion(
    pick: PlayablePickResult,
    config: PlayableMotionConfig | undefined,
    assetId?: string,
    applyButtonPreset = false,
  ): Promise<boolean> {
    const graph = (latestCodebase.current ?? codebase)?.graph;
    const location = pick.source
      ? parsePlayableSourceLocation(pick.source)
      : undefined;
    const node = graph?.nodes.find((candidate) => candidate.id === pick.nodeId);
    if (!graph || !location || !node || node.source.html !== location.file)
      return false;
    const file = await getWorkspaceFile(projectId, location.file);
    const before = file.truncated ? undefined : file.content;
    if (before === undefined) return false;
    const currentLocation = sourceLocationForPick(before, pick);
    if (!currentLocation) return false;
    const html = setPlayableElementAttributes(before, currentLocation, pick.tag, {
      [PLAYABLE_MOTION_ATTRIBUTES.kind]: config?.kind,
      [PLAYABLE_MOTION_ATTRIBUTES.mode]: config?.mode,
      [PLAYABLE_MOTION_ATTRIBUTES.duration]:
        config === undefined ? undefined : String(config.duration),
      [PLAYABLE_MOTION_ATTRIBUTES.timeoutDuration]:
        config?.timeoutDuration === undefined
          ? undefined
          : String(config.timeoutDuration),
      [PLAYABLE_MOTION_ATTRIBUTES.signal]: config?.signal,
      [PLAYABLE_MOTION_ATTRIBUTES.timeoutSignal]: config?.timeoutSignal,
      [PLAYABLE_MOTION_ATTRIBUTES.interaction]: config?.interaction,
      [PLAYABLE_MOTION_ATTRIBUTES.requiredCount]:
        config?.requiredCount === undefined
          ? undefined
          : String(config.requiredCount),
      [PLAYABLE_MOTION_ATTRIBUTES.ringAsset]: config?.ringAssetId,
      [PLAYABLE_MOTION_ATTRIBUTES.ringAssetScale]:
        config?.ringAssetScale === undefined
          ? undefined
          : String(config.ringAssetScale),
      [PLAYABLE_MOTION_ATTRIBUTES.barAsset]: config?.barAssetId,
      [PLAYABLE_MOTION_ATTRIBUTES.barAssetScale]:
        config?.barAssetScale === undefined
          ? undefined
          : String(config.barAssetScale),
      [PLAYABLE_MOTION_ATTRIBUTES.barAssetOffsetX]:
        config?.barAssetOffsetX === undefined
          ? undefined
          : String(config.barAssetOffsetX),
      [PLAYABLE_MOTION_ATTRIBUTES.barAssetOffsetY]:
        config?.barAssetOffsetY === undefined
          ? undefined
          : String(config.barAssetOffsetY),
      [PLAYABLE_MOTION_ATTRIBUTES.barLayer]: config?.barLayer,
      [PLAYABLE_MOTION_ATTRIBUTES.swipeAsset]: config?.swipeAssetId,
      [PLAYABLE_MOTION_ATTRIBUTES.swipeThumbAsset]: config?.swipeThumbAssetId,
      [PLAYABLE_MOTION_ATTRIBUTES.swipeStyle]: config?.swipeStyle,
      [PLAYABLE_MOTION_ATTRIBUTES.swipeBehavior]: config?.swipeBehavior,
      [PLAYABLE_MOTION_ATTRIBUTES.disappearAfterSwipe]:
        config?.disappearAfterSwipe ? "true" : undefined,
      [PLAYABLE_MOTION_ATTRIBUTES.ringFill]: config?.ringFill,
      [PLAYABLE_MOTION_ATTRIBUTES.ringRotation]: config?.ringRotation,
      [PLAYABLE_MOTION_ATTRIBUTES.feedback]: config?.feedback,
      [PLAYABLE_MOTION_ATTRIBUTES.buttonShape]: config?.buttonShape,
      [PLAYABLE_MOTION_ATTRIBUTES.buttonVariant]: config?.buttonVariant,
      [PLAYABLE_MOTION_ATTRIBUTES.buttonSound]: config?.buttonSound,
      ...(config?.buttonTheme !== undefined
        ? { [PLAYABLE_MOTION_ATTRIBUTES.buttonTheme]: config.buttonTheme }
        : {}),
      ...(applyButtonPreset && pick.tag.toLowerCase() === "button"
        ? {
            "data-putenggame-system-art":
              config?.buttonTheme === "system" ||
              config?.buttonTheme === "modern" ||
              config?.buttonTheme === "industrial"
                ? ""
                : undefined,
          }
        : {}),
      [PLAYABLE_MOTION_ATTRIBUTES.asset]: assetId ?? pick.buttonAssetId,
      ...(applyButtonPreset && pick.tag === "button" &&
        isIndustrialPrompt(config) && !isIndustrialPrompt(pick.motion)
        ? {
            [PLAYABLE_MOTION_ATTRIBUTES.pressedAsset]: pick.buttonPressedAssetId,
            [PLAYABLE_MOTION_ATTRIBUTES.assetScale]: undefined,
            [PLAYABLE_MOTION_ATTRIBUTES.assetScaleX]: undefined,
            [PLAYABLE_MOTION_ATTRIBUTES.assetScaleY]: undefined,
          }
        : {}),
    });
    if (html === undefined) return false;
    let updatedHtml = html;
    if (applyButtonPreset && pick.tag.toLowerCase() === "button") {
      const styles: readonly (readonly [
        | "background"
        | "border"
        | "border-radius"
        | "color"
        | "min-width"
        | "min-height"
        | "padding"
        | "aspect-ratio",
        string | undefined,
      ])[] = [
        ["background", PLAYABLE_BUTTON_PRESET_STYLE.background],
        ["border", PLAYABLE_BUTTON_PRESET_STYLE.border],
        [
          "border-radius",
          config?.buttonShape === "circle"
            ? "50%"
            : PLAYABLE_BUTTON_PRESET_STYLE.borderRadius,
        ],
        ["color", PLAYABLE_BUTTON_PRESET_STYLE.color],
        ["min-width", config?.buttonShape === "circle" ? "0" : "14cqw"],
        ["min-height", config?.buttonShape === "circle" ? "0" : undefined],
        ["padding", config?.buttonShape === "circle" ? "0" : "1cqh 2cqw"],
        ["aspect-ratio", config?.buttonShape === "circle" ? "1" : undefined],
      ];
      for (const [property, value] of styles) {
        const styled = setPlayableElementStyle(
          updatedHtml,
          currentLocation,
          pick.tag,
          property,
          value,
        );
        if (styled === undefined) return false;
        updatedHtml = styled;
      }
    }
    await writeSources(
      graph,
      { [location.file]: updatedHtml },
      { [location.file]: before },
      assetId
        ? t("playableWorkbench.historyReplaceButtonAsset")
        : applyButtonPreset
          ? t("playableWorkbench.historyApplyButtonPreset")
          : config
            ? t("playableWorkbench.historySetAnimation")
            : t("playableWorkbench.historyRemoveAnimation"),
    );
    return true;
  }

  async function writeButtonAppearance(pick: PlayablePickResult, draft?: ButtonAppearanceDraft) {
    await Promise.all([...pendingSceneWrites.current]);
    await flushCurrentCanvas();
    const { revision, sources, hashes } = await getButtonAppearanceSources(projectId);
    const current = latestCodebase.current;
    if (!current || diskCodebase.current?.revision !== revision)
      throw new Error(PROJECT_CHANGED);
    let graph = current.graph;
    const node = graph.nodes.find((candidate) => candidate.id === pick.nodeId);
    if (!node || pick.tag !== "button" || !pick.source)
      throw new Error(t("playableWorkbench.reselectAppearanceButton"));
    const path = node.source.html;
    const html = sources[path];
    const location = html !== undefined && selectedSourceLocation(html, pick);
    if (html === undefined || !location) throw new Error(t("playableWorkbench.reselectAppearanceButton"));

    // Stage the visible appearance on the source before copying. Do not apply
    // the rest of the form (routes, label, timing, sound or interaction).
    const config = draft?.config;
    const changes: Record<string, string | undefined> = {};
    const savedPick = { ...pick };
    const attr = PLAYABLE_MOTION_ATTRIBUTES;
    if (config) {
      changes[attr.buttonTheme] = config.buttonTheme;
      changes[attr.buttonVariant] = config.buttonVariant;
      changes[attr.buttonShape] = config.buttonShape;
      changes["data-putenggame-system-art"] = config.buttonTheme === "ancient" ? undefined : "";
      if (isIndustrialPrompt(config) && !isIndustrialPrompt(pick.motion)) {
        changes[attr.asset] = changes[attr.pressedAsset] = undefined;
        changes[attr.assetScale] = changes[attr.assetScaleX] = changes[attr.assetScaleY] = undefined;
        savedPick.buttonAssetId = savedPick.buttonPressedAssetId = undefined;
        savedPick.buttonAssetScaleX = savedPick.buttonAssetScaleY = undefined;
      }
      if (config.kind === "swipe-button" && pick.motion?.kind === "swipe-button") {
        changes[attr.swipeAsset] = config.swipeAssetId;
        changes[attr.swipeThumbAsset] = config.swipeThumbAssetId;
      }
      if (pick.motion) savedPick.motion = {
        ...pick.motion, buttonTheme: config.buttonTheme,
        buttonVariant: config.buttonVariant, buttonShape: config.buttonShape,
      };
    }
    if (draft?.normal) {
      const declared = addPlayableNodeAsset(graph, node.id, draft.normal);
      graph = declared.graph;
      changes[attr.asset] = savedPick.buttonAssetId = declared.assetId;
    }
    if (draft?.pressed) {
      const declared = addPlayableNodeAsset(graph, node.id, draft.pressed);
      graph = declared.graph;
      changes[attr.pressedAsset] = savedPick.buttonPressedAssetId = declared.assetId;
    }
    const staged = Object.keys(changes).length
      ? setPlayableElementAttributes(html, location, "button", changes) : html;
    if (staged === undefined) throw new Error(t("playableWorkbench.reselectAppearanceButton"));
    const result = applyPlayableButtonAppearance(
      graph, node.id, path, `${location.file}:${location.line}:${location.column}`,
      staged === html ? sources : { ...sources, [path]: staged },
    );
    if (!result) throw new Error(t("playableWorkbench.reselectAppearanceButton"));
    const saveSource = staged !== html && result.matchedButtons > 0;
    if (saveSource) {
      result.sources[path] ??= staged;
      result.before[path] = html;
    }
    if (result.updatedButtons || saveSource) {
      const written = await writeSources(
        result.graph, result.sources, result.before, t("playableWorkbench.historyApplyButtonAppearance"),
        Object.fromEntries(Object.keys(result.sources).map((file) => [file, hashes[file]!])),
      );
      if (!written) throw new Error(PROJECT_CHANGED);
    }
    return {
      matchedButtons: result.matchedButtons, updatedButtons: result.updatedButtons,
      ...(saveSource ? { savedPick } : {}),
    };
  }

  async function writeButtonAssetScale(
    pick: PlayablePickResult,
    scaleX: number,
    scaleY: number,
  ): Promise<boolean> {
    const graph = codebase?.graph;
    const location = pick.source
      ? parsePlayableSourceLocation(pick.source)
      : undefined;
    const node = graph?.nodes.find((candidate) => candidate.id === pick.nodeId);
    if (
      !graph ||
      !location ||
      !node ||
      node.source.html !== location.file ||
      pick.tag !== "button" ||
      !pick.buttonAssetId ||
      !Number.isInteger(scaleX) ||
      !Number.isInteger(scaleY) ||
      scaleX < PLAYABLE_BUTTON_ASSET_SCALE_MIN ||
      scaleX > PLAYABLE_BUTTON_ASSET_SCALE_MAX ||
      scaleY < PLAYABLE_BUTTON_ASSET_SCALE_MIN ||
      scaleY > PLAYABLE_BUTTON_ASSET_SCALE_MAX
    )
      return false;
    const file = await getWorkspaceFile(projectId, location.file);
    const before = file.truncated ? undefined : file.content;
    if (before === undefined) return false;
    const html = setPlayableElementAttributes(before, location, pick.tag, {
      [PLAYABLE_MOTION_ATTRIBUTES.assetScale]:
        scaleX === scaleY && scaleX !== 100 ? String(scaleX) : undefined,
      [PLAYABLE_MOTION_ATTRIBUTES.assetScaleX]:
        scaleX === scaleY ? undefined : String(scaleX),
      [PLAYABLE_MOTION_ATTRIBUTES.assetScaleY]:
        scaleX === scaleY ? undefined : String(scaleY),
    });
    if (html === undefined) return false;
    if (html !== before)
      await writeSources(
        graph,
        { [location.file]: html },
        { [location.file]: before },
        t("playableWorkbench.historyResizeButtonBackground"),
      );
    return true;
  }

  async function replaceButtonAsset(
    pick: PlayablePickResult,
    asset: PlayableAssetRequest,
  ): Promise<string | undefined> {
    const current = latestCodebase.current;
    const graph = current?.graph;
    const location = pick.source
      ? parsePlayableSourceLocation(pick.source)
      : undefined;
    const node = graph?.nodes.find((candidate) => candidate.id === pick.nodeId);
    if (
      !graph ||
      !location ||
      !node ||
      node.source.html !== location.file ||
      pick.tag !== "button" ||
      asset.type !== "image"
    )
      return undefined;
    const file = await getWorkspaceFile(projectId, location.file);
    const before = file.truncated ? undefined : file.content;
    if (before === undefined) return undefined;
    const currentLocation = sourceLocationForPick(before, pick);
    if (!currentLocation) return undefined;
    const withAsset = addPlayableNodeAsset(graph, node.id, asset);
    const html = setPlayableElementAttributes(before, currentLocation, pick.tag, {
      [PLAYABLE_MOTION_ATTRIBUTES.asset]: withAsset.assetId,
    });
    if (html === undefined) return undefined;
    await writeSources(
      withAsset.graph,
      { [location.file]: html },
      { [location.file]: before },
      t("playableWorkbench.historyReplaceButtonAsset"),
    );
    return withAsset.assetId;
  }

  async function setButtonPressedAsset(
    pick: PlayablePickResult,
    asset: PlayableAssetRequest,
  ): Promise<string | undefined> {
    const graph = latestCodebase.current?.graph;
    const location = pick.source
      ? parsePlayableSourceLocation(pick.source)
      : undefined;
    const node = graph?.nodes.find((candidate) => candidate.id === pick.nodeId);
    if (
      !graph ||
      !location ||
      !node ||
      node.source.html !== location.file ||
      pick.tag !== "button" ||
      asset.type !== "image"
    )
      return undefined;
    const file = await getWorkspaceFile(projectId, location.file);
    const before = file.truncated ? undefined : file.content;
    if (before === undefined) return undefined;
    const declared = addPlayableNodeAsset(graph, node.id, asset);
    const html = setPlayableElementAttributes(before, location, pick.tag, {
      [PLAYABLE_MOTION_ATTRIBUTES.pressedAsset]: declared.assetId,
    });
    if (html === undefined) return undefined;
    await writeSources(
      declared.graph,
      { [location.file]: html },
      { [location.file]: before },
      t("playableWorkbench.historySetPressedState"),
    );
    return declared.assetId;
  }

  /** Remove custom images from this button only, preserving its other settings. */
  async function resetButtonImages(pick: PlayablePickResult): Promise<boolean> {
    const graph = (latestCodebase.current ?? codebase)?.graph;
    const source = pick.source ? parsePlayableSourceLocation(pick.source) : undefined;
    const node = graph?.nodes.find((candidate) => candidate.id === pick.nodeId);
    if (!graph || !source || !node || node.source.html !== source.file) return false;
    const file = await getWorkspaceFile(projectId, source.file);
    const before = file.truncated ? undefined : file.content;
    if (before === undefined) return false;
    const location = sourceLocationForButtonReset(before, pick);
    const html = location ? clearPlayableButtonImages(before, location) : undefined;
    if (html === undefined) return false;
    if (html !== before) {
      await writeSources(
        graph,
        { [source.file]: html },
        { [source.file]: before },
        t("playableWorkbench.historyResetButtonImages"),
      );
    }
    return true;
  }

  async function addButtonPreset(
    nodeId: string,
    config?: PlayableMotionConfig,
    assetId?: string,
    reuseExistingSignals = false,
    buttonSignal?: string,
    pressedAssetId?: string,
    buttonText?: string,
    fontFamily?: string,
    buttonAction?: PlayableButtonAction,
    signalRole?: PlayableSignal["role"],
  ): Promise<{
    id: string;
    source: string;
    signal?: string;
    label: string;
    timeoutSignal?: string;
  } | undefined> {
    const graph = latestCodebase.current?.graph;
    const node = graph?.nodes.find((candidate) => candidate.id === nodeId);
    if (!graph || !node) return undefined;
    const usedSignals = new Set(node.signals.map((signal) => signal.id));
    let index = 1;
    while (usedSignals.has(`button-${index}`)) index += 1;
    const requestedSignal =
      buttonAction === "story-map"
        ? "story-map"
        : buttonAction === "back" || buttonAction === "continue"
          ? undefined
        : reuseExistingSignals
          ? buttonSignal || config?.signal
          : undefined;
    const signal =
      buttonAction === "continue" || buttonAction === "back"
        ? undefined
        : requestedSignal &&
            (usedSignals.has(requestedSignal) || buttonAction === "story-map")
          ? requestedSignal
          : `button-${index}`;
    let timeoutSignal: string | undefined;
    if (config?.mode === "interactive" && config.kind !== "button-feedback") {
      const requestedTimeout =
        reuseExistingSignals &&
        config.timeoutSignal &&
        usedSignals.has(config.timeoutSignal)
          ? config.timeoutSignal
          : undefined;
      if (requestedTimeout) timeoutSignal = requestedTimeout;
      else {
        timeoutSignal = `${signal ?? "button"}-failure`;
        let suffix = 2;
        while (usedSignals.has(timeoutSignal))
          timeoutSignal = `${signal ?? "button"}-failure-${suffix++}`;
      }
    }
    const label =
      config?.kind === "hold-charge"
        ? t("playableWorkbench.defaultHoldChargeText")
        : config?.kind === "progress-ring"
          ? t("playableWorkbench.defaultRingCountdownText")
          : config?.kind === "countdown"
            ? t("playableWorkbench.defaultCountdownText")
              : config?.kind === "swipe-button"
                ? t("playableWorkbench.defaultSwipeButtonText")
            : config?.kind === "progress-bar"
              ? t("playableWorkbench.defaultProgressBarText")
              : config?.feedback === "ripple-hint"
                ? t("playableWorkbench.defaultRippleHintText")
              : t("playableWorkbench.defaultButtonText");
    const id = `putenggame-button-${Math.random().toString(36).slice(2, 10)}`;
    const file = await getWorkspaceFile(projectId, node.source.html);
    const before = file.truncated ? undefined : file.content;
    if (before === undefined) return undefined;
    const inserted = insertPlayableButtonPreset(
      before,
      node.source.html,
      id,
      signal,
      label,
      config
        ? {
            ...config,
            ...(config.kind === "button-feedback" &&
            config.interaction !== "multi-click"
              ? {}
              : !signal
              ? {}
              : { signal }),
            ...(timeoutSignal ? { timeoutSignal } : {}),
          }
        : undefined,
      assetId,
      pressedAssetId,
      buttonText === undefined ? label : buttonText.trim(),
      fontFamily,
      buttonAction,
    );
    if (!inserted) return undefined;
    const next = structuredClone(graph);
    const nextNode = next.nodes.find((candidate) => candidate.id === nodeId)!;
    if (signal && !usedSignals.has(signal))
      nextNode.signals.push({
        id: signal,
        label:
          config?.kind === "swipe-button"
            ? t("playableWorkbench.correct")
            : buttonAction === "story-map"
              ? buttonText?.trim() || label
              : label,
        ...(buttonAction === "story-map"
          ? { role: "navigation" as const }
          : signalRole === "interaction" &&
              !buttonAction &&
              config?.kind !== "swipe-button"
            ? { role: "interaction" as const }
            : {}),
      });
    if (timeoutSignal && !usedSignals.has(timeoutSignal))
      next.nodes.find((candidate) => candidate.id === nodeId)!.signals.push({
        id: timeoutSignal,
        label:
          config?.kind === "swipe-button"
            ? t("playableWorkbench.incorrect")
            : `${label}失败`,
        ...(signalRole === "interaction" &&
          !buttonAction &&
          config?.kind !== "swipe-button"
          ? { role: "interaction" as const }
          : {}),
      });
    await writeSources(
      next,
      { [node.source.html]: inserted.html },
      { [node.source.html]: before },
      t("playableWorkbench.historyAddButtonPreset"),
    );
    return {
      id,
      source: inserted.source,
      ...(signal ? { signal } : {}),
      label,
      ...(timeoutSignal ? { timeoutSignal } : {}),
    };
  }

  async function createSharedAnswerSignals(nodeId: string): Promise<boolean> {
    const graph = latestCodebase.current?.graph;
    const node = graph?.nodes.find((candidate) => candidate.id === nodeId);
    if (!graph || !node) return false;
    const outcomes = [
      { id: "answer-correct", label: t("playableWorkbench.correct") },
      { id: "answer-incorrect", label: t("playableWorkbench.incorrect") },
    ];
    const missing = outcomes.filter(
      (outcome) => !node.signals.some((signal) => signal.id === outcome.id),
    );
    if (!missing.length) return true;
    const next = structuredClone(graph);
    next.nodes
      .find((candidate) => candidate.id === nodeId)!
      .signals.push(...missing);
    await writeSources(
      next,
      {},
      {},
      t("playableWorkbench.historyCreateSharedExits"),
    );
    return true;
  }

  async function deleteSharedAnswerSignals(nodeId: string): Promise<boolean> {
    const graph = latestCodebase.current?.graph;
    const node = graph?.nodes.find((candidate) => candidate.id === nodeId);
    if (!graph || !node) return false;
    const ids = new Set(["answer-correct", "answer-incorrect"]);
    const existing = node.signals.filter((signal) => ids.has(signal.id));
    if (!existing.length) return true;

    const file = await getWorkspaceFile(projectId, node.source.html);
    const before = file.truncated ? undefined : file.content;
    if (before === undefined) return false;
    const html = removePlayableSignalAttributes(before, ids);
    const next = existing.reduce(
      (current, signal) => deletePlayableSignal(current, nodeId, signal.id),
      graph,
    );
    await writeSources(
      next,
      { [node.source.html]: html },
      { [node.source.html]: before },
      t("playableWorkbench.historyDeleteSharedExits"),
    );
    return true;
  }

  async function writeButtonSignal(
    pick: PlayablePickResult,
    signalId: string,
  ): Promise<boolean> {
    const graph = codebase?.graph;
    const location = pick.source
      ? parsePlayableSourceLocation(pick.source)
      : undefined;
    const node = graph?.nodes.find((candidate) => candidate.id === pick.nodeId);
    if (
      !graph ||
      !location ||
      !node ||
      node.source.html !== location.file ||
      !node.signals.some((signal) => signal.id === signalId)
    )
      return false;
    const file = await getWorkspaceFile(projectId, location.file);
    const before = file.truncated ? undefined : file.content;
    if (before === undefined) return false;
    const html = setPlayableElementAttributes(before, location, pick.tag, {
      "data-signal": signalId,
      [PLAYABLE_MOTION_ATTRIBUTES.signal]: pick.motion ? signalId : undefined,
    });
    if (html === undefined) return false;
    let next = graph;
    const previousSignal = pick.signal;
    if (previousSignal && previousSignal !== signalId) {
      const javascript = await getWorkspaceFile(
        projectId,
        node.source.javascript,
      );
      const htmlStillUsesSignal = [
        ...html.matchAll(
          /\bdata-(?:signal|putenggame-motion-signal|putenggame-motion-timeout)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
        ),
      ].some(
        (match) =>
          (match[1] ?? match[2] ?? match[3]) === previousSignal,
      );
      const sourceMayUseSignal =
        javascript.truncated ||
        javascript.content === undefined ||
        javascript.content.includes(previousSignal);
      if (!htmlStillUsesSignal && !sourceMayUseSignal)
        next = deletePlayableSignal(graph, node.id, previousSignal);
    }
    await writeSources(
      next,
      { [location.file]: html },
      { [location.file]: before },
      t("playableWorkbench.historyAdjustButtonExit"),
    );
    return true;
  }

  async function writeButtonSignalLabel(
    pick: PlayablePickResult,
    signalId: string,
    label: string,
  ): Promise<boolean> {
    const graph = codebase?.graph;
    const signal = graph?.nodes
      .find((candidate) => candidate.id === pick.nodeId)
      ?.signals.find((candidate) => candidate.id === signalId);
    if (!graph || !signal || !label.trim()) return false;
    if (signal.label === label.trim()) return true;
    const next = setPlayableSignalLabel(graph, pick.nodeId, signalId, label);
    if (next === graph) return false;
    await writeGraph(next, t("playableWorkbench.historyRenameButtonExit"));
    return true;
  }

  async function writeButtonSignalRole(
    pick: PlayablePickResult,
    signalId: string,
    role?: PlayableSignal["role"],
  ): Promise<boolean> {
    const graph = codebase?.graph;
    if (!graph) return false;
    const updated = togglePlayableButtonSignalRole(
      graph,
      pick.nodeId,
      signalId,
      role,
      pick.motion?.timeoutSignal,
    );
    if (updated.blocked) return false;
    if (updated.graph === graph) return true;
    await writeGraph(
      updated.graph,
      t("playableWorkbench.historyToggleInSceneInteraction"),
    );
    return true;
  }

  async function writeAffectionConfig(
    nodeId: string,
    config: PlayableAffectionConfig,
  ): Promise<void> {
    const graph = codebase?.graph;
    const node = graph?.nodes.find((candidate) => candidate.id === nodeId);
    if (!graph || !node) throw new Error("Scene no longer exists");
    if (
      !config.characters.length ||
      config.characters.length > 500 ||
      !config.choices.length ||
      config.choices.length > 50 ||
      new Set(config.characters.map((character) => character.id)).size !==
        config.characters.length ||
      new Set(config.choices.map((choice) => choice.id)).size !==
        config.choices.length ||
      config.characters.some(
        (character) =>
          character.id.length > 120 ||
          !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(character.id) ||
          !character.name.trim() ||
          character.name.length > 40 ||
          !Number.isInteger(character.initial) ||
          character.initial < 0 ||
          character.initial > 10,
      ) ||
      config.choices.some(
        (choice) =>
          choice.id.length > 120 ||
          !/^[a-z][a-z0-9_-]*$/.test(choice.id) ||
          !choice.label.trim() ||
          choice.label.length > 100 ||
          !config.characters.some(
            (character) => character.id === choice.characterId,
          ) ||
          !Number.isInteger(choice.delta) ||
          choice.delta < -10 ||
          choice.delta > 10 ||
          !Number.isInteger(choice.threshold) ||
          choice.threshold < 0 ||
          choice.threshold > 10,
      )
    ) {
      throw new Error("Please check the character, choice, and value settings");
    }
    const signalIds = [...affectionSignalIds(config)];
    if (
      signalIds.length !== config.choices.length * 2 ||
      signalIds.some((id) => id.length > 120 || !/^[a-z][a-z0-9-]*$/.test(id))
    ) {
      throw new Error(
        "Exit IDs must use lowercase letters, numbers, or hyphens and be unique",
      );
    }
    const file = await getWorkspaceFile(projectId, node.source.html);
    const before = file.truncated ? undefined : file.content;
    if (before === undefined) throw new Error("Could not read Scene source");
    const previousConfig = readPlayableAffectionConfig(before);
    const replacedSignals = previousConfig ? affectionSignalIds(previousConfig) : undefined;
    const html = writePlayableAffectionConfig(before, config);
    if (html === undefined)
      throw new Error("Affection settings were not found in this Scene");
    const labels = new Map<string, string>();
    config.choices.forEach((choice) => {
      labels.set(
        choice.successSignal,
        `${choice.label.trim()} · Threshold met`,
      );
      labels.set(
        choice.fallbackSignal,
        `${choice.label.trim()} · Below threshold`,
      );
    });
    const next = structuredClone(graph);
    const nextNode = next.nodes.find((candidate) => candidate.id === nodeId)!;
    nextNode.signals = mergePlayableAffectionSignals(
      nextNode.signals,
      signalIds.map((id) => ({
        id,
        label: (labels.get(id) ?? id).slice(0, 120),
      })),
      replacedSignals,
    );
    const validSignals = new Set(nextNode.signals.map((signal) => signal.id));
    next.edges = next.edges.filter(
      (edge) => edge.source.nodeId !== nodeId || validSignals.has(edge.source.signal),
    );
    for (const character of config.characters) {
      next.initialState[character.id] = character.initial;
      next.variables ??= {};
      next.variables[character.id] =
        `${character.name.trim()}'s affection, carried across Scenes`;
    }
    await writeSources(
      next,
      { [node.source.html]: html },
      { [node.source.html]: before },
      t("playableWorkbench.historyAdjustAffection"),
    );
  }

  /**
   * Writes a move from the preview back to the `style` of the element in the
   * surface HTML that holds it. False when it cannot be done in place.
   */
  async function writeMove(move: PlayableMove): Promise<boolean> {
    const graph = codebase?.graph;
    const previewLocation = move.pick.source
      ? parsePlayableSourceLocation(move.pick.source)
      : undefined;
    const node = graph?.nodes.find(
      (candidate) => candidate.id === move.pick.nodeId,
    );
    if (
      !graph ||
      !previewLocation ||
      !node ||
      node.source.html !== previewLocation.file
    )
      return false;
    const file = await getWorkspaceFile(projectId, previewLocation.file);
    const before = file.truncated ? undefined : file.content;
    const location = before
      ? sourceLocationForPick(before, move.pick)
      : undefined;
    const html =
      before === undefined || location === undefined
        ? undefined
        : move.part === "button-label"
          ? move.pick.tag !== "button" || !move.pick.buttonAssetId
            ? undefined
            : setPlayableElementAttributes(before, location, "button", {
                [PLAYABLE_MOTION_ATTRIBUTES.labelTranslate]:
                  playableTranslateValue(move.translate),
              })
          : setPlayableElementTranslate(
              before,
              location,
              move.pick.tag,
              move.translate,
            );
    if (before === undefined || html === undefined) return false;
    if (html !== before)
      await writeSources(
        graph,
        { [previewLocation.file]: html },
        { [previewLocation.file]: before },
        move.part === "button-label"
          ? t("playableWorkbench.historyMoveButtonText")
          : t("playableWorkbench.historyMoveElement"),
      );
    return true;
  }

  /** Writes a selected element's visual scale and rotation back to its source. */
  async function writeTransform(edit: PlayableTransformEdit): Promise<boolean> {
    const graph = codebase?.graph;
    const location = edit.pick.source
      ? parsePlayableSourceLocation(edit.pick.source)
      : undefined;
    const node = graph?.nodes.find(
      (candidate) => candidate.id === edit.pick.nodeId,
    );
    if (
      !graph ||
      !location ||
      !node ||
      node.source.html !== location.file ||
      !edit.inPlace
    )
      return false;
    const file = await getWorkspaceFile(projectId, location.file);
    const before = file.truncated ? undefined : file.content;
    if (before === undefined) return false;
    const currentLocation = sourceLocationForPick(before, edit.pick);
    if (!currentLocation) return false;
    const html = setPlayableElementTransform(
      before,
      currentLocation,
      edit.pick.tag,
      edit.pick.tag.toLowerCase() === "button"
        ? { ...edit.transform, originX: 50, originY: 50 }
        : edit.transform,
    );
    if (html === undefined) return false;
    await writeSources(
      graph,
      { [currentLocation.file]: html },
      { [currentLocation.file]: before },
      t("playableWorkbench.historyTransformElement"),
    );
    return true;
  }

  /** Removes a selected element from the source surface HTML. */
  async function writeDelete(edit: PlayableDeleteEdit): Promise<boolean> {
    // One multi-selection reuses this callback for every element. Start each
    // removal from the previous save, or it can bring back a deleted Exit.
    const graph = latestCodebase.current?.graph;
    const location = edit.pick.source
      ? parsePlayableSourceLocation(edit.pick.source)
      : undefined;
    const node = graph?.nodes.find(
      (candidate) => candidate.id === edit.pick.nodeId,
    );
    if (
      !graph ||
      !location ||
      !node ||
      node.source.html !== location.file ||
      !edit.inPlace ||
      edit.pick.mediaSlot === "backdrop"
    )
      return false;
    const file = await getWorkspaceFile(projectId, location.file);
    const before = file.truncated ? undefined : file.content;
    if (before === undefined) return false;
    const stableIdSelector = new RegExp(
      `^${edit.pick.tag}#[a-z][\\w-]*$`,
      "i",
    ).test(edit.pick.cssPath);
    const html =
      edit.part === "button-label"
        ? removePlayableTextPart(
            before,
            location,
            edit.pick.tag,
            edit.pick.text,
            edit.pick.sourceText,
          )
        : stableIdSelector
          ? removePlayableElementByCssPath(
              before,
              edit.pick.cssPath,
              edit.pick.tag,
            )
          : removePlayableElement(before, location, edit.pick.tag);
    if (html === undefined) return false;
    const next =
      edit.part !== "button-label" &&
      edit.pick.tag.toLowerCase() === "button" &&
      edit.pick.signal
        ? deletePlayableButtonSignals(graph, node.id, edit.pick.signal)
        : graph;
    await writeSources(
      next,
      { [location.file]: html },
      { [location.file]: before },
      t("playableWorkbench.historyDeleteElement"),
    );
    return true;
  }

  /**
   * Declares a video or image and shows it as the Node's background. The
   * Asset it replaces stays declared, since other code may still use it.
   * Resolves with a way to put the background back, or undefined when the
   * Node's HTML has no single background to set.
   */
  async function writeBackdrop(
    nodeId: string,
    asset: PlayableAssetRequest,
  ): Promise<string | undefined> {
    const graph = codebase?.graph;
    const node = graph?.nodes.find((candidate) => candidate.id === nodeId);
    if (!graph || !node || (asset.type !== "image" && asset.type !== "video"))
      return undefined;
    const path = node.source.html;
    const file = await getWorkspaceFile(projectId, path);
    if (file.content === undefined || file.truncated) return undefined;
    const before = file.content;
    const declared = addPlayableNodeAsset(graph, nodeId, asset);
    const html = setPlayableBackdrop(before, declared.assetId, asset.type);
    if (html === undefined) return undefined;
    await writeSources(
      declared.graph,
      { [path]: html },
      { [path]: before },
      t("playableWorkbench.historySetBackground"),
    );
    return declared.assetId;
  }

  /**
   * Takes the Asset off the Node's background. The Asset stays declared,
   * since other code may still use it. Resolves false when the Node's HTML
   * has no single background to clear.
   */
  async function removeBackdrop(nodeId: string): Promise<boolean> {
    const graph = codebase?.graph;
    const node = graph?.nodes.find((candidate) => candidate.id === nodeId);
    if (!graph || !node) return false;
    const path = node.source.html;
    const file = await getWorkspaceFile(projectId, path);
    if (file.content === undefined || file.truncated) return false;
    const before = file.content;
    const html = clearPlayableBackdrop(before);
    if (html === undefined) return false;
    if (html !== before)
      await writeSources(
        graph,
        { [path]: html },
        { [path]: before },
        t("playableWorkbench.historyRemoveBackground"),
      );
    return true;
  }

  function openNode(nodeId: string): void {
    setCanvasContextMenu(undefined);
    setSelectedEdgeId(undefined);
    setOpenedNodeId(nodeId);
  }

  function setEntryNode(nodeId: string): void {
    if (graphMeta?.entryNodeId === nodeId) return;
    beginHistoryAction(t("playableWorkbench.historySetStartScene"));
    setGraphMeta((current) =>
      current ? { ...current, entryNodeId: nodeId } : current,
    );
  }

  /**
   * Drops the Node and its edges from the graph. The Node's files stay on disk
   * so an undo brings the Node back complete. When the Start is removed,
   * buildCodebase makes the first remaining Node the Start; removing the last
   * Node leaves an empty project.
   */
  function removeNodes(removed: ReadonlySet<string>): void {
    if (!removed.size || !nodes.some((node) => removed.has(node.id))) return;
    beginHistoryAction(t("playableWorkbench.historyDeleteScene"));
    setNodes((current) => current.filter((node) => !removed.has(node.id)));
    setEdges((current) =>
      current.filter(
        (edge) => !removed.has(edge.source) && !removed.has(edge.target),
      ),
    );
    setSelectedEdgeId(undefined);
  }

  function clearSelection(): void {
    setSelectedEdgeId(undefined);
    setNodes((current) =>
      current.map((node) =>
        node.selected ? { ...node, selected: false } : node,
      ),
    );
  }

  function selectCanvasNode(nodeId: string): void {
    setSelectedEdgeId(undefined);
    setNodes((current) =>
      current.map((node) => ({ ...node, selected: node.id === nodeId })),
    );
  }

  function updateCanvasViewport(viewport: {
    x: number;
    y: number;
    zoom: number;
  }): void {
    setEditorLayout((current) => ({ ...current, viewport }));
  }

  /**
   * Creates a Node through the same endpoint the Agent uses, so a Node added
   * here and a Node added in chat are identical, then reloads the written files.
   */
  async function addNodeFromPreset(
    presetId: string,
    position: { x: number; y: number },
  ): Promise<void> {
    if (!codebase || writing) return;
    setWriting(true);
    try {
      commitPendingHistory();
      const generation = diskGeneration.current;
      await save(codebase);
      // After a save that loaded the Agent's changes, undoing to `codebase` would take them back.
      if (generation === diskGeneration.current)
        pushUndoSnapshot(codebase, undefined, t("playableWorkbench.historyAddScene"));
      redoHistory.current = [];
      await addPlayableNode(projectId, {
        preset: presetId,
        id: uniqueNodeId(presetId, new Set(nodes.map((node) => node.id))),
        position: snapCanvasPosition(position),
      });
      const loaded = await getNodeCodebase(projectId);
      applyCodebase(loaded, { diskRevision: loaded.revision });
      setCodeRevision((revision) => revision + 1);
      updateUndoRedoControls();
    } catch (cause) {
      undoHistory.current.pop();
      setNotice(errorMessage(cause));
    } finally {
      setWriting(false);
    }
  }

  function pastePosition(): { x: number; y: number } {
    const selected = nodes.filter((node) => node.selected);
    if (selected.length) {
      return {
        x: Math.min(...selected.map((node) => node.position.x)) + 60,
        y: Math.min(...selected.map((node) => node.position.y)) + 60,
      };
    }
    const element = document.querySelector<HTMLElement>(
      ".interactive-story-canvas .react-flow",
    );
    const bounds = element?.getBoundingClientRect();
    return (
      canvas.current?.screenToFlowPosition({
        x: (bounds?.left ?? 0) + (bounds?.width ?? window.innerWidth) / 2,
        y: (bounds?.top ?? 0) + (bounds?.height ?? window.innerHeight) / 2,
      }) ?? { x: 80, y: 180 }
    );
  }

  function copySelection(nodeId?: string): void {
    const selected = nodes.filter((node) => node.selected);
    const sourceNodes = selected.length
      ? selected
      : nodeId
        ? nodes.filter((node) => node.id === nodeId)
        : [];
    if (!sourceNodes.length) return;
    // Ctrl+V can arrive before any of the selected Scenes' files have loaded.
    // Publish the pending copy immediately, not the previous clipboard value.
    const request: Promise<CopiedPlayableSelection | undefined> = Promise.all(
      sourceNodes.map(async ({ id, data }) =>
        [id, await readNodeSources(projectId, data.node)] as const,
      ),
    ).then((sources) => {
      if (canvasCopy.current !== request) return undefined;
      const value = createPlayableClipboard(
        sourceNodes.map((node) => ({ ...node, selected: true })),
        edges,
        Object.fromEntries(sources),
      );
      void navigator.clipboard?.writeText(JSON.stringify(value)).catch(() => {});
      return value;
    }).catch((cause) => {
      if (canvasCopy.current === request) {
        setCanPaste(false);
        setNotice(errorMessage(cause));
      }
      return undefined;
    });
    canvasCopy.current = request;
    setCanPaste(true);
  }

  async function pasteSelectionAt(position: {
    x: number;
    y: number;
  }): Promise<void> {
    const request = canvasCopy.current;
    const copy = request
      ? await request
      : parsePlayableClipboard(await navigator.clipboard?.readText().catch(() => "") ?? "");
    if (!copy || canvasCopy.current !== request) return;
    if (!request) {
      canvasCopy.current = Promise.resolve(copy);
      setCanPaste(true);
    }
    // Selection and layout may have changed while the files were loading.
    await insertCopy.current(copy, position);
  }

  /** A paste is a real copy: every source file gets a new Node ID path. */
  async function insertNodeCopy(
    copy: CopiedPlayableSelection,
    position: { x: number; y: number },
  ): Promise<void> {
    if (!graphMeta || !codebase || writing || openedNodeId || phase !== "ready") return;
    setWriting(true);
    try {
      commitPendingHistory();
      pushUndoSnapshot(codebase, undefined, t("playableWorkbench.historyPasteScene"));
      redoHistory.current = [];
      const duplicated = duplicatePlayableSelection(
        copy,
        position,
        new Set(nodes.map((node) => node.id)),
        new Set(edges.map((edge) => edge.id)),
      );
      const nextNodes = [
        ...nodes.map((node) =>
          node.selected ? { ...node, selected: false } : node,
        ),
        ...duplicated.nodes.map((item) => {
          const flowNode = createFlowNode(item.node, item.position);
          return { ...flowNode, selected: true };
        }),
      ];
      const nextEdges = [...edges, ...duplicated.edges];
      const next = buildCodebase(
        graphMeta,
        nextNodes,
        nextEdges,
        editorLayout,
        "canvas",
      );
      const update: NodeCodebaseUpdate = {
        ...next,
        sources: Object.assign(
          {},
          ...duplicated.nodes.map((item) => item.sources),
        ),
      };
      await save(update);
      // The sources are written, so the canvas state alone is what autosave compares next;
      // unless an autosave of the canvas without the copy was queued meanwhile, which the next one has to put right.
      if (queuedCodebase.current === JSON.stringify(update))
        queuedCodebase.current = JSON.stringify(next);
      setNodes(nextNodes);
      setEdges(nextEdges);
      setSelectedEdgeId(undefined);
      observeHistory(next);
      updateUndoRedoControls();
    } catch (cause) {
      undoHistory.current.pop();
      setNotice(errorMessage(cause));
    } finally {
      setWriting(false);
    }
  }

  async function duplicateNode(nodeId: string): Promise<void> {
    const flowNode = nodes.find((candidate) => candidate.id === nodeId);
    if (!flowNode) return;
    const node = flowNode.data.node;
    try {
      const sources = await readNodeSources(projectId, node);
      await insertNodeCopy(
        {
          format: "putenggame/playable-nodes",
          version: 1,
          nodes: [{ node, position: flowNode.position, sources }],
          edges: [],
        },
        { x: flowNode.position.x + 60, y: flowNode.position.y + 60 },
      );
    } catch (cause) {
      setNotice(errorMessage(cause));
    }
  }

  /** Opens the browser Playtest page; `start` plays from a Scene instead of the saved game. */
  async function startPlaytest(start?: PlaytestStart): Promise<void> {
    if (!codebase || building || playtesting) return;
    // Reserve a named window during the user gesture, before a slow save
    // can expire the browser's popup permission.
    const popup = window.open("", `putenggame-playtest-${projectId}`);
    if (!popup) {
      setNotice(t("workspace.allowPopups"));
      return;
    }
    let fresh = false;
    try {
      fresh = popup.location.href === "about:blank";
      if (fresh) popup.document.body.textContent = t("storyEditor.openingPlaytest");
    } catch {
      // A previously opened tab may have navigated to a different origin.
    }
    setPlaytesting(true);
    if (!start) clearSelection();
    try {
      await save(codebase);
      if (popup.closed) return;
      if (start) requestPlaytestStart(projectId, start);
      popup.location.replace(new URL(playtestHash(projectId, conversationId), window.location.href).href);
      popup.focus();
    } catch (cause) {
      if (fresh && !popup.closed) popup.close();
      setNotice(errorMessage(cause));
    } finally {
      setPlaytesting(false);
    }
  }

  function triggerBrowserDownload(href: string, filename: string): void {
    const link = document.createElement("a");
    link.href = href;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
  }

  async function exportGame(format: StoryExportFormat, miniApp?: DouyinMiniAppOptions, container?: WindowsStoryContainer): Promise<void> {
    if (!codebase || building) return;
    setBuilding(true);
    const startedAt = Date.now();
    try {
      if (format === "demo-video") {
        const controller = new AbortController();
        demoExport.current = controller;
        const { exportDemoVideo } = await import("./demo-video.js");
        await exportDemoVideo(projectId, project.name, controller.signal, async () => {
          setExportStage({ kind: "saving" });
          await save(codebase);
          setExportStage({ kind: "preparing" });
        }, (segment) => setExportStage({ kind: "rendering", segment }));
        return;
      }
      setExportStage({ kind: "saving" });
      await save(codebase);
      const saveMs = Date.now() - startedAt;
      setExportStage({ kind: "preparing" });
      const localSuffix = container === "windows-preview-exe" ? `-${t("storyPreview.windowsLocalFile")}` : "";
      const filename = `${project.name}-${format}${miniApp?.previewUnconnected ? "-preview" : ""}${localSuffix}.${container ? "exe" : "zip"}`.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_");
      if (container) {
        const prepared = await prepareDouyinWindowsDownload(projectId, miniApp, container);
        const prepareMs = Date.now() - startedAt - saveMs;
        if (prepared.bundled) {
          setExportStage({ kind: "downloading" });
          triggerBrowserDownload(prepared.url, filename);
          console.debug("story-export", { format, container, bundled: true, saveMs, prepareMs, totalMs: Date.now() - startedAt });
          return;
        }
        // Fallback for unbuilt local Vite dev environments where DouyinWorkbench.exe is only served dynamically.
        const { windowsStoryDownload } = await import("./windows-workbench-export.js");
        const body = await windowsStoryDownload(async () => prepared.url, container);
        const url = URL.createObjectURL(await new Response(body).blob());
        triggerBrowserDownload(url, filename);
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        return;
      }
      const downloadUrl = await prepareStoryDownload(projectId, format, miniApp);
      const prepareMs = Date.now() - startedAt - saveMs;
      setExportStage({ kind: "downloading" });
      triggerBrowserDownload(downloadUrl, filename);
      console.debug("story-export", { format, bundled: false, saveMs, prepareMs, totalMs: Date.now() - startedAt });
    } finally {
      demoExport.current = undefined;
      setBuilding(false);
      setExportStage(undefined);
    }
  }

  // Navigation Exit lines are hidden except for the Story Map route.
  const renderedEdges = useMemo(() => {
    const selectedNodeIds = new Set(
      nodes.filter((node) => node.selected).map((node) => node.id),
    );
    return edges.map((edge) => {
      const selectedNodeConnected =
        selectedNodeIds.has(edge.source) || selectedNodeIds.has(edge.target);
      const className =
        [
          edge.className,
          selectedNodeConnected ? "playable-edge-node-selected" : undefined,
        ]
          .filter(Boolean)
          .join(" ") || undefined;
      return {
        ...edge,
        ...(className ? { className } : {}),
        data: { ...edge.data, nodeSelected: selectedNodeConnected },
        ...(shouldHidePlayableCanvasEdge(edge, nodes) ? { hidden: true } : {}),
      };
    });
  }, [nodes, edges]);
  const buttonPreviewsByNode = useMemo(() => {
    const previews = new Map<
      string,
      ReturnType<typeof getPlayableNodeButtonPreviews>
    >();
    if (!previewNodes || !graphMeta) return previews;
    for (const [nodeId, node] of Object.entries(previewNodes))
      previews.set(
        nodeId,
        getPlayableNodeButtonPreviews(
          node.html,
          graphMeta.assets,
        ),
      );
    return previews;
  }, [previewNodes, graphMeta?.assets]);
  const renderedNodes = useMemo(() => {
    const pendingRemovalNodeIds = new Set(
      storyTreeCanvasStatus?.pendingRemovalNodeIds ?? [],
    );
    const unconnectedNodeIds = unconnectedPlayableNodeIds(
      nodes.map((node) => node.id),
      edges,
    );
    const titles = new Map(
      nodes.map((node) => [node.id, node.data.node.title]),
    );
    const connected = new Map<string, PlayableFlowData["connected"]>();
    for (const edge of edges) {
      if (!edge.sourceHandle) continue;
      connected.set(edge.source, {
        ...connected.get(edge.source),
        [edge.sourceHandle]: {
          edgeId: edge.id,
          target: titles.get(edge.target) ?? edge.target,
          selected: edge.id === selectedEdgeId,
        },
      });
    }
    const nodeIssues = new Map<string, string[]>();
    const failed = new Set<string>();
    for (const issue of issues) {
      const owner = issue.surfaceId ?? nodeIdForIssuePath(issue.path, nodes);
      if (!owner) continue;
      nodeIssues.set(owner, [...(nodeIssues.get(owner) ?? []), issue.message]);
      if (issue.phase === "compiler") failed.add(owner);
    }
    return nodes.map((node): PlayableFlowNode => {
      const coverAsset = graphMeta
        ? playableNodeCoverAsset(
            currentPreviewNodes?.[node.id]?.html,
            node.data.node.assets,
            graphMeta.assets,
          )
        : undefined;
      return {
        ...node,
        data: {
          node: node.data.node,
          entry: codebase?.graph.entryNodeId === node.id,
          ending: isPlayableStoryEnding(node.data.node, codebase?.graph.edges),
          issues: nodeIssues.get(node.id) ?? [],
          connected: connected.get(node.id) ?? {},
          failed: failed.has(node.id),
          ...(unconnectedNodeIds.has(node.id) ? { unconnected: true } : {}),
          ...(pendingRemovalNodeIds.has(node.id)
            ? { storyTreeStatus: "pending-removal" as const }
            : node.data.node.storyTreeDetached
              ? { storyTreeStatus: "detached" as const }
              : {}),
          ...(coverAsset ? { coverAsset } : {}),
          buttonPreviews: buttonPreviewsByNode.get(node.id) ?? [],
        },
      };
    });
  }, [
    nodes,
    edges,
    selectedEdgeId,
    issues,
    graphMeta,
    codebase,
    currentPreviewNodes,
    buttonPreviewsByNode,
    storyTreeCanvasStatus,
  ]);
  const canvasPlayer = useMemo(
    () => ({
      projectId,
      onRenameNode: renameNode,
      onSelectEdge: selectEdge,
      onOpenNode: openNode,
    }),
    [projectId],
  );
  const projectIssues = issues.filter(
    (issue) => !issue.surfaceId && !nodeIdForIssuePath(issue.path, nodes),
  );
  const renderNavigation = () => (
    <div className={`viewer-navigation${chatOnRight ? " is-chat-right" : ""}`}>
      {chatOnRight && onHome ? (
        <button
          className="icon-button pane-header-action workspace-home-button"
          type="button"
          onClick={onHome}
          title={translateText("Home")}
          aria-label={translateText("Home")}
        >
          <House size={14} />
        </button>
      ) : null}
    </div>
  );

  return (
    <section
      className={`viewer-pane interactive-story-workspace playable-editor-workspace${openedNode ? " is-node-editor-open" : ""}`}
      data-active-tab="canvas"
      aria-label={translateText("Playable Nodes workspace")}
      style={
        {
          "--story-viewport-ratio": `${playerViewport.width} / ${playerViewport.height}`,
          "--story-viewport-aspect": playerViewportAspect,
          "--story-canvas-stage-width": `${canvasStageWidth}px`,
          "--story-canvas-stage-height": `${canvasStageHeight}px`,
        } as CSSProperties
      }
    >
      <header className="pane-header viewer-header interactive-story-header window-drag-handle">
        <span
          className="workspace-navigation-drag-exclusion"
          aria-hidden="true"
        />
        {renderNavigation()}
        <div className="viewer-actions">
          <button
            className="icon-button pane-header-action"
            type="button"
            title={translateText("Project settings")}
            aria-label={translateText("Project settings")}
            aria-haspopup="dialog"
            disabled={phase !== "ready"}
            onClick={() => setProjectSettingsOpen(true)}
          >
            <Settings size={14} />
          </button>
          <button
            className="phone-playtest-button"
            type="button"
            data-tooltip={
              playtesting
                ? t("storyEditor.openingPlaytest")
                : t("storyEditor.playtestWindow")
            }
            disabled={phase !== "ready" || building || playtesting}
            onClick={() => inspection.check(() => void startPlaytest())}
          >
            {playtesting ? (
              <LoaderCircle className="spin" size={14} />
            ) : (
              <Smartphone size={15} />
            )}
            {t("storyEditor.phonePlaytest")}
          </button>
          {chatOnRight && chatCollapsed && onToggleChat ? (
            <button
              className="icon-button pane-header-action"
              type="button"
              title={translateText("Show chat")}
              aria-label={translateText("Show chat")}
              onClick={onToggleChat}
            >
              <PanelToggle size={14} />
            </button>
          ) : null}
          {onToggleStoryTreePanel ? (
            <button
              className="story-tree-visibility-toggle"
              type="button"
              title={t(
                storyTreeCollapsed
                  ? "storyTree.expandWorkspacePanel"
                  : "storyTree.collapseWorkspacePanel",
              )}
              aria-pressed={!storyTreeCollapsed}
              onClick={onToggleStoryTreePanel}
            >
              <PanelToggle size={14} aria-hidden="true" />
              {t(
                storyTreeCollapsed
                  ? "storyTree.expandWorkspacePanel"
                  : "storyTree.collapseWorkspacePanel",
              )}
            </button>
          ) : null}
        </div>
      </header>
      <div className="interactive-story-body">
        <div className="interactive-story-canvas">
          {phase === "loading" ? (
            <div className="story-canvas-state">{translateText("Loading Scenes...")}</div>
          ) : null}
          {phase === "error" ? (
            <div className="story-canvas-state story-canvas-state-error">
              {notice}
            </div>
          ) : null}
          {phase === "ready" ? (
            <PlayableCanvasContext.Provider value={canvasPlayer}>
              <EditorCanvas<PlayableFlowNode>
                nodes={renderedNodes}
                edges={renderedEdges}
                onInit={(instance) => {
                  canvas.current = instance;
                }}
                nodeTypes={PLAYABLE_NODE_TYPES}
                edgeTypes={{ playable: PlayableEdge }}
                addControl={
                  <PlayableAddControl
                    presets={presets}
                    busy={writing}
                    onAdd={(presetId, position) =>
                      void addNodeFromPreset(presetId, position)
                    }
                  />
                }
                arrangeControl={
                  <button
                    type="button"
                    title={translateText("Arrange nodes")}
                    aria-label={translateText("Arrange nodes")}
                    disabled={writing || nodes.length < 2}
                    onClick={arrangeStoryNodes}
                  >
                    <ArrowDownUp size={18} />
                  </button>
                }
                onOpenMenu={setCanvasContextMenu}
                deleteKeyCode={
                  openedNode || projectSettingsOpen
                    ? null
                    : ["Backspace", "Delete"]
                }
                onNodesChange={onNodesChange}
                onNodeDragStart={() => {
                  setCanvasContextMenu(undefined);
                  beginHistoryGesture();
                }}
                onNodeDragStop={finishHistoryGesture}
                onMoveStart={() => setCanvasContextMenu(undefined)}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onMoveEnd={(_event, viewport) =>
                  setEditorLayout((current) => ({ ...current, viewport }))
                }
                onEdgeClick={(_event, edge) => setSelectedEdgeId(edge.id)}
                onNodeClick={() => {
                  setCanvasContextMenu(undefined);
                  setSelectedEdgeId(undefined);
                }}
                onNodeDoubleClick={(_event, node) => openNode(node.id)}
                onPaneClick={() => {
                  setCanvasContextMenu(undefined);
                  clearSelection();
                }}
                onNodeContextMenu={(_event, node) => {
                  setSelectedEdgeId(undefined);
                  setNodes((current) => {
                    const clickedWasSelected = current.some(
                      (candidate) =>
                        candidate.id === node.id && candidate.selected,
                    );
                    return clickedWasSelected
                      ? current
                      : current.map((candidate) => ({
                          ...candidate,
                          selected: candidate.id === node.id,
                        }));
                  });
                }}
                onNodesDelete={(deleted) =>
                  removeNodes(new Set(deleted.map((node) => node.id)))
                }
                isValidConnection={(connection) =>
                  Boolean(
                    connection.source &&
                    connection.target &&
                    connection.sourceHandle,
                  )
                }
                defaultViewport={editorLayout.viewport}
              >
                <PlayableStoryTreeCanvasController
                  workspaceReady={
                    loadedWorkspaceRevision === workspaceRevision
                  }
                  workspaceRevision={workspaceRevision}
                  fitAfterRevision={storyTreeCanvasFitAfterRevision}
                  handledFitRevision={handledStoryTreeCanvasFitRevision}
                  onViewportChange={saveCanvasViewport}
                />
              </EditorCanvas>
            </PlayableCanvasContext.Provider>
          ) : null}
          {canvasContextMenu ? (
            <PlayableCanvasContextMenu
              menu={canvasContextMenu}
              presets={presets}
              canUndo={canUndo}
              canRedo={canRedo}
              canPaste={canPaste && !writing}
              busy={writing}
              isEntry={
                canvasContextMenu.nodeId === codebase?.graph.entryNodeId
              }
              selectedCount={nodes.filter((node) => node.selected).length}
              story={storyOptions(
                nodes.find((node) => node.id === canvasContextMenu.nodeId)
                  ?.data.node,
                codebase?.graph.edges,
              )}
              onClose={() => setCanvasContextMenu(undefined)}
              onUndo={() => void undoEditorChange()?.catch(() => {})}
              onRedo={() => void redoEditorChange()?.catch(() => {})}
              onPaste={() => {
                void pasteSelectionAt(canvasContextMenu.flowPosition);
              }}
              onAdd={(presetId) =>
                void addNodeFromPreset(
                  presetId,
                  canvasContextMenu.flowPosition,
                )
              }
              onOpen={() => {
                if (canvasContextMenu.nodeId)
                  openNode(canvasContextMenu.nodeId);
              }}
              onCopy={() => {
                copySelection(canvasContextMenu.nodeId);
              }}
              onDuplicate={() => {
                if (canvasContextMenu.nodeId)
                  void duplicateNode(canvasContextMenu.nodeId);
              }}
              onSetEntry={() => {
                if (canvasContextMenu.nodeId)
                  setEntryNode(canvasContextMenu.nodeId);
              }}
              onStoryOption={(option, value) => {
                if (canvasContextMenu.nodeId)
                  setStoryOption(canvasContextMenu.nodeId, option, value);
              }}
              onDelete={() => {
                if (canvasContextMenu.nodeId)
                  removeNodes(new Set([canvasContextMenu.nodeId]));
              }}
            />
          ) : null}
          {notice && phase === "ready" ? (
            <div className="story-save-notice" role="alert">
              {notice}
            </div>
          ) : null}
          {projectIssues.length && phase === "ready" ? (
            <div className="story-play-issue" role="alert">
              <div>
                <strong>{translateText("The project does not compile")}</strong>
                <span>{projectIssues[0]!.message}</span>
              </div>
            </div>
          ) : null}
          {storyTreeCanvasSyncProgress ? (
            <div
              className="story-tree-canvas-sync-overlay"
              role="status"
              aria-live="polite"
              aria-busy="true"
            >
              <div className="story-tree-canvas-sync-card">
                <LoaderCircle
                  className="spin story-tree-canvas-sync-spinner"
                  size={24}
                  aria-hidden="true"
                />
                <strong>
                  {t(
                    storyTreeCanvasSyncProgress === "generate"
                      ? "storyTree.generateCanvasProgress"
                      : storyTreeCanvasSyncProgress === "videos"
                        ? "storyTree.videoMatchCanvasProgress"
                        : "storyTree.updateCanvasProgress",
                  )}
                </strong>
              </div>
            </div>
          ) : null}
        </div>
      </div>
      {openedNode && codebase ? (
        <PlayableNodeWorkbench
          projectId={projectId}
          node={openedNode}
          graph={codebase.graph}
          issues={issues}
          revision={workspaceRevision + codeRevision + sceneRetry}
          onRetryPreview={() => setSceneRetry((current) => current + 1)}
          onClose={() => setOpenedNodeId(undefined)}
          onOpenNode={openNode}
          onRename={(title) => renameNode(openedNode.id, title)}
          {...(onAskAgent ? { onAskAgent } : {})}
          {...(onSendToAgent ? { onSendToAgent } : {})}
          onWriteText={(edit) => trackSceneWrite(writeText(edit))}
          onWriteTextStyle={(pick, property, value) =>
            trackSceneWrite(writeTextStyle(pick, property, value))
          }
          onWriteElementCopies={writeElementCopies}
          onHistoryCommand={sceneHistoryCommand}
          elementClipboardCommand={elementClipboardCommand}
          onElementClipboardCommandApplied={(sequence) =>
            setElementClipboardCommand((current) =>
              current?.sequence === sequence ? undefined : current,
            )
          }
          onWriteInteractionTimings={writeInteractionTimings}
          onWriteMotion={writeMotion}
          onApplyButtonAppearance={(pick, draft) => trackSceneWrite(writeButtonAppearance(pick, draft))}
          onReplaceButtonAsset={replaceButtonAsset}
          onSetButtonPressedAsset={setButtonPressedAsset}
          onResetButtonImages={(pick) => trackSceneWrite(resetButtonImages(pick))}
          onAddButtonPreset={(
            config,
            assetId,
            reuseExistingSignals,
            buttonSignal,
            pressedAssetId,
            buttonText,
            fontFamily,
            buttonAction,
            signalRole,
          ) =>
            addButtonPreset(
              openedNode.id,
              config,
              assetId,
              reuseExistingSignals,
              buttonSignal,
              pressedAssetId,
              buttonText,
              fontFamily,
              buttonAction,
              signalRole,
            )
          }
          onCreateSharedAnswerSignals={() =>
            createSharedAnswerSignals(openedNode.id)
          }
          onDeleteSharedAnswerSignals={() =>
            deleteSharedAnswerSignals(openedNode.id)
          }
          onWriteButtonSignal={writeButtonSignal}
          onWriteButtonSignalLabel={writeButtonSignalLabel}
          onWriteButtonSignalRole={writeButtonSignalRole}
          onWriteButtonAssetScale={writeButtonAssetScale}
          onWriteMove={(move) => trackSceneWrite(writeMove(move))}
          onWriteTransform={(edit) => trackSceneWrite(writeTransform(edit))}
          onWriteDelete={(edit) => trackSceneWrite(writeDelete(edit))}
          affectionConfig={affectionConfig}
          onWriteAffection={(config) =>
            writeAffectionConfig(openedNode.id, config)
          }
          onAddAsset={async (asset) => {
            const { graph, assetId } = addPlayableNodeAsset(
              codebase.graph,
              openedNode.id,
              asset,
            );
            await writeGraph(graph);
            return assetId;
          }}
          onSetBackdrop={(asset) => writeBackdrop(openedNode.id, asset)}
          onRemoveBackdrop={() => removeBackdrop(openedNode.id)}
          {...(backdrop ? { backdrop } : {})}
          onPlayFromHere={(start) => inspection.check(() => void startPlaytest(start))}
          onChatContextChange={onChatContextChange}
        />
      ) : null}
      {openedNode && notice ? (
        <div className="story-save-notice is-over-workbench" role="alert">
          {notice}
        </div>
      ) : null}
      {inspection.warning}
      {projectSettingsOpen && codebase ? (
        <PlayableProjectSettingsDialog
          project={project}
          scenes={currentPreviewNodes}
          onInspectNode={(id) => {
            setProjectSettingsOpen(false);
            openNode(id);
          }}
          graph={codebase.graph}
          exporting={building}
          exportStage={exportStage}
          canExport={!agentBusy && !building}
          onSave={async (viewport) => {
            if (
              viewport.width !== codebase.graph.viewport.width ||
              viewport.height !== codebase.graph.viewport.height
            ) {
              const graph = { ...codebase.graph, viewport };
              await save({ graph, editorLayout: codebase.editorLayout });
              applyGraph(graph);
            }
          }}
          onExport={exportGame}
          onCancelExport={() => demoExport.current?.abort()}
          beforeWebPreview={() => save(codebase)}
          onClose={() => setProjectSettingsOpen(false)}
        />
      ) : null}
    </section>
  );
}

function PlayableStoryTreeCanvasController({
  workspaceReady,
  workspaceRevision,
  fitAfterRevision,
  handledFitRevision,
  onViewportChange,
}: {
  workspaceReady: boolean;
  workspaceRevision: number;
  fitAfterRevision?: number;
  handledFitRevision: { current: number | undefined };
  onViewportChange: (viewport: { x: number; y: number; zoom: number }) => void;
}) {
  const nodesInitialized = useNodesInitialized();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const { fitView, getNodes, getViewport } =
    useReactFlow<PlayableFlowNode, Edge>();

  useEffect(() => {
    if (!workspaceReady || !nodesInitialized || width <= 0 || height <= 0)
      return;

    const nodes = getNodes();
    const fitPending =
      fitAfterRevision !== undefined &&
      fitAfterRevision <= workspaceRevision &&
      fitAfterRevision > (handledFitRevision.current ?? -1);

    if (fitPending) {
      handledFitRevision.current = fitAfterRevision;
      if (!nodes.length) return;
      let disposed = false;
      void fitPlayableCanvasToAllNodes(fitView).then((fitted) => {
        if (!disposed && fitted) onViewportChange(getViewport());
      });
      return () => {
        disposed = true;
      };
    }
  }, [
    fitAfterRevision,
    fitView,
    getNodes,
    getViewport,
    handledFitRevision,
    height,
    nodesInitialized,
    onViewportChange,
    workspaceReady,
    workspaceRevision,
    width,
  ]);

  return null;
}

async function readNodeSources(
  projectId: string,
  node: PlayableNode,
): Promise<Record<string, string>> {
  const paths = [node.source.html, node.source.css, node.source.javascript];
  const files = await Promise.all(
    paths.map((path) => getWorkspaceFile(projectId, path)),
  );
  return Object.fromEntries(
    paths.map((path, index) => [path, files[index]?.content ?? ""]),
  );
}

/** How a Scene shows on the Story map, for its context menu. */
function storyOptions(
  node: PlayableNode | undefined,
  edges?: NodeGraph["edges"],
): {
  onMap: boolean;
  ending: boolean;
} {
  return {
    onMap: !node?.story?.hidden,
    ending: node ? isPlayableStoryEnding(node, edges) : false,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
