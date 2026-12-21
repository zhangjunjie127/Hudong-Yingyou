import type { ButtonAppearanceSummary } from "../shared/playable-button-appearance.js";
import { CHUNKED_VIDEO_BYTES } from "../shared/video-upload.js";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  ArrowLeft,
  Film,
  Image,
  ImageOff,
  Music2,
  InfoCircle,
  Heart,
  LoaderCircle,
  Layers3,
  MousePointer2,
  Move,
  Pause,
  Play,
  RotateCcw,
  Smartphone,
  Volume2,
  Trash2,
  X,
  type IconComponent,
} from "./icons.js";
import {
  type NodeGraph,
  type PlayableAssetDefinition,
  type PlayableNode,
  type PlayableSignal,
} from "../shared/playable-nodes.js";
import { playableNodeById } from "../shared/playable-graph.js";
import type {
  PlayableAppearanceTimingCommand,
  NodePlayerDefinition,
  PlayableDeleteEdit,
  PlayableElementClipboardCommand,
  PlayableElementCopy,
  PlayableHistoryCommand,
  PlayableInteractionSelection,
  PlayableInteractionTimingEdit,
  PlayableMediaCommand,
  PlayableMediaState,
  PlayableMotionCommand,
  PlayablePreviewShortcut,
  PlayableMove,
  PlayablePreviewOptions,
  PlayableTextEdit,
  PlayableTextStyleCommand,
  PlayableTextStyleProperty,
  PlayableTransformEdit,
} from "../shared/playable-player-protocol.js";
import type { PlayableButtonAction } from "../shared/playable-motion.js";
import { BUTTON_SOUNDS, isButtonSound, playButtonSound, type ButtonSound } from "../shared/playable-button-sound.js";
import type { PlayablePickResult } from "../shared/playable-picker.js";
import { playableButtonArt } from "../shared/playable-button-art.js";
import type { NodeRuntimeSnapshot } from "../shared/playable-runtime.js";
import type {
  LibrarySourceFolderCategory,
  LibrarySourceFolders,
  PromptContext,
} from "../shared/contracts.js";
import {
  playableElementContext,
  playableMoveRequest,
  playableTextEditRequest,
} from "../shared/playable-chat-context.js";
import {
  playableAssetType,
  playableRuntimeKey,
  type PlayableProjectValidationIssue,
} from "../shared/playable-editor.js";
import {
  ApiError,
  getLibraryAsset,
  getPlayableNodePreview,
  listLibrarySourceFolders,
  setLibrarySourceFolder,
} from "./api.js";
import { loadLibraryAssets, type LibraryAsset } from "./library-assets.js";
import { browserLibraryFolderNames, chooseBrowserLibraryFolder, clearBrowserLibraryFolder } from "./browser-library-folders.js";
import {
  LibraryAssetPicker,
  type LibraryPickerCategory,
  uploadLibraryFile,
  WorkbenchBreadcrumb,
  WorkbenchPreview,
  uploadLibraryFiles,
} from "./node-workbench.js";
import { createMemoryStorage, NodePlayer } from "./playable-player.js";
import { loadPlayableAssets } from "./playable-assets.js";
import { previewVideo, type PreviewVideo } from "./playable-preview-video.js";
import {
  playablePickKey,
  usePlayableChatReport,
  type PlayableChatState,
  type PlayableMediaAttachment,
} from "./playable-chat.js";
import { isTextEntry, undoShortcut } from "./editor-canvas.js";
import { PlayableAffectionDialog } from "./playable-affection-dialog.js";
import type { PlayableAffectionConfig } from "../shared/playable-affection.js";
import {
  isIndustrialPrompt,
  type PlayableMotionConfig,
  type PlayableMotionKind,
} from "../shared/playable-motion.js";
import {
  interactionTimingEditsAreUnchanged,
  normalizePlayableEndSeconds,
} from "../shared/playable-move.js";
import { parsePlayableSourceLocation } from "../shared/playable-text-edit.js";
import { readLanguage, t, translateText } from "./i18n.js";
import { effectFields, effectLimits, textEffectDefaults, type TextEffect } from "../shared/playable-text-effects.js";

const ASSET_UPLOAD_ACCEPT = ".png,.jpg,.jpeg,.webp,.mp4,.mov,.webm";
const BACKDROP_MEDIA_ACCEPT = ".png,.jpg,.jpeg,.webp,.mp4,.mov,.webm";
const PICKER_CATEGORIES: readonly {
  id: "video" | "image" | "audio" | "custom";
  label: string;
  icon: IconComponent;
}[] = [
  { id: "video", label: "Videos", icon: Film },
  { id: "image", label: "Images", icon: Image },
  { id: "audio", label: "Audio", icon: Music2 },
  { id: "custom", label: "Custom", icon: Layers3 },
];
const SESSION_IMPORTED_ASSET_IDS = new Set<string>();
const TOAST_LIMIT = 3;
const TOAST_MS = 3500;
const TOAST_LONG_MS = 6000;
const PICK_LIMIT = 8;
const FONT_SIZES = [
  8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 24, 26, 28,
  30, 32, 34, 36, 38, 40, 42, 44, 48, 52, 56, 60, 64, 72, 80, 96, 112, 128,
].map((size) => `${size}px`);
const TEXT_FONT_FAMILIES = [
  { value: "", labelKey: "defaultFont" },
  { value: "sans-serif", labelKey: "fontSans" },
  { value: "serif", labelKey: "fontSerif" },
  { value: "monospace", labelKey: "fontMonospace" },
  { value: "Puteng Sans SC, sans-serif", labelKey: "fontHei" },
  { value: "Puteng Serif SC, serif", labelKey: "fontSong" },
  { value: "Puteng Kai SC, serif", labelKey: "fontKai" },
] as const;
const TEXT_STROKE_WIDTHS = ["1px", "2px", "3px", "4px", "6px"] as const;
const NODE_PREVIEW_PAUSE_MENU_ITEMS = ["continue", "story-map", "exit"] as const;

interface OpenFilePickerHandle {
  getFile(): Promise<File>;
}

interface OpenFilePickerWindow extends Window {
  showOpenFilePicker?: (options: {
    id: string;
    multiple: false;
    excludeAcceptAllOption: true;
    types: {
      description: string;
      accept: Record<string, string[]>;
    }[];
  }) => Promise<OpenFilePickerHandle[]>;
}

export interface PlayableAssetRequest extends PlayableAssetDefinition {
  name: string;
}

export interface ButtonAppearanceDraft {
  config?: PlayableMotionConfig;
  normal?: PlayableAssetRequest;
  pressed?: PlayableAssetRequest;
}

interface InspectorDraft {
  key: string;
  action?: PlayableButtonAction;
  config?: PlayableMotionConfig;
  buttonText?: string;
  buttonSignal?: string;
  previewWindow?: PlayableMotionCommand["previewWindow"];
}

async function readButtonImage(asset: PlayableAssetRequest, signal?: AbortSignal) {
  const blob = await getLibraryAsset(
    asset.source.kind === "library" ? asset.source.assetId : asset.name, signal,
  );
  return { contentType: blob.type || "application/octet-stream", bytes: await blob.arrayBuffer() };
}

function usePendingImage(
  asset: PlayableAssetRequest | undefined,
  showToast: ReturnType<typeof usePreviewToasts>["show"],
) {
  const [image, setImage] = useState<{
    asset: PlayableAssetRequest;
    transfer: Awaited<ReturnType<typeof readButtonImage>>;
  }>();
  useEffect(() => {
    setImage(undefined);
    if (!asset) return;
    const controller = new AbortController();
    void readButtonImage(asset, controller.signal).then(transfer => {
      if (!controller.signal.aborted) setImage({ asset, transfer });
    }).catch(cause => {
      if (!controller.signal.aborted) showToast({ tone: "error", text: errorMessage(cause) });
    });
    return () => controller.abort();
  }, [asset, showToast]);
  return image && image.asset === asset ? image.transfer : undefined;
}

/** A Playtest that starts at a Scene instead of the saved game, with a new game's values. */
export interface PlaytestStart {
  nodeId: string;
}

export interface PreviewRuntime {
  video?: PreviewVideo;
  definition?: NodePlayerDefinition;
  assets?: Record<string, Blob>;
  loadAssets?: (assetIds: readonly string[], signal: AbortSignal) => Promise<{ assets: Record<string, Blob> }>;
  refreshToken?: number;
  error?: string;
  disconnected?: boolean;
}

/**
 * What the pointer does in the preview: play the game, pick elements for the
 * chat, edit text in place, move elements, or draw over it for the chat.
 */
export type PreviewTool = "play" | "select" | "move";

/**
 * A short message over the preview: where an Exit would go, since the preview
 * stays on the Scene, or a change from the preview that failed. Changes that
 * work show in the preview or the chat instead.
 */
interface PreviewToast {
  id: number;
  text: string;
  tone: "info" | "warning" | "error";
  /** A Scene the message offers to open. */
  targetNodeId?: string;
}

/**
 * One Node's Workbench: a live preview that reports navigation instead of
 * leaving the Node, with tools to point at, edit, and draw on it. There is no
 * inspector and no code here; the AI changes the Node.
 * Everything else floats over the preview, so it keeps the whole height.
 */
export function PlayableNodeWorkbench({
  projectId,
  node,
  graph,
  issues,
  revision,
  onRetryPreview,
  onClose,
  onOpenNode,
  onRename,
  onAskAgent,
  onSendToAgent,
  onWriteText,
  onWriteTextStyle,
  onWriteElementCopies,
  onHistoryCommand,
  elementClipboardCommand,
  onElementClipboardCommandApplied,
  onWriteInteractionTimings,
  onWriteMotion,
  onApplyButtonAppearance,
  onReplaceButtonAsset,
  onSetButtonPressedAsset,
  onResetButtonImages,
  onAddButtonPreset,
  onCreateSharedAnswerSignals,
  onDeleteSharedAnswerSignals,
  onWriteButtonSignal,
  onWriteButtonSignalLabel,
  onWriteButtonSignalRole,
  onWriteButtonAssetScale,
  onWriteMove,
  onWriteTransform,
  onWriteDelete,
  affectionConfig,
  onWriteAffection,
  onAddAsset,
  onSetBackdrop,
  onRemoveBackdrop,
  backdrop,
  onPlayFromHere,
  onChatContextChange,
}: {
  projectId: string;
  node: PlayableNode;
  graph: NodeGraph;
  issues: readonly PlayableProjectValidationIssue[];
  /** Changes whenever the project's files were saved, so the preview reloads. */
  revision: number;
  onRetryPreview: () => void;
  onClose: () => void;
  onOpenNode: (nodeId: string) => void;
  onRename: (title: string) => void;
  /** Sends a request to the AI now; resolves false when it could not be sent. */
  onSendToAgent?: (text: string, contexts: PromptContext[]) => Promise<boolean>;
  /** Writes a text edit back to surface HTML; resolves false when it cannot be made in place. */
  onWriteText: (edit: PlayableTextEdit) => Promise<boolean>;
  onWriteTextStyle: (
    pick: PlayablePickResult,
    property: PlayableTextStyleProperty,
    value: string,
  ) => Promise<boolean>;
  /** Persists copied preview elements and returns each new source location. */
  onWriteElementCopies: (
    copies: PlayableElementCopy[],
  ) => Promise<Record<string, string> | undefined>;
  onHistoryCommand?: (
    command: PlayableHistoryCommand,
  ) => Promise<boolean | void> | undefined;
  elementClipboardCommand?: PlayableElementClipboardCommand;
  onElementClipboardCommandApplied?: (sequence: number) => void;
  /** Writes a non-video element's appearance delay back to its source element. */
  onWriteInteractionTimings: (
    edits: PlayableInteractionTimingEdit[],
  ) => Promise<boolean>;
  onWriteMotion: (
    pick: PlayablePickResult,
    config: PlayableMotionConfig | undefined,
    assetId?: string,
    applyButtonPreset?: boolean,
  ) => Promise<boolean>;
  onApplyButtonAppearance: (
    pick: PlayablePickResult, draft?: ButtonAppearanceDraft,
  ) => Promise<ButtonAppearanceSummary & { savedPick?: PlayablePickResult }>;
  onReplaceButtonAsset: (
    pick: PlayablePickResult,
    asset: PlayableAssetRequest,
  ) => Promise<string | undefined>;
  onSetButtonPressedAsset: (
    pick: PlayablePickResult,
    asset: PlayableAssetRequest,
  ) => Promise<string | undefined>;
  onResetButtonImages: (pick: PlayablePickResult) => Promise<boolean>;
  onAddButtonPreset: (
    config?: PlayableMotionConfig,
    assetId?: string,
    reuseExistingSignals?: boolean,
    buttonSignal?: string,
    pressedAssetId?: string,
    buttonText?: string,
    fontFamily?: string,
    buttonAction?: PlayableButtonAction,
    signalRole?: PlayableSignal["role"],
  ) => Promise<
    {
      id: string;
      source: string;
      signal?: string;
      label: string;
      timeoutSignal?: string;
    } | undefined
  >;
  onCreateSharedAnswerSignals: (nodeId: string) => Promise<boolean>;
  onDeleteSharedAnswerSignals: (nodeId: string) => Promise<boolean>;
  onWriteButtonSignal: (
    pick: PlayablePickResult,
    signalId: string,
  ) => Promise<boolean>;
  onWriteButtonSignalLabel: (
    pick: PlayablePickResult,
    signalId: string,
    label: string,
  ) => Promise<boolean>;
  onWriteButtonSignalRole?: (
    pick: PlayablePickResult,
    signalId: string,
    role?: PlayableSignal["role"],
  ) => Promise<boolean>;
  onWriteButtonAssetScale: (
    pick: PlayablePickResult,
    scaleX: number,
    scaleY: number,
  ) => Promise<boolean>;
  /** Writes a move back to surface HTML; resolves false when it cannot be made in place. */
  onWriteMove: (move: PlayableMove) => Promise<boolean>;
  /** Writes a visual scale/rotation change back to surface HTML. */
  onWriteTransform: (edit: PlayableTransformEdit) => Promise<boolean>;
  /** Removes a selected element from surface HTML. */
  onWriteDelete: (edit: PlayableDeleteEdit) => Promise<boolean>;
  affectionConfig?: PlayableAffectionConfig;
  onWriteAffection: (config: PlayableAffectionConfig) => Promise<void>;
  /** Declares an asset on the Scene and resolves with its ID once saved. */
  onAddAsset: (asset: PlayableAssetRequest) => Promise<string>;
  /**
   * Shows the asset as the Scene's background, as a step the editor's Undo
   * takes back; resolves false when the background cannot be set in place.
   */
  onSetBackdrop?: (asset: PlayableAssetRequest) => Promise<string | undefined>;
  /**
   * Takes the Asset off the Scene's background, as a step the editor's Undo
   * takes back; resolves false when there is no background to clear.
   */
  onRemoveBackdrop?: () => Promise<boolean>;
  /** Whether the Scene's background shows anything yet; unset when the editor cannot set it. */
  backdrop?: "missing" | "set";
  /** Opens a Playtest that starts at this Scene. */
  onPlayFromHere?: (start: PlaytestStart) => void;
  onChatContextChange?: (state: PlayableChatState | undefined) => void;
  /** Puts a request in the chat prompt, for when it cannot be sent now. */
  onAskAgent?: (text: string) => void;
}) {
  const skipNextRuntimeRefresh = useRef(0);
  const reserveRuntimeRefreshSkip = useCallback(() => {
    skipNextRuntimeRefresh.current += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      skipNextRuntimeRefresh.current = Math.max(
        0,
        skipNextRuntimeRefresh.current - 1,
      );
    };
  }, []);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  // Keep the local File available to the preview after a successful Library upload.
  const sceneAssetCache = useMemo(() => new Map<string, Blob>(), [projectId]);
  const runtime = usePlayablePreviewRuntime(
    projectId,
    node.id,
    revision,
    skipNextRuntimeRefresh,
    historyRefresh,
    sceneAssetCache,
  );
  const [affectionOpen, setAffectionOpen] = useState(false);
  const [affectionSaving, setAffectionSaving] = useState(false);
  const [session, setSession] = useState(0);
  const [deleteCommand, setDeleteCommand] = useState<{
    sequence: number;
    picks: PlayablePickResult[];
  }>();
  const deleteSequence = useRef(0);
  const [appearanceTimingCommand, setAppearanceTimingCommand] =
    useState<PlayableAppearanceTimingCommand>();
  const appearanceTimingSequence = useRef(0);
  const [textStyleCommand, setTextStyleCommand] = useState<PlayableTextStyleCommand>();
  const textStyleSequence = useRef(0);
  const pendingEffectWrites = useRef(new Map<string, number>());
  const [motionCommand, setMotionCommand] = useState<PlayableMotionCommand>();
  const [motionRingAsset, setMotionRingAsset] = useState<{
    id: string;
    transfer: { contentType: string; bytes: ArrayBuffer };
  }>();
  const [motionBarAsset, setMotionBarAsset] = useState<{
    id: string;
    transfer: { contentType: string; bytes: ArrayBuffer };
  }>();
  const motionBarPlacement = useRef<
    | {
        cssPath: string;
        scale: number;
        offsetX: number;
        offsetY: number;
        circular: boolean;
        barLayer: "bottom" | "top";
      }
    | undefined
  >(undefined);
  const [motionSwipeAsset, setMotionSwipeAsset] = useState<{
    id: string;
    transfer: { contentType: string; bytes: ArrayBuffer };
  }>();
  const [motionSwipeThumbAsset, setMotionSwipeThumbAsset] = useState<{
    id: string;
    transfer: { contentType: string; bytes: ArrayBuffer };
  }>();
  const [swipeRailAssetId, setSwipeRailAssetId] = useState<string>();
  const [swipeThumbAssetId, setSwipeThumbAssetId] = useState<string>();
  const [motionBaseAsset, setMotionBaseAsset] = useState<{
    id: string;
    transfer: { contentType: string; bytes: ArrayBuffer };
  }>();
  const [motionPressedAsset, setMotionPressedAsset] = useState<{
    id: string;
    transfer: { contentType: string; bytes: ArrayBuffer };
  }>();
  const [pendingButtonNormalAsset, setPendingButtonNormalAsset] =
    useState<PlayableAssetRequest>();
  const [pendingButtonPressedAsset, setPendingButtonPressedAsset] =
    useState<PlayableAssetRequest>();
  const [resettingButtonImages, setResettingButtonImages] = useState(false);
  const motionSequence = useRef(0);
  const [snapshot, setSnapshot] = useState<NodeRuntimeSnapshot>();
  const [diagnostics, setDiagnostics] = useState<
    { message: string; at: string }[]
  >([]);
  const [tool, setTool] = useState<PreviewTool>("play");
  const moveWriteQueue = useRef(Promise.resolve());
  const historyCommandQueue = useRef(Promise.resolve());
  const [interactionSelections, setInteractionSelections] = useState<
    PlayableInteractionSelection[]
  >([]);
  const interactionSelection = interactionSelections.at(-1);
  const [picks, setPicks] = useState<PlayablePickResult[]>([]);
  const [media, setMedia] = useState<PlayableMediaAttachment[]>([]);
  const [mediaState, setMediaState] = useState<PlayableMediaState>({
    currentTime: 0,
    duration: 0,
    paused: true,
  });
  const [mediaCommand, setMediaCommand] = useState<PlayableMediaCommand>();
  const backdropUpdateSequence = useRef(0);
  const [storage] = useState(createMemoryStorage);
  const { toasts, show: showToast, dismiss: dismissToast } = usePreviewToasts();
  const page = useRef<HTMLElement>(null);
  const seenReport = useRef("");

  // Any new session starts with no errors and no Exits taken.
  useEffect(() => {
    setSnapshot(undefined);
    setDiagnostics([]);
  }, [runtime.definition, node.id, session]);

  useEffect(() => {
    setTool("play");
    setInteractionSelections([]);
    setPicks([]);
    setMedia([]);
    setMediaState({ currentTime: 0, duration: 0, paused: true });
    setMediaCommand(undefined);
    setTextStyleCommand(undefined);
    setMotionCommand(undefined);
    setMotionRingAsset(undefined);
    setMotionBarAsset(undefined);
    setMotionSwipeAsset(undefined);
    setMotionSwipeThumbAsset(undefined);
    setSwipeRailAssetId(undefined);
    setSwipeThumbAssetId(undefined);
    setMotionBaseAsset(undefined);
    setMotionPressedAsset(undefined);
    setPendingButtonNormalAsset(undefined);
    setPendingButtonPressedAsset(undefined);
  }, [node.id]);

  useEffect(() => {
    setMotionRingAsset(undefined);
    setMotionBarAsset(undefined);
    setMotionSwipeAsset(undefined);
    setMotionSwipeThumbAsset(undefined);
    setSwipeRailAssetId(picks.at(-1)?.motion?.swipeAssetId);
    setSwipeThumbAssetId(picks.at(-1)?.motion?.swipeThumbAssetId);
    setMotionBaseAsset(undefined);
    setMotionPressedAsset(undefined);
    setPendingButtonNormalAsset(undefined);
    setPendingButtonPressedAsset(undefined);
  }, [picks.at(-1)?.nodeId, picks.at(-1)?.cssPath]);

  useEffect(() => {
    if (tool !== "select") setInteractionSelections([]);
    if (tool !== "select") setPicks([]);
  }, [tool]);

  // Esc puts the pointer back to playing. The preview frame reports its own Esc.
  useEffect(() => {
    if (tool === "play") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        isTextEntry(event.target)
      )
        return;
      setTool("play");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tool]);

  // Each Exit the preview takes shows up once, instead of changing the Scene.
  useEffect(() => {
    if (!snapshot) {
      seenReport.current = "";
      return;
    }
    for (const report of snapshot.reports) {
      if (report.at > seenReport.current) showToast(reportToast(graph, report));
    }
    seenReport.current = snapshot.reports.at(-1)?.at ?? seenReport.current;
  }, [graph, showToast, snapshot]);

  const [inspectorDraft, setInspectorDraft] = useState<InspectorDraft>();
  const normalDraft = usePendingImage(pendingButtonNormalAsset, showToast);
  const pressedDraft = usePendingImage(pendingButtonPressedAsset, showToast);
  const [showPressed, setShowPressed] = useState(false);
  useEffect(() => {
    setShowPressed(Boolean(pressedDraft || motionPressedAsset));
    if (!pressedDraft && !motionPressedAsset) return;
    const timer = setTimeout(() => setShowPressed(false), 900);
    return () => clearTimeout(timer);
  }, [pressedDraft, motionPressedAsset]);

  const primary = picks.at(-1);
  const primaryKey = primary && playablePickKey(primary);
  useEffect(() => {
    const creating = !primary && inspectorDraft?.key === "";
    if (!inspectorDraft || (!creating && (!primary?.source || primaryKey !== inspectorDraft.key || tool !== "select"))) {
      if (motionCommand?.preview === "draft") {
        setMotionCommand({ sequence: ++motionSequence.current, target: motionCommand.target, preview: "clear" });
      }
      return;
    }
    const { config, buttonText, buttonSignal, previewWindow } = inspectorDraft;
    const replaceFrame = isIndustrialPrompt(config) && !isIndustrialPrompt(primary?.motion);
    const asset = creating ? motionBaseAsset?.transfer : normalDraft;
    const pressedAsset = creating ? motionPressedAsset?.transfer : pressedDraft;
    const assetId = asset ? "draft-normal" : replaceFrame ? undefined : primary?.buttonAssetId;
    const pressedAssetId = pressedAsset ? "draft-pressed" : replaceFrame ? undefined : primary?.buttonPressedAssetId;
    // Coalesce sliders and successive changes before crossing the iframe boundary.
    const frame = requestAnimationFrame(() => {
      setMotionCommand({
        sequence: ++motionSequence.current,
        target: primary
          ? { kind: "element", pick: primary }
          : { kind: "create", id: "inspector-preview", source: "", nodeId: node.id },
        preview: "draft", previewWindow, config, buttonText, buttonSignal,
        previewAction: inspectorDraft.action,
        applyButtonPreset: creating || (primary?.tag === "button" && !!config),
        assetId, pressedAssetId,
        assetScaleX: replaceFrame ? undefined : primary?.buttonAssetScaleX,
        assetScaleY: replaceFrame ? undefined : primary?.buttonAssetScaleY,
        asset, pressedAsset, previewPressed: showPressed,
        ringAsset: motionRingAsset?.id === config?.ringAssetId ? motionRingAsset?.transfer : undefined,
        barAsset: motionBarAsset?.id === config?.barAssetId ? motionBarAsset?.transfer : undefined,
        swipeAsset: motionSwipeAsset?.id === config?.swipeAssetId ? motionSwipeAsset?.transfer : undefined,
        swipeThumbAsset: motionSwipeThumbAsset?.id === config?.swipeThumbAssetId ? motionSwipeThumbAsset?.transfer : undefined,
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [inspectorDraft, primaryKey, tool, normalDraft, pressedDraft, showPressed,
    motionBaseAsset, motionPressedAsset, motionRingAsset, motionBarAsset, motionSwipeAsset, motionSwipeThumbAsset]);

  const removePick = useCallback((key: string) => {
    setPicks((current) =>
      current.filter((pick) => playablePickKey(pick) !== key),
    );
    setInteractionSelections((current) =>
      current.filter((selection) => playablePickKey(selection.pick) !== key),
    );
  }, []);
  usePlayableChatReport({
    graph,
    nodeId: node.id,
    picks,
    media,
    onRemovePick: removePick,
    onClearPicks: () => {
      setPicks([]);
      setInteractionSelections([]);
    },
    onRemoveMedia: (assetId) =>
      setMedia((current) => current.filter((item) => item.assetId !== assetId)),
    onClearMedia: () => setMedia([]),
    stage: page,
    onChange: onChatContextChange,
  });

  const onDiagnostic = useCallback((message: string) => {
    setDiagnostics((current) => [
      ...current.slice(-19),
      { message, at: new Date().toISOString() },
    ]);
  }, []);
  const onPick = useCallback((pick: PlayablePickResult, additive: boolean) => {
    const key = playablePickKey(pick);
    if (!additive) setInteractionSelections([]);
    setPicks((current) => {
      const picked = current.some(
        (candidate) => playablePickKey(candidate) === key,
      );
      if (!additive) return [pick];
      return picked
        ? current.filter((candidate) => playablePickKey(candidate) !== key)
        : [...current, pick].slice(-PICK_LIMIT);
    });
  }, []);
  const onPickCancel = useCallback(() => setTool("play"), []);
  const onPreviewHistoryCommand = useCallback(
    (command: PlayableHistoryCommand) => {
      if (!onHistoryCommand) return;
      // Moves are queued separately; finish them before taking history steps.
      // Unlike live edits, a restored source needs a fresh runtime preview.
      historyCommandQueue.current = historyCommandQueue.current
        .then(() => moveWriteQueue.current)
        .then(async () => {
          const applied = await onHistoryCommand(command);
          if (applied !== false) {
            setPicks([]);
            setInteractionSelections([]);
            setHistoryRefresh((current) => current + 1);
          }
        })
        .catch((cause) => {
          showToast({
            tone: "error",
            text: `${t("playableWorkbench.errorHistory")}: ${errorMessage(cause)}`,
          });
        });
    },
    [onHistoryCommand, showToast],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        isWorkbenchHistoryTextEntry(event.target) ||
        event.isComposing
      )
        return;
      const command = undoShortcut(event);
      if (!command) return;
      onPreviewHistoryCommand(command);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onPreviewHistoryCommand]);

  /** Asks the AI now, or puts the request in the chat prompt when it cannot be sent. */
  const askAgent = useCallback(
    async (
      text: string,
      contexts: PromptContext[],
      summary: string,
    ): Promise<void> => {
      if (onSendToAgent && (await onSendToAgent(text, contexts))) return;
      if (onAskAgent) return onAskAgent(text);
      showToast({ tone: "error", text: `Could not ask the AI: ${summary}` });
    },
    [onAskAgent, onSendToAgent, showToast],
  );

  const changeTextStyle = (
    pick: PlayablePickResult,
    property: PlayableTextStyleProperty,
    value: string,
  ) => {
    const current = pick[property] ?? "";
    if (!pick.source || value === current) return;
    const key = playablePickKey(pick);
    const sequence = ++textStyleSequence.current;
    setTextStyleCommand({ sequence, pick, property, value });
    const effectKey = property in effectFields ? `${key}:${property}` : undefined;
    if (effectKey) pendingEffectWrites.current.set(effectKey, sequence);
    setPicks((items) => items.map((item) => {
      if (playablePickKey(item) !== key) return item;
      return { ...item, [property]: value };
    }));
    moveWriteQueue.current = moveWriteQueue.current.then(async () => {
      if (effectKey) {
        if (pendingEffectWrites.current.get(effectKey) !== sequence) return;
        pendingEffectWrites.current.delete(effectKey);
      }
      const releaseRefreshSkip = reserveRuntimeRefreshSkip();
      try {
        if (await onWriteTextStyle(pick, property, value)) return;
        throw new Error(t("playableWorkbench.errorSaveTextFont"));
      } catch (cause) {
        releaseRefreshSkip();
        showToast({ tone: "error", text: errorMessage(cause) });
        setPicks([]);
        setInteractionSelections([]);
        setHistoryRefresh((current) => current + 1);
      }
    });
  };

  const onTextEdit = useCallback(
    (edit: PlayableTextEdit) => {
      if (edit.before === edit.after) return;
      void (async () => {
        const releaseRefreshSkip = reserveRuntimeRefreshSkip();
        try {
          if (await onWriteText(edit)) {
            return;
          }
          releaseRefreshSkip();
          await askAgent(
            playableTextEditRequest(edit.before, edit.after),
            [playableElementContext(edit.pick)],
            `Changing "${edit.before}" to "${edit.after}"`,
          );
        } catch (cause) {
          releaseRefreshSkip();
          return showToast({
            tone: "error",
            text: `Could not change the text: ${errorMessage(cause)}`,
          });
        }
      })();
    },
    [askAgent, onWriteText, reserveRuntimeRefreshSkip, showToast],
  );

  const onPasteElements = useCallback(
    async (copies: PlayableElementCopy[]) => {
      const releaseRefreshSkip = reserveRuntimeRefreshSkip();
      try {
        const sources = await onWriteElementCopies(copies);
        if (sources) return sources;
        releaseRefreshSkip();
        showToast({ tone: "error", text: t("playableWorkbench.errorPasteItems") });
      } catch (cause) {
        releaseRefreshSkip();
        showToast({
          tone: "error",
          text: `${t("playableWorkbench.errorPasteItems")}: ${errorMessage(cause)}`,
        });
      }
      return undefined;
    },
    [onWriteElementCopies, reserveRuntimeRefreshSkip, showToast],
  );

  const editButtonLabel = useCallback(
    async (pick: PlayablePickResult, after: string): Promise<boolean> => {
      const before = pick.text ?? "";
      if (before === after) return true;
      const releaseRefreshSkip = reserveRuntimeRefreshSkip();
      try {
        if (
          !(await onWriteText({
            pick,
            before,
            after,
            sourceBefore: pick.sourceText ?? before,
            inPlace: true,
          }))
        ) {
          releaseRefreshSkip();
          showToast({
            tone: "error",
            text: t("playableWorkbench.errorSaveButtonText"),
          });
          return false;
        }
        setPicks((current) =>
          current.map((item) =>
            playablePickKey(item) === playablePickKey(pick)
              ? { ...item, text: after, sourceText: after }
              : item,
          ),
        );
        setInteractionSelections((current) =>
          current.map((item) =>
            playablePickKey(item.pick) === playablePickKey(pick)
              ? { ...item, pick: { ...item.pick, text: after, sourceText: after } }
              : item,
          ),
        );
        setMotionCommand({
          sequence: ++motionSequence.current,
          target: { kind: "element", pick },
          buttonText: after,
          buttonTextOnly: true,
        });
        return true;
      } catch (cause) {
        releaseRefreshSkip();
        showToast({
          tone: "error",
          text: `${t("playableWorkbench.errorSaveButtonText")}: ${errorMessage(cause)}`,
        });
        return false;
      }
    },
    [onWriteText, reserveRuntimeRefreshSkip, showToast],
  );

  const onInteractionSelect = useCallback(
    (selection: PlayableInteractionSelection, additive: boolean) => {
      const key = playablePickKey(selection.pick);
      setInteractionSelections((current) => {
        if (!additive) return [selection];
        const existing = current.some(
          (item) => playablePickKey(item.pick) === key,
        );
        return existing
          ? current.filter((item) => playablePickKey(item.pick) !== key)
          : [...current, selection];
      });
    },
    [],
  );

  const onInteractionTiming = useCallback(
    async (
      property: "appear" | "disappear" | "both",
      seconds: number | undefined,
      disappearAtSeconds?: number,
    ): Promise<boolean> => {
      const value =
        seconds === undefined ? undefined : Math.round(seconds * 10) / 10;
      if (
        !interactionSelections.length ||
        (value !== undefined &&
          (!Number.isFinite(value) || value < 0 || value > 3600))
      )
        return false;
      const edits = interactionSelections.map((selection) => {
        const delaySeconds =
          property === "appear" || property === "both"
            ? value!
            : selection.delaySeconds;
        const endSeconds =
          property === "both"
            ? disappearAtSeconds
            : property === "disappear"
              ? value
              : selection.endSeconds;
        return { ...selection, delaySeconds, endSeconds };
      });
      if (mediaState.duration > 0 && edits.some(edit => edit.delaySeconds > mediaState.duration)) {
        showToast({ tone: "warning", text: t("playableWorkbench.timingOutsideVideo", { seconds: mediaState.duration.toFixed(2) }) });
        return false;
      }
      if (interactionTimingEditsAreUnchanged(interactionSelections, edits))
        return true;
      if (
        edits.some(
          ({ delaySeconds, endSeconds }) =>
            endSeconds !== undefined && endSeconds <= delaySeconds,
        )
      ) {
        showToast({
          tone: "error",
          text: t("playableWorkbench.errorTimingOrder"),
        });
        return false;
      }
      const releaseRefreshSkip = reserveRuntimeRefreshSkip();
      try {
        if (!(await onWriteInteractionTimings(edits))) {
          releaseRefreshSkip();
          showToast({
            tone: "error",
            text: t("playableWorkbench.errorPartialTiming"),
          });
          return false;
        }
        setInteractionSelections((current) =>
          current.map((selection) => {
            const updated = edits.find(
              (edit) =>
                playablePickKey(edit.pick) === playablePickKey(selection.pick),
            );
            return updated ?? selection;
          }),
        );
        setAppearanceTimingCommand({
          sequence: ++appearanceTimingSequence.current,
          updates: edits.map((selection) => ({
            pick: selection.pick,
            delaySeconds: selection.delaySeconds,
            ...(selection.endSeconds === undefined
              ? {}
              : { endSeconds: selection.endSeconds }),
          })),
        });
        return true;
      } catch (cause) {
        releaseRefreshSkip();
        showToast({
          tone: "error",
          text: `无法保存时间设置：${errorMessage(cause)}`,
        });
        return false;
      }
    },
    [
      interactionSelections,
      mediaState.duration,
      onWriteInteractionTimings,
      reserveRuntimeRefreshSkip,
      showToast,
    ],
  );

  const onApplyMotion = useCallback(
    async (
      config: PlayableMotionConfig,
      applyButtonPreset = false,
      buttonText?: string,
      buttonAssetScaleX?: number,
      buttonAssetScaleY?: number,
    ) => {
      const pick = picks.at(-1);
      if (!pick) return;
      if (!pick.source) {
        showToast({ tone: "error", text: t("playableWorkbench.errorMotionEdit") });
        return;
      }
      try {
        let appliedPick =
          pick.tag === "button" &&
          buttonAssetScaleX !== undefined &&
          buttonAssetScaleY !== undefined
            ? {
                ...pick,
                buttonAssetScaleX,
                buttonAssetScaleY,
              }
            : pick;
        // A preset switch drops the old images, but explicit replacements
        // chosen for the new prompt below still take precedence.
        if (applyButtonPreset && pick.tag === "button" &&
          isIndustrialPrompt(config) && !isIndustrialPrompt(pick.motion)) {
          appliedPick = {
            ...appliedPick,
            buttonAssetId: undefined,
            buttonPressedAssetId: undefined,
            buttonAssetScaleX: undefined,
            buttonAssetScaleY: undefined,
          };
        }
        let normalAssetTransfer:
          | { contentType: string; bytes: ArrayBuffer }
          | undefined;
        let pressedAssetTransfer:
          | { contentType: string; bytes: ArrayBuffer }
          | undefined;
        if (pick.tag === "button" && pendingButtonNormalAsset) {
          const assetId = await withPlayablePreviewRefreshSkip(
            skipNextRuntimeRefresh,
            () =>
              onReplaceButtonAsset(
                pick,
                pendingButtonNormalAsset,
              ),
            Boolean,
          );
          if (!assetId)
            throw new Error("Could not save the normal-state image.");
          normalAssetTransfer = normalDraft ?? await readButtonImage(pendingButtonNormalAsset);
          appliedPick = {
            ...appliedPick,
            buttonAssetId: assetId,
          };
        }
        if (pick.tag === "button" && pendingButtonPressedAsset) {
          const assetId = await withPlayablePreviewRefreshSkip(
            skipNextRuntimeRefresh,
            () =>
              onSetButtonPressedAsset(
                appliedPick,
                pendingButtonPressedAsset,
              ),
            Boolean,
          );
          if (!assetId)
            throw new Error("Could not save the pressed-state image.");
          pressedAssetTransfer = pressedDraft ?? await readButtonImage(pendingButtonPressedAsset);
          appliedPick = { ...appliedPick, buttonPressedAssetId: assetId };
        }
        const motionWritten = await withPlayablePreviewRefreshSkip(
          skipNextRuntimeRefresh,
          () =>
            onWriteMotion(
              appliedPick,
              config,
              undefined,
              applyButtonPreset,
            ),
          Boolean,
        );
        if (!motionWritten) {
          showToast({ tone: "error", text: t("playableWorkbench.errorMotionEdit") });
          return;
        }
        // A scale edit may have finished while Apply was waiting for the write queue.
        const updatedPick = (current: PlayablePickResult) => ({
          ...current,
          buttonAssetId: appliedPick.buttonAssetId,
          buttonPressedAssetId: appliedPick.buttonPressedAssetId,
          buttonAssetScaleX: appliedPick.buttonAssetScaleX,
          buttonAssetScaleY: appliedPick.buttonAssetScaleY,
          text: buttonText ?? current.text,
          sourceText: buttonText ?? current.sourceText,
          motion: config,
        });
        setPicks((current) =>
          current.map((item) =>
            playablePickKey(item) === playablePickKey(appliedPick) ? updatedPick(item) : item,
          ),
        );
        setInteractionSelections((current) =>
          current.map((item) =>
            playablePickKey(item.pick) === playablePickKey(appliedPick)
              ? { ...item, pick: updatedPick(item.pick) }
              : item,
          ),
        );
        setPendingButtonNormalAsset(undefined);
        setPendingButtonPressedAsset(undefined);
        setMotionCommand({
            sequence: ++motionSequence.current,
            target: { kind: "element", pick: appliedPick },
            config,
            ...(applyButtonPreset ? { applyButtonPreset: true } : {}),
            ...(buttonText !== undefined ? { buttonText } : {}),
            ...(appliedPick.buttonAssetId
              ? {
                  assetId: appliedPick.buttonAssetId,
                  assetScaleX: appliedPick.buttonAssetScaleX ?? 100,
                  assetScaleY: appliedPick.buttonAssetScaleY ?? 100,
                }
              : {}),
            ...(appliedPick.buttonPressedAssetId
              ? { pressedAssetId: appliedPick.buttonPressedAssetId }
              : {}),
            ...(normalAssetTransfer ? { asset: normalAssetTransfer } : {}),
            ...(pressedAssetTransfer
              ? { pressedAsset: pressedAssetTransfer }
              : {}),
            ...(config.ringAssetId && motionRingAsset?.id === config.ringAssetId
              ? { ringAsset: motionRingAsset.transfer }
              : {}),
            ...(config.barAssetId && motionBarAsset?.id === config.barAssetId
              ? { barAsset: motionBarAsset.transfer }
              : {}),
            ...(config.swipeAssetId &&
            motionSwipeAsset?.id === config.swipeAssetId
              ? { swipeAsset: motionSwipeAsset.transfer }
              : {}),
            ...(config.swipeThumbAssetId &&
            motionSwipeThumbAsset?.id === config.swipeThumbAssetId
              ? { swipeThumbAsset: motionSwipeThumbAsset.transfer }
              : {}),
          });
        if (config.feedback === "idle-pulse-hover-press") setTool("play");
      } catch (cause) {
        showToast({
          tone: "error",
          text: `${t("playableWorkbench.errorMotionEdit")}: ${errorMessage(cause)}`,
        });
      }
    },
    [
      motionRingAsset,
      motionBarAsset,
      motionSwipeAsset,
      motionSwipeThumbAsset,
      pendingButtonNormalAsset,
      pendingButtonPressedAsset,
      normalDraft,
      pressedDraft,
      onReplaceButtonAsset,
      onSetButtonPressedAsset,
      onWriteMotion,
      picks,
      skipNextRuntimeRefresh,
      showToast,
    ],
  );

  const onReplaceSelectedButton = useCallback(
    async (asset: PlayableAssetRequest) => {
      const pick = picks.at(-1);
      if (pick?.tag !== "button" || !pick.source || asset.type !== "image") {
        showToast({ tone: "error", text: t("playableWorkbench.selectButtonBeforeReplace") });
        return;
      }
      setPendingButtonNormalAsset(asset);
    },
    [picks, showToast],
  );

  const onSetSelectedButtonPressedAsset = useCallback(
    async (asset: PlayableAssetRequest) => {
      const pick = picks.at(-1);
      if (pick?.tag !== "button" || !pick.source || asset.type !== "image") {
        showToast({
          tone: "error",
          text: t("playableWorkbench.selectButtonBeforePressed"),
        });
        return;
      }
      setPendingButtonPressedAsset(asset);
    },
    [picks, showToast],
  );

  const resetSelectedButtonImages = useCallback(async () => {
    const pick = picks.at(-1);
    if (!pick || pick.tag !== "button" || !pick.source || resettingButtonImages)
      return;
    const pendingNormal = pendingButtonNormalAsset;
    const pendingPressed = pendingButtonPressedAsset;
    setResettingButtonImages(true);
    try {
      if (pick.buttonAssetId || pick.buttonPressedAssetId) {
        await moveWriteQueue.current;
        if (!(await onResetButtonImages(pick))) {
          showToast({
            tone: "error",
            text: t("playableWorkbench.errorResetButtonImages"),
          });
          return;
        }
        const updatePick = (item: PlayablePickResult) =>
          playablePickKey(item) === playablePickKey(pick)
            ? { ...item, buttonAssetId: undefined, buttonPressedAssetId: undefined }
            : item;
        setPicks((current) => current.map(updatePick));
        setInteractionSelections((current) =>
          current.map((item) => ({ ...item, pick: updatePick(item.pick) })),
        );
        setMotionCommand((current) =>
          current?.target.kind === "element" &&
          playablePickKey(current.target.pick) === playablePickKey(pick)
            ? undefined
            : current,
        );
        setHistoryRefresh((current) => current + 1);
      }
      setPendingButtonNormalAsset((current) =>
        current === pendingNormal ? undefined : current,
      );
      setPendingButtonPressedAsset((current) =>
        current === pendingPressed ? undefined : current,
      );
    } catch (cause) {
      showToast({
        tone: "error",
        text: `${t("playableWorkbench.errorResetButtonImages")}: ${errorMessage(cause)}`,
      });
    } finally {
      setResettingButtonImages(false);
    }
  }, [
    picks,
    resettingButtonImages,
    pendingButtonNormalAsset,
    pendingButtonPressedAsset,
    onResetButtonImages,
    showToast,
  ]);

  const setSelectedButtonSignal = useCallback(
    async (pick: PlayablePickResult, signalId: string): Promise<boolean> => {
      const releaseRefreshSkip = reserveRuntimeRefreshSkip();
      try {
        if (!(await onWriteButtonSignal(pick, signalId))) {
          releaseRefreshSkip();
          showToast({ tone: "error", text: "Could not update the button output." });
          return false;
        }
        const motion =
          pick.motion &&
          (pick.motion.kind !== "button-feedback" ||
            pick.motion.interaction === "multi-click")
            ? { ...pick.motion, signal: signalId }
            : pick.motion;
        const updatedPick = { ...pick, signal: signalId, motion };
        setPicks((current) =>
          current.map((item) =>
            playablePickKey(item) === playablePickKey(pick)
              ? updatedPick
              : item,
          ),
        );
        setInteractionSelections((current) =>
          current.map((item) =>
            playablePickKey(item.pick) === playablePickKey(pick)
              ? { ...item, pick: updatedPick }
              : item,
          ),
        );
        setMotionCommand({
          sequence: ++motionSequence.current,
          target: { kind: "element", pick },
          buttonSignal: signalId,
          ...(motion ? { config: motion } : {}),
          ...(pick.buttonAssetId
            ? {
                assetId: pick.buttonAssetId,
                assetScaleX: pick.buttonAssetScaleX ?? 100,
                assetScaleY: pick.buttonAssetScaleY ?? 100,
              }
            : {}),
          ...(pick.buttonPressedAssetId
            ? { pressedAssetId: pick.buttonPressedAssetId }
            : {}),
        });
        return true;
      } catch {
        releaseRefreshSkip();
        showToast({ tone: "error", text: "Could not update the button output." });
        return false;
      }
    },
    [onWriteButtonSignal, reserveRuntimeRefreshSkip, showToast],
  );

  const editButtonSignalLabel = useCallback(
    async (
      pick: PlayablePickResult,
      signalId: string,
      label: string,
    ): Promise<boolean> => {
      const releaseRefreshSkip = reserveRuntimeRefreshSkip();
      try {
        if (!(await onWriteButtonSignalLabel(pick, signalId, label))) {
          releaseRefreshSkip();
          showToast({
            tone: "error",
            text: t("playableWorkbench.errorSaveButtonExit"),
          });
          return false;
        }
        return true;
      } catch (cause) {
        releaseRefreshSkip();
        showToast({
          tone: "error",
          text: `${t("playableWorkbench.errorSaveButtonExit")}: ${errorMessage(cause)}`,
        });
        return false;
      }
    },
    [onWriteButtonSignalLabel, reserveRuntimeRefreshSkip, showToast],
  );

  const editButtonSignalRole = useCallback(
    async (
      pick: PlayablePickResult,
      signalId: string,
      role?: PlayableSignal["role"],
    ): Promise<boolean> => {
      if (!onWriteButtonSignalRole) return false;
      try {
        if (!(await onWriteButtonSignalRole(pick, signalId, role))) {
          showToast({
            tone: "error",
            text: t("playableWorkbench.errorSaveButtonExit"),
          });
          return false;
        }
        return true;
      } catch (cause) {
        showToast({
          tone: "error",
          text: `${t("playableWorkbench.errorSaveButtonExit")}: ${errorMessage(cause)}`,
        });
        return false;
      }
    },
    [onWriteButtonSignalRole, showToast],
  );

  const createSharedAnswerOutputs = useCallback(async () => {
    const releaseRefreshSkip = reserveRuntimeRefreshSkip();
    try {
      const created = await onCreateSharedAnswerSignals(node.id);
      if (!created) releaseRefreshSkip();
      return created;
    } catch (cause) {
      releaseRefreshSkip();
      throw cause;
    }
  }, [node.id, onCreateSharedAnswerSignals, reserveRuntimeRefreshSkip]);

  const deleteSharedAnswerOutputs = useCallback(async () => {
    const releaseRefreshSkip = reserveRuntimeRefreshSkip();
    try {
      const deleted = await onDeleteSharedAnswerSignals(node.id);
      if (!deleted) releaseRefreshSkip();
      return deleted;
    } catch (cause) {
      releaseRefreshSkip();
      throw cause;
    }
  }, [node.id, onDeleteSharedAnswerSignals, reserveRuntimeRefreshSkip]);

  const addButtonPreset = useCallback(
    async (
      config?: PlayableMotionConfig,
      assetId?: string,
      reuseExistingSignals = false,
      buttonSignal?: string,
      pressedAssetId?: string,
      buttonText?: string,
      fontFamily?: string,
      buttonAction?: PlayableButtonAction,
      signalRole?: PlayableSignal["role"],
    ) => {
    const releaseRefreshSkip = reserveRuntimeRefreshSkip();
    try {
      const preset = await onAddButtonPreset(
        config,
        assetId,
        reuseExistingSignals,
        buttonSignal,
        pressedAssetId,
        buttonText,
        fontFamily,
        buttonAction,
        signalRole,
      );
      if (!preset) {
        releaseRefreshSkip();
        showToast({ tone: "error", text: t("playableWorkbench.errorAddButtonPreset") });
        return;
      }
      setMediaCommand({
        command: "insert-button-preset",
        nodeId: node.id,
        ...preset,
        ...(signalRole === "interaction" || buttonAction === "story-map"
          ? {
              signalRole:
                buttonAction === "story-map" ? "navigation" : "interaction",
            }
          : {}),
        ...(buttonText !== undefined ? { buttonText } : {}),
        ...(buttonAction ? { buttonAction } : {}),
        ...(fontFamily ? { fontFamily } : {}),
        ...(assetId ? { assetId } : {}),
        ...(assetId && motionBaseAsset?.id === assetId
          ? { asset: motionBaseAsset.transfer }
          : {}),
        ...(pressedAssetId ? { pressedAssetId } : {}),
        ...(pressedAssetId && motionPressedAsset?.id === pressedAssetId
          ? { pressedAsset: motionPressedAsset.transfer }
          : {}),
        ...(config
          ? {
              motion: {
                ...config,
                ...(config.kind === "button-feedback"
                  ? {}
                  : {
                      signal: preset.signal,
                      ...(preset.timeoutSignal
                        ? { timeoutSignal: preset.timeoutSignal }
                        : {}),
                    }),
              },
              ...(config.ringAssetId &&
              motionRingAsset?.id === config.ringAssetId
                ? { ringAsset: motionRingAsset.transfer }
                : {}),
              ...(config.barAssetId &&
              motionBarAsset?.id === config.barAssetId
                ? { barAsset: motionBarAsset.transfer }
                : {}),
              ...(config.swipeAssetId &&
              motionSwipeAsset?.id === config.swipeAssetId
                ? { swipeAsset: motionSwipeAsset.transfer }
                : {}),
              ...(config.swipeThumbAssetId &&
              motionSwipeThumbAsset?.id === config.swipeThumbAssetId
                ? { swipeThumbAsset: motionSwipeThumbAsset.transfer }
                : {}),
            }
          : {}),
      });
      setTool(
        config?.feedback === "idle-pulse-hover-press" ? "play" : "select",
      );
      showToast({
        tone: "info",
        text: config
          ? t("playableWorkbench.completeButtonAdded")
          : t("playableWorkbench.buttonAdded"),
      });
    } catch (cause) {
      releaseRefreshSkip();
      showToast({
        tone: "error",
        text: `${t("playableWorkbench.errorAddButtonPreset")}: ${errorMessage(cause)}`,
      });
    }
    },
    [
      motionBaseAsset,
      motionPressedAsset,
      motionBarAsset,
      motionSwipeAsset,
      motionSwipeThumbAsset,
      motionRingAsset,
      node.id,
      onAddButtonPreset,
      reserveRuntimeRefreshSkip,
      showToast,
    ],
  );

  const previewElementScale = useCallback(
    (pick: PlayablePickResult, scale: number) => {
      if (!pick.source) return;
      setMediaCommand({
        command: "element-scale-preview",
        nodeId: pick.nodeId,
        cssPath: pick.cssPath,
        source: pick.source,
        scale,
      });
    },
    [],
  );

  const commitElementScale = useCallback(
    async (pick: PlayablePickResult, scale: number): Promise<boolean> => {
      const releaseRefreshSkip = reserveRuntimeRefreshSkip();
      try {
        const saved = await onWriteTransform({
          pick,
          inPlace: Boolean(pick.source),
          transform: {
            scale,
            ...(pick.transformScaleX !== undefined && pick.transformScaleY !== undefined
              ? {
                  scaleX: pick.transformScaleX * scale / (pick.transformScale ?? 1),
                  scaleY: pick.transformScaleY * scale / (pick.transformScale ?? 1),
                }
              : {}),
            rotation: pick.transformRotation ?? 0,
            originX: pick.transformOriginX ?? 50,
            originY: pick.transformOriginY ?? 50,
          },
        });
        if (!saved) {
          releaseRefreshSkip();
          showToast({
            tone: "error",
            text: t("playableWorkbench.errorTransform"),
          });
          return false;
        }
        setPicks((current) =>
          current.map((item) =>
            playablePickKey(item) === playablePickKey(pick)
              ? { ...item, transformScale: scale,
                  transformScaleX: item.transformScaleX === undefined ? undefined : item.transformScaleX * scale / (item.transformScale ?? 1),
                  transformScaleY: item.transformScaleY === undefined ? undefined : item.transformScaleY * scale / (item.transformScale ?? 1) }
              : item,
          ),
        );
        setInteractionSelections((current) =>
          current.map((item) =>
            playablePickKey(item.pick) === playablePickKey(pick)
              ? {
                  ...item,
                  pick: { ...item.pick, transformScale: scale,
                    transformScaleX: item.pick.transformScaleX === undefined ? undefined : item.pick.transformScaleX * scale / (item.pick.transformScale ?? 1),
                    transformScaleY: item.pick.transformScaleY === undefined ? undefined : item.pick.transformScaleY * scale / (item.pick.transformScale ?? 1) },
                }
              : item,
          ),
        );
        return true;
      } catch (cause) {
        releaseRefreshSkip();
        showToast({
          tone: "error",
          text: `无法保存缩放：${errorMessage(cause)}`,
        });
        return false;
      }
    },
    [onWriteTransform, reserveRuntimeRefreshSkip, showToast],
  );

  const previewMotionBarScale = useCallback(
    (
      scale: number,
      offsetX: number,
      offsetY: number,
      circular?: boolean,
      barLayer?: "bottom" | "top",
    ) => {
      const pick = picks.at(-1);
      if (!pick?.source) return;
      motionBarPlacement.current = {
        cssPath: pick.cssPath,
        scale,
        offsetX,
        offsetY,
        circular: circular ?? pick.motion?.buttonShape === "circle",
        barLayer: barLayer ?? pick.motion?.barLayer ?? "top",
      };
      if (!motionBarAsset) return;
      setMediaCommand({
        command: "motion-progress-preview",
        nodeId: pick.nodeId,
        cssPath: pick.cssPath,
        source: pick.source,
        scale,
        offsetX,
        offsetY,
        circular: motionBarPlacement.current.circular,
        barLayer: motionBarPlacement.current.barLayer,
        asset: {
          ...motionBarAsset.transfer,
          bytes: motionBarAsset.transfer.bytes.slice(0),
        },
      });
    },
    [motionBarAsset, picks],
  );

  const commitButtonAssetScale = useCallback(
    async (
      pick: PlayablePickResult,
      scaleX: number,
      scaleY: number,
    ): Promise<boolean> => {
      const releaseRefreshSkip = reserveRuntimeRefreshSkip();
      try {
        if (!(await onWriteButtonAssetScale(pick, scaleX, scaleY))) {
          releaseRefreshSkip();
          showToast({
            tone: "error",
            text: t("playableWorkbench.errorButtonBackgroundScale"),
          });
          return false;
        }
        setPicks((current) =>
          current.map((item) =>
            playablePickKey(item) === playablePickKey(pick)
              ? {
                  ...item,
                  buttonAssetScaleX: scaleX,
                  buttonAssetScaleY: scaleY,
                }
              : item,
          ),
        );
        return true;
      } catch (cause) {
        releaseRefreshSkip();
        showToast({
          tone: "error",
          text: `${t("playableWorkbench.errorButtonBackgroundScale")}: ${errorMessage(cause)}`,
        });
        return false;
      }
    },
    [onWriteButtonAssetScale, reserveRuntimeRefreshSkip, showToast],
  );

  const onMove = useCallback(
    (move: PlayableMove) => {
      moveWriteQueue.current = moveWriteQueue.current.then(async () => {
        if (move.inPlace) {
          const releaseRefreshSkip = reserveRuntimeRefreshSkip();
          try {
            if (await onWriteMove(move)) return;
            releaseRefreshSkip();
          } catch (cause) {
            releaseRefreshSkip();
            return showToast({
              tone: "error",
              text: `Could not move it: ${errorMessage(cause)}`,
            });
          }
        }
        const excerpt = move.pick.text ? ` "${move.pick.text}"` : "";
        await askAgent(
          playableMoveRequest(move.translate),
          [playableElementContext(move.pick)],
          `Moving <${move.pick.tag}>${excerpt}`,
        );
      }).catch(() => {});
    },
    [askAgent, onWriteMove, reserveRuntimeRefreshSkip, showToast],
  );

  const onTransform = useCallback(
    (edit: PlayableTransformEdit) => {
      void (async () => {
        const releaseRefreshSkip = reserveRuntimeRefreshSkip();
        try {
          if (!edit.inPlace) {
            releaseRefreshSkip();
            showToast({ tone: "error", text: t("playableWorkbench.errorTransform") });
            return;
          }
          if (await onWriteTransform(edit)) {
            const updatePick = (pick: PlayablePickResult) => playablePickKey(pick) === playablePickKey(edit.pick)
              ? { ...pick, transformScale: edit.transform.scale,
                  transformScaleX: edit.transform.scaleX ?? edit.transform.scale,
                  transformScaleY: edit.transform.scaleY ?? edit.transform.scale,
                  transformRotation: edit.transform.rotation }
              : pick;
            setPicks((current) => current.map(updatePick));
            setInteractionSelections((current) => current.map((item) => ({ ...item, pick: updatePick(item.pick) })));
            return;
          }
          releaseRefreshSkip();
          showToast({ tone: "error", text: t("playableWorkbench.errorTransform") });
        } catch (cause) {
          releaseRefreshSkip();
          showToast({
            tone: "error",
            text: `无法保存缩放或旋转：${errorMessage(cause)}`,
          });
        }
      })();
    },
    [onWriteTransform, reserveRuntimeRefreshSkip, showToast],
  );

  const onDelete = useCallback(
    (edit: PlayableDeleteEdit) => {
      void (async () => {
        let releaseRefreshSkip: (() => void) | undefined;
        try {
          if (!edit.inPlace) {
            showToast({ tone: "error", text: t("playableWorkbench.errorDeleteElement") });
            return;
          }
          releaseRefreshSkip = reserveRuntimeRefreshSkip();
          if (await onWriteDelete(edit)) {
            setPicks((current) =>
              current.filter(
                (pick) => playablePickKey(pick) !== playablePickKey(edit.pick),
              ),
            );
            setInteractionSelections((current) =>
              current.filter(
                (selection) =>
                  playablePickKey(selection.pick) !==
                  playablePickKey(edit.pick),
              ),
            );
            return;
          }
          releaseRefreshSkip();
          showToast({ tone: "error", text: t("playableWorkbench.errorDeleteElement") });
        } catch (cause) {
          releaseRefreshSkip?.();
          showToast({
            tone: "error",
            text: `无法删除元素：${errorMessage(cause)}`,
          });
        }
      })();
    },
    [onWriteDelete, reserveRuntimeRefreshSkip, showToast],
  );

  const deleteSelected = useCallback(() => {
    if (!picks.length) return;
    const selected = [...picks].sort((first, second) => {
      const firstLocation = first.source
        ? parsePlayableSourceLocation(first.source)
        : undefined;
      const secondLocation = second.source
        ? parsePlayableSourceLocation(second.source)
        : undefined;
      return (
        (secondLocation?.line ?? 0) - (firstLocation?.line ?? 0) ||
        (secondLocation?.column ?? 0) - (firstLocation?.column ?? 0) ||
        Number(second.part === "button-label") -
          Number(first.part === "button-label")
      );
    });
    void (async () => {
      const deleted: PlayablePickResult[] = [];
      for (const pick of selected) {
        const releaseRefreshSkip = reserveRuntimeRefreshSkip();
        try {
          const written = await onWriteDelete({
            pick,
            ...(pick.part ? { part: pick.part } : {}),
            inPlace: true,
          });
          if (written) deleted.push(pick);
          else releaseRefreshSkip();
        } catch {
          releaseRefreshSkip();
        }
      }
      if (deleted.length) {
        const deletedKeys = new Set(deleted.map(playablePickKey));
        setDeleteCommand({
          sequence: ++deleteSequence.current,
          picks: deleted,
        });
        setPicks((current) =>
          current.filter(
            (candidate) => !deletedKeys.has(playablePickKey(candidate)),
          ),
        );
        setInteractionSelections((current) =>
          current.filter(
            (selection) => !deletedKeys.has(playablePickKey(selection.pick)),
          ),
        );
      }
      if (deleted.length !== selected.length)
        showToast({
          tone: "error",
          text: deleted.length
            ? "Some selected items could not be deleted directly."
            : "Selected items could not be deleted directly.",
        });
    })();
  }, [onWriteDelete, picks, reserveRuntimeRefreshSkip, showToast]);

  /**
   * As background, the editor sets the Scene's background. Otherwise the
   * media goes into the chat, declared on the Scene, for the message to say
   * where it goes.
   */
  const addMedia = useCallback(
    async (asset: PlayableAssetRequest, target: MediaTarget, localFile?: File) => {
      try {
        if (target === "motion-ring") {
          if (asset.type !== "image") return;
          const id = await onAddAsset(asset);
          const blob = await getLibraryAsset(
            asset.source.kind === "library" ? asset.source.assetId : asset.name,
          );
          setMotionRingAsset({
            id,
            transfer: {
              contentType: blob.type || "application/octet-stream",
              bytes: await blob.arrayBuffer(),
            },
          });
          return;
        }
        if (target === "motion-bar") {
          if (asset.type !== "image") return;
          const id = await onAddAsset(asset);
          const blob = await getLibraryAsset(
            asset.source.kind === "library" ? asset.source.assetId : asset.name,
          );
          const bytes = await blob.arrayBuffer();
          const transfer = {
            contentType: blob.type || "application/octet-stream",
            bytes,
          };
          setMotionBarAsset({
            id,
            transfer,
          });
          const pick = picks.at(-1);
          const placement =
            pick && motionBarPlacement.current?.cssPath === pick.cssPath
              ? motionBarPlacement.current
              : undefined;
          if (pick?.source)
            setMediaCommand({
              command: "motion-progress-preview",
              nodeId: pick.nodeId,
              cssPath: pick.cssPath,
              source: pick.source,
              scale: placement?.scale ?? pick.motion?.barAssetScale ?? 100,
              offsetX: placement?.offsetX ?? pick.motion?.barAssetOffsetX ?? 0,
              offsetY: placement?.offsetY ?? pick.motion?.barAssetOffsetY ?? 0,
              circular:
                placement?.circular ?? pick.motion?.buttonShape === "circle",
              barLayer: placement?.barLayer ?? pick.motion?.barLayer ?? "top",
              asset: { ...transfer, bytes: bytes.slice(0) },
            });
          return;
        }
        if (target === "motion-swipe") {
          if (asset.type !== "image") return;
          const id = await onAddAsset(asset);
          const blob = await getLibraryAsset(
            asset.source.kind === "library" ? asset.source.assetId : asset.name,
          );
          setMotionSwipeAsset({
            id,
            transfer: {
              contentType: blob.type || "application/octet-stream",
              bytes: await blob.arrayBuffer(),
            },
          });
          setSwipeRailAssetId(id);
          return;
        }
        if (target === "motion-swipe-thumb") {
          if (asset.type !== "image") return;
          const id = await onAddAsset(asset);
          const blob = await getLibraryAsset(
            asset.source.kind === "library" ? asset.source.assetId : asset.name,
          );
          setMotionSwipeThumbAsset({
            id,
            transfer: {
              contentType: blob.type || "application/octet-stream",
              bytes: await blob.arrayBuffer(),
            },
          });
          setSwipeThumbAssetId(id);
          return;
        }
        if (target === "motion-base") {
          if (asset.type !== "image") return;
          const selectedButton = picks.at(-1);
          if (selectedButton?.tag === "button") {
            await onReplaceSelectedButton(asset);
            return;
          }
          const id = await onAddAsset(asset);
          const blob = await getLibraryAsset(
            asset.source.kind === "library" ? asset.source.assetId : asset.name,
          );
          setMotionBaseAsset({
            id,
            transfer: {
              contentType: blob.type || "application/octet-stream",
              bytes: await blob.arrayBuffer(),
            },
          });
          return;
        }
        if (target === "motion-pressed") {
          if (asset.type !== "image") return;
          const id = await onAddAsset(asset);
          const blob = await getLibraryAsset(
            asset.source.kind === "library" ? asset.source.assetId : asset.name,
          );
          setMotionPressedAsset({
            id,
            transfer: {
              contentType: blob.type || "application/octet-stream",
              bytes: await blob.arrayBuffer(),
            },
          });
          return;
        }
        if (target === "button") {
          await onReplaceSelectedButton(asset);
          return;
        }
        if (target === "button-pressed") {
          await onSetSelectedButtonPressedAsset(asset);
          return;
        }
        if (target === "backdrop" && onSetBackdrop) {
          if (asset.type !== "image" && asset.type !== "video") return;
          if (asset.source.kind !== "library") return;
          const key = "library:" + asset.source.assetId;
          const cached = localFile ?? sceneAssetCache.get(key);
          if (!cached && asset.type === "video") {
            // Let the saved revision start the same range preview as opening
            // the Scene. A library pick should not first fetch the full movie.
            if (await onSetBackdrop(asset)) {
              setPicks((current) =>
                current.filter((pick) => pick.mediaSlot !== "backdrop"),
              );
            }
            return;
          }
          const blob = cached ?? await getLibraryAsset(asset.source.assetId);
          sceneAssetCache.set(key, blob);
          const releaseRefreshSkip = reserveRuntimeRefreshSkip();
          try {
            const assetId = await onSetBackdrop(asset);
            if (!assetId) {
              releaseRefreshSkip();
              return;
            }
            setMediaCommand({
              command: "set-backdrop",
              nodeId: node.id,
              sequence: ++backdropUpdateSequence.current,
              asset: {
                assetId,
                type: asset.type,
                transfer: {
                  contentType: blob.type || "application/octet-stream",
                  blob,
                },
              },
            });
            setPicks((current) =>
              current.filter((pick) => pick.mediaSlot !== "backdrop"),
            );
            return;
          } catch (cause) {
            releaseRefreshSkip();
            throw cause;
          }
        }
        const assetId = await onAddAsset(asset);
        if (asset.type !== "image" && asset.type !== "video") return;
        const type = asset.type;
        setMedia((current) => [
          ...current.filter((item) => item.assetId !== assetId),
          { assetId, name: asset.name, type },
        ]);
      } catch (cause) {
        showToast({
          tone: "error",
          text: `Could not add ${asset.name}: ${errorMessage(cause)}`,
        });
      }
    },
    [
      node.id,
      onAddAsset,
      onReplaceSelectedButton,
      sceneAssetCache,
      onSetBackdrop,
      onSetSelectedButtonPressedAsset,
      picks,
      reserveRuntimeRefreshSkip,
      showToast,
    ],
  );

  const removeBackdrop = useCallback(async () => {
    const releaseRefreshSkip = reserveRuntimeRefreshSkip();
    try {
      if (!onRemoveBackdrop || !(await onRemoveBackdrop())) {
        releaseRefreshSkip();
        return showToast({
          tone: "error",
          text: t("sceneWorkbench.noBackground"),
        });
      }
      setMediaCommand({
        command: "set-backdrop",
        nodeId: node.id,
        sequence: ++backdropUpdateSequence.current,
      });
      setPicks((current) =>
        current.filter((pick) => pick.mediaSlot !== "backdrop"),
      );
    } catch (cause) {
      releaseRefreshSkip();
      showToast({
        tone: "error",
        text: `Could not remove the background: ${errorMessage(cause)}`,
      });
    }
  }, [node.id, onRemoveBackdrop, reserveRuntimeRefreshSkip, showToast]);

  const preview: PlayablePreviewOptions = {
    policy: "report",
    startNodeId: node.id,
  };
  const nodeIssues = issues.filter(
    (issue) =>
      issue.surfaceId === node.id ||
      issue.path.startsWith(`nodes/${node.id}/`) ||
      Object.values(node.source).includes(issue.path),
  );
  const errors = previewErrors(
    graph,
    node,
    nodeIssues,
    runtime.error,
    snapshot,
    diagnostics,
  );
  const motionSignals = useMemo(
    () =>
      node.signals.filter((signal) =>
        graph.edges.some(
          (edge) =>
            edge.source.nodeId === node.id && edge.source.signal === signal.id,
        ),
      ),
    [graph.edges, node.id, node.signals],
  );
  const canSetBackdrop = Boolean(backdrop && onSetBackdrop);
  const canRemoveBackdrop = Boolean(backdrop === "set" && onRemoveBackdrop);
  const chooser = useMediaChooser(
    addMedia,
    (text) => showToast({ tone: "error", text }),
  );

  // In the header, where the canvas has Playtest.
  const actions = (
    <div className="story-node-editor-actions">
      {affectionConfig ? (
        <button
          type="button"
          className="icon-button pane-header-action"
          title={t("playableWorkbench.affectionSettingsTitle")}
          aria-label={t("playableWorkbench.affectionSettingsTitle")}
          onClick={() => setAffectionOpen(true)}
        >
          <Heart size={14} />
        </button>
      ) : null}
      <button
        type="button"
        className="icon-button pane-header-action"
        title={translateText("Replay from the start with a new game")}
        aria-label={translateText("Replay")}
        disabled={!runtime.definition}
        onClick={() => setSession((current) => current + 1)}
      >
        <RotateCcw size={14} />
      </button>
      {onPlayFromHere ? (
        <button
          type="button"
          className="phone-playtest-button"
          data-tooltip={t("playableWorkbench.playFromHere")}
          title={t("playableWorkbench.playFromHere")}
          aria-label={`${t("storyEditor.phonePlaytest")} · ${t("playableWorkbench.playFromHere")}`}
          onClick={() => onPlayFromHere({ nodeId: node.id })}
        >
          <Smartphone size={15} />
          {t("storyEditor.phonePlaytest")}
        </button>
      ) : null}
    </div>
  );

  const previewPane = (
    <WorkbenchPreview
      ariaLabel={`${node.title} live preview`}
      viewport={graph.viewport}
      stageClassName={`playable-workbench-stage is-tool-${tool}`}
      layout="side-panels"
      pickerOpen={chooser.isOpen}
      pickerNavigation={chooser.navigation}
      stageOverlayHeight={28}
      stageOverlay={
        <div className="playable-preview-stage-overlay has-timeline">
          <PreviewTimeline
            state={mediaState}
            onSeek={(time) =>
              setMediaCommand({ command: "seek", time, previewTiming: true })
            }
            onTogglePlay={() => {
              setTool("play");
              setMediaCommand({
                command: mediaState.paused ? "play" : "pause",
              });
            }}
          />
        </div>
      }
      overlay={
        <>
          <PreviewToolbar
            tool={tool}
            picks={picks.length}
            interactionSelection={interactionSelection}
            motionSelection={picks.at(-1)}
            onPreviewDraft={setInspectorDraft}
            onTextStyle={changeTextStyle}
            onPreviewElementScale={previewElementScale}
            onCommitElementScale={(pick, scale) => {
              const saved = moveWriteQueue.current.then(() => commitElementScale(pick, scale));
              moveWriteQueue.current = saved.then(() => undefined);
              return saved;
            }}
            waitForPreviewWrites={() => moveWriteQueue.current}
            motionRingAssetId={
              motionRingAsset?.id ?? picks.at(-1)?.motion?.ringAssetId
            }
            motionBarAssetId={
              motionBarAsset?.id ?? picks.at(-1)?.motion?.barAssetId
            }
            motionSwipeAssetId={swipeRailAssetId}
            motionSwipeThumbAssetId={swipeThumbAssetId}
            motionBaseAssetId={
              motionBaseAsset?.id ?? picks.at(-1)?.buttonAssetId
            }
            motionPressedAssetId={
              picks.at(-1)?.tag === "button"
                ? picks.at(-1)?.buttonPressedAssetId
                : motionPressedAsset?.id
            }
            pendingButtonNormalAssetName={pendingButtonNormalAsset?.name}
            pendingButtonPressedAssetName={pendingButtonPressedAsset?.name}
            onResetButtonImages={() => void resetSelectedButtonImages()}
            resetButtonDisabled={resettingButtonImages || !(
              picks.at(-1)?.buttonAssetId || picks.at(-1)?.buttonPressedAssetId ||
              pendingButtonNormalAsset || pendingButtonPressedAsset
            )}
            onChooseMotionRing={() => chooser.choose("motion-ring")}
            onChooseMotionBar={(scale, offsetX, offsetY, circular, barLayer) => {
              const pick = picks.at(-1);
              if (pick)
                motionBarPlacement.current = {
                  cssPath: pick.cssPath,
                  scale,
                  offsetX,
                  offsetY,
                  circular,
                  barLayer,
                };
              chooser.choose("motion-bar");
            }}
            onChooseMotionSwipe={() => chooser.choose("motion-swipe")}
            onChooseMotionSwipeThumb={() => chooser.choose("motion-swipe-thumb")}
            onClearMotionSwipe={() => {
              setSwipeRailAssetId(undefined);
              setMotionSwipeAsset(undefined);
            }}
            onClearMotionSwipeThumb={() => {
              setSwipeThumbAssetId(undefined);
              setMotionSwipeThumbAsset(undefined);
            }}
            onChooseMotionBase={() => chooser.choose("motion-base")}
            onChooseButtonNormal={() =>
              chooser.choose(buttonImageTarget(picks.at(-1)?.tag, "normal"))
            }
            onChooseButtonPressed={() =>
              chooser.choose(buttonImageTarget(picks.at(-1)?.tag, "pressed"))
            }
            motionSignals={motionSignals}
            onEditButtonLabel={editButtonLabel}
            onDeleteSelected={deleteSelected}
            onInteractionTiming={onInteractionTiming}
            onApplyMotion={onApplyMotion}
            onApplyButtonAppearance={async pick => {
              const preview = inspectorDraft?.key === playablePickKey(pick) ? inspectorDraft.config : undefined;
              const config = preview && (
                preview.buttonTheme !== (pick.motion?.buttonTheme ?? "system") ||
                preview.buttonShape !== (pick.motion?.buttonShape ?? "rectangle") ||
                preview.buttonVariant !== pick.motion?.buttonVariant ||
                preview.swipeAssetId !== pick.motion?.swipeAssetId ||
                preview.swipeThumbAssetId !== pick.motion?.swipeThumbAssetId
              ) ? preview : undefined;
              const result = await onApplyButtonAppearance(pick, {
                config, normal: pendingButtonNormalAsset, pressed: pendingButtonPressedAsset,
              });
              if (result.savedPick) {
                const saved = result.savedPick;
                setPicks(items => items.map(item =>
                  playablePickKey(item) === playablePickKey(saved) ? saved : item,
                ));
                setPendingButtonNormalAsset(current => current === pendingButtonNormalAsset ? undefined : current);
                setPendingButtonPressedAsset(current => current === pendingButtonPressedAsset ? undefined : current);
              }
              return result;
            }}
            onAddButtonPreset={addButtonPreset}
            onCreateSharedAnswerSignals={createSharedAnswerOutputs}
            onDeleteSharedAnswerSignals={deleteSharedAnswerOutputs}
            onWriteButtonSignal={setSelectedButtonSignal}
            onWriteButtonSignalLabel={editButtonSignalLabel}
            onWriteButtonSignalRole={onWriteButtonSignalRole ? editButtonSignalRole : undefined}
            buttonSignals={node.signals.map(({ id, label, role }) => ({
              id,
              label,
              ...(role ? { role } : {}),
              connected: graph.edges.some(
                (edge) => edge.source.nodeId === node.id && edge.source.signal === id,
              ),
            }))}
            onPreviewMotionBarScale={previewMotionBarScale}
            onCommitButtonAssetScale={commitButtonAssetScale}
            onTool={setTool}
            mediaState={mediaState}
            onMediaCommand={setMediaCommand}
            onHistoryCommand={onPreviewHistoryCommand}
            onPreviewShortcut={(shortcut) =>
              applyPreviewShortcut(shortcut, {
                onTool: setTool,
                onMediaCommand: setMediaCommand,
                paused: mediaState.paused,
              })
            }
            media={
              <MediaMenu
                uploading={chooser.uploading}
                uploadPercent={chooser.uploadPercent}
                canSetBackdrop={canSetBackdrop}
                canRemoveBackdrop={canRemoveBackdrop}
                onChoose={chooser.choose}
                onRemoveBackdrop={() => void removeBackdrop()}
              />
            }
            pickerInputs={chooser.fileInputs}
            picker={chooser.elements}
            pickerOpen={chooser.isOpen}
          />
          <PreviewToasts
            errors={errors}
            toasts={toasts}
            onRetry={runtime.disconnected ? () => {
              skipNextRuntimeRefresh.current = 0;
              onRetryPreview();
            } : undefined}
            onFix={() =>
              void askAgent(
                fixErrorsRequest(node.title, errors),
                [],
                "Fixing the errors",
              )
            }
            onOpenNode={onOpenNode}
            onDismiss={dismissToast}
          />
        </>
      }
    >
      {runtime.definition && runtime.assets ? (
        <NodePlayer
          key={session}
          definition={runtime.definition}
          frameUrl="./assets/scene-preview.html"
          frameButtonArt={playableButtonArt()}
          previewVideo={runtime.video}
          assets={runtime.assets}
          onLoadAssets={runtime.loadAssets}
          saveKey={`putenggame:playable:preview:${projectId}`}
          storage={storage}
          preview={preview}
          showPauseMenu={tool === "play"}
          showPauseMenuButton={false}
          pauseMenuItems={NODE_PREVIEW_PAUSE_MENU_ITEMS}
          preserveMediaState={mediaState}
          refreshToken={runtime.refreshToken}
          deleteCommand={deleteCommand}
          appearanceTimingCommand={appearanceTimingCommand}
          textStyleCommand={textStyleCommand}
          motionCommand={motionCommand}
          onAppearanceTimingCommandApplied={(sequence) =>
            setAppearanceTimingCommand((current) =>
              current?.sequence === sequence ? undefined : current,
            )
          }
          {...(tool === "select" || tool === "move"
            ? { tool }
            : {})}
          onPick={onPick}
          onTextEdit={onTextEdit}
          onInteractionSelect={onInteractionSelect}
          onMove={onMove}
          onTransform={onTransform}
          onDelete={onDelete}
          onDeleteSelected={deleteSelected}
          onPasteElements={onPasteElements}
          onHistoryCommand={onPreviewHistoryCommand}
          elementClipboardCommand={elementClipboardCommand}
          onElementClipboardCommandApplied={onElementClipboardCommandApplied}
          onMediaState={setMediaState}
          onPreviewShortcut={(shortcut) =>
            applyPreviewShortcut(shortcut, {
              onTool: setTool,
              onMediaCommand: setMediaCommand,
              paused: mediaState.paused,
            })
          }
          mediaCommand={mediaCommand}
          onPickCancel={onPickCancel}
          onSnapshot={setSnapshot}
          onDiagnostic={onDiagnostic}
        />
      ) : (
        <div
          className={`playable-workbench-stage-state${runtime.error ? " is-error" : ""}`}
          role={runtime.error ? "alert" : undefined}
        >
          {runtime.error ?? t("sceneWorkbench.loadingPreview")}
        </div>
      )}
    </WorkbenchPreview>
  );

  return (
    <section
      ref={page}
      className="story-node-editor-page playable-workbench-page"
      aria-label={`${node.title} workbench`}
    >
      <header className="pane-header story-node-editor-header window-drag-handle">
        <WorkbenchBreadcrumb
          label={node.title}
          onClose={onClose}
          onRename={onRename}
        />
        {actions}
      </header>
      <div className="story-node-workbench playable-node-workbench">
        <div className="story-node-workbench-stage">
          <div className="story-node-workbench-preview">{previewPane}</div>
        </div>
      </div>
      {affectionOpen && affectionConfig ? (
        <PlayableAffectionDialog
          config={affectionConfig}
          busy={affectionSaving}
          onSave={async (config) => {
            setAffectionSaving(true);
            try {
              await onWriteAffection(config);
            } finally {
              setAffectionSaving(false);
            }
          }}
          onClose={() => setAffectionOpen(false)}
        />
      ) : null}
    </section>
  );
}

const TOOLS: {
  tool: Exclude<PreviewTool, "play">;
  label: "playableWorkbench.selectTool" | "playableWorkbench.moveTool";
  title: "playableWorkbench.selectToolHint" | "playableWorkbench.moveToolHint";
  icon: IconComponent;
}[] = [
  {
    tool: "select",
    label: "playableWorkbench.selectTool",
    title: "playableWorkbench.selectToolHint",
    icon: MousePointer2,
  },
  {
    tool: "move",
    label: "playableWorkbench.moveTool",
    title: "playableWorkbench.moveToolHint",
    icon: Move,
  },
];

function applyPreviewShortcut(
  shortcut: PlayablePreviewShortcut,
  handlers: {
    onTool: (tool: PreviewTool) => void;
    onMediaCommand: (command: PlayableMediaCommand) => void;
    paused: boolean;
  },
): void {
  if (shortcut === "toggle-playback") {
    handlers.onTool("play");
    handlers.onMediaCommand({
      command: handlers.paused ? "play" : "pause",
    });
    return;
  }
  handlers.onTool(shortcut);
}

export async function withPlayablePreviewRefreshSkip<T>(
  skip: { current: number },
  write: () => Promise<T>,
  succeeded: (result: T) => boolean,
): Promise<T> {
  skip.current += 1;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    skip.current = Math.max(0, skip.current - 1);
  };
  try {
    const result = await write();
    if (!succeeded(result)) release();
    return result;
  } catch (error) {
    release();
    throw error;
  }
}

function previewShortcutForKey(
  key: string,
): PlayablePreviewShortcut | undefined {
  switch (key.toLowerCase()) {
    case "s":
      return "select";
    case "m":
      return "move";
    case " ":
    case "spacebar":
      return "toggle-playback";
    default:
      return undefined;
  }
}

/** Let the scale slider use scene history; text fields keep native undo. */
function isWorkbenchHistoryTextEntry(target: EventTarget | null): boolean {
  if (
    target instanceof HTMLInputElement &&
    target.type === "range" &&
    target.closest(".playable-preview-element-scale")
  ) return false;
  return isTextEntry(target);
}

/** Floats over the bottom of the preview. */
export function PreviewToolbar({
  tool,
  disabled,
  picks,
  interactionSelection,
  motionSelection,
  motionRingAssetId,
  motionBarAssetId,
  motionSwipeAssetId,
  motionSwipeThumbAssetId,
  motionBaseAssetId,
  motionPressedAssetId,
  pendingButtonNormalAssetName,
  pendingButtonPressedAssetName,
  onChooseMotionRing,
  onChooseMotionBar,
  onChooseMotionSwipe,
  onChooseMotionSwipeThumb,
  onClearMotionSwipe,
  onClearMotionSwipeThumb,
  onChooseMotionBase,
  onChooseButtonNormal,
  onChooseButtonPressed,
  onResetButtonImages,
  resetButtonDisabled,
  motionSignals,
  mediaState,
  onMediaCommand,
  onPreviewShortcut,
  onInteractionTiming,
  onApplyMotion,
  onPreviewDraft,
  waitForPreviewWrites,
  onApplyButtonAppearance,
  onAddButtonPreset,
  onCreateSharedAnswerSignals,
  onDeleteSharedAnswerSignals,
  onWriteButtonSignal,
  onWriteButtonSignalLabel,
  onWriteButtonSignalRole,
  onEditButtonLabel,
  buttonSignals = [],
  onPreviewElementScale,
  onTextStyle,
  onCommitElementScale,
  onPreviewMotionBarScale,
  onCommitButtonAssetScale,
  onTool,
  onHistoryCommand,
  media,
  pickerInputs,
  picker,
  pickerOpen = false,
}: {
  tool: PreviewTool;
  disabled?: boolean;
  picks: number;
  interactionSelection?: PlayableInteractionSelection;
  motionSelection?: PlayablePickResult;
  onTextStyle?: (
    pick: PlayablePickResult,
    property: PlayableTextStyleProperty,
    value: string,
  ) => void;
  motionRingAssetId?: string;
  motionBarAssetId?: string;
  motionSwipeAssetId?: string;
  motionSwipeThumbAssetId?: string;
  motionBaseAssetId?: string;
  motionPressedAssetId?: string;
  pendingButtonNormalAssetName?: string;
  pendingButtonPressedAssetName?: string;
  onChooseMotionRing?: () => void;
  onChooseMotionBar?: (
    scale: number,
    offsetX: number,
    offsetY: number,
    circular: boolean,
    barLayer: "bottom" | "top",
  ) => void;
  onChooseMotionSwipe?: () => void;
  onChooseMotionSwipeThumb?: () => void;
  onClearMotionSwipe?: () => void;
  onClearMotionSwipeThumb?: () => void;
  onChooseMotionBase?: () => void;
  onChooseButtonNormal?: () => void;
  onChooseButtonPressed?: () => void;
  onResetButtonImages?: () => void;
  resetButtonDisabled?: boolean;
  motionSignals: readonly { id: string; label: string }[];
  mediaState: PlayableMediaState;
  onMediaCommand: (command: PlayableMediaCommand) => void;
  onPreviewShortcut?: (shortcut: PlayablePreviewShortcut) => void;
  onDeleteSelected?: () => void;
  onInteractionTiming: (
    property: "appear" | "disappear" | "both",
    seconds: number | undefined,
    endSeconds?: number,
  ) => void | Promise<boolean>;
  onApplyMotion: (
    config: PlayableMotionConfig,
    applyButtonPreset?: boolean,
    buttonText?: string,
    buttonAssetScaleX?: number,
    buttonAssetScaleY?: number,
  ) => Promise<void>;
  onPreviewDraft?: (draft?: InspectorDraft) => void;
  waitForPreviewWrites?: () => Promise<void>;
  onApplyButtonAppearance?: (pick: PlayablePickResult) => Promise<ButtonAppearanceSummary>;
  onAddButtonPreset?: (
    config: PlayableMotionConfig,
    assetId?: string,
    reuseExistingSignals?: boolean,
    buttonSignal?: string,
    pressedAssetId?: string,
    buttonText?: string,
    fontFamily?: string,
    buttonAction?: PlayableButtonAction,
    signalRole?: PlayableSignal["role"],
  ) => Promise<void>;
  onCreateSharedAnswerSignals?: () => Promise<boolean>;
  onDeleteSharedAnswerSignals?: () => Promise<boolean>;
  onWriteButtonSignal?: (
    pick: PlayablePickResult,
    signalId: string,
  ) => Promise<boolean>;
  onWriteButtonSignalLabel?: (
    pick: PlayablePickResult,
    signalId: string,
    label: string,
  ) => Promise<boolean>;
  onWriteButtonSignalRole?: (
    pick: PlayablePickResult,
    signalId: string,
    role?: PlayableSignal["role"],
  ) => Promise<boolean>;
  onEditButtonLabel?: (
    pick: PlayablePickResult,
    text: string,
  ) => Promise<boolean>;
  buttonSignals?: readonly {
    id: string;
    label: string;
    role?: PlayableSignal["role"];
    connected?: boolean;
  }[];
  onPreviewElementScale?: (
    pick: PlayablePickResult,
    scale: number,
  ) => void;
  onCommitElementScale?: (
    pick: PlayablePickResult,
    scale: number,
  ) => Promise<boolean>;
  onPreviewMotionBarScale?: (
    scale: number,
    offsetX: number,
    offsetY: number,
  ) => void;
  onCommitButtonAssetScale?: (
    pick: PlayablePickResult,
    scaleX: number,
    scaleY: number,
  ) => Promise<boolean>;
  onTool: (tool: PreviewTool) => void;
  onHistoryCommand?: (command: PlayableHistoryCommand) => void;
  /** An action after the tools, such as the Media menu. */
  media?: ReactNode;
  /** Hidden native file inputs, mounted even while the Library picker is closed. */
  pickerInputs?: ReactNode;
  /** Inline media chooser placed beside the inspector instead of over the scene. */
  picker?: ReactNode;
  pickerOpen?: boolean;
}) {
  const language = readLanguage();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !event.defaultPrevented &&
        !event.isComposing &&
        !isWorkbenchHistoryTextEntry(event.target)
      ) {
        const command = undoShortcut(event);
        if (command) {
          if (onHistoryCommand) {
            event.preventDefault();
            event.stopPropagation();
            onHistoryCommand(command);
            return;
          }
        }
      }
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        isTextEntry(event.target)
      )
        return;
      const shortcut = previewShortcutForKey(event.key);
      if (!shortcut) return;
      event.preventDefault();
      if (onPreviewShortcut) {
        onPreviewShortcut(shortcut);
        return;
      }
      applyPreviewShortcut(shortcut, {
        onTool,
        onMediaCommand,
        paused: mediaState.paused,
      });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    mediaState.paused,
    onMediaCommand,
    onPreviewShortcut,
    onHistoryCommand,
    onTool,
  ]);
  const selectedButtonAsset = motionSelection?.buttonAssetId
    ? motionSelection
    : undefined;
  const savedAssetScaleX = selectedButtonAsset?.buttonAssetScaleX ?? 100;
  const savedAssetScaleY = selectedButtonAsset?.buttonAssetScaleY ?? 100;
  const assetSelectionKey = selectedButtonAsset
    ? playablePickKey(selectedButtonAsset)
    : "";
  const [assetScaleXDraft, setAssetScaleXDraft] = useState(savedAssetScaleX);
  const [assetScaleYDraft, setAssetScaleYDraft] = useState(savedAssetScaleY);
  const scaleSelection =
    tool === "select" && motionSelection?.source
        ? {
            kind: "element" as const,
            key: playablePickKey(motionSelection),
            label:
              motionSelection.text?.trim() ||
              (motionSelection.tag === "button"
                ? t("playableWorkbench.defaultButtonText")
                : motionSelection.tag),
            scale: motionSelection.transformScale ?? 1,
            min: 5,
            max: 500,
          }
        : undefined;
  const initialScale = Math.round((scaleSelection?.scale ?? 1) * 100);
  const [scaleDraft, setScaleDraft] = useState(initialScale);
  const [scaleInputDraft, setScaleInputDraft] = useState(
    String(initialScale),
  );
  const scaleCommitted = useRef(initialScale);
  const scaleCommitPending = useRef<string | undefined>(undefined);
  const scaleToSliderPosition = (scale: number) => {
    if (!scaleSelection) return 0;
    const delta = scale - 100;
    const distance = delta < 0
      ? 100 - scaleSelection.min
      : scaleSelection.max - 100;
    return distance > 0 ? (delta / distance) * 100 : 0;
  };
  const sliderPositionToScale = (position: number) => {
    if (!scaleSelection) return 100;
    return position < 0
      ? 100 + (position / 100) * (100 - scaleSelection.min)
      : 100 + (position / 100) * (scaleSelection.max - 100);
  };
  useEffect(() => {
    const scale = Math.round((scaleSelection?.scale ?? 1) * 100);
    setScaleDraft(scale);
    setScaleInputDraft(String(scale));
    scaleCommitted.current = scale;
    scaleCommitPending.current = undefined;
  }, [scaleSelection?.key, scaleSelection?.scale]);
  const previewScaleDraft = (value: number) => {
    if (!scaleSelection) return;
    const scale = Math.max(scaleSelection.min, Math.min(scaleSelection.max, Math.round(value)));
    setScaleDraft(scale);
    setScaleInputDraft(String(scale));
    if (motionSelection)
      onPreviewElementScale?.(motionSelection, scale / 100);
  };
  const commitScaleDraft = async (value = scaleDraft) => {
    if (!scaleSelection) return;
    const scale = Math.max(
      scaleSelection.min,
      Math.min(scaleSelection.max, Math.round(value)),
    );
    if (scale !== scaleDraft) previewScaleDraft(scale);
    const commitKey = `${scaleSelection.key}:${scale}`;
    if (
      scale === scaleCommitted.current ||
      scaleCommitPending.current === commitKey
    )
      return;
    scaleCommitPending.current = commitKey;
    let saved = false;
    if (motionSelection?.source)
      saved =
        (await onCommitElementScale?.(motionSelection, scale / 100)) ?? false;
    if (saved) scaleCommitted.current = scale;
    else previewScaleDraft(scaleCommitted.current);
    scaleCommitPending.current = undefined;
  };
  const commitScaleInputDraft = () => {
    const value = Number(scaleInputDraft);
    const scale =
      scaleInputDraft.trim() && Number.isFinite(value)
        ? Math.max(
            scaleSelection?.min ?? 5,
            Math.min(scaleSelection?.max ?? 500, Math.round(value)),
          )
        : scaleCommitted.current;
    previewScaleDraft(scale);
    void commitScaleDraft(scale);
  };
  useEffect(() => {
    setAssetScaleXDraft(savedAssetScaleX);
    setAssetScaleYDraft(savedAssetScaleY);
  }, [assetSelectionKey, savedAssetScaleX, savedAssetScaleY]);
  const timingSelectionKey = interactionSelection ? playablePickKey(interactionSelection.pick) : "";
  const delayMinutes = interactionSelection
    ? Math.floor(interactionSelection.delaySeconds / 60)
    : 0;
  const delaySeconds = interactionSelection
    ? Math.round((interactionSelection.delaySeconds % 60) * 10) / 10
    : 0;
  const endMinutes =
    interactionSelection?.endSeconds === undefined
      ? ""
      : String(Math.floor(interactionSelection.endSeconds / 60));
  const endSeconds =
    interactionSelection?.endSeconds === undefined
      ? ""
      : String(Math.round((interactionSelection.endSeconds % 60) * 10) / 10);
  const [timingDraft, setTimingDraft] = useState(() => ({
    appearMinutes: String(delayMinutes),
    appearSeconds: String(delaySeconds),
    disappearMinutes: endMinutes,
    disappearSeconds: endSeconds,
  }));
  useEffect(() => {
    setTimingDraft({
      appearMinutes: String(delayMinutes),
      appearSeconds: String(delaySeconds),
      disappearMinutes: endMinutes,
      disappearSeconds: endSeconds,
    });
  }, [timingSelectionKey, delayMinutes, delaySeconds, endMinutes, endSeconds]);
  const draftStart = Number(timingDraft.appearMinutes) * 60 + Number(timingDraft.appearSeconds);
  const draftEnd = normalizePlayableEndSeconds(
    Number(timingDraft.disappearMinutes) * 60 + Number(timingDraft.disappearSeconds),
  );
  const commitTimingDraft = (property: "appear" | "disappear") => {
    if (motionSelection?.tag === "button") return;
    const savedTime = property === "appear"
      ? interactionSelection?.delaySeconds
      : interactionSelection?.endSeconds;
    const nextTime = property === "appear" ? draftStart : draftEnd;
    if (nextTime !== savedTime && (nextTime === undefined || Number.isFinite(nextTime)))
      onInteractionTiming(property, nextTime);
  };
  const timingControls =
    tool === "select" &&
    interactionSelection &&
    motionSelection &&
    playablePickKey(interactionSelection.pick) ===
      playablePickKey(motionSelection) ? (
      <div className="playable-preview-motion-timing">
        <strong>{t("playableWorkbench.showTiming")}</strong>
        {mediaState.duration > 0 && <div style={{ display: "grid", gap: 5 }}>
          <div style={{ height: 6, background: "var(--border)", position: "relative", overflow: "hidden" }}>
            <div style={{ position: "absolute", insetBlock: 0, background: "var(--accent)",
              left: `${100 * draftStart / mediaState.duration}%`,
              width: `${100 * Math.max(0, (draftEnd ?? mediaState.duration) - draftStart) / mediaState.duration}%` }} />
            <div style={{ position: "absolute", insetBlock: 0, width: 2, background: "currentColor",
              left: `${100 * mediaState.currentTime / mediaState.duration}%` }} />
          </div>
          <small>{formatMediaTime(mediaState.currentTime)} / {formatMediaTime(mediaState.duration)}</small>
          {draftStart > mediaState.duration && <small role="alert">{t("playableWorkbench.timingOutsideVideo", { seconds: mediaState.duration.toFixed(2) })}</small>}
        </div>}
        <label className="playable-preview-motion-timing-row">
          <span>{t("playableWorkbench.appearTime")}</span>
          <input
            type="number"
            min="0"
            max="60"
            step="1"
            value={timingDraft.appearMinutes}
            onChange={(event) =>
              setTimingDraft((current) => ({
                ...current,
                appearMinutes: event.target.value,
              }))
            }
            onBlur={() => commitTimingDraft("appear")}
            aria-label={t("playableWorkbench.appearMinutes")}
          />
          <span>{t("playableWorkbench.minutesShort")}</span>
          <input
            type="number"
            min="0"
            max={delayMinutes >= 60 ? 0 : 59.9}
            step="0.1"
            value={timingDraft.appearSeconds}
            onChange={(event) =>
              setTimingDraft((current) => ({
                ...current,
                appearSeconds: event.target.value,
              }))
            }
            onBlur={() => commitTimingDraft("appear")}
            aria-label={t("playableWorkbench.appearSeconds")}
          />
          <span>{t("playableWorkbench.secondsShort")}</span>
        </label>
        <label className="playable-preview-motion-timing-row">
          <span>{t("playableWorkbench.disappearTime")}</span>
          <input
            type="number"
            min="0"
            max="60"
            step="1"
            value={timingDraft.disappearMinutes}
            onChange={(event) =>
              setTimingDraft((current) => ({
                ...current,
                disappearMinutes: event.target.value,
              }))
            }
            onBlur={() => commitTimingDraft("disappear")}
            aria-label={t("playableWorkbench.disappearMinutes")}
          />
          <span>{t("playableWorkbench.minutesShort")}</span>
          <input
            type="number"
            min="0"
            max={Number(endMinutes) >= 60 ? 0 : 59.9}
            step="0.1"
            value={timingDraft.disappearSeconds}
            onChange={(event) =>
              setTimingDraft((current) => ({
                ...current,
                disappearSeconds: event.target.value,
              }))
            }
            onBlur={() => commitTimingDraft("disappear")}
            aria-label={t("playableWorkbench.disappearSeconds")}
          />
          <span>{t("playableWorkbench.secondsShort")}</span>
        </label>
        <small>{t("playableWorkbench.leaveBlankToKeepVisible")}</small>
      </div>
    ) : null;
  const textStyleSelection =
    onTextStyle && motionSelection?.fontSize !== undefined &&
    motionSelection.text?.trim() && !motionSelection.media
      ? motionSelection
      : undefined;
  // Computed CSS may return only the first, quoted name of a font stack.
  const family = textStyleSelection?.fontFamily ?? "";
  const selectedFontFamily = TEXT_FONT_FAMILIES.find(font =>
    font.value.split(",")[0] === family.split(",")[0]?.trim().replace(/^['"]|['"]$/g, ""),
  )?.value ?? family;
  const selectedTextColor = textStyleSelection?.textColor ?? "";
  const selectedStroke = textStyleSelection?.textStroke ?? "";
  const selectedStrokeColor = textStyleSelection?.textStrokeColor ?? "";
  const selectedElementScaleControl =
    scaleSelection ? (
      <div className="playable-preview-selected-element-scale">
        <div
          className="playable-preview-selected-element-name"
          title={scaleSelection.label}
        >
          {scaleSelection.label}
        </div>
        {textStyleSelection ? (
          <div className="playable-preview-text-style">
            <label>
              <span>{t("playableWorkbench.fontFamily")}</span>
              <select
                aria-label={t("playableWorkbench.selectFontFamily")}
                value={selectedFontFamily}
                disabled={disabled}
                onChange={(event) => onTextStyle!(
                  textStyleSelection, "fontFamily", event.currentTarget.value,
                )}
              >
                {TEXT_FONT_FAMILIES.map((font) => (
                  <option key={font.labelKey} value={font.value}>
                    {t(`playableWorkbench.${font.labelKey}` as const)}
                  </option>
                ))}
                {selectedFontFamily &&
                !TEXT_FONT_FAMILIES.some((font) => font.value === selectedFontFamily) ? (
                  <option value={selectedFontFamily}>{selectedFontFamily}</option>
                ) : null}
              </select>
            </label>
            <label>
              <span>{t("playableWorkbench.fontSize")}</span>
              <select
                aria-label={t("playableWorkbench.selectFontSize")}
                value={textStyleSelection.fontSize ?? ""}
                disabled={disabled}
                onChange={(event) => onTextStyle!(
                  textStyleSelection, "fontSize", event.currentTarget.value,
                )}
              >
                <option value="">{t("playableWorkbench.defaultFontSize")}</option>
                {textStyleSelection.fontSize &&
                !FONT_SIZES.includes(textStyleSelection.fontSize) ? (
                  <option value={textStyleSelection.fontSize}>
                    {textStyleSelection.fontSize}
                  </option>
                ) : null}
                {FONT_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
            </label>
            <label>
              <span>{t("playableWorkbench.textColor")}</span>
              <span className="playable-preview-text-style-color">
                <input
                  type="color"
                  aria-label={t("playableWorkbench.selectTextColor")}
                  value={selectedTextColor || "#ffffff"}
                  disabled={disabled}
                  onChange={(event) => onTextStyle!(
                    textStyleSelection, "textColor", event.currentTarget.value,
                  )}
                />
                <button
                  type="button"
                  disabled={disabled || !selectedTextColor}
                  title={t("playableWorkbench.resetTextStyle")}
                  aria-label={t("playableWorkbench.resetTextStyle")}
                  onClick={() => onTextStyle!(textStyleSelection, "textColor", "")}
                >
                  <X size={12} />
                </button>
              </span>
            </label>
            <label>
              <span>{t("playableWorkbench.textStroke")}</span>
              <span className="playable-preview-text-style-color">
                <select
                  aria-label={t("playableWorkbench.strokeWidth")}
                  value={selectedStroke}
                  disabled={disabled}
                  onChange={(event) => {
                    // The player already defaults to black. A second command in this
                    // event would replace the width update before it reaches the frame.
                    onTextStyle!(textStyleSelection, "textStroke", event.currentTarget.value);
                  }}
                >
                  <option value="">{t("playableWorkbench.noStroke")}</option>
                  {TEXT_STROKE_WIDTHS.map((width) => (
                    <option key={width} value={width}>{width}</option>
                  ))}
                  {selectedStroke &&
                  !TEXT_STROKE_WIDTHS.includes(selectedStroke as typeof TEXT_STROKE_WIDTHS[number]) ? (
                    <option value={selectedStroke}>{selectedStroke}</option>
                  ) : null}
                </select>
                <input
                  type="color"
                  aria-label={t("playableWorkbench.selectStrokeColor")}
                  value={selectedStrokeColor || "#000000"}
                  disabled={disabled || !selectedStroke}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    onTextStyle!(textStyleSelection, "textStrokeColor", value);
                    if (!selectedStroke)
                      onTextStyle!(textStyleSelection, "textStroke", "2px");
                  }}
                />
              </span>
            </label>
            {(Object.keys(effectFields) as TextEffect[]).map(effect => {
              const value = textStyleSelection[effect];
              const parts = (value || textEffectDefaults[effect]).split(" ");
              const change = (next: string) => onTextStyle!(textStyleSelection, effect, next);
              return <div key={effect} className="playable-text-effect">
                <label>
                  <span>{t(`playableWorkbench.${effect}` as const)}</span>
                  <input type="checkbox" disabled={disabled} checked={!!value}
                    onChange={event => change(event.currentTarget.checked ? textEffectDefaults[effect] : "")} />
                </label>
                {value && effectFields[effect].map((field, index) => {
                  const max = effectLimits[field as keyof typeof effectLimits];
                  const label = t(`playableWorkbench.${field}` as const);
                  return <label key={field}>
                    <span>{label}</span>
                    <span className="playable-preview-text-style-color">
                      <input type={max ? "range" : "color"} aria-label={label}
                        min={max ? 0 : undefined} max={max} disabled={disabled} value={parts[index]}
                        onChange={event => change(parts.map((part, i) => i === index ? event.currentTarget.value : part).join(" "))} />
                      {max && <span>{parts[index]}{max === 360 ? "°" : max === 100 ? "%" : "px"}</span>}
                    </span>
                  </label>;
                })}
              </div>;
            })}
          </div>
        ) : null}
        <section
          className="playable-preview-element-scale"
          aria-label={t("playableWorkbench.elementScale")}
        >
          <div className="playable-preview-asset-scale-row">
            <span>{t("playableWorkbench.elementScale")}</span>
            <input
              type="range"
              min="-100"
              max="100"
              step="any"
              value={scaleToSliderPosition(scaleDraft)}
              aria-label={t("playableWorkbench.elementScale")}
              aria-valuetext={`${scaleDraft}%`}
              onChange={(event) =>
                previewScaleDraft(
                  sliderPositionToScale(Number(event.target.value)),
                )
              }
              onPointerUp={() => void commitScaleDraft()}
              onKeyUp={() => void commitScaleDraft()}
              onBlur={() => void commitScaleDraft()}
            />
            <span className="playable-preview-element-scale-value">
              <span className="playable-preview-element-scale-number">
                <input
                  type="number"
                  min={scaleSelection.min}
                  max={scaleSelection.max}
                  step="1"
                  value={scaleInputDraft}
                  aria-label={t("playableWorkbench.elementScale")}
                  onChange={(event) => {
                    const value = event.target.value;
                    setScaleInputDraft(value);
                    const scale = Number(value);
                    if (
                      value.trim() &&
                      Number.isFinite(scale) &&
                      scale >= scaleSelection.min &&
                      scale <= scaleSelection.max
                    ) {
                      previewScaleDraft(scale);
                    }
                  }}
                  onBlur={commitScaleInputDraft}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                />
              </span>
              <span aria-hidden="true">%</span>
            </span>
          </div>
        </section>
      </div>
    ) : null;
  return (
    <div className="playable-preview-dock">
      {pickerInputs}
      <aside className="playable-preview-tools">
        <p className="playable-preview-panel-title">
          {translateText("Tools", language)}
        </p>
        <div
          className="playable-preview-tool-buttons"
          role="toolbar"
          aria-label={translateText("Preview tools")}
        >
          {TOOLS.map(({ tool: value, label, title, icon: ToolIcon }) => (
            <button
              key={value}
              type="button"
              className={tool === value ? "is-active" : undefined}
              title={t(title)}
              aria-label={t(label)}
              aria-pressed={tool === value}
              disabled={disabled}
              onClick={() => onTool(value)}
            >
              <ToolIcon size={18} />
            </button>
          ))}
        </div>
      </aside>
      {pickerOpen ? (
        <aside className="playable-preview-library">
          {picker}
        </aside>
      ) : null}
      <aside className="playable-preview-inspector">
        <div className="playable-preview-inspector-content">
          <div className="playable-preview-toolbar" role="toolbar" aria-label={translateText("Scene adjustments")}>
        {media ? (
          <>
            <span
              className="playable-preview-toolbar-divider"
              aria-hidden="true"
            />
            {media}
          </>
        ) : null}
          </div>
        </div>
      <MotionLibraryPopover
        key={motionSelection ? playablePickKey(motionSelection) : tool}
        onPreviewDraft={onPreviewDraft}
        previewWindow={timingControls && (draftStart !== interactionSelection?.delaySeconds ||
          draftEnd !== interactionSelection?.endSeconds) && Number.isFinite(draftStart) &&
          draftStart >= 0 && draftStart <= 3600 &&
          (draftEnd === undefined || (draftEnd > draftStart && draftEnd <= 3600))
          ? { start: draftStart, end: draftEnd } : undefined}
        waitForPreviewWrites={waitForPreviewWrites}
        selection={motionSelection}
        elementScaleControl={selectedElementScaleControl}
        ringAssetId={motionRingAssetId}
        barAssetId={motionBarAssetId}
        swipeRailAssetId={motionSwipeAssetId}
        swipeThumbAssetId={motionSwipeThumbAssetId}
        baseAssetId={motionBaseAssetId}
        pressedAssetId={motionPressedAssetId}
        pendingButtonNormalAssetName={pendingButtonNormalAssetName}
        pendingButtonPressedAssetName={pendingButtonPressedAssetName}
        onChooseRing={() => onChooseMotionRing?.()}
        onChooseBar={(scale, offsetX, offsetY, circular, barLayer) =>
          onChooseMotionBar?.(scale, offsetX, offsetY, circular, barLayer)
        }
        onChooseSwipeRail={() => onChooseMotionSwipe?.()}
        onChooseSwipeThumb={() => onChooseMotionSwipeThumb?.()}
        onClearSwipeRail={onClearMotionSwipe}
        onClearSwipeThumb={onClearMotionSwipeThumb}
        onChooseBase={() => onChooseMotionBase?.()}
        onChooseButtonNormal={() => onChooseButtonNormal?.()}
        onChooseButtonPressed={() => onChooseButtonPressed?.()}
        onResetButtonImages={onResetButtonImages}
        resetButtonDisabled={resetButtonDisabled}
        signals={motionSignals}
        onApplyButtonAppearance={onApplyButtonAppearance}
        onApply={async (config, applyButtonPreset, buttonText) => {
          if (
            selectedButtonAsset &&
            (assetScaleXDraft !== savedAssetScaleX ||
              assetScaleYDraft !== savedAssetScaleY) &&
            onCommitButtonAssetScale
          ) {
            const saved = await onCommitButtonAssetScale(
              selectedButtonAsset,
              assetScaleXDraft,
              assetScaleYDraft,
            );
            if (!saved) return;
          }
          if (
            motionSelection?.tag === "button" &&
            interactionSelection &&
            playablePickKey(interactionSelection.pick) ===
              playablePickKey(motionSelection)
          ) {
            const timingSaved = await onInteractionTiming(
              "both",
              draftStart,
              draftEnd,
            );
            if (timingSaved === false) return;
          }
          const assetScalePending =
            selectedButtonAsset &&
            (assetScaleXDraft !== savedAssetScaleX ||
              assetScaleYDraft !== savedAssetScaleY);
          if (assetScalePending)
            await onApplyMotion(
              config,
              applyButtonPreset,
              buttonText,
              assetScaleXDraft,
              assetScaleYDraft,
            );
          else if (buttonText !== undefined)
            await onApplyMotion(config, applyButtonPreset, buttonText);
          else await onApplyMotion(config, applyButtonPreset);
        }}
        onAddButtonPreset={onAddButtonPreset}
        onCreateSharedAnswerSignals={onCreateSharedAnswerSignals}
        onDeleteSharedAnswerSignals={onDeleteSharedAnswerSignals}
        onWriteButtonSignal={onWriteButtonSignal}
        onWriteButtonSignalLabel={onWriteButtonSignalLabel}
        onWriteButtonSignalRole={onWriteButtonSignalRole}
        onEditButtonLabel={onEditButtonLabel}
        onPreviewBarScale={onPreviewMotionBarScale}
        buttonSignals={buttonSignals}
        timingControls={timingControls}
      />
      </aside>
    </div>
  );
}

function builtInButtonPreset(
  kind: PlayableMotionKind,
  selection: PlayablePickResult | undefined,
  signals: readonly { id: string; label: string }[],
  ringAssetId?: string,
  barAssetId?: string,
  ringAssetScale?: number,
  barAssetScale?: number,
): PlayableMotionConfig {
  const signal =
    (selection?.signal && signals.some((item) => item.id === selection.signal)
      ? selection.signal
      : signals[0]?.id) ?? "";
  const timeoutSignal = signals.find((item) => item.id !== signal)?.id;
  if (kind === "button-feedback")
    return {
      kind,
      mode: "visual",
      duration: 0.1,
      feedback: "hover-press",
    };
  if (kind === "swipe-button")
    return {
      kind,
      mode: "interactive",
      duration: 1,
      interaction: "swipe-left",
      timeoutDuration: 10,
      ...(signal ? { signal } : {}),
      ...(timeoutSignal ? { timeoutSignal } : {}),
      swipeBehavior: "two-way",
      feedback: "none",
    };
  return {
    kind,
    mode: kind === "hold-charge" ? "interactive" : "visual",
    duration: kind === "hold-charge" ? 3 : 5,
    ...(signal ? { signal } : {}),
    ...(kind === "hold-charge"
      ? {
          interaction: "hold" as const,
          timeoutDuration: 10,
          ...(timeoutSignal ? { timeoutSignal } : {}),
        }
      : {}),
    ...(kind === "progress-ring"
      ? {
          ...(ringAssetId ? { ringAssetId } : {}),
      ...(ringAssetId && ringAssetScale !== undefined && ringAssetScale !== 100
        ? { ringAssetScale }
        : {}),
          ringFill: "deplete" as const,
          ringRotation: "clockwise" as const,
        }
      : {}),
    ...(["progress-bar", "hold-charge"].includes(kind) && barAssetId
      ? {
          barAssetId,
          ...(barAssetScale !== undefined && barAssetScale !== 100
            ? { barAssetScale }
            : {}),
        }
      : {}),
    ...(kind === "hold-charge"
      ? { feedback: "bounce-hover-press" as const }
      : kind === "countdown" || selection?.tag === "button"
        ? { feedback: "hover-press" as const }
        : {}),
  };
}

function buttonShapeForMotion(
  config: PlayableMotionConfig,
  fallback: "rectangle" | "circle" = "rectangle",
): "rectangle" | "circle" {
  return config.buttonShape ?? fallback;
}

function buttonThemeName(
  theme: NonNullable<PlayableMotionConfig["buttonTheme"]>,
): string {
  switch (theme) {
    case "ancient":
      return t("playableWorkbench.buttonThemeAncient");
    case "modern":
      return t("playableWorkbench.buttonThemeModern");
    case "industrial":
      return t("playableWorkbench.buttonThemeIndustrial");
    default:
      return t("playableWorkbench.buttonThemeSystem");
  }
}

function themedPresetLabel(
  label: string,
  theme: NonNullable<PlayableMotionConfig["buttonTheme"]>,
): string {
  return theme === "system" ? label : `${buttonThemeName(theme)} · ${label}`;
}

function defaultButtonText(kind: PlayableMotionKind): string {
  switch (kind) {
    case "hold-charge":
      return t("playableWorkbench.defaultHoldChargeText");
    case "progress-ring":
      return t("playableWorkbench.defaultRingCountdownText");
    case "countdown":
      return t("playableWorkbench.defaultCountdownText");
    case "swipe-button":
      return t("playableWorkbench.defaultSwipeButtonText");
    case "progress-bar":
      return t("playableWorkbench.defaultProgressBarText");
    default:
      return t("playableWorkbench.defaultButtonText");
  }
}

function MotionLibraryPopover({
  selection,
  ringAssetId: sourceRingAssetId,
  barAssetId: sourceBarAssetId,
  swipeRailAssetId,
  swipeThumbAssetId,
  baseAssetId,
  pressedAssetId: sourcePressedAssetId,
  pendingButtonNormalAssetName,
  pendingButtonPressedAssetName,
  onChooseRing,
  onChooseBar,
  onChooseSwipeRail,
  onChooseSwipeThumb,
  onClearSwipeRail,
  onClearSwipeThumb,
  onChooseBase,
  onChooseButtonNormal,
  onChooseButtonPressed,
  onResetButtonImages,
  resetButtonDisabled,
  signals,
  buttonSignals = [],
  onApply,
  onAddButtonPreset,
  onCreateSharedAnswerSignals,
  onDeleteSharedAnswerSignals,
  onWriteButtonSignal,
  onWriteButtonSignalLabel,
  onWriteButtonSignalRole,
  onEditButtonLabel,
  previewWindow,
  onPreviewDraft,
  waitForPreviewWrites,
  onApplyButtonAppearance,
  onPreviewBarScale,
  timingControls,
  elementScaleControl,
}: {
  selection?: PlayablePickResult;
  ringAssetId?: string;
  barAssetId?: string;
  swipeRailAssetId?: string;
  swipeThumbAssetId?: string;
  baseAssetId?: string;
  pressedAssetId?: string;
  pendingButtonNormalAssetName?: string;
  pendingButtonPressedAssetName?: string;
  onChooseRing: () => void;
  onChooseBar: (
    scale: number,
    offsetX: number,
    offsetY: number,
    circular: boolean,
    barLayer: "bottom" | "top",
  ) => void;
  onChooseSwipeRail: () => void;
  onChooseSwipeThumb: () => void;
  onClearSwipeRail?: () => void;
  onClearSwipeThumb?: () => void;
  onChooseBase: () => void;
  onChooseButtonNormal: () => void;
  onChooseButtonPressed: () => void;
  onResetButtonImages?: () => void;
  resetButtonDisabled?: boolean;
  signals: readonly { id: string; label: string }[];
  buttonSignals?: readonly {
    id: string;
    label: string;
    role?: PlayableSignal["role"];
    connected?: boolean;
  }[];
  onApply: (
    config: PlayableMotionConfig,
    applyButtonPreset?: boolean,
    buttonText?: string,
    buttonAssetScaleX?: number,
    buttonAssetScaleY?: number,
  ) => Promise<void>;
  onAddButtonPreset?: (
    config: PlayableMotionConfig,
    assetId?: string,
    reuseExistingSignals?: boolean,
    buttonSignal?: string,
    pressedAssetId?: string,
    buttonText?: string,
    fontFamily?: string,
    buttonAction?: PlayableButtonAction,
    signalRole?: PlayableSignal["role"],
  ) => Promise<void>;
  onCreateSharedAnswerSignals?: () => Promise<boolean>;
  onDeleteSharedAnswerSignals?: () => Promise<boolean>;
  onWriteButtonSignal?: (
    pick: PlayablePickResult,
    signalId: string,
  ) => void | Promise<boolean>;
  onWriteButtonSignalLabel?: (
    pick: PlayablePickResult,
    signalId: string,
    label: string,
  ) => Promise<boolean>;
  onWriteButtonSignalRole?: (
    pick: PlayablePickResult,
    signalId: string,
    role?: PlayableSignal["role"],
  ) => Promise<boolean>;
  onEditButtonLabel?: (
    pick: PlayablePickResult,
    text: string,
  ) => Promise<boolean>;
  previewWindow?: PlayableMotionCommand["previewWindow"];
  onPreviewDraft?: (draft?: InspectorDraft) => void;
  waitForPreviewWrites?: () => Promise<void>;
  onApplyButtonAppearance?: (pick: PlayablePickResult) => Promise<ButtonAppearanceSummary>;
  onPreviewBarScale?: (
    scale: number,
    offsetX: number,
    offsetY: number,
    circular: boolean,
    barLayer: "bottom" | "top",
  ) => void;
  timingControls?: ReactNode;
  elementScaleControl?: ReactNode;
}) {
  const [kind, setKind] = useState<PlayableMotionKind>("progress-bar");
  const [buttonTheme, setButtonTheme] =
    useState<NonNullable<PlayableMotionConfig["buttonTheme"]>>("system");
  const [buttonVariant, setButtonVariant] =
    useState<PlayableMotionConfig["buttonVariant"]>();
  const [buttonSound, setButtonSound] = useState<ButtonSound>();
  const [buttonShape, setButtonShape] = useState<"rectangle" | "circle">("rectangle");
  const [swipeStyle, setSwipeStyle] =
    useState<NonNullable<PlayableMotionConfig["swipeStyle"]>>("base");
  const [buttonLabel, setButtonLabel] = useState(selection?.text ?? "");
  const [buttonLabelEdited, setButtonLabelEdited] = useState(false);
  const [buttonAction, setButtonAction] = useState<PlayableButtonAction>();
  const [selectedButtonSignal, setSelectedButtonSignal] = useState(
    selection?.signal ?? "",
  );
  const selectedSignal = buttonSignals.find((item) => item.id === selectedButtonSignal);
  const selectedSignalLabel = selectedSignal?.label ?? "";
  const [buttonExitLabel, setButtonExitLabel] = useState(selectedSignalLabel);
  const [effectPreset, setEffectPreset] = useState("");
  const [mode, setMode] = useState<"visual" | "interactive">("visual");
  const [duration, setDuration] = useState("5");
  const [timeoutDuration, setTimeoutDuration] = useState("10");
  const [signal, setSignal] = useState("");
  const [timeoutSignal, setTimeoutSignal] = useState("");
  const [interaction, setInteraction] =
    useState<PlayableMotionConfig["interaction"]>("click");
  const [requiredCount, setRequiredCount] = useState("3");
  const [ringFill, setRingFill] =
    useState<NonNullable<PlayableMotionConfig["ringFill"]>>("deplete");
  const [feedback, setFeedback] =
    useState<NonNullable<PlayableMotionConfig["feedback"]>>("hover-press");
  const [ringAssetId, setRingAssetId] = useState(sourceRingAssetId);
  const [ringAssetScale, setRingAssetScale] = useState(100);
  const [barAssetId, setBarAssetId] = useState(sourceBarAssetId);
  const [barAssetScale, setBarAssetScale] = useState(100);
  const [barAssetOffsetX, setBarAssetOffsetX] = useState(0);
  const [barAssetOffsetY, setBarAssetOffsetY] = useState(0);
  const barLayer = selection?.motion?.barLayer ?? "top";
  const [pressedAssetId, setPressedAssetId] = useState(sourcePressedAssetId);
  const swipeBehavior: NonNullable<PlayableMotionConfig["swipeBehavior"]> =
    "two-way";
  const [disappearAfterSwipe, setDisappearAfterSwipe] = useState(false);
  const [buttonExitKind, setButtonExitKind] = useState<
    "individual" | "shared" | "interaction"
  >("individual");
  const allowInSceneExit = !buttonAction;
  const effectiveButtonExitKind =
    !allowInSceneExit && buttonExitKind === "interaction"
      ? "individual"
      : buttonExitKind;
  const reuseExistingSignals = effectiveButtonExitKind === "shared";
  const [buttonSignal, setButtonSignal] = useState("");
  const [sharedExitNotice, setSharedExitNotice] = useState("");
  const appearanceBusy = useRef(false);
  const [applyingAppearance, setApplyingAppearance] = useState(false);
  const [appearanceNotice, setAppearanceNotice] = useState<{ key: string; text: string }>();
  const appearanceKey = selection ? playablePickKey(selection) : "";
  const hasSharedAnswerSignals = ["answer-correct", "answer-incorrect"].every(
    (id) => buttonSignals.some((item) => item.id === id),
  );
  // Graph writes can recreate this array without changing any connected exits.
  // Keep the in-progress form when that happens (for example, adding an asset).
  const signalsKey = JSON.stringify(signals);

  useEffect(() => setRingAssetId(sourceRingAssetId), [sourceRingAssetId]);
  useEffect(() => setBarAssetId(sourceBarAssetId), [sourceBarAssetId]);
  useEffect(
    () => setPressedAssetId(sourcePressedAssetId),
    [sourcePressedAssetId],
  );
  useEffect(
    () => {
      setButtonLabel(selection?.text ?? "");
      setButtonLabelEdited(false);
    },
    [selection?.cssPath, selection?.text],
  );
  useEffect(
    () => setSelectedButtonSignal(selection?.signal ?? ""),
    [selection?.cssPath, selection?.signal],
  );
  useEffect(
    () => setButtonExitLabel(selectedSignalLabel),
    [selection?.cssPath, selectedButtonSignal, selectedSignalLabel],
  );
  useEffect(() => {
    setButtonExitKind("individual");
    setButtonSignal("");
  }, [selection?.cssPath]);

  useEffect(() => {
    const config = selection?.motion;
    setButtonSound(config?.buttonSound);
    const connected = (id: string | undefined) =>
      id && signals.some((item) => item.id === id) ? id : "";
    if (config) {
      setButtonTheme(config.buttonTheme ?? "system");
      setButtonVariant(config.buttonVariant);
      const shape = buttonShapeForMotion(config);
      setButtonShape(shape);
      setSwipeStyle(
        config.swipeStyle ?? (shape === "circle" ? "floating" : "base"),
      );
      setKind(config.kind);
      setEffectPreset(
        config.buttonVariant === "option"
          ? "builtin:button-option"
          : config.buttonVariant === "prompt"
            ? "builtin:button-prompt"
            : config.kind === "button-feedback" &&
                config.feedback === "ripple-hint"
              ? "builtin:button-feedback-ripple"
              : `builtin:${config.kind}`,
      );
      setMode(config.mode);
      setDuration(String(config.duration));
      const nextSwipeBehavior = "two-way";
      setInteraction(
        nextSwipeBehavior === "two-way" && config.interaction === "swipe-right"
          ? "swipe-left"
          : nextSwipeBehavior === "two-way" &&
              config.interaction === "swipe-down"
            ? "swipe-up"
            : (config.interaction ?? "click"),
      );
      setRequiredCount(String(config.requiredCount ?? 3));
      setRingFill(config.ringFill ?? "deplete");
      setRingAssetId(config.ringAssetId);
      setRingAssetScale(config.ringAssetScale ?? 100);
      setBarAssetId(config.barAssetId);
      setBarAssetScale(config.barAssetScale ?? 100);
      setBarAssetOffsetX(config.barAssetOffsetX ?? 0);
      setBarAssetOffsetY(config.barAssetOffsetY ?? 0);
      setDisappearAfterSwipe(config.disappearAfterSwipe ?? false);
      setFeedback(
        config.feedback ??
          (config.kind === "hold-charge"
            ? "bounce-hover-press"
            : selection.tag === "button"
              ? "hover-press"
              : "none"),
      );
      setTimeoutDuration(
        String(
          config.timeoutDuration ??
            Math.max(config.duration * 2, config.duration + 1),
        ),
      );
      const successSignal =
        connected(config.signal) ||
        connected(selection.signal) ||
        signals[0]?.id ||
        "";
      setSignal(successSignal);
      setTimeoutSignal(
        connected(config.timeoutSignal) ||
          signals.find((item) => item.id !== successSignal)?.id ||
          signals[0]?.id ||
          "",
      );
    } else if (selection) {
      setButtonTheme("system");
      setButtonVariant(undefined);
      setButtonShape("rectangle");
      setSwipeStyle("base");
      const nextKind =
        selection.tag === "button" ? "button-feedback" : "progress-bar";
      setKind(nextKind);
      setEffectPreset("");
      setRingAssetScale(100);
      setBarAssetScale(100);
      setBarAssetOffsetX(0);
      setBarAssetOffsetY(0);
      setDisappearAfterSwipe(false);
      setFeedback(selection.tag === "button" ? "hover-press" : "none");
      const successSignal = connected(selection.signal) || signals[0]?.id || "";
      setSignal(successSignal);
      setTimeoutDuration("10");
      setTimeoutSignal(
        signals.find((item) => item.id !== successSignal)?.id ??
          signals[0]?.id ??
          "",
      );
    } else {
      setButtonTheme("system");
      setButtonVariant(undefined);
      setButtonShape("rectangle");
      setSwipeStyle("base");
      setKind("progress-bar");
      setEffectPreset("");
      setRingAssetScale(100);
      setBarAssetScale(100);
      setBarAssetOffsetX(0);
      setBarAssetOffsetY(0);
      setDisappearAfterSwipe(false);
      setFeedback("none");
      setSignal(signals[0]?.id ?? "");
      setTimeoutSignal(signals[1]?.id ?? signals[0]?.id ?? "");
      setTimeoutDuration("10");
    }
  }, [selection?.cssPath, selection?.motion, selection?.signal, signalsKey]);

  const isBounceClickPreset =
    kind === "button-feedback" && feedback === "bounce-hover-press";
  const config: PlayableMotionConfig = {
    kind,
    buttonTheme,
    ...(buttonVariant ? { buttonVariant } : {}),
    ...(buttonSound && (!selection || selection.tag === "button") ? { buttonSound } : {}),
    ...(buttonAction === "back" ? {} : { buttonShape }),
    mode:
      kind === "button-feedback"
        ? isBounceClickPreset
          ? "interactive"
          : "visual"
        : kind === "swipe-button"
          ? "interactive"
          : mode,
    duration: kind === "button-feedback" ? 0.1 : Number(duration),
    ...(kind !== "button-feedback" &&
    (kind === "swipe-button" ||
      (mode === "interactive" &&
        (kind === "hold-charge" || interaction === "hold")))
      ? { timeoutDuration: Number(timeoutDuration) }
      : {}),
    ...(kind !== "button-feedback" &&
    mode === "interactive" &&
    kind !== "hold-charge"
      ? {
          interaction,
          ...(interaction === "multi-click"
            ? { requiredCount: Number(requiredCount) }
            : {}),
        }
      : {}),
    ...(isBounceClickPreset
      ? {
          interaction: "multi-click" as const,
          requiredCount: Number(requiredCount),
        }
      : {}),
    ...(kind === "progress-ring"
      ? {
          ...(ringAssetId ? { ringAssetId } : {}),
          ...(ringAssetId && ringAssetScale !== 100
            ? { ringAssetScale }
            : {}),
          ringFill:
            mode === "interactive" && interaction === "hold"
              ? "reveal"
              : ringFill,
          ringRotation: "clockwise",
        }
      : {}),
    ...(["progress-bar", "hold-charge"].includes(kind) && barAssetId
      ? {
          barAssetId,
          ...(barAssetScale !== 100 ? { barAssetScale } : {}),
          ...(barAssetOffsetX ? { barAssetOffsetX } : {}),
          ...(barAssetOffsetY ? { barAssetOffsetY } : {}),
        }
      : {}),
    ...(["progress-bar", "hold-charge"].includes(kind) &&
    (selection?.tag === "button" || !selection)
      ? { barLayer }
      : {}),
    ...(kind === "swipe-button"
      ? {
          swipeStyle,
          swipeBehavior: "two-way",
          ...(swipeRailAssetId ? { swipeAssetId: swipeRailAssetId } : {}),
          ...(swipeThumbAssetId ? { swipeThumbAssetId } : {}),
          ...(disappearAfterSwipe ? { disappearAfterSwipe: true } : {}),
          feedback: "none" as const,
        }
      : {}),
    ...(kind === "button-feedback"
      ? { feedback }
      : kind === "hold-charge"
        ? { feedback }
        : kind === "countdown" || selection?.tag === "button"
        ? { feedback }
        : {}),
    ...(kind !== "button-feedback" && signal
      ? { signal }
      : isBounceClickPreset &&
          (selection ? selectedButtonSignal : reuseExistingSignals ? buttonSignal : "")
        ? {
            signal: selection
              ? selectedButtonSignal
              : buttonSignal,
          }
        : {}),
    ...(kind !== "button-feedback" &&
    mode === "interactive" &&
    timeoutSignal
      ? { timeoutSignal }
      : {}),
  };
  const clearProgressAsset = (target: "ring" | "bar") => {
    const next =
      target === "ring"
        ? { ...config, ringAssetId: undefined, ringAssetScale: undefined }
        : {
            ...config,
            barAssetId: undefined,
            barAssetScale: undefined,
            barAssetOffsetX: undefined,
            barAssetOffsetY: undefined,
          };
    if (target === "ring") {
      setRingAssetId(undefined);
      setRingAssetScale(100);
    } else {
      setBarAssetId(undefined);
      setBarAssetScale(100);
    }
    if (selection) void onApply(next, true);
  };
  const durationValid =
    Number.isFinite(config.duration) &&
    config.duration >= 0.1 &&
    config.duration <= 3600;
  const timeoutValid =
    config.timeoutDuration === undefined ||
    (Number.isFinite(config.timeoutDuration) &&
      config.timeoutDuration >= config.duration &&
      config.timeoutDuration <= 3600);
  const valid = durationValid && timeoutValid;
  const interactionValid =
    config.requiredCount === undefined ||
    (Number.isInteger(config.requiredCount) &&
      config.requiredCount >= 2 &&
      config.requiredCount <= 20);
  const addButtonDisabledReason = [
    !durationValid
      ? t("playableWorkbench.addButtonInvalidDuration")
      : undefined,
    !timeoutValid
      ? t("playableWorkbench.addButtonInvalidTimeout")
      : undefined,
    !interactionValid
      ? t("playableWorkbench.addButtonInvalidClickCount")
      : undefined,
    reuseExistingSignals && !buttonSignal
      ? t("playableWorkbench.addButtonMissingSharedExit")
      : undefined,
  ]
    .filter((reason): reason is string => Boolean(reason))
    .join("\n");
  const selectedButton = selection?.tag === "button" ? selection : undefined;
  // Selecting an element hydrates the form in effects. Only user edits should
  // preview the normalized settings, never the previous selection's controls.
  const [editedKey, setEditedKey] = useState<string>();
  const [motionEdited, setMotionEdited] = useState(false);
  const isRippleHintPreset = effectPreset === "builtin:button-feedback-ripple";
  const canChooseClickFeedback =
    kind === "button-feedback" &&
    !buttonAction &&
    effectPreset === "builtin:button-feedback";
  const buttonLabelValue = selection
    ? buttonLabel
    : buttonLabelEdited
      ? buttonLabel
      : isRippleHintPreset
        ? ""
        : buttonAction === "continue"
          ? t("playableWorkbench.continueButtonText")
          : buttonAction === "story-map"
            ? t("playableWorkbench.storyMapButtonText")
            : buttonAction === "back"
              ? t("playableWorkbench.backButtonText")
            : buttonAction === "new-game"
              ? t("playableWorkbench.newGameButtonText")
              : defaultButtonText(kind);

  const previewKey = JSON.stringify({ config, buttonLabelValue, buttonAction, selectedButtonSignal, previewWindow,
    pendingButtonNormalAssetName, pendingButtonPressedAssetName, motionEdited, editedKey, appearanceKey });
  useEffect(() => {
    if (!onPreviewDraft) return;
    if (editedKey !== appearanceKey || (selection ? !selection.source : !onAddButtonPreset)) {
      onPreviewDraft(undefined);
      return;
    }
    if ((!selection || motionEdited) && (!valid || !interactionValid)) return;
    onPreviewDraft({
      key: appearanceKey,
      action: selection ? undefined : buttonAction,
      config: selection && !motionEdited
        ? undefined
        : selectedButtonSignal && kind !== "button-feedback" && selectedButton
          ? { ...config, signal: selectedButtonSignal }
          : config,
      buttonText: !selection || (selectedButton && buttonLabel !== selectedButton.text)
        ? buttonLabelValue : undefined,
      buttonSignal: selectedButtonSignal || undefined,
      previewWindow,
    });
  }, [previewKey, onPreviewDraft]);

  const setConfigFields = (presetConfig: PlayableMotionConfig) => {
    setButtonTheme(presetConfig.buttonTheme ?? "system");
    setButtonVariant(presetConfig.buttonVariant);
    setButtonShape(
      buttonShapeForMotion(presetConfig, buttonShape),
    );
    setSwipeStyle(
      presetConfig.swipeStyle ??
        (buttonShapeForMotion(presetConfig, buttonShape) === "circle"
          ? "floating"
          : "base"),
    );
    setKind(presetConfig.kind);
    setMode(
      presetConfig.kind === "swipe-button"
        ? "interactive"
        : presetConfig.mode,
    );
    setDuration(String(presetConfig.duration));
    setInteraction(
      presetConfig.interaction === "swipe-right"
        ? "swipe-left"
        : presetConfig.interaction === "swipe-down"
          ? "swipe-up"
          : (presetConfig.interaction ?? "click"),
    );
    setRequiredCount(String(presetConfig.requiredCount ?? 3));
    setRingFill(presetConfig.ringFill ?? "deplete");
    setFeedback(
      presetConfig.feedback ??
        (presetConfig.kind === "hold-charge" ? "bounce-hover-press" : "hover-press"),
    );
    setRingAssetId(presetConfig.ringAssetId);
    setRingAssetScale(presetConfig.ringAssetScale ?? 100);
    setBarAssetId(presetConfig.barAssetId);
    setBarAssetScale(presetConfig.barAssetScale ?? 100);
    setDisappearAfterSwipe(presetConfig.disappearAfterSwipe ?? false);
    const successSignal =
      presetConfig.signal &&
      signals.some((item) => item.id === presetConfig.signal)
        ? presetConfig.signal
        : (selection?.signal &&
            signals.some((item) => item.id === selection.signal)
          ? selection.signal
          : signals[0]?.id) ?? "";
    setSignal(successSignal);
    setTimeoutSignal(
      (presetConfig.timeoutSignal &&
      signals.some((item) => item.id === presetConfig.timeoutSignal)
        ? presetConfig.timeoutSignal
        : signals.find((item) => item.id !== successSignal)?.id) ?? "",
    );
    setTimeoutDuration(
      String(
        presetConfig.timeoutDuration ??
          Math.max(presetConfig.duration * 2, presetConfig.duration + 1),
      ),
    );
  };
  const applyPreset = (
    value: string,
    presetConfig: PlayableMotionConfig,
  ) => {
    setButtonAction(undefined);
    const imageAdaptedBackButton = value === "builtin:button-back";
    const shape = "rectangle" as const;
    const selectedConfig =
      !selection && reuseExistingSignals && presetConfig.kind !== "button-feedback"
        ? {
            ...presetConfig,
            buttonTheme,
            buttonShape: shape,
            signal: buttonSignal,
            ...(presetConfig.timeoutSignal === buttonSignal
              ? {
                  timeoutSignal: signals.find(
                    (item) => item.id !== buttonSignal,
                  )?.id,
                }
              : {}),
          }
        : {
            ...presetConfig,
            buttonTheme,
            ...(!imageAdaptedBackButton ? { buttonShape: shape } : {}),
          };
    const normalizedPreset =
      value === "builtin:button-option" ||
      value === "builtin:button-prompt"
        ? value
        : value.startsWith("builtin:button-feedback-prompt:") ||
      value.startsWith("builtin:button-feedback-bounce")
        ? "builtin:button-feedback"
        : value.startsWith("builtin:swipe-button")
          ? "builtin:swipe-button"
          : value.replace(/:(?:circle|rectangle)(?::disappear)?$/, "");
    setEffectPreset(normalizedPreset);
    setConfigFields(selectedConfig);
  };
  const loadPreset = (value: string) => {
    if (value.startsWith("builtin:")) {
      if (value === "builtin:button-option") {
        applyPreset(value, {
          ...builtInButtonPreset("button-feedback", selection, signals),
          buttonVariant: "option",
          feedback: "hover-press",
        });
        return;
      }
      if (value === "builtin:button-prompt") {
        applyPreset(value, {
          ...builtInButtonPreset("button-feedback", selection, signals),
          buttonVariant: "prompt",
          feedback: "idle-pulse-hover-press",
        });
        return;
      }
      const actionPreset =
        /^builtin:button-(new-game|continue|story-map)(?::(rectangle|circle))?$/.exec(value);
      if (actionPreset && !selection) {
        const action = actionPreset[1] as PlayableButtonAction;
        const shape =
          (actionPreset[2] as "rectangle" | "circle" | undefined) ??
          buttonShape;
        applyPreset(value, {
          kind: "button-feedback",
          mode: "visual",
          duration: 0.1,
          buttonShape: shape,
          feedback: "hover-press",
        });
        setButtonAction(action);
        setButtonExitKind((previous) => (previous === "interaction" ? "individual" : previous));
        return;
      }
      if (value === "builtin:button-back" && !selection) {
        applyPreset(value, {
          kind: "button-feedback",
          mode: "visual",
          duration: 0.1,
          feedback: "hover-press",
        });
        setButtonAction("back");
        setButtonExitKind((previous) => (previous === "interaction" ? "individual" : previous));
        return;
      }
      if (
        value === "builtin:button-feedback-prompt:rectangle" ||
        value === "builtin:button-feedback-prompt:circle"
      ) {
        const shape = value.endsWith(":circle") ? "circle" : "rectangle";
        applyPreset(value, {
          kind: "button-feedback",
          mode: "visual",
          duration: 0.1,
          buttonShape: shape,
          feedback: "idle-pulse-hover-press",
        });
        return;
      }
      if (
        value === "builtin:button-feedback" ||
        value === "builtin:button-feedback:rectangle" ||
        value === "builtin:button-feedback:circle"
      ) {
        const shape = value.endsWith(":circle")
          ? "circle"
          : value.endsWith(":rectangle")
            ? "rectangle"
            : buttonShape;
        applyPreset(value, {
          ...builtInButtonPreset("button-feedback", selection, signals),
          buttonShape: shape,
          feedback: "hover-press",
        });
        return;
      }
      if (value === "builtin:button-feedback-ripple") {
        if (!selection) setButtonLabel("");
        applyPreset(value, {
          ...builtInButtonPreset("button-feedback", selection, signals),
          buttonShape: "circle",
          feedback: "ripple-hint",
        });
        return;
      }
      const bounce = value.startsWith("builtin:button-feedback-bounce");
      const disappearingSwipe =
        value === "builtin:swipe-button:circle:disappear";
      const legacyShape = /:circle(?::disappear)?$/.test(value)
        ? "circle"
        : value.endsWith(":rectangle")
          ? "rectangle"
          : undefined;
      const shape = legacyShape ?? buttonShape;
      if (bounce || value === "builtin:button-feedback-bounce") {
        applyPreset(value, {
          ...builtInButtonPreset("button-feedback", selection, signals),
          buttonShape: shape,
          feedback: "bounce-hover-press",
          mode: "interactive",
          interaction: "multi-click",
          requiredCount: 3,
          ...(selection?.signal ? { signal: selection.signal } : {}),
        });
        return;
      }
      const presetKind = disappearingSwipe
        ? "swipe-button"
        : (value
            .slice("builtin:".length)
            .replace(/:(?:circle|rectangle)$/, "") as PlayableMotionKind);
      if (
        ![
          "countdown",
          "progress-ring",
          "progress-bar",
          "hold-charge",
          "swipe-button",
          "button-feedback",
        ].includes(presetKind)
      )
        return;
      applyPreset(
        value,
        {
          ...(() => {
            const preset = builtInButtonPreset(
            presetKind,
            selection,
            signals,
            ringAssetId,
            barAssetId,
            ringAssetScale,
            barAssetScale,
            );
            return preset;
          })(),
          buttonShape: shape,
          ...(presetKind === "swipe-button"
            ? {
                swipeStyle:
                  shape === "circle" ? ("floating" as const) : ("base" as const),
                ...(disappearingSwipe ? { disappearAfterSwipe: true } : {}),
              }
            : {}),
        },
      );
      return;
    }
  };
  const confirmAddButton = () => {
    if (!valid || !interactionValid || !onAddButtonPreset) return;
    if (reuseExistingSignals && !buttonSignal) {
      setSharedExitNotice("Choose a shared button output first.");
      return;
    }
    setEditedKey(undefined);
    void onAddButtonPreset(
      config,
      baseAssetId,
      reuseExistingSignals,
      buttonSignal || undefined,
      pressedAssetId,
      selection
        ? undefined
        : buttonLabelValue.trim(),
      undefined,
      selection ? undefined : buttonAction,
      ...(!selection && effectiveButtonExitKind === "interaction" && allowInSceneExit
        ? ["interaction" as const]
        : []),
    );
  };

  const sharedExits = (
    <>
      {onCreateSharedAnswerSignals ? (
        <div className="playable-preview-motion-shared-exits">
          <strong>
            {renderParenthetical(
              translateText(
                "Shared exits (shared by multiple options/clicks)",
                readLanguage(),
              ),
            )}
          </strong>
          <div className="playable-preview-motion-shared-exit-actions">
            <button
              type="button"
              onClick={() => {
                void onCreateSharedAnswerSignals()
                  .then((created) =>
                    setSharedExitNotice(
                      created
                        ? "Correct and incorrect exits are ready. Connect them from the node canvas."
                        : "Could not create shared exits.",
                    ),
                  )
                  .catch(() =>
                    setSharedExitNotice("Could not create shared exits."),
                  );
              }}
            >
              {translateText("Create correct / incorrect exits", readLanguage())}
            </button>
            {onDeleteSharedAnswerSignals ? (
              <button
                type="button"
                disabled={!hasSharedAnswerSignals}
                onClick={() => {
                  void onDeleteSharedAnswerSignals()
                    .then((deleted) =>
                      setSharedExitNotice(
                        deleted
                          ? "Correct and incorrect exits were deleted."
                          : "Could not delete shared exits.",
                      ),
                    )
                    .catch(() =>
                      setSharedExitNotice("Could not delete shared exits."),
                    );
                }}
              >
                {translateText("Delete correct / incorrect exits", readLanguage())}
              </button>
            ) : null}
          </div>
          {sharedExitNotice ? (
            <small>{translateText(sharedExitNotice, readLanguage())}</small>
          ) : null}
        </div>
      ) : null}
    </>
  );
  const contentControls = (
    <>
      {selection ? (
        <small className="playable-preview-motion-scope">
          {translateText(
            "Animation applies only to the primary selected item.",
            readLanguage(),
          )}
        </small>
      ) : null}
      {(selection?.tag === "button" || !selection) &&
      (selection || !isRippleHintPreset) ? (
        <>
          <label className="playable-preview-button-label-control">
            <span>{translateText("Button text", readLanguage())}</span>
            <textarea
              aria-label={translateText("Button text", readLanguage())}
              rows={2}
              maxLength={120}
              value={buttonLabelValue}
              onChange={(event) => {
                setButtonLabel(event.target.value);
                setButtonLabelEdited(true);
              }}
            />
          </label>
        </>
      ) : null}
      {elementScaleControl}
    </>
  );
  const buttonExits = (
    <>
      {selectedButton ? (
        <>
          <label>
            <span>{translateText("Button output")}</span>
            <select
              aria-label={translateText("Button result exit")}
              value={selectedButtonSignal}
              onChange={(event) => setSelectedButtonSignal(event.target.value)}
            >
              <option value="" disabled>
                {translateText("Choose an exit")}
              </option>
              {buttonSignals.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          {selectedButtonSignal && onWriteButtonSignalLabel ? (
            <label>
              <span>{t("playableWorkbench.exitName")}</span>
              <input
                aria-label={t("playableWorkbench.exitName")}
                maxLength={120}
                value={buttonExitLabel}
                onChange={(event) => setButtonExitLabel(event.target.value)}
                onBlur={() => {
                  const label = buttonExitLabel.trim();
                  if (!label) {
                    setButtonExitLabel(selectedSignalLabel);
                    return;
                  }
                  if (label === selectedSignalLabel) return;
                  if (!onWriteButtonSignalLabel) return;
                  void onWriteButtonSignalLabel(
                    selectedButton,
                    selectedButtonSignal,
                    label,
                  ).then((saved) => {
                    if (!saved) setButtonExitLabel(selectedSignalLabel);
                  });
                }}
              />
            </label>
          ) : null}
          {selectedButton &&
          selectedButtonSignal &&
          onWriteButtonSignalRole &&
          selectedSignal &&
          selectedSignal.role !== "navigation" ? (
            <label
              className="playable-preview-motion-preset-checkbox"
              title={
                selectedSignal.connected && selectedSignal.role !== "interaction"
                  ? t("playableWorkbench.disconnectExitForInteraction")
                  : undefined
              }
            >
              <input
                type="checkbox"
                aria-label={t("playableWorkbench.inSceneInteractionToggle")}
                checked={selectedSignal.role === "interaction"}
                disabled={
                  Boolean(selectedSignal.connected) &&
                  selectedSignal.role !== "interaction"
                }
                onChange={(event) => {
                  const nextRole = event.currentTarget.checked
                    ? "interaction"
                    : undefined;
                  void onWriteButtonSignalRole(
                    selectedButton,
                    selectedButtonSignal,
                    nextRole,
                  );
                }}
              />
              <span>{t("playableWorkbench.inSceneInteractionToggle")}</span>
            </label>
          ) : null}
        </>
      ) : null}
      {!selection ? (
        <>
          <label>
            <span>{translateText("Button exits")}</span>
            <select
              aria-label={translateText("Button exits")}
              value={effectiveButtonExitKind}
              onChange={(event) =>
                setButtonExitKind(
                  event.target.value as "individual" | "shared" | "interaction",
                )
              }
            >
              <option value="individual">{translateText("Create a separate exit")}</option>
              <option value="shared">{translateText("Reuse existing exits")}</option>
              {allowInSceneExit ? (
                <option value="interaction">
                  {t("playableWorkbench.inSceneInteractionExit")}
                </option>
              ) : null}
            </select>
          </label>
          {reuseExistingSignals ? (
            <label>
              <span>{translateText("Button output")}</span>
              <select
                aria-label={translateText("Button output")}
                value={buttonSignal}
                onChange={(event) => setButtonSignal(event.target.value)}
              >
                <option value="">{translateText("Create a separate exit")}</option>
                {buttonSignals.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </>
      ) : null}
    </>
  );
  const presetControls = (
    <>
      {(selection?.tag === "button" || !selection) ? (
        <label>
          <span>{t("playableWorkbench.buttonTheme")}</span>
          <select
            aria-label={t("playableWorkbench.buttonTheme")}
            value={buttonTheme}
            onChange={(event) =>
              setButtonTheme(
                event.target.value as NonNullable<
                  PlayableMotionConfig["buttonTheme"]
                >,
              )
            }
          >
            <option value="system">{t("playableWorkbench.buttonThemeSystem")}</option>
            <option value="ancient">{t("playableWorkbench.buttonThemeAncient")}</option>
            <option value="modern">{t("playableWorkbench.buttonThemeModern")}</option>
            <option value="industrial">{t("playableWorkbench.buttonThemeIndustrial")}</option>
          </select>
        </label>
      ) : null}
      <label>
        <span>
          {translateText(
            selection ? "Change button style and animation" : "Button presets",
            readLanguage(),
          )}
        </span>
        <select
          aria-label={translateText("Button presets")}
          value={effectPreset}
          onChange={(event) => loadPreset(event.target.value)}
        >
          <option value="" disabled>
            {translateText("Choose a button preset")}
          </option>
          <optgroup label={t("playableWorkbench.progressAndHoldPresets")}>
            <option value="builtin:countdown">
              {themedPresetLabel(t("playableWorkbench.countdownPreset"), buttonTheme)}
            </option>
            <option value="builtin:hold-charge">
              {themedPresetLabel(t("playableWorkbench.holdChargePreset"), buttonTheme)}
            </option>
            {selection ? (
              <>
                <option value="builtin:progress-ring">
                  {themedPresetLabel(t("playableWorkbench.progressRingPreset"), buttonTheme)}
                </option>
                <option value="builtin:progress-bar">
                  {themedPresetLabel(t("playableWorkbench.progressBarPreset"), buttonTheme)}
                </option>
              </>
            ) : null}
          </optgroup>
          <optgroup label={t("playableWorkbench.swipePresets")}>
            <option value="builtin:swipe-button">
              {themedPresetLabel(t("playableWorkbench.swipePreset"), buttonTheme)}
            </option>
          </optgroup>
          <optgroup label={t("playableWorkbench.clickPresets")}>
            <option value="builtin:button-feedback">
              {themedPresetLabel(t("playableWorkbench.clickPreset"), buttonTheme)}
            </option>
            <option value="builtin:button-option">
              {themedPresetLabel(t("playableWorkbench.optionPreset"), buttonTheme)}
            </option>
            <option value="builtin:button-prompt">
              {themedPresetLabel(t("playableWorkbench.promptClickPreset"), buttonTheme)}
            </option>
            <option value="builtin:button-feedback-ripple">
              {themedPresetLabel(translateText("Expanding hint button", readLanguage()), buttonTheme)}
            </option>
          </optgroup>
          {!selection ? (
            <optgroup label={t("playableWorkbench.navigationPresets")}>
              <option value="builtin:button-new-game">
                {t("playableWorkbench.newGameButtonText")}
              </option>
              <option value="builtin:button-continue">
                {t("playableWorkbench.continueButtonText")}
              </option>
              <option value="builtin:button-story-map">
                {t("playableWorkbench.storyMapButtonText")}
              </option>
              <option value="builtin:button-back">
                {t("playableWorkbench.backButtonPreset")}
              </option>
            </optgroup>
          ) : null}
        </select>
      </label>
      {elementScaleControl || !selection || selection.tag === "button" ? (
        <strong className="inspector-heading">{t("playableWorkbench.contentGroup")}</strong>
      ) : null}
      {contentControls}
    </>
  );
  const feedbackControls = (
    <>
      {!selection || selection.tag === "button" || kind !== "button-feedback" || canChooseClickFeedback || isBounceClickPreset ? (
        <strong className="inspector-heading">{t("playableWorkbench.feedbackGroup")}</strong>
      ) : null}
      {(!selection || selection.tag === "button") ? (
        <div className="playable-button-sound">
          <label>
            <span>{t("playableWorkbench.buttonSound")}</span>
            <select
              value={buttonSound ?? ""}
              aria-label={t("playableWorkbench.buttonSound")}
              onChange={(event) => {
                const value = event.target.value;
                const id = isButtonSound(value) ? value : undefined;
                setButtonSound(id);
                if (id) playButtonSound(id);
              }}
            >
              <option value="">{t("playableWorkbench.noButtonSound")}</option>
              {BUTTON_SOUNDS.map((id) => (
                <option key={id} value={id}>{t(`playableWorkbench.buttonSounds.${id}`)}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            title={t("playableWorkbench.previewButtonSound")}
            aria-label={t("playableWorkbench.previewButtonSound")}
            disabled={!buttonSound}
            onClick={() => buttonSound && playButtonSound(buttonSound)}
          >
            <Volume2 size={15} />
          </button>
        </div>
      ) : null}
      {(canChooseClickFeedback || kind === "swipe-button") ? (
        <div className="playable-preview-motion-preset-options">
          {canChooseClickFeedback ? (
            <label>
              <span>{t("playableWorkbench.clickFeedback")}</span>
              <select
                aria-label={t("playableWorkbench.clickFeedback")}
                value={feedback}
                onChange={(event) => {
                  const nextFeedback = event.target.value as NonNullable<
                    PlayableMotionConfig["feedback"]
                  >;
                  setFeedback(nextFeedback);
                  if (!selection)
                    setButtonShape(
                      buttonShapeForMotion(
                        {
                          kind,
                          mode: "visual",
                          duration: 0.1,
                          feedback: nextFeedback,
                        },
                        "rectangle",
                      ),
                    );
                }}
              >
                <option value="none">
                  {t("playableWorkbench.noClickFeedback")}
                </option>
                <option value="hover-press">
                  {t("playableWorkbench.normalClickFeedback")}
                </option>
                <option value="idle-pulse-hover-press">
                  {t("playableWorkbench.promptClickFeedback")}
                </option>
                <option value="bounce-hover-press">
                  {t("playableWorkbench.bounceClickFeedback")}
                </option>
                <option value="idle-float">
                  {t("playableWorkbench.idleFloatFeedback")}
                </option>
                <option value="idle-glow">
                  {t("playableWorkbench.idleGlowFeedback")}
                </option>
                <option value="hover-lift">
                  {t("playableWorkbench.hoverLiftFeedback")}
                </option>
                <option value="success-check">
                  {t("playableWorkbench.successCheckFeedback")}
                </option>
                <option value="error-shake">
                  {t("playableWorkbench.errorShakeFeedback")}
                </option>
                <option value="selected-toggle">
                  {t("playableWorkbench.selectedToggleFeedback")}
                </option>
              </select>
            </label>
          ) : null}
          {kind === "swipe-button" ? (
            <>
              <label>
                <span>{t("playableWorkbench.swipeButtonAppearance")}</span>
                <select
                  aria-label={t("playableWorkbench.swipeButtonAppearance")}
                  value={swipeStyle}
                  onChange={(event) => {
                    const next = event.target.value as "base" | "floating";
                    setSwipeStyle(next);
                    setButtonShape("rectangle");
                  }}
                >
                  <option value="base">
                    {t("playableWorkbench.swipeWithBase")}
                  </option>
                  <option value="floating">
                    {t("playableWorkbench.swipeNoBase")}
                  </option>
                </select>
              </label>
              <label className="playable-preview-motion-preset-checkbox">
                <input
                  type="checkbox"
                  aria-label={t("playableWorkbench.disappearAfterSwipe")}
                  checked={disappearAfterSwipe}
                  onChange={(event) =>
                    setDisappearAfterSwipe(event.target.checked)
                  }
                />
                <span>{t("playableWorkbench.disappearAfterSwipe")}</span>
              </label>
            </>
          ) : null}
        </div>
      ) : null}
      {kind !== "button-feedback" && kind !== "swipe-button" ? (
        <label>
          <span>{translateText("Run mode")}</span>
          <select
            value={mode}
            aria-label={translateText("Run mode")}
            onChange={(event) =>
              setMode(event.target.value as "visual" | "interactive")
            }
          >
            <option value="visual">{translateText("Visual; continue when finished")}</option>
            <option value="interactive">{translateText("Wait for player action")}</option>
          </select>
        </label>
      ) : null}
      {isBounceClickPreset ? (
        <label>
          <span>{t("playableWorkbench.requiredClicks")}</span>
          <input
            type="number"
            aria-label={t("playableWorkbench.requiredClicks")}
            min="2"
            max="20"
            step="1"
            value={requiredCount}
            onChange={(event) => setRequiredCount(event.target.value)}
          />
          <small>{t("playableWorkbench.consecutiveClickHint")}</small>
        </label>
      ) : null}
      {kind !== "button-feedback" && kind !== "swipe-button" ? (
        <label>
          <span>
            {renderParenthetical(
              translateText("Duration (seconds)", readLanguage()),
            )}
          </span>
          <input
            type="number"
            aria-label={translateText("Duration (seconds)")}
            min="0.1"
            max="3600"
            step="0.1"
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
          />
        </label>
      ) : null}
      {kind !== "button-feedback" &&
      mode === "interactive" &&
      kind !== "hold-charge" ? (
        <>
          <label>
            <span>
              {translateText(
                kind === "swipe-button" ? "Swipe direction" : "Player action",
                readLanguage(),
              )}
            </span>
            <select
              aria-label={translateText(
                kind === "swipe-button" ? "Swipe direction" : "Player action",
                readLanguage(),
              )}
              value={interaction}
              onChange={(event) =>
                setInteraction(
                  event.target.value as PlayableMotionConfig["interaction"],
                )
              }
            >
              {kind !== "swipe-button" ? (
                <>
                  <option value="click">{translateText("Click")}</option>
                  <option value="quick-click">{translateText("Quick click (under 250 ms)")}</option>
                  <option value="double-click">{translateText("Double-click")}</option>
                  <option value="multi-click">{translateText("Repeated clicks")}</option>
                </>
              ) : null}
              {kind === "swipe-button" && swipeBehavior === "two-way" ? (
                <>
                  <option value="swipe-left">{translateText("Horizontal drag")}</option>
                  <option value="swipe-up">{translateText("Vertical drag")}</option>
                </>
              ) : (
                <>
                  <option value="swipe-left">{translateText("Swipe left")}</option>
                  <option value="swipe-right">{translateText("Swipe right")}</option>
                  <option value="swipe-up">{translateText("Swipe up")}</option>
                  <option value="swipe-down">{translateText("Swipe down")}</option>
                </>
              )}
              {kind !== "swipe-button" ? (
                <option value="hold">{translateText("Long press")}</option>
              ) : null}
            </select>
          </label>
          {kind !== "swipe-button" && interaction === "multi-click" ? (
            <label>
              <span>{translateText("Required clicks")}</span>
              <input
                aria-label={translateText("Required clicks")}
                type="number"
                min="2"
                max="20"
                step="1"
                value={requiredCount}
                onChange={(event) => setRequiredCount(event.target.value)}
              />
            </label>
          ) : null}
        </>
      ) : null}
    </>
  );
  return (
    <details
      className={`playable-preview-motion-library${selection ? " is-selected" : " is-creating"}`}
      onChangeCapture={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest(".playable-preview-selected-element-scale")) return;
        if (!target.closest(".playable-preview-button-label-control, .playable-preview-motion-timing"))
          setMotionEdited(true);
        setEditedKey(appearanceKey);
      }}
      onClickCapture={(event) => {
        if ((event.target as HTMLElement).closest(".playable-preview-motion-material-section button")) {
          setMotionEdited(true);
          setEditedKey(appearanceKey);
        }
      }}
      aria-label={t("playableWorkbench.gameFunctionSettings")}
      open
    >
      <summary>
        <strong>{t("playableWorkbench.gameFunctionSettings")}</strong>
      </summary>
      {presetControls}
      <div className="playable-preview-motion-section playable-preview-motion-material-section">
        <strong className="playable-preview-motion-section-title">{translateText("Button assets")}</strong>
        {kind === "progress-ring" ? (
        <>
          <div className="playable-preview-motion-actions">
            <div className="playable-preview-motion-asset-status">
              <strong>{translateText("Progress ring")}</strong>
              <small>{translateText(ringAssetId ? "Selected" : "Not selected")}</small>
            </div>
            <button
              type="button"
              aria-label={translateText(ringAssetId ? "Replace ring asset" : "Choose ring asset")}
              onClick={onChooseRing}
            >
              {translateText(ringAssetId ? "Replace" : "Choose")}
            </button>
            {ringAssetId ? (
              <button
                type="button"
                title={translateText("Remove ring image")}
                aria-label={translateText("Remove ring image")}
                onClick={() => clearProgressAsset("ring")}
              >
                <Trash2 size={14} />
              </button>
            ) : null}
          </div>
          {ringAssetId ? (
            <label>
              <span>{translateText("Ring image size")}</span>
              <input
                type="range"
                min="25"
                max="300"
                step="1"
                value={ringAssetScale}
                aria-label={translateText("Ring image size")}
                aria-valuetext={`${ringAssetScale}%`}
                onChange={(event) =>
                  setRingAssetScale(Number(event.target.value))
                }
              />
              <output>{ringAssetScale}%</output>
            </label>
          ) : null}
          {mode === "interactive" && interaction === "hold" ? null : (
            <label>
              <span>{translateText("Ring progress")}</span>
              <select
                aria-label={translateText("Ring progress")}
                value={ringFill}
                onChange={(event) =>
                  setRingFill(
                    event.target.value as NonNullable<
                      PlayableMotionConfig["ringFill"]
                    >,
                  )
                }
              >
                <option value="deplete">{translateText("Full to empty")}</option>
                <option value="reveal">{translateText("Empty to full")}</option>
              </select>
            </label>
          )}
        </>
      ) : null}
      {kind === "progress-bar" || kind === "hold-charge" ? (
        <>
          <div className="playable-preview-motion-actions playable-preview-motion-asset-row">
            <div className="playable-preview-motion-asset-status">
              <strong>{translateText("Progress bar asset")}</strong>
              {barAssetId ? <small>{translateText("Selected")}</small> : null}
            </div>
            <button
              type="button"
              aria-label={translateText(barAssetId ? "Replace progress bar image" : "Choose progress bar image")}
              onClick={() =>
                onChooseBar(
                  barAssetScale,
                  barAssetOffsetX,
                  barAssetOffsetY,
                  buttonShape === "circle",
                  barLayer,
                )
              }
            >
              {translateText(barAssetId ? "Replace" : "Choose")}
            </button>
            {barAssetId ? (
              <button
                type="button"
                title={translateText("Remove progress bar image")}
                aria-label={translateText("Remove progress bar image")}
                onClick={() => clearProgressAsset("bar")}
              >
                <Trash2 size={14} />
              </button>
            ) : null}
          </div>
          {barAssetId ? (
            <label>
              <span>{translateText("Progress image size")}</span>
              <input
                type="range"
                min="25"
                max="300"
                step="1"
                value={barAssetScale}
                aria-label={translateText("Progress image size")}
                aria-valuetext={`${barAssetScale}%`}
                onChange={(event) =>
                  (() => {
                    const scale = Number(event.target.value);
                    setBarAssetScale(scale);
                    onPreviewBarScale?.(
                      scale,
                      barAssetOffsetX,
                      barAssetOffsetY,
                      buttonShape === "circle",
                      barLayer,
                    );
                  })()
                }
              />
              <output>{barAssetScale}%</output>
            </label>
          ) : null}
          {barAssetId ? (
            <>
              <label>
                <span>{translateText("Horizontal position")}</span>
                <input
                  type="range"
                  min="-100"
                  max="100"
                  step="1"
                  value={barAssetOffsetX}
                  aria-label={translateText("Horizontal position")}
                  onChange={(event) => {
                    const offset = Number(event.target.value);
                    setBarAssetOffsetX(offset);
                    onPreviewBarScale?.(
                      barAssetScale,
                      offset,
                      barAssetOffsetY,
                      buttonShape === "circle",
                      barLayer,
                    );
                  }}
                />
                <output>{barAssetOffsetX}</output>
              </label>
              <label>
                <span>{translateText("Vertical position")}</span>
                <input
                  type="range"
                  min="-100"
                  max="100"
                  step="1"
                  value={barAssetOffsetY}
                  aria-label={translateText("Vertical position")}
                  onChange={(event) => {
                    const offset = Number(event.target.value);
                    setBarAssetOffsetY(offset);
                    onPreviewBarScale?.(
                      barAssetScale,
                      barAssetOffsetX,
                      offset,
                      buttonShape === "circle",
                      barLayer,
                    );
                  }}
                />
                <output>{barAssetOffsetY}</output>
              </label>
            </>
          ) : null}
        </>
      ) : null}
      {kind === "swipe-button" ? (
        <div className="playable-preview-motion-assets playable-preview-motion-swipe-layers">
          <strong>{t("playableWorkbench.swipeButtonLayers")}</strong>
          <div className="playable-preview-motion-swipe-layer">
            <strong>{t("playableWorkbench.buttonBaseImage")}</strong>
            <button type="button" onClick={onChooseButtonNormal}>
              {selectedButton?.buttonAssetId || baseAssetId
                ? t("playableWorkbench.replaceNormalStateImage")
                : t("playableWorkbench.chooseNormalStateImage")}
            </button>
            <button type="button" onClick={onChooseButtonPressed}>
              {pressedAssetId || selectedButton?.buttonPressedAssetId
                ? t("playableWorkbench.replacePressedStateImage")
                : t("playableWorkbench.choosePressedStateImage")}
            </button>
            {selectedButton ? (
              <button
                type="button"
                title={t("playableWorkbench.resetButton")}
                aria-label={t("playableWorkbench.resetButton")}
                onClick={onResetButtonImages}
                disabled={!onResetButtonImages || resetButtonDisabled}
              >
                <Trash2 size={14} />
              </button>
            ) : null}
          </div>
          <div className="playable-preview-motion-actions">
            <div className="playable-preview-motion-asset-status">
              <strong>{t("playableWorkbench.swipeRailImage")}</strong>
            </div>
            <button type="button" onClick={onChooseSwipeRail}>
              {translateText(swipeRailAssetId ? "Replace" : "Choose")}
            </button>
            {swipeRailAssetId ? (
              <button type="button" aria-label={t("playableWorkbench.removeSwipeRailImage")} onClick={onClearSwipeRail}>
                <Trash2 size={14} />
              </button>
            ) : null}
          </div>
          <div className="playable-preview-motion-actions">
            <div className="playable-preview-motion-asset-status">
              <strong>{t("playableWorkbench.swipeThumbImage")}</strong>
            </div>
            <button type="button" onClick={onChooseSwipeThumb}>
              {translateText(swipeThumbAssetId ? "Replace" : "Choose")}
            </button>
            {swipeThumbAssetId ? (
              <button type="button" aria-label={t("playableWorkbench.removeSwipeThumbImage")} onClick={onClearSwipeThumb}>
                <Trash2 size={14} />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {selectedButton && kind !== "swipe-button" ? (
        <div className="playable-preview-motion-assets playable-preview-motion-button-state-assets has-reset">
          <strong>{translateText("Button state images")}</strong>
          <button type="button" onClick={onChooseButtonNormal}>
            {selectedButton.buttonAssetId
              ? translateText("Replace normal-state image")
              : translateText("Choose normal-state image")}
          </button>
          <button type="button" onClick={onChooseButtonPressed}>
            {pressedAssetId || selectedButton.buttonPressedAssetId
              ? translateText("Replace pressed-state image")
              : translateText("Choose pressed-state image")}
          </button>
          <button
            type="button"
            onClick={onResetButtonImages}
            disabled={!onResetButtonImages || resetButtonDisabled}
          >
            {t("playableWorkbench.resetButton")}
          </button>
          {pendingButtonNormalAssetName ? (
            <small>
              {translateText("Pending application")}: {pendingButtonNormalAssetName}
            </small>
          ) : null}
          {pendingButtonPressedAssetName ? (
            <small>
              {translateText("Pending application")}: {pendingButtonPressedAssetName}
            </small>
          ) : null}
        </div>
      ) : null}
      {!selection && !isRippleHintPreset && kind !== "swipe-button" ? (
        <div className="playable-preview-motion-assets playable-preview-motion-button-state-assets">
          <strong>{translateText("Button images")}</strong>
          <button
            type="button"
            aria-label={translateText(baseAssetId ? "Replace normal-state image" : "Choose normal-state image")}
            onClick={onChooseBase}
          >
            {baseAssetId
              ? translateText("Replace normal image")
              : translateText("Choose normal image")}
          </button>
          <button
            type="button"
            aria-label={translateText(pressedAssetId ? "Replace pressed-state image" : "Choose pressed-state image")}
            onClick={onChooseButtonPressed}
          >
            {pressedAssetId
              ? translateText("Replace pressed image")
              : translateText("Choose pressed image")}
          </button>
        </div>
      ) : null}
      </div>
      {feedbackControls}
      {timingControls}
      {selectedButton || !selection || onCreateSharedAnswerSignals ? (
        <strong className="inspector-heading">{t("playableWorkbench.exitGroup")}</strong>
      ) : null}
      {buttonExits}
      {sharedExits}
      {selection &&
      selection.tag !== "button" &&
      kind !== "button-feedback" &&
      !isBounceClickPreset ? (
        <label className="playable-preview-motion-exit">
          <span>
            {translateText(
              kind === "swipe-button"
                ? "Correct exit"
                : mode === "visual"
                  ? "After playback"
                  : "After success",
            )}
          </span>
          <select
            value={signal}
            aria-label={translateText(
              kind === "swipe-button"
                ? "Correct exit"
                : "Success or auto-continue exit",
            )}
            onChange={(event) => setSignal(event.target.value)}
          >
            <option value="" disabled>
              {translateText("Choose an exit")}
            </option>
            {signals.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {!signals.length ? (
        <small className="playable-preview-motion-notice">
          <InfoCircle size={13} />
          <span>{translateText("No connected exit. The button plays but cannot navigate.")}</span>
        </small>
      ) : null}
      {kind !== "button-feedback" && mode === "interactive" ? (
        <label>
          <span>
            {translateText(
              kind === "swipe-button"
                ? "Incorrect exit (no swipe or incomplete)"
                : "On timeout, go to",
            )}
          </span>
          <select
            value={timeoutSignal}
            aria-label={translateText(
              kind === "swipe-button" ? "Incorrect exit" : "Timeout exit",
            )}
            onChange={(event) => setTimeoutSignal(event.target.value)}
          >
            <option value="" disabled>
              {translateText("Choose timeout exit")}
            </option>
            {signals.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {kind !== "button-feedback" &&
      mode === "interactive" &&
      (kind === "hold-charge" ||
        interaction === "hold" ||
        kind === "swipe-button") ? (
        <label>
          <span>{translateText("Action timeout (seconds)")}</span>
          <input
            type="number"
            min={duration}
            max="3600"
            step="0.1"
            value={timeoutDuration}
            aria-label={translateText("Action timeout (seconds)")}
            onChange={(event) => setTimeoutDuration(event.target.value)}
          />
        </label>
      ) : null}
      <div className="playable-preview-motion-actions playable-preview-motion-command-actions">
        {selection ? (
          <button
            className="playable-preview-motion-apply-button"
            type="button"
            disabled={!valid || !interactionValid}
            onClick={async () => {
              if (waitForPreviewWrites) await waitForPreviewWrites();
              setMotionEdited(false);
              setEditedKey(undefined);
              if (selectedButton) {
                if (
                  buttonLabel.trim() !== selectedButton.text
                )
                  if (
                    !(await onEditButtonLabel?.(
                      selectedButton,
                      buttonLabel.trim(),
                    ))
                  )
                    return;
                if (
                  selectedButtonSignal &&
                  selectedButtonSignal !== selectedButton.signal &&
                  onWriteButtonSignal
                ) {
                  const saved = await onWriteButtonSignal(
                    selectedButton,
                    selectedButtonSignal,
                  );
                  setSharedExitNotice(
                    saved
                      ? "Button output updated."
                      : "Could not update the button output.",
                  );
                  if (!saved) return;
                }
              }
              const nextConfig =
                selectedButton &&
                config.kind !== "button-feedback" &&
                selectedButtonSignal
                  ? { ...config, signal: selectedButtonSignal }
                  : config;
              await onApply(
                nextConfig,
                true,
                selectedButton &&
                  buttonLabel.trim() !== selectedButton.text
                  ? buttonLabel.trim()
                  : undefined,
              );
            }}
          >
            {translateText("Apply to current selection", readLanguage())}
          </button>
        ) : null}
        {selectedButton && onApplyButtonAppearance ? (
          <button
            type="button"
            disabled={applyingAppearance}
            title={t("playableWorkbench.savedAppearanceHint")}
            onClick={async () => {
              if (appearanceBusy.current) return;
              appearanceBusy.current = true;
              setApplyingAppearance(true);
              setAppearanceNotice(undefined);
              try {
                if (waitForPreviewWrites) await waitForPreviewWrites();
                const { matchedButtons, updatedButtons } = await onApplyButtonAppearance(selectedButton);
                const text = updatedButtons
                  ? t("playableWorkbench.appearanceUpdated", { count: updatedButtons })
                  : t(matchedButtons ? "playableWorkbench.appearanceUnchanged" : "playableWorkbench.appearanceNoMatches");
                setAppearanceNotice({ key: appearanceKey, text });
              } catch (error) {
                setAppearanceNotice({ key: appearanceKey, text: t("playableWorkbench.appearanceFailed", { detail: errorMessage(error) }) });
              } finally {
                appearanceBusy.current = false;
                setApplyingAppearance(false);
              }
            }}
          >
            {t("playableWorkbench.applyAppearanceToSameButtonType")}
          </button>
        ) : null}
        {!selection && onAddButtonPreset ? (
          <span
            className="playable-preview-disabled-button-tooltip"
            data-tooltip={addButtonDisabledReason || undefined}
            role={addButtonDisabledReason ? "note" : undefined}
            aria-label={addButtonDisabledReason || undefined}
            tabIndex={addButtonDisabledReason ? 0 : undefined}
          >
            <button
              type="button"
              disabled={Boolean(addButtonDisabledReason)}
              onClick={confirmAddButton}
            >
              {translateText("Confirm add", readLanguage())}
            </button>
          </span>
        ) : null}
      </div>
      {selectedButton && onApplyButtonAppearance ? (
        <small role="status" aria-live="polite">
          {applyingAppearance ? t("playableWorkbench.applyingAppearance")
            : appearanceNotice?.key === appearanceKey ? appearanceNotice.text
            : t("playableWorkbench.savedAppearanceHint")}
        </small>
      ) : null}
    </details>
  );
}

function PreviewTimeline({
  state,
  onSeek,
  onTogglePlay,
}: {
  state: PlayableMediaState;
  onSeek: (time: number) => void;
  onTogglePlay: () => void;
}) {
  const currentTime = Math.min(Math.max(0, state.currentTime), state.duration);
  return (
    <div className="playable-preview-timeline" aria-label={t("playableWorkbench.videoTimeline")}>
      <button
        className="playable-preview-timeline-play"
        type="button"
        title={state.paused ? t("playableWorkbench.play") : t("playableWorkbench.pause")}
        aria-label={state.paused ? t("playableWorkbench.play") : t("playableWorkbench.pause")}
        onClick={onTogglePlay}
      >
        {state.paused ? <Play size={15} /> : <Pause size={15} />}
      </button>
      {state.duration > 0 ? (
        <>
          <span>{formatMediaTime(currentTime)}</span>
          <input
            type="range"
            min="0"
            max={state.duration}
            step="0.01"
            value={currentTime}
            aria-label={t("playableWorkbench.videoProgress")}
            onChange={(event) => onSeek(Number(event.target.value))}
          />
          <span>{formatMediaTime(state.duration)}</span>
        </>
      ) : null}
    </div>
  );
}

function formatMediaTime(value: number): string {
  const total = Math.max(0, Math.floor(value));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function renderParenthetical(text: string) {
  const match = text.match(/^(.*?)(\s*[（(].*[）)])$/);
  if (!match) return text;
  return (
    <>
      {match[1]}
      <small className="playable-preview-secondary-text">{match[2]}</small>
    </>
  );
}

/** Where chosen media goes: canvas, background, chat, or a selected button. */
type MediaTarget =
  | "backdrop"
  | "chat"
  | "button"
  | "button-pressed"
  | "motion-ring"
  | "motion-bar"
  | "motion-swipe"
  | "motion-swipe-thumb"
  | "motion-base"
  | "motion-pressed";

export function buttonImageTarget(tag: string | undefined, state: "normal" | "pressed"): MediaTarget {
  if (tag === "button") return state === "normal" ? "button" : "button-pressed";
  return state === "normal" ? "motion-base" : "motion-pressed";
}

/**
 * Chooses an image or a video from the Library, or uploads a new one.
 * `elements` holds the picker and the file input, and must be rendered.
 */
export function useMediaChooser(
  onAsset: (asset: PlayableAssetRequest, target: MediaTarget, localFile?: File) => void | Promise<void>,
  onError: (text: string) => void,
) {
  const [library, setLibrary] = useState<LibraryAsset[]>();
  const [sourceFolders, setSourceFolders] = useState<LibrarySourceFolders>({});
  const [pickerView, setPickerView] = useState<"small" | "medium" | "large" | "list">("small");
  const [sessionImportedAssetIds, setSessionImportedAssetIds] = useState<ReadonlySet<string>>(
    () => new Set(SESSION_IMPORTED_ASSET_IDS),
  );
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number>();
  const [category, setCategory] = useState<LibraryPickerCategory>("image");
  const fileInput = useRef<HTMLInputElement>(null);
  const directFileInput = useRef<HTMLInputElement>(null);
  const backdropFileInput = useRef<HTMLInputElement>(null);
  const target = useRef<MediaTarget>("chat");
  const imageOnlyTarget = isImageOnlyTarget(target.current);
  const categories = imageOnlyTarget
    ? PICKER_CATEGORIES.filter(({ id }) => id !== "video" && id !== "audio")
    : PICKER_CATEGORIES;
  const pickerOpen = library !== undefined;

  useEffect(() => {
    if (!pickerOpen) return;
    let disposed = false;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const next = await loadLibraryAssets();
        if (!disposed) {
          setLibrary((current) => {
            if (!current) return current;
            const unchanged =
              current.length === next.length &&
              current.every((asset, index) => {
                const candidate = next[index];
                return (
                  candidate?.id === asset.id &&
                  candidate.name === asset.name &&
                  candidate.size === asset.size &&
                  candidate.modifiedAt === asset.modifiedAt
                );
              });
            return unchanged ? current : next;
          });
        }
      } catch {
        // Keep the picker usable; the next refresh will retry.
      } finally {
        refreshing = false;
      }
    };
    const timer = window.setInterval(() => void refresh(), 2_000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [pickerOpen]);

  const use = (asset: LibraryAsset, selectedTarget = target.current, localFile?: File) => {
    const type = playableAssetType(asset.mediaType);
    if (type !== "image" && type !== "video")
      return onError(
        t("sceneWorkbench.notMedia", { name: asset.name }),
      );
    if (isImageOnlyTarget(selectedTarget) && type !== "image")
      return onError(`${asset.name} is not an image`);
    return onAsset(
      {
        name: asset.name,
        type,
        source: { kind: "library", assetId: asset.id },
      },
      selectedTarget,
      ...(localFile ? [localFile] as const : []),
    );
  };

  const uploadFiles = async (
    files: readonly File[],
    selectedTarget: MediaTarget,
  ) => {
    if (!files.length) return;
    const unsupportedBackdropFile =
      selectedTarget === "backdrop"
        ? files.find((file) => !/\.(png|jpe?g|webp|mp4|mov|webm)$/i.test(file.name))
        : undefined;
    if (unsupportedBackdropFile) {
      onError(
        t("sceneWorkbench.notMedia", {
          name: unsupportedBackdropFile.name,
        }),
      );
      return;
    }
    setUploading(true);
    try {
      if (files.length === 1) {
        const file = files[0]!;
        const showProgress = selectedTarget === "backdrop" && file.size >= CHUNKED_VIDEO_BYTES && /\.(mp4|mov|webm)$/i.test(file.name);
        if (showProgress) setUploadPercent(0);
        const asset = await uploadLibraryFile(file, showProgress ? (bytes, total) => setUploadPercent(Math.floor(bytes * 100 / total)) : undefined);
        SESSION_IMPORTED_ASSET_IDS.add(asset.id);
        setSessionImportedAssetIds(new Set(SESSION_IMPORTED_ASSET_IDS));
        setLibrary(undefined);
        await use(asset, selectedTarget, selectedTarget === "backdrop" ? file : undefined);
        return;
      }

      const results = await uploadLibraryFiles(files);
      const imported = results.flatMap((result) =>
        result.status === "fulfilled" ? [result.value] : [],
      );
      for (const asset of imported)
        SESSION_IMPORTED_ASSET_IDS.add(asset.id);
      if (imported.length) {
        setSessionImportedAssetIds(new Set(SESSION_IMPORTED_ASSET_IDS));
        setCategory("custom");
        setLibrary(await loadLibraryAssets());
      }

      const failures = results.flatMap((result, index) =>
        result.status === "rejected"
          ? [`${files[index]!.name}: ${errorMessage(result.reason)}`]
          : [],
      );
      if (failures.length) {
        onError(
          `${translateText("Some files could not be imported", readLanguage())}: ${failures.join("; ")}`,
        );
      }
    } catch (cause) {
      onError(
        t("sceneWorkbench.uploadFailed", {
          error: errorMessage(cause),
        }),
      );
    } finally {
      setUploading(false);
      setUploadPercent(undefined);
    }
  };

  const choose = (to: MediaTarget) => {
    target.current = to;
    if (to === "backdrop") {
      const showOpenFilePicker = (window as OpenFilePickerWindow)
        .showOpenFilePicker;
      if (!showOpenFilePicker) {
        backdropFileInput.current?.click();
        return;
      }
      void showOpenFilePicker.call(window, {
        id: "backdrop-video",
        multiple: false,
        excludeAcceptAllOption: true,
        types: [
          {
            description: t("sceneWorkbench.backgroundFileTypes"),
            accept: {
              "video/mp4": [".mp4"],
              "video/quicktime": [".mov"],
              "video/webm": [".webm"],
              "image/png": [".png"],
              "image/jpeg": [".jpg", ".jpeg"],
              "image/webp": [".webp"],
            },
          },
        ],
      })
        .then(async (handles) => {
          const file = await handles[0]?.getFile();
          if (file) await uploadFiles([file], "backdrop");
        })
        .catch((cause: unknown) => {
          if (cause instanceof DOMException && cause.name === "AbortError")
            return;
          onError(translateText(errorMessage(cause), readLanguage()));
        });
      return;
    }
    if (isDirectFileTarget(to)) {
      const input = directFileInput.current;
      if (!input) return;
      target.current = to;
      input.accept = ".png,.jpg,.jpeg,.webp";
      setLibrary(undefined);
      input.click();
      return;
    }
    setCategory(defaultPickerCategory(to));
    void Promise.all([
      loadLibraryAssets(),
      listLibrarySourceFolders(),
      browserLibraryFolderNames(),
    ]).then(
      ([assets, folders, browserFolders]) => {
        setLibrary(assets);
        setSourceFolders({ ...browserFolders, ...folders });
      },
      (cause) => onError(`Could not open the Library: ${errorMessage(cause)}`),
    );
  };

  const chooseSourceFolder = async (category: LibrarySourceFolderCategory) => {
    try {
      const name = await chooseBrowserLibraryFolder(category);
      if (name) setSourceFolders((folders) => ({ ...folders, [category]: name }));
      setLibrary(await loadLibraryAssets());
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      onError(translateText(errorMessage(cause), readLanguage()));
    }
  };

  const clearSourceFolder = async (category: LibrarySourceFolderCategory) => {
    try {
      await clearBrowserLibraryFolder(category);
      setSourceFolders((folders) => {
        const next = { ...folders };
        delete next[category];
        return next;
      });
      setLibrary(await loadLibraryAssets());
    } catch (cause) {
      onError(translateText(errorMessage(cause), readLanguage()));
    }
  };

  const refreshSourceFolders = async () => {
    try {
      setLibrary(await loadLibraryAssets());
    } catch (cause) {
      onError(translateText(errorMessage(cause), readLanguage()));
      throw cause;
    }
  };

  const fileInputs = (
    <>
      <input
        ref={fileInput}
        type="file"
        multiple
        accept={
          target.current === "button" ||
          isImageOnlyTarget(target.current)
            ? ".png,.jpg,.jpeg,.webp"
            : ASSET_UPLOAD_ACCEPT
        }
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          void uploadFiles(files, target.current);
        }}
      />
      <input
        ref={directFileInput}
        type="file"
        data-media-target="direct"
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          void uploadFiles(files, target.current);
        }}
      />
      <input
        ref={backdropFileInput}
        type="file"
        accept={BACKDROP_MEDIA_ACCEPT}
        data-media-target="backdrop"
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          void uploadFiles(files, "backdrop");
        }}
      />
    </>
  );
  const elements = library ? (
    <LibraryAssetPicker
      inline
      sessionImportedAssetIds={sessionImportedAssetIds}
      onRemoveFromSession={(asset) => {
        SESSION_IMPORTED_ASSET_IDS.delete(asset.id);
        setSessionImportedAssetIds(new Set(SESSION_IMPORTED_ASSET_IDS));
      }}
      title={
        target.current === "backdrop"
          ? t("sceneWorkbench.chooseBackground")
          : target.current === "button"
            ? t("playableWorkbench.chooseButtonImage")
            : target.current === "button-pressed"
              ? t("playableWorkbench.chooseButtonPressedStateImage")
              : target.current === "motion-ring"
                ? t("playableWorkbench.chooseProgressRingImageWithArticle")
                : target.current === "motion-bar"
                  ? translateText("Choose a progress bar image", readLanguage())
                  : target.current === "motion-swipe"
                    ? t("playableWorkbench.chooseSwipeRailImage")
                    : target.current === "motion-swipe-thumb"
                      ? t("playableWorkbench.chooseSwipeThumbImage")
                    : target.current === "motion-base"
                      ? translateText("Choose a button base image", readLanguage())
                      : target.current === "motion-pressed"
                        ? translateText("Choose a pressed-state image", readLanguage())
                        : translateText("Add reference video/image", readLanguage())
      }
      categoryFilter={category}
      uploadLabel={t(
        uploading ? "assetCanvas.importing" : "playableWorkbench.import",
      )}
      viewMode={pickerView}
      onViewModeChange={setPickerView}
      sourceFolders={sourceFolders}
      onChooseSourceFolder={(folderCategory) => void chooseSourceFolder(folderCategory)}
      onClearSourceFolder={(folderCategory) => void clearSourceFolder(folderCategory)}
      onRefreshSourceFolders={refreshSourceFolders}
      assets={library.filter((asset) => {
        const type = playableAssetType(asset.mediaType);
        return type === "image" || type === "video" || type === "audio";
      })}
      uploading={uploading}
      onUpload={
        category === "custom" ? () => fileInput.current?.click() : undefined
      }
      onClose={() => setLibrary(undefined)}
      onSelect={(asset) => {
        setLibrary(undefined);
        use(asset);
      }}
    />
  ) : null;

  const navigation = library ? (
    <nav
      className="playable-preview-library-tabs"
      role="tablist"
      aria-label={translateText("Asset categories", readLanguage())}
      aria-orientation="vertical"
      onKeyDown={(event) => {
        if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        const currentIndex = categories.findIndex(({ id }) => id === category);
        const direction = event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1;
        const next = categories[(currentIndex + direction + categories.length) % categories.length]!;
        setCategory(next.id);
        event.currentTarget.querySelector<HTMLButtonElement>(`[data-picker-category="${next.id}"]`)?.focus();
      }}
    >
      {categories.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          id={`story-picker-tab-${id}`}
          data-picker-category={id}
          type="button"
          role="tab"
          aria-selected={category === id}
          aria-controls="story-video-picker-list"
          onClick={() => setCategory(id)}
        >
          <Icon size={17} aria-hidden="true" />
          <span>{translateText(label, readLanguage())}</span>
        </button>
      ))}
    </nav>
  ) : null;

  return {
    uploading,
    uploadPercent,
    fileInputs,
    elements,
    navigation,
    isOpen: Boolean(library),
    /** Opens a local file picker for direct asset targets and the Library for others. */
    choose,
  };
}

export function defaultPickerCategory(
  target: MediaTarget,
): "video" | "image" | "custom" {
  if (isImageOnlyTarget(target)) return "custom";
  return target === "backdrop" ? "video" : "image";
}

function isImageOnlyTarget(target: MediaTarget): boolean {
  return target === "button" ||
    target === "button-pressed" ||
    target === "motion-ring" ||
    target === "motion-bar" ||
    target === "motion-swipe" ||
    target === "motion-swipe-thumb" ||
    target === "motion-base" ||
    target === "motion-pressed";
}

function isDirectFileTarget(target: MediaTarget): boolean {
  return target === "button" ||
    target === "button-pressed";
}

/** Scene media controls in the inspector. */
export function MediaMenu({
  disabled,
  uploading,
  uploadPercent,
  canSetBackdrop,
  canRemoveBackdrop,
  onChoose,
  onRemoveBackdrop,
}: {
  disabled?: boolean;
  uploading: boolean;
  uploadPercent?: number;
  canSetBackdrop: boolean;
  canRemoveBackdrop: boolean;
  onChoose: (to: MediaTarget) => void;
  onRemoveBackdrop: () => void;
}) {
  const language = readLanguage();
  const unavailable = disabled || uploading;
  const choose = (to: MediaTarget) => () => {
    onChoose(to);
  };

  return (
    <details
      className="playable-preview-media"
      aria-label={translateText("Scene settings")}
      open
    >
      <summary>
        {uploading ? <LoaderCircle className="spin" size={13} /> : null}
        {translateText("Scene settings", language)}
      </summary>
      <div className="playable-preview-popover is-media" role="group">
        <div className="playable-preview-media-group">
          <div className="playable-preview-media-group-title">
            {t("playableWorkbench.backgroundVideoSettings")}
          </div>
          <button
            type="button"
            disabled={unavailable || !canSetBackdrop}
            title={
              canSetBackdrop
                ? translateText("Show it behind this Scene", language)
                : translateText(
                    "This Scene has no background to set; add it to the chat instead",
                    language,
                  )
            }
            onClick={choose("backdrop")}
          >
            <Image size={13} />
            <span>{uploadPercent !== undefined
              ? uploadPercent === 100 ? t("playableWorkbench.savingVideo") : t("playableWorkbench.uploadingVideo", { percent: uploadPercent })
              : t("playableWorkbench.addVideoImage")}</span>
          </button>
          {canRemoveBackdrop ? (
            <button
              type="button"
              disabled={unavailable}
              title={t("playableWorkbench.removeSceneBackground")}
              onClick={onRemoveBackdrop}
            >
              <ImageOff size={13} />
              <span>{translateText("Remove background", language)}</span>
            </button>
          ) : null}
        </div>
      </div>
    </details>
  );
}

/** Shows short messages over the preview; each fades after a few seconds. */
function usePreviewToasts() {
  const [toasts, setToasts] = useState<PreviewToast[]>([]);
  const nextId = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);
  const show = useCallback(
    (toast: Omit<PreviewToast, "id">) => {
      const id = nextId.current++;
      setToasts((current) =>
        [...current, { ...toast, id }].slice(-TOAST_LIMIT),
      );
      timers.current.set(
        id,
        setTimeout(
          () => dismiss(id),
          toast.targetNodeId || toast.tone === "error"
            ? TOAST_LONG_MS
            : TOAST_MS,
        ),
      );
    },
    [dismiss],
  );

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  return { toasts, show, dismiss };
}

const TOAST_ICONS: Record<PreviewToast["tone"], IconComponent> = {
  info: ArrowRight,
  warning: InfoCircle,
  error: InfoCircle,
};

/**
 * The top of the preview: the Scene's errors, which stay until they are gone,
 * then what the preview did instead of navigating.
 */
function PreviewToasts({
  errors,
  toasts,
  onRetry,
  onFix,
  onOpenNode,
  onDismiss,
}: {
  errors: readonly string[];
  toasts: readonly PreviewToast[];
  onRetry?: () => void;
  onFix: () => void;
  onOpenNode: (nodeId: string) => void;
  onDismiss: (id: number) => void;
}) {
  return (
    <div
      className="playable-preview-toasts"
      aria-live="polite"
      aria-label={translateText("What happened in the preview")}
    >
      {errors.length ? (
        <p className="playable-preview-toast is-error" role="alert">
          <InfoCircle size={12} />
          <span title={errors.join("\n")}>
            {errors[0]}
            {errors.length > 1
              ? t("sceneWorkbench.moreErrors", { count: errors.length - 1 })
              : ""}
          </span>
          {onRetry ? (
            <button type="button" onClick={onRetry}>{t("common.retry")}</button>
          ) : (
            <button type="button" title={translateText("Ask the AI to fix this")} onClick={onFix}>
              {translateText("Fix")}
            </button>
          )}
        </p>
      ) : null}
      {toasts.map((toast) => {
        const Icon = TOAST_ICONS[toast.tone];
        return (
          <p
            key={toast.id}
            className={`playable-preview-toast is-${toast.tone}`}
            role={toast.tone === "error" ? "alert" : undefined}
          >
            <Icon size={12} />
            <span title={toast.text}>{toast.text}</span>
            {toast.targetNodeId ? (
              <button
                type="button"
                onClick={() => {
                  onDismiss(toast.id);
                  onOpenNode(toast.targetNodeId!);
                }}
              >
                {translateText("Open")}
              </button>
            ) : null}
            <button
              type="button"
              className="playable-preview-toast-close"
              aria-label={translateText("Dismiss")}
              onClick={() => onDismiss(toast.id)}
            >
              <X size={11} />
            </button>
          </p>
        );
      })}
    </div>
  );
}

/**
 * What one navigation report says. The author just used the Exit, so the
 * message only names where the game would go.
 */
function reportToast(
  graph: NodeGraph,
  report: NodeRuntimeSnapshot["reports"][number],
): Omit<PreviewToast, "id"> {
  if (!report.targetNodeId) {
    return {
      tone: "warning",
      text:
        report.kind === "back"
          ? t("sceneWorkbench.nowhereBack")
          : t("sceneWorkbench.opensNothing"),
    };
  }
  const title =
    playableNodeById(graph, report.targetNodeId)?.title ?? report.targetNodeId;
  const text =
    report.kind === "back"
      ? t("sceneWorkbench.wouldBack", { title })
      : report.kind === "restart"
        ? t("sceneWorkbench.wouldRestart", { title })
        : report.kind === "continue"
          ? t("sceneWorkbench.wouldContinue", { title })
          : t("sceneWorkbench.wouldOpen", { title });
  return { tone: "info", text, targetNodeId: report.targetNodeId };
}

/**
 * What is wrong in this Scene: the build error, project issues, and errors in
 * the preview, each once. Exits that go nowhere show on the canvas instead.
 */
function previewErrors(
  graph: NodeGraph,
  node: PlayableNode,
  issues: readonly PlayableProjectValidationIssue[],
  buildError: string | undefined,
  snapshot: NodeRuntimeSnapshot | undefined,
  diagnostics: readonly { message: string }[],
): string[] {
  const titleOf = (nodeId: string) =>
    playableNodeById(graph, nodeId)?.title ?? nodeId;
  return [
    ...new Set([
      ...(buildError ? [buildError] : []),
      ...issues.map((issue) => issue.message),
      ...(snapshot?.errors ?? []).map((error) =>
        error.nodeId && error.nodeId !== node.id
          ? `${titleOf(error.nodeId)}: ${error.message}`
          : error.message,
      ),
      ...diagnostics.map((diagnostic) => diagnostic.message),
    ]),
  ];
}

/** The chat request behind Fix. */
function fixErrorsRequest(title: string, errors: readonly string[]): string {
  const one = errors.length === 1;
  return `The preview of ${title} shows ${one ? "this error" : "these errors"}:\n${errors.map((error) => `- ${error}`).join("\n")}\nFix ${one ? "it" : "them"}.`;
}

/**
 * Loads the open Scene and its assets. A rebuild with identical output keeps
 * the running preview; switching Scenes must never mount the previous surface.
 */
export function usePlayablePreviewRuntime(
  projectId: string,
  nodeId: string,
  revision: number,
  skipNextRevision?: { current: number },
  forceRefresh = 0,
  sharedAssetCache?: Map<string, Blob>,
): PreviewRuntime {
  const [runtime, setRuntime] = useState<
    PreviewRuntime & { projectId: string; nodeId: string }
  >();
  const runtimeKey = useRef<string | undefined>(undefined);
  const assetCache = useMemo(() => sharedAssetCache ?? new Map<string, Blob>(), [projectId, sharedAssetCache]);
  const lastRevision = useRef({ projectId, nodeId, revision });
  const lastForcedRefresh = useRef(forceRefresh);

  useEffect(() => {
    const previous = lastRevision.current;
    const sameScene = previous.projectId === projectId && previous.nodeId === nodeId;
    if (!sameScene) {
      runtimeKey.current = undefined;
      if (skipNextRevision) skipNextRevision.current = 0;
    }
    const revisionDelta = sameScene ? Math.max(0, revision - previous.revision) : 0;
    lastRevision.current = { projectId, nodeId, revision };
    // Never skip the first runtime load: an edit can finish while that load is
    // still in flight, and skipping its replacement would leave the preview empty.
    const canKeepRunningPreview = runtimeKey.current !== undefined;
    const forced = lastForcedRefresh.current !== forceRefresh;
    lastForcedRefresh.current = forceRefresh;
    if (forced && skipNextRevision) skipNextRevision.current = 0;
    if (!forced && skipNextRevision && revisionDelta > 0 && skipNextRevision.current > 0) {
      const skippedRevisions = Math.min(
        revisionDelta,
        skipNextRevision.current,
      );
      skipNextRevision.current -= skippedRevisions;
      if (canKeepRunningPreview && skippedRevisions === revisionDelta) return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    setRuntime((current) => current?.disconnected ? { ...current, error: undefined, disconnected: false } : current);
    void getPlayableNodePreview(projectId, nodeId, signal)
      .then(async (result) => {
        if (signal.aborted) return;
        if (!result.available)
          throw new Error(t("sceneWorkbench.noScenes"));
        const { definition } = result;
        const selectedNode = playableNodeById(definition.graph, nodeId);
        if (!selectedNode || !definition.compiled.nodes[nodeId])
          throw new Error(t("assetCanvas.missingNode"));
        const scene = definition.compiled.nodes[nodeId];
        const loadAssets = async (assetIds: readonly string[], signal: AbortSignal) => ({
          assets: await loadPlayableAssets(projectId, definition.graph, assetCache, assetIds, signal, scene),
        });
        // Only the backdrop streams. Keep local upload Files in the existing
        // cache and don't wait for a remote movie before unlocking the tools.
        const video = previewVideo(definition, nodeId, assetCache);
        const assets = await loadPlayableAssets(
          projectId,
          definition.graph,
          assetCache,
          selectedNode.assets.filter(id => id !== video?.id),
          signal,
          scene,
        );
        if (signal.aborted) return;
        const key = playableRuntimeKey(definition);
        const keepAssets = key === runtimeKey.current;
        runtimeKey.current = key;
        setRuntime((current) => ({
          projectId,
          nodeId,
          definition,
          video,
          loadAssets,
          refreshToken: forceRefresh,
          assets: keepAssets ? { ...current?.assets, ...assets } : assets,
        }));
      })
      .catch((cause) => {
        if (!signal.aborted)
          setRuntime((current) => ({
            ...(current?.projectId === projectId && current.nodeId === nodeId ? current : {}),
            projectId,
            nodeId,
            error: errorMessage(cause),
            disconnected: cause instanceof ApiError && cause.code === "runtime_unavailable",
          }));
      });
    return () => controller.abort();
  }, [projectId, nodeId, revision, skipNextRevision, assetCache, forceRefresh]);

  return runtime?.projectId === projectId && runtime.nodeId === nodeId ? runtime : {};
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
