import { workspaceStorageKey } from "./local-tenant-session.js";
import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Diskette,
  Download,
  FileText,
  Film,
  GitBranch,
  LoaderCircle,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "./icons.js";
import {
  appendPlayableStoryTree,
  diffPlayableStoryTrees,
  disambiguatePlayableStoryTreeEpisodeTitles,
  findNewPlayableScreenplayDuplicates,
  normalizePlayableStoryTreeSceneTitles,
  playableStoryTreeSections,
  playableStoryTreeScreenplayText,
  parseScreenplayText,
  playableStoryTreeCanvasStatus,
  reconcilePlayableStoryTree,
  replaceEmptyPlayableStoryTree,
  playableStoryTreeSectionIsEnding,
  parsePlayableStoryTreeBeats,
  removePlayableStoryTreeChapter,
  removePlayableStoryTreeEpisode,
  removePlayableStoryTreeSection,
  type PlayableStoryTree,
  type PlayableScreenplayDraft,
  type PlayableScreenplayDraftMode,
  type PlayableStoryTreeCanvasEdge,
  type PlayableStoryTreeCanvasStatus,
  type PlayableStoryTreeChapter,
  type PlayableStoryTreeDiff,
  type PlayableStoryTreeEpisode,
  type PlayableStoryTreeSection,
  type PlayableStoryTreeWarning,
  type ParsedPlayableStoryTree,
} from "../shared/playable-story-tree.js";
import type { RankedPlayableStoryVideo } from "../shared/playable-story-video-match.js";
import type { AgentModelRef } from "../shared/contracts.js";
import {
  assignPlayableStoryTreeVideos,
  exportPlayableStoryTreeWord,
  getPlayableStoryCreationMaterials,
  getPlayableStoryTree,
  savePlayableStoryTree,
  syncPlayableStoryTree,
  writePlayableScreenplaySection,
} from "./api.js";
import { generateCanvasText } from "./canvas-api.js";
import { StoryProductionBoard } from "./story-production-board.js";
import { downloadAssetBlob, loadLibraryAssets } from "./library-assets.js";
import { rankPlayableStoryVideos } from "../shared/playable-story-video-match.js";
import { importPlayableScreenplay } from "./playable-script-import.js";
import {
  PlayableStoryTreeOutline,
} from "./playable-story-tree-outline.js";
import { StoryTreeInlineNameEditor } from "./playable-story-tree-inline-name-editor.js";
import {
  StoryTreePaneVisibilityContext,
  StoryTreePanes,
} from "./story-tree-panes.js";
import { ScreenplayEditor } from "./screenplay-editor.js";
import {
  analyzeScreenplayOverviewChunk,
  combineScreenplayOverviews,
  SCREENPLAY_OVERVIEW_OUTPUT_LIMIT,
  screenplayInteractionExperience,
  screenplayInteractionSummary,
  screenplayOverviewChunks,
  screenplayOverviewFingerprint,
  screenplayOverviewMatchesCurrentSource,
} from "./screenplay-overview.js";
import { language, t } from "./i18n.js";
import type { PlayableStoryCreationResult } from "../shared/playable-story-generation.js";

interface PlayableStoryTreePanelProps {
  projectId: string;
  visible: boolean;
  refreshRevision?: number;
  screenplaySaveId?: string;
  creationId?: string;
  model?: AgentModelRef;
  canvasNodeIds?: readonly string[];
  canvasEndingNodeIds?: readonly string[];
  canvasEdges?: readonly PlayableStoryTreeCanvasEdge[];
  onBeforeSync?: () => Promise<void>;
  continuationChatReady?: boolean;
  onStartScreenplayContinuation?: (episodeCount: number) => void;
  onCanvasSyncComplete?: (mode: "generate" | "update" | "videos") => void;
  onCanvasSyncProgressChange?: (
    mode: "generate" | "update" | "videos" | undefined,
  ) => void;
  onCanvasStatusChange?: (status: PlayableStoryTreeCanvasStatus) => void;
}

type Confirmation = {
  nodeId: string;
  title: string;
  changes: string[];
};

type VideoMatchCandidate = {
  sectionId: string;
  title: string;
  candidates: RankedPlayableStoryVideo[];
};

type VideoMatchReview = {
  candidates: VideoMatchCandidate[];
  addedVideos: number;
  alreadyMatchedVideos: number;
  skippedVideoAssignments: number;
  unmatched: number;
};

function StoryTreePaneToggle({
  action,
}: {
  action: "collapse" | "expand";
}) {
  const paneVisibility = useContext(StoryTreePaneVisibilityContext);
  const isExpand = action === "expand";
  if (isExpand !== paneVisibility.collapsed) return null;

  const label = t(
    paneVisibility.collapsed
      ? "storyTree.expandPanel"
      : "storyTree.collapsePanel",
  );
  const Icon = paneVisibility.collapsed ? ChevronRight : ChevronLeft;
  const toggle = paneVisibility.collapsed
    ? paneVisibility.expand
    : paneVisibility.collapse;

  return (
    <button
      className="story-tree-pane-toggle"
      type="button"
      title={label}
      aria-label={label}
      aria-controls="story-tree-outline-pane"
      aria-expanded={!paneVisibility.collapsed}
      onClick={toggle}
    >
      <Icon size={15} aria-hidden="true" />
    </button>
  );
}

const confirmationChangeKeys = {
  "The linked Scene was deleted from the canvas and will be recreated.":
    "storyTree.confirmSceneRecreated",
  "The Scene title will be updated from the story tree.":
    "storyTree.confirmSceneTitleUpdated",
  "The Scene title was edited on the canvas.":
    "storyTree.confirmSceneTitleEdited",
  "Story-tree scene content will be removed.":
    "storyTree.confirmSceneContentRemoved",
  "Story-tree scene content was edited on the canvas and needs confirmation before removal.":
    "storyTree.confirmSceneContentEdited",
  "The Scene's tree connections will be updated.":
    "storyTree.confirmSceneRoutesUpdated",
  "In-scene operations and branching exits will be distinguished.":
    "storyTree.confirmSceneOperationsUpdated",
  "Tree-managed connections were edited on the canvas.":
    "storyTree.confirmSceneRoutesEdited",
  "A generated story button will be updated.":
    "storyTree.confirmStoryButtonUpdated",
  "A generated story button was edited on the canvas.":
    "storyTree.confirmStoryButtonEdited",
  "The Scene's affection settings were edited on the canvas.":
    "storyTree.confirmAffectionSettingsEdited",
  "Story-tree affection rules will be updated.":
    "storyTree.confirmAffectionRulesUpdated",
  "The story entry Scene will be updated.":
    "storyTree.confirmEntrySceneUpdated",
  "The Main menu Start Exit will be connected to the first story Scene.":
    "storyTree.confirmMenuStartRouteUpdated",
} as const;

const screenplayEvidenceThemes = [
  { id: "world", label: "storyTree.overviewEvidenceWorld" },
  { id: "characters", label: "storyTree.overviewEvidenceCharacters" },
  { id: "conflicts", label: "storyTree.overviewEvidenceConflicts" },
  { id: "plot", label: "storyTree.overviewEvidencePlot" },
  { id: "turning", label: "storyTree.overviewEvidenceTurning" },
  { id: "clues", label: "storyTree.overviewEvidenceClues" },
  { id: "other", label: "storyTree.overviewEvidenceOther" },
] as const;

export function PlayableStoryTreePanel({
  projectId,
  visible,
  refreshRevision = 0,
  screenplaySaveId,
  creationId,
  model,
  canvasNodeIds,
  canvasEndingNodeIds,
  canvasEdges,
  onBeforeSync,
  continuationChatReady = false,
  onStartScreenplayContinuation,
  onCanvasSyncComplete,
  onCanvasSyncProgressChange,
  onCanvasStatusChange,
}: PlayableStoryTreePanelProps) {
  const [tree, setTree] = useState<PlayableStoryTree>();
  const [revision, setRevision] = useState<string>();
  const [selectedSectionId, setSelectedSectionId] = useState<string>();
  const [editingSectionId, setEditingSectionId] = useState<string>();
  const [openItems, setOpenItems] = useState<Set<string>>(new Set());
  const [diff, setDiff] = useState<PlayableStoryTreeDiff>();
  const [pendingImport, setPendingImport] = useState<ParsedPlayableStoryTree>();
  const [pendingScreenplayDraft, updatePendingDraft] =
    useState<PlayableScreenplayDraft>();
  const draftKey = workspaceStorageKey(`screenplay-section-draft:${projectId}`);
  function setPendingScreenplayDraft(draft?: PlayableScreenplayDraft) {
    updatePendingDraft(draft);
    try {
      if (draft) localStorage.setItem(draftKey, JSON.stringify(draft));
      else localStorage.removeItem(draftKey);
    } catch {
      if (draft) setError(t("storyTree.screenplayDraftStorageUnavailable"));
    }
  }
  const [warnings, setWarnings] = useState<PlayableStoryTreeWarning[]>([]);
  const [confirmations, setConfirmations] = useState<Confirmation[]>([]);
  const [videoMatchReview, setVideoMatchReview] =
    useState<VideoMatchReview>();
  const [selectedVideoIds, setSelectedVideoIds] =
    useState<Record<string, string>>({});
  const [pendingSyncMode, setPendingSyncMode] = useState<"generate" | "update">(
    "update",
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [screenplayAnalysisBusy, setScreenplayAnalysisBusy] = useState(false);
  const [screenplayPage, setScreenplayPage] = useState<"script" | "analysis">("script");
  const [videoMatchBusy, setVideoMatchBusy] = useState(false);
  const [creationReview, setCreationReview] =
    useState<Pick<PlayableStoryCreationResult, "materials" | "savedFiles">>();
  const [dirty, setDirty] = useState(false);
  const [fullScreenplayEditorOpen, setFullScreenplayEditorOpen] = useState(false);
  const [screenplayDraftPending, setScreenplayDraftPending] = useState(false);
  const [screenplaySyncSuggested, setScreenplaySyncSuggested] = useState(false);
  const [operation, setOperation] = useState<"chapters" | "tree">("chapters");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [screenplayDownloadMenuOpen, setScreenplayDownloadMenuOpen] =
    useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const screenplayDownloadMenuRef = useRef<HTMLDivElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const handledRefreshRevision = useRef(refreshRevision);
  const lastScreenplaySave = useRef(screenplaySaveId);
  const automaticAnalysisAttempt = useRef("");
  const warningFocusSequence = useRef(0);
  const chapterElements = useRef(new Map<string, HTMLDetailsElement>());
  const [warningFocusRequest, setWarningFocusRequest] = useState<{
    sequence: number;
    chapterId: string;
  }>();
  const existingCanvasNodeIds = useMemo(
    () => (canvasNodeIds ? new Set(canvasNodeIds) : undefined),
    [canvasNodeIds],
  );
  const endingCanvasNodeIds = useMemo(
    () => new Set(canvasEndingNodeIds ?? []),
    [canvasEndingNodeIds],
  );

  const allSections = useMemo(
    () => (tree ? playableStoryTreeSections(tree) : []),
    [tree],
  );
  const sections = useMemo(
    () => allSections.filter((section) => !section.sourceRemoved),
    [allSections],
  );
  const interactions = useMemo(() => {
    if (!tree || screenplayPage !== "analysis") return undefined;
    const summary = screenplayInteractionSummary(tree);
    const names = (types: typeof summary.types) => types.map((type) => t(`storyTree.interactions.${type}`))
      .join(language === "zh-CN" ? "、" : ", ") || t("storyTree.interactions.none");
    return {
      all: names(summary.types),
      episodes: summary.episodes.map((episode) => ({ ...episode, names: names(episode.types) })),
    };
  }, [tree, screenplayPage]);
  const finalActiveSectionId = sections.at(-1)?.id;
  const removedSections = useMemo(
    () => allSections.filter((section) => section.sourceRemoved),
    [allSections],
  );
  const pendingNodeSections = useMemo(
    () =>
      tree?.chapters.flatMap((chapter) =>
        chapter.episodes.flatMap((episode) =>
          episode.sections
            .filter(
              (section) =>
                !section.sourceRemoved &&
                (!section.canvasNodeId ||
                  (existingCanvasNodeIds &&
                    !existingCanvasNodeIds.has(section.canvasNodeId))),
            )
            .map((section) => ({
              section,
              chapterTitle: chapter.title,
              episodeTitle: episode.title,
            })),
        ),
      ) ?? [],
    [existingCanvasNodeIds, tree],
  );

  useEffect(() => {
    if (!screenplayDownloadMenuOpen) return;
    const close = (event: MouseEvent) => {
      if (
        !screenplayDownloadMenuRef.current?.contains(event.target as Node)
      ) {
        setScreenplayDownloadMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setScreenplayDownloadMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [screenplayDownloadMenuOpen]);

  useEffect(() => {
    if (tree)
      onCanvasStatusChange?.(
        playableStoryTreeCanvasStatus(tree, existingCanvasNodeIds),
      );
  }, [tree, existingCanvasNodeIds, onCanvasStatusChange]);

  useEffect(() => {
    let disposed = false;
    setLoading(true);
    updatePendingDraft(undefined);
    setPendingImport(undefined);
    setScreenplaySyncSuggested(false);
    setError("");
    setNotice("");
    void getPlayableStoryTree(projectId)
      .then((detail) => {
        if (disposed) return;
        const normalized = detail.tree
          ? normalizePlayableStoryTreeSceneTitles(detail.tree)
          : undefined;
        const loadedTree = normalized?.tree ?? emptyTree();
        setTree(loadedTree);
        setRevision(detail.revision);
        setDirty(normalized?.changed ?? false);
        if (normalized?.changed) {
          setNotice(t("storyTree.duplicateSceneNamesNormalized"));
        }
        setSelectedSectionId(undefined);
        setEditingSectionId(undefined);
        try {
          const cached: PlayableScreenplayDraft | null = JSON.parse(localStorage.getItem(draftKey) ?? "null");
          const section = playableStoryTreeSections(loadedTree).find(s => s.id === cached?.sectionId && !s.sourceRemoved);
          if (cached && section && cached.baseScriptText === section.scriptText &&
            typeof cached.scriptText === "string" && Array.isArray(cached.beats)) {
            updatePendingDraft(cached);
            setSelectedSectionId(section.id);
            setEditingSectionId(section.id);
            setNotice(t("storyTree.restoredSectionDraft", { name: section.title }));
          } else if (cached) localStorage.removeItem(draftKey);
        } catch { /* Unavailable browser storage must not prevent opening a project. */ }
        setOpenItems(openAllStoryTreeItems(loadedTree));
      })
      .catch((cause) => {
        if (!disposed) setError(errorText(cause));
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [projectId]);

  useEffect(() => {
    if (lastScreenplaySave.current === screenplaySaveId) return;
    lastScreenplaySave.current = screenplaySaveId;
    if (screenplaySaveId && !dirty && !screenplayDraftPending && !pendingScreenplayDraft) setScreenplayPage("script");
  }, [screenplaySaveId, dirty, screenplayDraftPending, pendingScreenplayDraft]);

  useEffect(() => {
    if (handledRefreshRevision.current === refreshRevision) return;
    if (dirty || busy || pendingScreenplayDraft) return;
    handledRefreshRevision.current = refreshRevision;

    let disposed = false;
    setError("");
    void getPlayableStoryTree(projectId)
      .then((detail) => {
        if (disposed) return;
        const normalized = detail.tree
          ? normalizePlayableStoryTreeSceneTitles(detail.tree)
          : undefined;
        const loadedTree = normalized?.tree ?? emptyTree();
        setTree(loadedTree);
        setRevision(detail.revision);
        setDirty(normalized?.changed ?? false);
        setPendingScreenplayDraft(undefined);
        setScreenplaySyncSuggested(false);
        setConfirmations([]);
        setVideoMatchReview(undefined);
        setSelectedVideoIds({});
        setSelectedSectionId(undefined);
        setOpenItems(openAllStoryTreeItems(loadedTree));
        setEditingSectionId(undefined);
        if (normalized?.changed) {
          setNotice(t("storyTree.duplicateSceneNamesNormalized"));
        }
      })
      .catch((cause) => {
        if (!disposed) setError(errorText(cause));
      });
    return () => {
      disposed = true;
    };
  }, [projectId, refreshRevision, dirty, busy, pendingScreenplayDraft]);

  useEffect(() => {
    if (!creationId) return;
    let disposed = false;
    void getPlayableStoryCreationMaterials(projectId, creationId)
      .then((review) => {
        if (!disposed) setCreationReview(review);
      })
      .catch((cause) => {
        if (!disposed) setError(errorText(cause));
      });
    return () => {
      disposed = true;
    };
  }, [projectId, creationId]);

  useEffect(() => {
    if (
      !tree ||
      !selectedSectionId ||
      sections.some((section) => section.id === selectedSectionId)
    )
      return;
    setSelectedSectionId(sections[0]?.id);
  }, [sections, selectedSectionId, tree]);

  useEffect(() => {
    if (
      editingSectionId &&
      !sections.some((section) => section.id === editingSectionId)
    ) {
      setEditingSectionId(undefined);
    }
  }, [editingSectionId, sections]);

  useEffect(() => {
    if (!warningFocusRequest) return;
    chapterElements.current
      .get(warningFocusRequest.chapterId)
      ?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, [openItems, warningFocusRequest]);

  function updateTree(
    change: (current: PlayableStoryTree) => PlayableStoryTree,
  ): void {
    setPendingScreenplayDraft(undefined);
    setTree((current) => {
      if (!current) return current;
      const next = change(current);
      if (!next.overview && !next.overviewDraft) return next;
      const withoutAnalysis = { ...next };
      delete withoutAnalysis.overview;
      delete withoutAnalysis.overviewDraft;
      return withoutAnalysis;
    });
    setDirty(true);
    setConfirmations([]);
    setVideoMatchReview(undefined);
    setSelectedVideoIds({});
    setOperation("chapters");
    setNotice("");
    setError("");
  }

  async function importFile(file?: File): Promise<void> {
    if (!file) return;
    setBusy(true);
    setOperation("chapters");
    setError("");
    setNotice("");
    setDiff(undefined);
    try {
      const parsed = await importPlayableScreenplay(file);
      setWarnings(parsed.warnings);
      if (parsed.warnings.includes("no-scenes")) {
        throw new Error(t("storyTree.warningNoScenes"));
      }
      if (tree && playableStoryTreeSections(tree).some((section) => !section.sourceRemoved)) {
        setPendingImport(parsed);
        return;
      }
      await applyImport(parsed, "initial");
    } catch (cause) {
      setNotice("");
      setError(errorText(cause));
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function applyImport(
    parsed: ParsedPlayableStoryTree,
    mode: "initial" | "append" | "update",
  ): Promise<void> {
    setPendingImport(undefined);
    setBusy(true);
    setError("");
    try {
      let importedTree: PlayableStoryTree;
      let importedNotice: string;
      if (tree && mode === "append") {
        const result = appendPlayableStoryTree(tree, parsed.tree);
        if (!result.ok) {
          const errorKey = {
            "episode-conflict": "storyTree.importEpisodeConflict",
            "chapter-order-conflict": "storyTree.importChapterOrderConflict",
            "episode-order-conflict": "storyTree.importChapterOrderConflict",
            "scene-limit": "storyTree.importSceneLimit",
            "invalid-tree": "storyTree.screenplayInvalid",
          } as const;
          throw new Error(t(errorKey[result.error]));
        }
        importedTree = result.tree;
        setDiff(result.diff);
        importedNotice = t("storyTree.importAppended");
      } else if (tree && mode === "update") {
        const reconciled = reconcilePlayableStoryTree(tree, parsed.tree);
        importedTree = reconciled.tree;
        setDiff(reconciled.diff);
        importedNotice = t("storyTree.importMerged");
      } else {
        importedTree = tree ? replaceEmptyPlayableStoryTree(tree, parsed.tree) : parsed.tree;
        importedNotice = t("storyTree.importComplete");
      }
      setSelectedSectionId(undefined);
      setOpenItems(openAllStoryTreeItems(importedTree));
      setEditingSectionId(undefined);
      setTree(importedTree);
      setDirty(true);
      if (revision === undefined) {
        throw new Error(t("storyTree.saveUnavailable"));
      }
      const saved = await savePlayableStoryTree(projectId, importedTree, revision);
      setTree(saved.tree);
      setRevision(saved.revision);
      setDirty(false);
      setNotice(importedNotice);
    } catch (cause) {
      setNotice("");
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  async function saveTree(): Promise<void> {
    if (!tree || revision === undefined || busy) return;
    setBusy(true);
    setError("");
    try {
      const saved = await savePlayableStoryTree(projectId, tree, revision);
      setTree(saved.tree);
      setRevision(saved.revision);
      setDirty(false);
      setDiff(undefined);
      setConfirmations([]);
      setNotice(t("storyTree.saved"));
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  async function commitFullScreenplay(
    nextTree: PlayableStoryTree,
    expectedRevision: string,
  ): Promise<string | undefined> {
    setBusy(true);
    setError("");
    try {
      const saved = await savePlayableStoryTree(projectId, nextTree, expectedRevision);
      setTree(saved.tree);
      setRevision(saved.revision);
      setDirty(false);
      setDiff(undefined);
      setScreenplaySyncSuggested(true);
      setNotice("");
      return saved.revision;
    } catch (cause) {
      setError(errorText(cause));
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!visible || !tree || !model || busy || dirty || screenplayDraftPending || revision === undefined || !sections.length) return;
    if (screenplayOverviewMatchesCurrentSource(tree)) return;
    const attempt = `${projectId}:${screenplayOverviewFingerprint(tree)}`;
    if (automaticAnalysisAttempt.current === attempt) return;
    automaticAnalysisAttempt.current = attempt;
    void analyzeScreenplay();
  }, [visible, tree, model, busy, dirty, screenplayDraftPending, revision, projectId, sections.length]);

  async function analyzeScreenplay(): Promise<void> {
    if (!tree || revision === undefined || busy || dirty || screenplayDraftPending || !model) return;
    const chunks = screenplayOverviewChunks(tree);
    if (!chunks.length) {
      setError(t("storyTree.overviewNoSource"));
      return;
    }
    setBusy(true);
    setScreenplayAnalysisBusy(true);
    setOperation("chapters");
    setError("");
    setNotice("");
    const sourceFingerprint = screenplayOverviewFingerprint(tree);
    let workingTree = tree;
    let workingRevision = revision;
    const draft = tree.overviewDraft;
    const reusable = draft?.sourceFingerprint === sourceFingerprint &&
      draft.model?.provider === model.provider && draft.model.id === model.id
      ? new Map(draft.parts.map((part) => [part.id, part]))
      : new Map();
    const parts: NonNullable<PlayableStoryTree["overviewDraft"]>["parts"] = [];
    let pendingChunk: string | undefined;
    let savedProgress = reusable.size > 0;
    try {
      for (const [index, chunk] of chunks.entries()) {
        setNotice(t("storyTree.overviewProgress", { current: index + 1, total: chunks.length }));
        const cached = reusable.get(chunk.id);
        if (cached?.label === chunk.label) {
          parts.push(cached);
          continue;
        }
        pendingChunk = chunk.label;
        const parsed = await analyzeScreenplayOverviewChunk(chunk, sourceFingerprint, async (instruction, reasoning, maxTokens) => {
          if (instruction.length > 12_000 || new TextEncoder().encode(instruction).length > 30_000) {
            throw new Error(t("storyTree.overviewTooLong"));
          }
          return (await generateCanvasText(projectId, instruction, model, reasoning, undefined, undefined, maxTokens)).text;
        });
        parts.push({ id: chunk.id, label: chunk.label, ...parsed });
        pendingChunk = undefined;
        // A revision-checked draft lets a later attempt resume without
        // overwriting screenplay edits made in another browser tab.
        if (chunks.length <= 1_000 && index < chunks.length - 1) {
          const saved = await savePlayableStoryTree(projectId, {
            ...workingTree,
            overviewDraft: { sourceFingerprint, model, status: "running", parts: [...parts] },
          }, workingRevision);
          workingTree = saved.tree;
          workingRevision = saved.revision;
          savedProgress = true;
          setTree(saved.tree);
          setRevision(saved.revision);
        }
      }
      const overview = combineScreenplayOverviews(
        sourceFingerprint,
        parts,
        screenplayInteractionExperience(tree),
      );
      const { overviewDraft: _overviewDraft, ...treeWithoutDraft } = workingTree;
      const saved = await savePlayableStoryTree(
        projectId,
        { ...treeWithoutDraft, overview },
        workingRevision,
      );
      setTree(saved.tree);
      setRevision(saved.revision);
      setDirty(false);
      setNotice(t("storyTree.overviewUpdated"));
    } catch (cause) {
      setNotice("");
      if (pendingChunk && savedProgress && parts.length && chunks.length <= 1_000) {
        try {
          const saved = await savePlayableStoryTree(projectId, {
            ...workingTree,
            overviewDraft: { sourceFingerprint, model, status: "failed", failedChunkLabel: pendingChunk, parts: [...parts] },
          }, workingRevision);
          setTree(saved.tree);
          setRevision(saved.revision);
        } catch {
          // A conflicting edit or network failure must not overwrite the tree.
        }
      }
      const detail = errorText(cause);
      const message = detail === SCREENPLAY_OVERVIEW_OUTPUT_LIMIT
        ? t("storyTree.overviewOutputLimit")
        : detail === "Invalid overview" || detail === "Invalid JSON object"
          ? t("storyTree.overviewInvalidResponse")
          : detail === "The language model returned no text"
            ? t("storyTree.overviewEmptyResponse")
            : detail === "The language model request timed out. Try again."
              ? t("storyTree.overviewTimeout")
              : detail === "The language model request was interrupted. Try again."
                ? t("storyTree.overviewInterrupted")
                : detail === "The language model is rate-limited. Try again later."
                  ? t("storyTree.overviewRateLimited")
                  : detail === "The language model has no available quota."
                    ? t("storyTree.overviewQuota")
                    : detail === "The language model credentials were rejected."
                      ? t("storyTree.overviewCredentials")
                      : detail === "The language model service failed. Try again or choose another model."
                        ? t("storyTree.overviewServiceFailed")
                        : detail;
      setError(`${t("storyTree.overviewFailed")} ${message}${pendingChunk ? ` ${t("storyTree.overviewStoppedAt", { label: pendingChunk })}` : ""}`);
    } finally {
      setBusy(false);
      setScreenplayAnalysisBusy(false);
    }
  }

  function downloadVideoList() {
    const rows = sections.filter(s => !s.sourceRemoved).map(s => [
      `${s.episodeNumber}-${s.sceneNumber}${s.sceneSuffix ?? ""}.mp4`, s.title,
      s.beats.filter(b => b.kind === "plot").map(b => b.text).join("\n"),
      s.beats.filter(b => b.kind === "choice" || b.kind === "operation").map(b => b.text).join("\n"),
      s.kind === "branch" ? t("storyTree.branchBudget") : "",
      s.canvasNodeId ?? "", "",
    ]);
    const csv = [t("storyTree.deliveryColumns").split(","), ...rows].map(row =>
      row.map(value => `"${(/^\s*[=+@-]/u.test(value) ? "'" : "") + value.replaceAll('"', '""')}"`).join(",")).join("\r\n");
    downloadAssetBlob(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }), `${t("storyTree.deliveryList")}.csv`);
  }

  async function downloadScreenplay(format: "word" | "text"): Promise<void> {
    if (!tree || !sections.length) return;
    setOperation("chapters");
    setError("");
    setNotice("");
    try {
      const screenplay = playableStoryTreeScreenplayText(tree);
      const extension = format === "word" ? "docx" : "txt";
      const blob = format === "word"
        ? await exportPlayableStoryTreeWord(projectId, tree)
        : new Blob(["\uFEFF", screenplay], {
            type: "text/plain;charset=utf-8",
          });
      downloadAssetBlob(
        blob,
        `${t("storyTree.screenplayDownloadBaseName")}.${extension}`,
      );
      setNotice(
        t(
          format === "word"
            ? "storyTree.screenplayDownloadWordComplete"
            : "storyTree.screenplayDownloadTextComplete",
        ),
      );
    } catch (cause) {
      setError(errorText(cause));
    }
  }

  async function writeScreenplaySection(
    sectionId: string,
    mode: PlayableScreenplayDraftMode,
    instruction: string,
  ): Promise<void> {
    if (!tree || revision === undefined || busy) return;
    setBusy(true);
    setOperation("chapters");
    setError("");
    setNotice("");
    try {
      const draft = await writePlayableScreenplaySection(
        projectId,
        tree,
        revision,
        sectionId,
        mode,
        instruction,
        model,
      );
      setPendingScreenplayDraft(draft);
      setNotice(
        t("storyTree.screenplayDraftReady", {
          choices: draft.detectedChoices,
          operations: draft.detectedOperations,
        }),
      );
    } catch (cause) {
      const message = errorText(cause);
      setError(
        message === "No language model is configured"
          ? t("storyTree.screenplayWriterNoModel")
          : message === "SCREENPLAY_DUPLICATE_TEXT"
            ? t("storyTree.screenplayDuplicateDraft")
          : message,
      );
    } finally {
      setBusy(false);
    }
  }

  function acceptScreenplayDraft(): void {
    if (!pendingScreenplayDraft || !tree) return;
    const section = playableStoryTreeSections(tree).find(
      (item) => item.id === pendingScreenplayDraft.sectionId,
    );
    if (!section || section.scriptText !== pendingScreenplayDraft.baseScriptText) {
      setPendingScreenplayDraft(undefined);
      setError(t("storyTree.screenplayDraftStale"));
      return;
    }
    if (!patchSection(section.id, {
      scriptText: pendingScreenplayDraft.scriptText,
      beats: pendingScreenplayDraft.beats,
    })) return;
    setNotice(t("storyTree.screenplayDraftAccepted"));
  }

  async function synchronize(
    mode: "generate" | "update",
    confirmOverwrite = false,
  ): Promise<void> {
    if (busy) return;
    setOperation("tree");
    setError("");
    setNotice("");
    if (mode === "generate") {
      if (loading) {
        setNotice(t("storyTree.treeStillLoading"));
        return;
      }
      if (!tree || !sections.length) {
        setNotice(t("storyTree.noScenesToGenerate"));
        return;
      }
      if (!pendingNodeSections.length) {
        setNotice(t("storyTree.noPendingNodes"));
        return;
      }
    }
    if (!tree || revision === undefined) return;
    setBusy(true);
    setPendingSyncMode(mode);
    onCanvasSyncProgressChange?.(mode);
    try {
      await onBeforeSync?.();
      const result = await syncPlayableStoryTree(
        projectId,
        tree,
        revision,
        confirmOverwrite,
        mode,
      );
      if (!result.applied || !result.tree) {
        setConfirmations(result.confirmations);
        setPendingSyncMode(mode);
        if (!result.confirmations.length)
          setNotice(t("storyTree.nothingToConfirm"));
        return;
      }
      setTree(result.tree);
      setRevision(result.revision);
      setScreenplaySyncSuggested(false);
      onCanvasSyncComplete?.(mode);
      setDirty(false);
      setDiff(undefined);
      setConfirmations([]);
      setVideoMatchReview(undefined);
      setSelectedVideoIds({});
      const completion = t(
        mode === "generate"
          ? "storyTree.generateComplete"
          : "storyTree.syncComplete",
        {
          added: result.addedNodes,
          updated: result.updatedNodes,
          pending: result.pendingLinks,
        },
      );
      setNotice(completion);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
      onCanvasSyncProgressChange?.(undefined);
    }
  }

  async function matchVideos(): Promise<void> {
    if (busy) return;
    setOperation("tree");
    setError("");
    setNotice("");
    if (!canMatchVideos) {
      setNotice(t(videoMatchBlockReason || "storyTree.videoMatchNotReady"));
      return;
    }
    if (!tree || revision === undefined) return;

    setBusy(true);
    setVideoMatchBusy(true);
    onCanvasSyncProgressChange?.("videos");
    try {
      await onBeforeSync?.();
      const assets = await loadLibraryAssets(true);
      const videos = assets
        .filter(
          (asset) =>
            asset.mediaType === "video" &&
            asset.purpose !== "reference" &&
            !asset.referenceOnly,
        )
        .map(({ id, name, videoContentSha256 }) => ({ id, name, videoContentSha256 }));
      const assignments: Record<string, string> = {};
      const candidates: VideoMatchCandidate[] = [];
      const proposed = new Map<string, VideoMatchCandidate[]>();
      let unmatched = 0;
      for (const chapter of tree.chapters) {
        for (const episode of chapter.episodes) {
          for (const section of episode.sections) {
            if (section.sourceRemoved) continue;
            const match = rankPlayableStoryVideos(
              {
                chapterTitle: chapter.title,
                episodeTitle: episode.title,
                episodeNumber: section.episodeNumber,
                sceneTitle: section.title,
                sceneNumber: section.sceneNumber,
                sceneSuffix: section.sceneSuffix,
              },
              videos,
            );
            const possible = match.candidates.filter(
              (candidate) => candidate.score >= 90,
            );
            if (match.recommendedAssetId) {
              const group = proposed.get(match.recommendedAssetId) ?? [];
              group.push({ sectionId: section.id, title: `${section.episodeNumber}-${section.sceneNumber}${section.sceneSuffix ?? ""} ${section.title}`, candidates: possible });
              proposed.set(match.recommendedAssetId, group);
              continue;
            }
            if (possible.length) {
              candidates.push({
                sectionId: section.id,
                title: section.title,
                candidates: possible,
              });
            } else {
              unmatched += 1;
            }
          }
        }
      }
      for (const [asset, group] of proposed) {
        if (group.length === 1) assignments[group[0]!.sectionId] = asset;
        else candidates.push(...group);
      }
      const assignmentResult = Object.keys(assignments).length
        ? await assignPlayableStoryTreeVideos(projectId, revision, assignments)
        : { addedVideos: 0, alreadyMatchedVideos: 0, skippedVideoAssignments: 0 };
      if (assignmentResult.addedVideos) onCanvasSyncComplete?.("videos");
      const review = {
        candidates,
        addedVideos: assignmentResult.addedVideos,
        alreadyMatchedVideos: assignmentResult.alreadyMatchedVideos ?? 0,
        skippedVideoAssignments: assignmentResult.skippedVideoAssignments - (assignmentResult.alreadyMatchedVideos ?? 0),
        unmatched,
      };
      if (candidates.length) {
        setVideoMatchReview(review);
        setSelectedVideoIds({});
        setNotice(
          t("storyTree.videoMatchReviewReady", {
            added: review.addedVideos,
            existing: review.alreadyMatchedVideos,
            candidates: candidates.length,
            unmatched,
          }),
        );
      } else {
        setVideoMatchReview(undefined);
        setSelectedVideoIds({});
        setNotice(
          t("storyTree.videoMatchComplete", {
            added: review.addedVideos,
            existing: review.alreadyMatchedVideos,
            skipped: review.skippedVideoAssignments,
            unmatched,
          }),
        );
      }
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
      setVideoMatchBusy(false);
      onCanvasSyncProgressChange?.(undefined);
    }
  }

  async function confirmVideoMatches(): Promise<void> {
    if (!tree || revision === undefined || !videoMatchReview || busy) return;
    const assignments = Object.fromEntries(
      Object.entries(selectedVideoIds).filter(([, assetId]) => Boolean(assetId)),
    );
    if (!Object.keys(assignments).length) return;
    setBusy(true);
    setVideoMatchBusy(true);
    setError("");
    onCanvasSyncProgressChange?.("videos");
    try {
      await onBeforeSync?.();
      const result = await assignPlayableStoryTreeVideos(
        projectId,
        revision,
        assignments,
      );
      if (result.addedVideos) onCanvasSyncComplete?.("videos");
      const unresolved = videoMatchReview.candidates.length -
        Object.keys(assignments).length;
      setNotice(
        t("storyTree.videoMatchComplete", {
          added: videoMatchReview.addedVideos + result.addedVideos,
          existing: videoMatchReview.alreadyMatchedVideos + (result.alreadyMatchedVideos ?? 0),
          skipped:
            videoMatchReview.skippedVideoAssignments +
            result.skippedVideoAssignments - (result.alreadyMatchedVideos ?? 0) +
            unresolved,
          unmatched: videoMatchReview.unmatched,
        }),
      );
      setVideoMatchReview(undefined);
      setSelectedVideoIds({});
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
      setVideoMatchBusy(false);
      onCanvasSyncProgressChange?.(undefined);
    }
  }

  function skipVideoMatchCandidates(): void {
    if (!videoMatchReview) return;
    setNotice(
      t("storyTree.videoMatchComplete", {
        added: videoMatchReview.addedVideos,
        existing: videoMatchReview.alreadyMatchedVideos,
        skipped:
          videoMatchReview.skippedVideoAssignments +
          videoMatchReview.candidates.length,
        unmatched: videoMatchReview.unmatched,
      }),
    );
    setVideoMatchReview(undefined);
    setSelectedVideoIds({});
  }

  function patchSection(
    sectionId: string,
    patch: Partial<PlayableStoryTreeSection>,
  ): boolean {
    const currentSection = tree
      ? playableStoryTreeSections(tree).find((section) => section.id === sectionId)
      : undefined;
    if (
      currentSection &&
      Object.hasOwn(patch, "scriptText")
    ) {
      const duplicates = findNewPlayableScreenplayDuplicates(
        currentSection.scriptText,
        patch.scriptText ?? "",
      );
      if (duplicates.length) {
        setOperation("chapters");
        setNotice("");
        setError(
          t("storyTree.screenplayDuplicateText", {
            text: duplicates.join("、"),
          }),
        );
        return false;
      }
    }
    updateTree((current) => ({
      ...current,
      chapters: current.chapters.map((chapter) => ({
        ...chapter,
        episodes: chapter.episodes.map((episode) => {
          if (!episode.sections.some((section) => section.id === sectionId))
            return episode;
          const sections = episode.sections.map((section) => {
            if (section.id !== sectionId) return section;
            const next = { ...section, ...patch };
            if (Object.hasOwn(patch, "scriptText")) {
              next.beats = parsePlayableStoryTreeBeats(
                section.id,
                next.scriptText,
                patch.beats ?? section.beats,
              );
              const affectionChanges = [
                ...(next.affectionChanges ?? []).filter((change) =>
                  next.scriptText.includes(change.sourceText),
                ),
                ...next.beats.flatMap((beat) =>
                  beat.affection && beat.affection.trigger !== "choice"
                    ? [beat.affection]
                    : [],
                ),
              ];
              const uniqueAffectionChanges = [
                ...new Map(
                  affectionChanges.map((change) => [
                    `${change.characterId}\u0000${change.delta}\u0000${change.trigger}\u0000${change.sourceText}`,
                    change,
                  ]),
                ).values(),
              ];
              if (uniqueAffectionChanges.length) {
                next.affectionChanges = uniqueAffectionChanges;
              } else {
                delete next.affectionChanges;
              }
            }
            if (Object.hasOwn(patch, "title")) next.autoTitleBase = undefined;
            return next;
          });
          return disambiguatePlayableStoryTreeEpisodeTitles({
            ...episode,
            sections,
          });
        }),
      })),
    }));
    return true;
  }

  function patchChapter(chapterId: string, title: string): void {
    updateTree((current) => ({
      ...current,
      chapters: current.chapters.map((chapter) =>
        chapter.id === chapterId ? { ...chapter, title } : chapter,
      ),
    }));
  }

  function patchEpisode(
    episodeId: string,
    patch: Partial<PlayableStoryTreeEpisode>,
  ): void {
    updateTree((current) => ({
      ...current,
      chapters: current.chapters.map((chapter) => ({
        ...chapter,
        episodes: chapter.episodes.map((episode) =>
          episode.id === episodeId ? { ...episode, ...patch } : episode,
        ),
      })),
    }));
  }

  function removeChapter(chapterId: string): void {
    if (!tree) return;
    const removedIds = new Set(
      tree.chapters
        .find((chapter) => chapter.id === chapterId)
        ?.episodes.flatMap((episode) =>
          episode.sections.map((section) => section.id),
        ) ?? [],
    );
    updateTree((current) => removePlayableStoryTreeChapter(current, chapterId));
    if (selectedSectionId && removedIds.has(selectedSectionId)) {
      setSelectedSectionId(undefined);
    }
    if (editingSectionId && removedIds.has(editingSectionId)) {
      setEditingSectionId(undefined);
    }
    setOpenItems((current) => {
      const next = new Set(current);
      next.delete(chapterId);
      return next;
    });
  }

  function removeEpisode(chapterId: string, episodeId: string): void {
    if (!tree) return;
    const removedIds = new Set(
      tree.chapters
        .find((chapter) => chapter.id === chapterId)
        ?.episodes.find((episode) => episode.id === episodeId)
        ?.sections.map((section) => section.id) ?? [],
    );
    updateTree((current) =>
      removePlayableStoryTreeEpisode(current, chapterId, episodeId),
    );
    if (selectedSectionId && removedIds.has(selectedSectionId)) {
      setSelectedSectionId(undefined);
    }
    if (editingSectionId && removedIds.has(editingSectionId)) {
      setEditingSectionId(undefined);
    }
    setOpenItems((current) => {
      const next = new Set(current);
      next.delete(episodeId);
      return next;
    });
  }

  function removeSection(
    chapterId: string,
    episodeId: string,
    sectionId: string,
  ): void {
    if (!tree) return;
    updateTree((current) => {
      const updated = removePlayableStoryTreeSection(
        current,
        chapterId,
        episodeId,
        sectionId,
      );
      return {
        ...updated,
        chapters: updated.chapters.map((chapter) => ({
          ...chapter,
          episodes: chapter.episodes.map(
            disambiguatePlayableStoryTreeEpisodeTitles,
          ),
        })),
      };
    });
    if (selectedSectionId === sectionId) setSelectedSectionId(undefined);
    if (editingSectionId === sectionId) setEditingSectionId(undefined);
  }

  function addEpisode(chapterId?: string): void {
    if (!tree) return;
    const targetChapter =
      tree.chapters.find((chapter) => chapter.id === chapterId) ??
      tree.chapters.at(-1);
    if (!targetChapter) return;
    const number = nextEpisodeNumber(tree);
    const episode: PlayableStoryTreeEpisode = {
      id: uniqueId(`${targetChapter.id}-episode-${number}`),
      number,
      title: `第${number}集`,
      sections: [],
    };
    updateTree((current) => ({
      ...current,
      chapters: current.chapters.map((chapter) =>
        chapter.id === targetChapter.id
          ? { ...chapter, episodes: [...chapter.episodes, episode] }
          : chapter,
      ),
    }));
    setSelectedSectionId(undefined);
    setOpenItems(
      (current) => new Set([...current, targetChapter.id, episode.id]),
    );
  }

  function addSection(episodeId?: string): void {
    if (!tree) return;
    const episodes = tree.chapters.flatMap((chapter) => chapter.episodes);
    const target =
      episodes.find((episode) => episode.id === episodeId) ??
      tree.chapters
        .flatMap((chapter) => chapter.episodes)
        .find((episode) =>
          episode.sections.some((section) => !section.sourceRemoved),
        );
    if (!target) return;
    const sceneNumber =
      Math.max(0, ...target.sections.map((section) => section.sceneNumber)) + 1;
    const id = uniqueId(`manual-ep-${target.number}-scene-${sceneNumber}`);
    const title = t("storyTree.newScene");
    const section: PlayableStoryTreeSection = {
      id,
      episodeNumber: target.number,
      sceneNumber,
      title,
      kind: "scene",
      objective: "",
      prerequisite: "",
      beats: [],
      scriptText: "",
      sourceManaged: false,
      sourceSnapshot: { heading: title, body: "", title, beats: [] },
    };
    updateTree((current) => ({
      ...current,
      chapters: current.chapters.map((chapter) => ({
        ...chapter,
        episodes: chapter.episodes.map((episode) => {
          if (episode.id !== target.id) return episode;
          return disambiguatePlayableStoryTreeEpisodeTitles({
            ...episode,
            sections: [...episode.sections, section],
          });
        }),
      })),
    }));
    setSelectedSectionId(id);
    setEditingSectionId(id);
    setOpenItems(
      (current) => new Set([...current, ...findParentIds(tree, target.id)]),
    );
  }

  function restoreSection(sectionId: string): void {
    patchSection(sectionId, { sourceRemoved: false });
    setSelectedSectionId(sectionId);
  }

  function toggleOpen(id: string, open: boolean): void {
    setOpenItems((current) => {
      const next = new Set(current);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function selectStorySection(sectionId: string): void {
    const isSelected = selectedSectionId === sectionId;
    setSelectedSectionId(isSelected ? undefined : sectionId);
    setEditingSectionId(undefined);
  }

  const canvasStatus = tree
    ? playableStoryTreeCanvasStatus(tree, existingCanvasNodeIds)
    : { pendingRemovalNodeIds: [], pendingGenerationCount: 0 };
  const activeSectionIds = new Set(sections.map((section) => section.id));
  const activeLinks =
    tree?.links.filter(
      (link) =>
        activeSectionIds.has(link.fromSectionId) &&
        activeSectionIds.has(link.toSectionId),
    ) ?? [];
  const incomingRouteSectionIds = new Set(
    activeLinks.map((link) => link.toSectionId),
  );
  const outgoingRouteSectionIds = new Set(
    activeLinks.map((link) => link.fromSectionId),
  );
  const hasUnnamedChapter = Boolean(
    tree?.chapters.some(
      (chapter) => !chapter.title.trim() || chapter.title === "待命名篇章",
    ),
  );
  const visibleWarnings: PlayableStoryTreeWarning[] = [
    ...warnings.filter(
      (warning) => warning !== "unnamed-chapter" || hasUnnamedChapter,
    ),
    ...(hasUnnamedChapter && !warnings.includes("unnamed-chapter")
      ? (["unnamed-chapter"] as const)
      : []),
  ];
  const incompleteRouteSectionCount = sections.filter(
    (section, index) =>
      (index > 0 && !incomingRouteSectionIds.has(section.id)) ||
      (!playableStoryTreeSectionIsEnding(
        section,
        endingCanvasNodeIds,
        finalActiveSectionId,
      ) &&
        !outgoingRouteSectionIds.has(section.id)),
  ).length;
  const videoMatchBlockReason:
    | "storyTree.noScenesToGenerate"
    | "storyTree.saveTreeBeforeVideoMatch"
    | "storyTree.reviewScreenplayBeforeVideoMatch"
    | "storyTree.videoMatchNodesPending"
    | "storyTree.videoMatchConfirmNodeChanges"
    | "storyTree.videoMatchRoutesIncomplete"
    | "storyTree.videoMatchNotReady"
    | undefined = !tree || revision === undefined || !sections.length
      ? "storyTree.noScenesToGenerate"
      : dirty
        ? "storyTree.saveTreeBeforeVideoMatch"
        : sections.some((section) => section.sourcePending)
          ? "storyTree.reviewScreenplayBeforeVideoMatch"
          : canvasStatus.pendingGenerationCount
            ? "storyTree.videoMatchNodesPending"
            : confirmations.length
              ? "storyTree.videoMatchConfirmNodeChanges"
              : incompleteRouteSectionCount
                ? "storyTree.videoMatchRoutesIncomplete"
                : undefined;
  const canMatchVideos =
    !loading &&
    !busy &&
    !videoMatchBlockReason &&
    !videoMatchReview;

  function focusWarning(warning: PlayableStoryTreeWarning): void {
    const sequence = warningFocusSequence.current + 1;
    warningFocusSequence.current = sequence;

    if (warning === "no-scenes") {
      importButton.current?.focus();
      importButton.current?.scrollIntoView?.({
        behavior: "smooth",
        block: "nearest",
      });
      return;
    }
    if (!tree) return;

    if (warning === "unnamed-chapter") {
      const chapter = tree.chapters.find(
        (item) => !item.title.trim() || item.title === "待命名篇章",
      );
      if (!chapter) return;
      setOpenItems((current) => new Set([...current, chapter.id]));
      setWarningFocusRequest({ sequence, chapterId: chapter.id });
      return;
    }
  }

  return (
    <section
      className={`story-tree-panel${visible ? "" : " is-hidden"}`}
      aria-label={t("storyTree.title")}
      aria-hidden={!visible}
    >
      {loading ? (
        <div className="story-tree-state">
          <LoaderCircle className="spin" size={16} />
          {t("storyTree.loading")}
        </div>
      ) : error && !tree ? (
        <div className="story-tree-error" role="alert">
          {error}
        </div>
      ) : (
        <StoryTreePanes>
          <section
            className={`story-tree-pane story-tree-chapters-pane${screenplayPage === "analysis" ? " is-analysis-page" : ""}`}
            aria-label={t("storyTree.chapterTab")}
          >
            <header className="story-tree-header">
              <div className="story-tree-page-tabs" role="tablist" aria-label={t("storyTree.chapterTab")}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={screenplayPage === "script"}
                  className={screenplayPage === "script" ? "is-active" : ""}
                  onClick={() => setScreenplayPage("script")}
                >
                  {t("storyTree.chapterTab")}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={screenplayPage === "analysis"}
                  className={screenplayPage === "analysis" ? "is-active" : ""}
                  onClick={() => setScreenplayPage("analysis")}
                >
                  {t("storyTree.screenplayAnalysisTab")}
                </button>
              </div>
              <div className="story-tree-header-actions">
                <span className="story-tree-chapter-count">
                  {tree?.chapters.length ?? 0}
                </span>
                <button
                  ref={importButton}
                  type="button"
                  title={t("storyTree.importScript")}
                  aria-label={t("storyTree.importScript")}
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                >
                  <Upload size={15} />
                </button>
                <input
                  ref={fileInput}
                  className="story-tree-file-input"
                  type="file"
                  accept=".docx,.txt"
                  onChange={(event) =>
                    void importFile(event.currentTarget.files?.[0])
                  }
                />
                <StoryTreePaneToggle action="expand" />
              </div>
            </header>
            {pendingImport ? (
              <div className="story-tree-import-choice" role="dialog"
                aria-label={t("storyTree.importChoiceTitle")}
                onKeyDown={(event) => { if (event.key === "Escape") setPendingImport(undefined); }}>
                <strong>{t("storyTree.importChoiceTitle")}</strong>
                <p>{t("storyTree.importChoiceDescription")}</p>
                <button type="button" autoFocus onClick={() => void applyImport(pendingImport, "append")}>
                  {t("storyTree.importAppend")}
                </button>
                <button type="button" onClick={() => void applyImport(pendingImport, "update")}>
                  {t("storyTree.importUpdate")}
                </button>
                <button type="button" onClick={() => setPendingImport(undefined)}>{t("common.cancel")}</button>
              </div>
            ) : null}
            <div
              className="story-tree-chapter-list"
              aria-label={t("storyTree.chapterTab")}
              hidden={screenplayPage === "analysis"}
            >
              {!tree?.chapters.some(
                (chapter) =>
                  !chapter.episodes.length ||
                  chapter.episodes.some(
                    (episode) =>
                      !episode.sections.length ||
                      episode.sections.some(
                        (section) => !section.sourceRemoved,
                      ),
                  ),
              ) ? (
                null
              ) : (
                tree?.chapters
                  .filter(
                    (chapter) =>
                      !chapter.episodes.length ||
                      chapter.episodes.some(
                        (episode) =>
                          !episode.sections.length ||
                          episode.sections.some(
                            (section) => !section.sourceRemoved,
                          ),
                      ),
                  )
                  .map((chapter) => (
                    <details
                      key={chapter.id}
                      ref={(element) => {
                        if (element)
                          chapterElements.current.set(chapter.id, element);
                        else chapterElements.current.delete(chapter.id);
                      }}
                      open={openItems.has(chapter.id)}
                      onToggle={(event) =>
                        toggleOpen(chapter.id, event.currentTarget.open)
                      }
                    >
                      <summary className="story-tree-chapter-summary">
                        <StoryTreeInlineNameEditor
                          value={chapter.title}
                          displayValue={displayChapterTitle(chapter.title)}
                          afterDisplay={
                            <small
                              className="story-tree-row-count"
                              title={t("storyTree.chapterEpisodeCount", {
                                count: chapter.episodes.filter(
                                  (episode) =>
                                    !episode.sections.length ||
                                    episode.sections.some(
                                      (section) => !section.sourceRemoved,
                                    ),
                                ).length,
                              })}
                            >
                              {
                                chapter.episodes.filter(
                                  (episode) =>
                                    !episode.sections.length ||
                                    episode.sections.some(
                                      (section) => !section.sourceRemoved,
                                    ),
                                ).length
                              }
                            </small>
                          }
                          label={t("storyTree.renameChapter")}
                          disabled={busy}
                          onSave={(title) => patchChapter(chapter.id, title)}
                          editRequest={
                            warningFocusRequest?.chapterId === chapter.id
                              ? warningFocusRequest.sequence
                              : undefined
                          }
                        />
                        <button
                          type="button"
                          className="story-tree-delete-item story-tree-row-delete"
                          title={t("storyTree.removeChapter")}
                          aria-label={t("storyTree.removeChapter")}
                          disabled={busy}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            removeChapter(chapter.id);
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </summary>
                      {chapter.episodes
                        .filter(
                          (episode) =>
                            !episode.sections.length ||
                            episode.sections.some(
                              (section) => !section.sourceRemoved,
                            ),
                        )
                        .map((episode) => (
                          <details
                            className="story-tree-episode"
                            key={episode.id}
                            open={openItems.has(episode.id)}
                            onToggle={(event) =>
                              toggleOpen(episode.id, event.currentTarget.open)
                            }
                          >
                            <summary>
                              <StoryTreeInlineNameEditor
                                value={episode.title}
                                displayValue={
                                  episode.title === `第${episode.number}集`
                                    ? t("storyTree.episodeLabel", {
                                        number: episode.number,
                                      })
                                    : episode.title
                                }
                                afterDisplay={
                                  <>
                                    <small
                                      className="story-tree-row-count"
                                      title={t("storyTree.episodeNodeCount", {
                                        count: episode.sections.filter(
                                          (section) => !section.sourceRemoved,
                                        ).length,
                                      })}
                                    >
                                      {episode.sections.filter(
                                        (section) => !section.sourceRemoved,
                                      ).length}
                                    </small>
                                  </>
                                }
                                label={t("storyTree.renameEpisode")}
                                disabled={busy}
                                onSave={(title) =>
                                  patchEpisode(episode.id, { title })
                                }
                              />
                              <button
                                type="button"
                                className="story-tree-delete-item story-tree-row-delete"
                                title={t("storyTree.removeEpisode")}
                                aria-label={t("storyTree.removeEpisode")}
                                disabled={busy}
                                onClick={(event) => {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  removeEpisode(chapter.id, episode.id);
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            </summary>
                            <div className="story-tree-section-list">
                              {episode.sections
                                .filter((section) => !section.sourceRemoved)
                                .map((section) => (
                                  <div
                                    key={section.id}
                                    className="story-tree-section-entry"
                                    data-scene-id={section.id}
                                  >
                                    <div className="story-tree-section-row">
                                      <StoryTreeInlineNameEditor
                                        value={section.title}
                                        label={t("storyTree.renameScene")}
                                        disabled={busy}
                                        onSave={(title) =>
                                          patchSection(section.id, { title })
                                        }
                                        displayClassName={`story-tree-section-select${section.id === selectedSectionId ? " is-selected" : ""}`}
                                        displayTitle={section.title}
                                        editButtonPlacement="after-name"
                                        displayContent={
                                          <>
                                            <span>{section.title}</span>
                                            {section.sourcePending ? (
                                              <i
                                                aria-label={t(
                                                  "storyTree.needsReview",
                                                )}
                                              />
                                            ) : null}
                                          </>
                                        }
                                        displaySelected={
                                          section.id === selectedSectionId
                                        }
                                        afterDisplay={
                                          <span
                                            className="story-tree-row-count is-spacer"
                                            aria-hidden="true"
                                          />
                                        }
                                        onDisplayClick={() => {
                                          selectStorySection(section.id);
                                        }}
                                      />
                                      <button
                                        type="button"
                                        className="story-tree-screenplay-edit-toggle"
                                        title={t(
                                          editingSectionId === section.id
                                            ? "storyTree.finishScreenplayEdit"
                                            : "storyTree.editScreenplay",
                                        )}
                                        aria-label={t(
                                          editingSectionId === section.id
                                            ? "storyTree.finishScreenplayEdit"
                                            : "storyTree.editScreenplay",
                                        )}
                                        aria-pressed={
                                          editingSectionId === section.id
                                        }
                                        disabled={busy}
                                        onClick={() => {
                                          setSelectedSectionId(section.id);
                                          setEditingSectionId((current) =>
                                            current === section.id
                                              ? undefined
                                              : section.id,
                                          );
                                        }}
                                      >
                                        {editingSectionId === section.id ? (
                                          <Check size={14} aria-hidden="true" />
                                        ) : (
                                          <Pencil size={13} aria-hidden="true" />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        className="story-tree-delete-item story-tree-row-delete"
                                        title={t("storyTree.removeScene")}
                                        aria-label={t("storyTree.removeScene")}
                                        disabled={busy}
                                        onClick={(event) => {
                                          event.preventDefault();
                                          event.stopPropagation();
                                          removeSection(
                                            chapter.id,
                                            episode.id,
                                            section.id,
                                          );
                                        }}
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>
                                    {editingSectionId === section.id ? (
                                      <StoryTreeSectionEditor
                                        section={section}
                                        disabled={busy}
                                        draft={
                                          pendingScreenplayDraft?.sectionId ===
                                          section.id
                                            ? pendingScreenplayDraft
                                            : undefined
                                        }
                                        onWrite={(mode, instruction) =>
                                          void writeScreenplaySection(
                                            section.id,
                                            mode,
                                            instruction,
                                          )
                                        }
                                        onAcceptDraft={acceptScreenplayDraft}
                                        onDiscardDraft={() =>
                                          setPendingScreenplayDraft(undefined)
                                        }
                                        onPatch={(patch) =>
                                          patchSection(section.id, patch)
                                        }
                                      />
                                    ) : (
                                      <StoryTreeScreenplayPreview
                                        section={section}
                                      />
                                    )}
                                  </div>
                                ))}
                              <button
                                className="story-tree-add-inline"
                                type="button"
                                disabled={busy}
                                onClick={() => addSection(episode.id)}
                              >
                                <Plus size={13} />
                                {t("storyTree.addScene")}
                              </button>
                            </div>
                          </details>
                        ))}
                      <button
                        className="story-tree-add-inline"
                        type="button"
                        disabled={busy}
                        onClick={() => addEpisode(chapter.id)}
                      >
                        <Plus size={13} />
                        {t("storyTree.addEpisode")}
                      </button>
                    </details>
                  ))
              )}
              {removedSections.length ? (
                <details className="story-tree-detached-scenes">
                  <summary>
                    <span>{t("storyTree.pendingRemovalsTitle")}</span>
                    <small>{removedSections.length}</small>
                  </summary>
                  {removedSections.map((section) => (
                    <div key={section.id}>
                      <span>{section.title}</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => restoreSection(section.id)}
                      >
                        {t("storyTree.restoreScene")}
                      </button>
                    </div>
                  ))}
                </details>
              ) : null}
              {!sections.length ? (
                <div className="story-tree-empty story-tree-chapter-empty">
                  <p>{t("storyTree.empty")}</p>
                  <div className="story-tree-empty-actions">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => fileInput.current?.click()}
                    >
                      <Upload size={14} />
                      {t("storyTree.importScript")}
                    </button>
                  </div>
                </div>
              ) : null}
              {diff ? (
                <div className="story-tree-diff" role="status">
                  {t("storyTree.diffSummary", {
                    added: diff.added.length,
                    changed: diff.changed.length,
                    unchanged: diff.unchanged.length,
                    removed: diff.removed.length,
                  })}
                  {diff.removed.length ? (
                    <small>{t("storyTree.removedNotDeleted")}</small>
                  ) : null}
                </div>
              ) : null}
              {visibleWarnings.map((warning) => {
                const message = t(
                  warning === "no-scenes"
                    ? "storyTree.warningNoScenes"
                    : "storyTree.warningUnnamedChapter",
                );
                return (
                  <button
                    className="story-tree-warning"
                    key={warning}
                    type="button"
                    title={t("storyTree.warningLocate")}
                    aria-label={`${message} ${t("storyTree.warningLocate")}`}
                    onClick={() => focusWarning(warning)}
                  >
                    {message}
                    <span className="story-tree-warning-action">
                      {t("storyTree.warningLocate")}
                    </span>
                  </button>
                );
              })}
            </div>
            <section
              className={`story-tree-screenplay-tools${screenplayPage !== "analysis" && !fullScreenplayEditorOpen ? " is-empty" : ""}`}
              aria-label={t("storyTree.screenplayAnalysis")}
            >
              {fullScreenplayEditorOpen && tree && revision !== undefined ? (
                <ScreenplayEditor
                  projectId={projectId}
                  tree={tree}
                  revision={revision}
                  busy={busy}
                  treeDirty={dirty}
                  model={model}
                  startMaximized
                  onClose={() => setFullScreenplayEditorOpen(false)}
                  onPendingChange={setScreenplayDraftPending}
                  onCommit={commitFullScreenplay}
                />
              ) : null}
              {interactions?.episodes.length ? (
                <details className="story-tree-interaction-summary">
                  <summary><strong>{t("storyTree.interactions.title")}：</strong>{interactions.all}</summary>
                  <ul>{interactions.episodes.map((episode) => (
                    <li key={episode.id}>{t("storyTree.episodeLabel", { number: episode.number })}：{episode.names}</li>
                  ))}</ul>
                </details>
              ) : null}
              {tree?.overview && !screenplayOverviewMatchesCurrentSource(tree) ? (
                <p className="story-tree-screenplay-analysis-stale" role="status">
                  {t("storyTree.overviewStale")}
                </p>
              ) : null}
              {tree?.overview && screenplayOverviewMatchesCurrentSource(tree) ? (
                <section className="story-tree-screenplay-analysis">
                  <h3>{t("storyTree.screenplayAnalysis")}</h3>
                  {screenplayPage === "analysis" && revision !== undefined && !dirty && !busy && !screenplayDraftPending &&
                    <StoryProductionBoard key={`${projectId}:${tree.overview.sourceFingerprint}`} projectId={projectId} tree={tree}
                      revision={revision} blocked={videoMatchBlockReason ? t(videoMatchBlockReason) : undefined}
                      beforeSync={onBeforeSync} onApplied={()=>onCanvasSyncComplete?.("videos")} />}
                  {tree.overview.genres?.length ? (
                    <p><strong>{t("storyTree.overviewGenres")}：</strong>{tree.overview.genres.join("、")}</p>
                  ) : null}
                  {tree.overview.world.trim() ? (
                    <p><strong>{t("storyTree.overviewWorld")}：</strong>{tree.overview.world}</p>
                  ) : null}
                  {tree.overview.worldProfile?.timeAndPlace ? (
                    <p><strong>{t("storyTree.overviewTimeAndPlace")}：</strong>{tree.overview.worldProfile.timeAndPlace}</p>
                  ) : null}
                  {tree.overview.worldProfile?.socialOrder ? (
                    <p><strong>{t("storyTree.overviewSocialOrder")}：</strong>{tree.overview.worldProfile.socialOrder}</p>
                  ) : null}
                  {tree.overview.worldProfile?.rules.length ? (
                    <div><strong>{t("storyTree.overviewWorldRules")}：</strong><ul>{tree.overview.worldProfile.rules.map((rule, index) => <li key={`${rule}-${index}`}>{rule}</li>)}</ul></div>
                  ) : null}
                  {tree.overview.worldProfile?.stakes.length ? (
                    <div><strong>{t("storyTree.overviewStakes")}：</strong><ul>{tree.overview.worldProfile.stakes.map((stake, index) => <li key={`${stake}-${index}`}>{stake}</li>)}</ul></div>
                  ) : null}
                  {(tree.overview.plotSummary || tree.overview.outline).trim() ? (
                    <p><strong>{t("storyTree.overviewPlot")}：</strong>{tree.overview.plotSummary || tree.overview.outline}</p>
                  ) : null}
                  {tree.overview.narrativeStyle?.trim() ? (
                    <p><strong>{t("storyTree.overviewNarrativeStyle")}：</strong>{tree.overview.narrativeStyle}</p>
                  ) : null}
                  {tree.overview.characters.length ? (
                    <div>
                      <strong>{t("storyTree.overviewCharacters")}：</strong>
                      <ul>{tree.overview.characters.map((character, index) => (
                        <li key={`${character.name}-${index}`}>
                          <b>{character.name}</b>
                          {character.role ? ` · ${character.role}` : ""}
                          {character.description ? `：${character.description}` : ""}
                        </li>
                      ))}</ul>
                    </div>
                  ) : null}
                  {tree.overview.conflicts?.length ? (
                    <div><strong>{t("storyTree.overviewConflicts")}：</strong><ul>{tree.overview.conflicts.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul></div>
                  ) : null}
                  {tree.overview.clues?.length ? (
                    <div><strong>{t("storyTree.overviewClues")}：</strong><ul>{tree.overview.clues.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul></div>
                  ) : null}
                  {tree.overview.endings?.length ? (
                    <div><strong>{t("storyTree.overviewEndings")}：</strong><ul>{tree.overview.endings.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul></div>
                  ) : null}
                  <section className="story-tree-screenplay-evidence" aria-label={t("storyTree.overviewEvidence")}>
                    <h3>{t("storyTree.overviewEvidence")}</h3>
                    <p>{t("storyTree.overviewEvidenceNotice")}</p>
                    {!tree.overview.evidence?.length ? <p>{t("storyTree.overviewEvidenceEmpty")}</p> : null}
                    {screenplayEvidenceThemes.map(({ id, label }) => {
                      const entries = (tree.overview?.evidence ?? []).filter((item) => (item.theme ?? "other") === id);
                      if (!entries.length) return null;
                      return <div key={id}>
                        <strong>{t(label)}</strong>
                        <ul>{entries.map((item, index) => {
                          const source = sections.find((section) => section.id === item.sectionId);
                          const matched = Boolean(item.quote.trim()) && Boolean(source?.scriptText.includes(item.quote));
                          return <li key={`${item.sectionId}-${index}`}>
                            <div>{item.kind === "inference" ? <strong className="story-tree-evidence-kind">{t("storyTree.overviewEvidenceInference")}：</strong> : null}{item.claim}</div>
                            <small>{item.label} · {t(matched ? "storyTree.overviewEvidenceQuote" : item.quote.trim() ? "storyTree.overviewEvidenceUnmatched" : "storyTree.overviewEvidenceMissing")}</small>
                            {item.quote.trim() ? <blockquote>{item.quote}</blockquote> : null}
                          </li>;
                        })}</ul>
                      </div>;
                    })}
                  </section>
                </section>
              ) : null}
              {screenplayPage === "analysis" && !tree?.overview ? (
                <p className="story-tree-screenplay-analysis-empty" role="status">
                  {t("storyTree.overviewEmpty")}
                </p>
              ) : null}
            </section>
            {operation === "chapters" && screenplaySyncSuggested ? (
              <div className="story-tree-notice story-tree-sync-notice" role="status">
                <span>{t("storyTree.screenplayEditSaved")}</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void synchronize("update")}
                >
                  {t("storyTree.syncScreenplayChanges")}
                </button>
              </div>
            ) : null}
            {operation === "chapters" && notice ? (
              <p className="story-tree-notice" role="status">
                {notice}
              </p>
            ) : null}
            {operation === "chapters" && error ? (
              <p className="story-tree-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="story-tree-screenplay-control-row">
              <div className="story-tree-screenplay-tool-actions">
                <button
                  type="button"
                  aria-pressed={fullScreenplayEditorOpen}
                  disabled={!tree || revision === undefined || busy}
                  onClick={() => setFullScreenplayEditorOpen((open) => !open)}
                >
                  <FileText size={14} aria-hidden="true" />
                  {t(fullScreenplayEditorOpen
                    ? "storyTree.closeScreenplayEditor"
                    : "storyTree.openScreenplayEditor")}
                </button>
                <button
                  type="button"
                  disabled={!tree || !sections.length || busy || dirty || screenplayDraftPending || !continuationChatReady || !onStartScreenplayContinuation}
                  title={!continuationChatReady ? t("storyTree.continuationChatUnavailable") : t("storyTree.continueScreenplay")}
                  onClick={() => {
                    const episodeCount = tree?.chapters
                      .flatMap((chapter) => chapter.episodes)
                      .filter((episode) => episode.sections.some((section) => !section.sourceRemoved))
                      .length ?? 0;
                    if (episodeCount) onStartScreenplayContinuation?.(episodeCount);
                  }}
                >
                  <Plus size={14} aria-hidden="true" />
                  {t("storyTree.continueScreenplay")}
                </button>
                <button
                  type="button"
                  disabled={!tree || !sections.length || !model || busy || dirty || screenplayDraftPending}
                  title={!model
                    ? t("storyTree.overviewNoModel")
                    : dirty || screenplayDraftPending
                      ? t("storyTree.saveBeforeScreenplayAnalysis")
                      : t("storyTree.analyzeScreenplay")}
                  onClick={() => {
                    setScreenplayPage("analysis");
                    void analyzeScreenplay();
                  }}
                >
                  {screenplayAnalysisBusy ? (
                    <LoaderCircle className="spin" size={14} aria-hidden="true" />
                  ) : (
                    <Sparkles size={14} aria-hidden="true" />
                  )}
                  {tree?.overview && screenplayOverviewMatchesCurrentSource(tree)
                    ? t("storyTree.reanalyzeScreenplay")
                    : t("storyTree.analyzeScreenplay")}
                </button>
              </div>

              <footer className="story-tree-footer story-tree-chapter-footer">
              <div
                ref={screenplayDownloadMenuRef}
                className="story-tree-download-menu"
              >
                <button
                  className="story-tree-icon-action story-tree-download-trigger"
                  type="button"
                  title={t("storyTree.downloadScreenplay")}
                  aria-label={t("storyTree.downloadScreenplay")}
                  aria-expanded={screenplayDownloadMenuOpen}
                  aria-haspopup="menu"
                  disabled={!tree || !sections.length || busy}
                  onClick={() =>
                    setScreenplayDownloadMenuOpen((open) => !open)
                  }
                >
                  <Download size={14} aria-hidden="true" />
                  <ChevronDown size={12} aria-hidden="true" />
                </button>
                {screenplayDownloadMenuOpen ? (
                  <div
                    className="story-tree-download-format-menu"
                    role="menu"
                    aria-label={t("storyTree.downloadScreenplay")}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      title={t("storyTree.downloadWord")}
                      aria-label={t("storyTree.downloadWord")}
                      onClick={() => {
                        setScreenplayDownloadMenuOpen(false);
                        void downloadScreenplay("word");
                      }}
                    >
                      <FileText size={14} aria-hidden="true" />
                      {t("storyTree.downloadWord")}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      title={t("storyTree.downloadText")}
                      aria-label={t("storyTree.downloadText")}
                      onClick={() => {
                        setScreenplayDownloadMenuOpen(false);
                        void downloadScreenplay("text");
                      }}
                    >
                      <Download size={14} aria-hidden="true" />
                      {t("storyTree.downloadText")}
                    </button>
                    <button type="button" role="menuitem" disabled={screenplayDraftPending}
                      onClick={() => { setScreenplayDownloadMenuOpen(false); downloadVideoList(); }}>
                      <Download size={14} aria-hidden="true" />
                      {t("storyTree.deliveryList")}
                    </button>
                  </div>
                ) : null}
              </div>
              <button
                className="story-tree-icon-action"
                type="button"
                title={t(dirty ? "storyTree.save" : "storyTree.saved")}
                aria-label={t(dirty ? "storyTree.save" : "storyTree.saved")}
                disabled={!tree || !dirty || busy}
                onClick={() => void saveTree()}
              >
                {busy ? (
                  <LoaderCircle className="spin" size={14} aria-hidden="true" />
                ) : dirty ? (
                  <Diskette size={14} aria-hidden="true" />
                ) : (
                  <Check size={14} aria-hidden="true" />
                )}
              </button>
              </footer>
            </div>
          </section>

          <section
            className="story-tree-pane story-tree-outline-pane"
            id="story-tree-outline-pane"
            aria-label={t("storyTree.treeTab")}
          >
            <header className="story-tree-header">
              <div className="story-tree-heading">
                <GitBranch size={16} />
                <strong>{t("storyTree.treeTab")}</strong>
                <span>{sections.length}</span>
              </div>
              <div className="story-tree-header-actions">
                <StoryTreePaneToggle action="collapse" />
              </div>
            </header>
            {creationReview ? (
              <details className="story-tree-creation-review">
                <summary>
                  {t("storyTree.creationReview")}
                  <small>
                    {t("storyTree.creationCharacterCount", {
                      count: creationReview.materials.characters.length,
                    })}
                    {" · "}
                    {t("storyTree.creationBranchCount", {
                      points: creationReview.materials.branchPointCount,
                      branches: creationReview.materials.branchCount,
                    })}
                  </small>
                </summary>
                <div className="story-tree-creation-materials">
                  <p>
                    {t("storyTree.creationSavedNovel", {
                      path: creationReview.savedFiles.novel,
                    })}
                  </p>
                  <p>
                    {t("storyTree.creationSavedBible", {
                      path: creationReview.savedFiles.storyBible,
                    })}
                  </p>
                  <details>
                    <summary>{t("storyTree.creationOutline")}</summary>
                    <pre>{creationReview.materials.outline}</pre>
                  </details>
                  <details>
                    <summary>
                      {t("storyTree.creationCharacters", {
                        count: creationReview.materials.characters.length,
                      })}
                    </summary>
                    <ul>
                      {creationReview.materials.characters.map((character) => (
                        <li key={character.name}>
                          <strong>{character.name}</strong>
                          {character.role ? ` · ${character.role}` : ""}
                          {character.description
                            ? `：${character.description}`
                            : ""}
                        </li>
                      ))}
                    </ul>
                  </details>
                  <details>
                    <summary>{t("storyTree.creationSourceNovel")}</summary>
                    <pre>{creationReview.materials.sourceNovel}</pre>
                  </details>
                </div>
              </details>
            ) : null}
            {!sections.length ? (
              <div
                className="story-tree-navigation"
                aria-label={t("storyTree.structure")}
              >
                <div className="story-tree-empty">
                  <p>{t("storyTree.empty")}</p>
                </div>
              </div>
            ) : (
              <PlayableStoryTreeOutline
                tree={tree ?? emptyTree()}
                selectedSectionId={selectedSectionId}
                canvasEndingNodeIds={canvasEndingNodeIds}
                onSelectSection={selectStorySection}
              />
            )}
            {confirmations.length ? (
              <div className="story-tree-confirmation" role="alert">
                <strong>{t("storyTree.confirmTitle")}</strong>
                <p>{t("storyTree.confirmDescription")}</p>
                {confirmations.slice(0, 8).map((item) => (
                  <div key={item.nodeId}>
                    <b>{item.title}</b>
                    {item.changes.map((change) => (
                      <small key={change}>
                        {confirmationChangeKeys[
                          change as keyof typeof confirmationChangeKeys
                        ]
                          ? t(
                            confirmationChangeKeys[
                              change as keyof typeof confirmationChangeKeys
                            ],
                          )
                          : change}
                      </small>
                    ))}
                  </div>
                ))}
                {confirmations.length > 8 ? (
                  <small>
                    {t("storyTree.moreConflicts", {
                      count: confirmations.length - 8,
                    })}
                  </small>
                ) : null}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void synchronize(pendingSyncMode, true)}
                >
                  <Check size={14} />
                  {t("storyTree.confirmSync")}
                </button>
              </div>
            ) : null}
            {videoMatchReview ? (
              <section
                className="story-tree-video-match-review"
                aria-label={t("storyTree.videoMatchCandidatesTitle")}
                aria-busy={busy}
              >
                <header>
                  <strong>{t("storyTree.videoMatchCandidatesTitle")}</strong>
                  <span>{videoMatchReview.candidates.length}</span>
                </header>
                <p>{t("storyTree.videoMatchCandidatesDescription")}</p>
                <div className="story-tree-video-match-candidates">
                  {videoMatchReview.candidates.map((item) => (
                    <label key={item.sectionId}>
                      <span title={item.title}>{item.title}</span>
                      <select
                        value={selectedVideoIds[item.sectionId] ?? ""}
                        disabled={busy}
                        onChange={(event) => {
                          const assetId = event.currentTarget.value;
                          setSelectedVideoIds((current) => ({
                            ...current,
                            [item.sectionId]: assetId,
                          }));
                        }}
                      >
                        <option value="">
                          {t("storyTree.videoMatchChooseCandidate")}
                        </option>
                        {item.candidates.map(({ asset }) => (
                          <option key={asset.id} value={asset.id}>
                            {asset.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <footer>
                  <button
                    className="is-primary"
                    type="button"
                    disabled={
                      busy ||
                      !Object.values(selectedVideoIds).some(Boolean)
                    }
                    onClick={() => void confirmVideoMatches()}
                  >
                    {busy ? (
                      <LoaderCircle className="spin" size={14} />
                    ) : (
                      <Check size={14} />
                    )}
                    {t("storyTree.videoMatchConfirmSelected")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={skipVideoMatchCandidates}
                  >
                    {t("storyTree.videoMatchSkipCandidates")}
                  </button>
                </footer>
              </section>
            ) : null}
            {operation === "tree" && notice ? (
              <p className="story-tree-notice" role="status">
                {notice}
              </p>
            ) : null}
            {operation === "tree" && error ? (
              <p className="story-tree-error" role="alert">
                {error}
              </p>
            ) : null}
            <footer className="story-tree-footer story-tree-tree-footer">
              <button
                className="story-tree-icon-action"
                type="button"
                title={t("storyTree.generateNodes")}
                aria-label={t("storyTree.generateNodes")}
                disabled={busy}
                onClick={() => void synchronize("generate")}
              >
                {busy &&
                operation === "tree" &&
                pendingSyncMode === "generate" ? (
                  <LoaderCircle className="spin" size={14} aria-hidden="true" />
                ) : (
                  <Plus size={14} aria-hidden="true" />
                )}
              </button>
              <button
                className="is-primary story-tree-icon-action"
                type="button"
                title={t("storyTree.updateNodes")}
                aria-label={t("storyTree.updateNodes")}
                disabled={!tree || busy}
                onClick={() => void synchronize("update")}
              >
                {busy &&
                operation === "tree" &&
                pendingSyncMode === "update" &&
                !videoMatchBusy ? (
                  <LoaderCircle className="spin" size={14} aria-hidden="true" />
                ) : (
                  <GitBranch size={14} aria-hidden="true" />
                )}
              </button>
              <button
                className="story-tree-icon-action"
                type="button"
                disabled={!canMatchVideos}
                title={
                  videoMatchBlockReason
                    ? `${t("storyTree.matchVideos")}: ${t(videoMatchBlockReason)}`
                    : videoMatchReview
                      ? `${t("storyTree.matchVideos")}: ${t("storyTree.videoMatchResolveCandidatesFirst")}`
                      : t("storyTree.matchVideos")
                }
                aria-label={t("storyTree.matchVideos")}
                onClick={() => void matchVideos()}
              >
                {videoMatchBusy ? (
                  <LoaderCircle className="spin" size={14} aria-hidden="true" />
                ) : (
                  <Film size={14} aria-hidden="true" />
                )}
              </button>
            </footer>
          </section>
        </StoryTreePanes>
      )}
    </section>
  );
}

function StoryTreeSectionEditor({
  section,
  disabled,
  draft,
  onWrite,
  onAcceptDraft,
  onDiscardDraft,
  onPatch,
}: {
  section: PlayableStoryTreeSection;
  disabled: boolean;
  draft?: PlayableScreenplayDraft;
  onWrite: (
    mode: PlayableScreenplayDraftMode,
    instruction: string,
  ) => void;
  onAcceptDraft: () => void;
  onDiscardDraft: () => void;
  onPatch: (patch: Partial<PlayableStoryTreeSection>) => void;
}) {
  const [mode, setMode] = useState<PlayableScreenplayDraftMode>("draft");
  const [instruction, setInstruction] = useState("");
  return (
    <section
      className="story-tree-section-editor is-screenplay-only"
      aria-label={t("storyTree.screenplayText")}
      data-testid="story-tree-section-editor"
    >
      <header className="story-tree-section-editor-header">
        <strong>{t("storyTree.screenplayText")}</strong>
      </header>
      <div className="story-tree-section-editor-body">
        <textarea
          className="story-tree-screenplay-text"
          aria-label={t("storyTree.screenplayText")}
          value={section.scriptText}
          rows={10}
          disabled={disabled}
          onChange={(event) =>
            onPatch({ scriptText: event.currentTarget.value })
          }
        />
        <div className="story-tree-screenplay-writer">
          <div className="story-tree-screenplay-writer-fields">
            <label>
              <span>{t("storyTree.screenplayWriterMode")}</span>
              <select
                value={mode}
                disabled={disabled}
                onChange={(event) =>
                  setMode(event.currentTarget.value as PlayableScreenplayDraftMode)
                }
              >
                <option value="draft">
                  {t("storyTree.screenplayWriterDraft")}
                </option>
                <option value="continue">
                  {t("storyTree.screenplayWriterContinue")}
                </option>
                <option value="revise">
                  {t("storyTree.screenplayWriterRevise")}
                </option>
              </select>
            </label>
            <textarea
              aria-label={t("storyTree.screenplayWriterInstruction")}
              placeholder={t("storyTree.screenplayWriterPlaceholder")}
              value={instruction}
              rows={2}
              maxLength={8_000}
              disabled={disabled}
              onChange={(event) => setInstruction(event.currentTarget.value)}
            />
          </div>
          <button
            type="button"
            className="story-tree-screenplay-write"
            disabled={disabled || !instruction.trim()}
            onClick={() => onWrite(mode, instruction.trim())}
          >
            {disabled ? (
              <LoaderCircle className="spin" size={14} aria-hidden="true" />
            ) : (
              <Sparkles size={14} aria-hidden="true" />
            )}
            {t("storyTree.screenplayWriterGenerate")}
          </button>
        </div>
        {draft ? (
          <section
            className="story-tree-screenplay-draft"
            aria-label={t("storyTree.screenplayDraftPreview")}
          >
            <header>
              <strong>{t("storyTree.screenplayDraftPreview")}</strong>
              <small>
                {t("storyTree.screenplayDraftDetected", {
                  choices: draft.detectedChoices,
                  operations: draft.detectedOperations,
                })}
              </small>
            </header>
            <pre>{draft.scriptText}</pre>
            <footer>
              <button
                className="is-primary"
                type="button"
                onClick={onAcceptDraft}
              >
                <Check size={14} aria-hidden="true" />
                {t("storyTree.screenplayDraftAccept")}
              </button>
              <button type="button" onClick={onDiscardDraft}>
                <X size={14} aria-hidden="true" />
                {t("storyTree.screenplayDraftDiscard")}
              </button>
            </footer>
          </section>
        ) : null}
      </div>
    </section>
  );
}

function StoryTreeScreenplayPreview({
  section,
}: {
  section: PlayableStoryTreeSection;
}) {
  const lines = section.scriptText.split(/\r?\n/u);
  const parsedBeats = section.scriptText.trim()
    ? parsePlayableStoryTreeBeats(
        section.id,
        section.scriptText,
        section.beats,
      )
    : section.beats;
  let beatIndex = 0;

  return (
    <div
      className="story-tree-screenplay-preview"
      data-testid="story-tree-screenplay-preview"
      aria-label={`${section.title} ${t("storyTree.screenplayText")}`}
    >
      {section.scriptText.trim()
        ? lines.map((line, index) => {
            if (!line.trim()) {
              return (
                <div
                  className="story-tree-screenplay-blank"
                  aria-hidden="true"
                  key={`blank-${index}`}
                />
              );
            }
            const beat = parsedBeats[beatIndex++];
            return (
              <ScreenplayPreviewLine
                key={beat?.id ?? `line-${index}`}
                text={line}
                kind={beat?.kind}
              />
            );
          })
        : parsedBeats.length
          ? parsedBeats.map((beat) => (
              <ScreenplayPreviewLine
                key={beat.id}
                text={beat.text}
                kind={beat.kind}
              />
            ))
          : (
              <p className="story-tree-screenplay-empty">
                {t("storyTree.screenplayBodyEmpty")}
              </p>
            )}
    </div>
  );
}

function ScreenplayPreviewLine({
  text,
  kind,
}: {
  text: string;
  kind?: PlayableStoryTreeSection["beats"][number]["kind"];
}) {
  const labelKey =
    kind === "choice"
      ? "storyTree.beatChoice"
      : kind === "operation"
        ? "storyTree.beatOperation"
        : kind === "state"
          ? "storyTree.beatState"
          : undefined;
  return (
    <div
      className={`story-tree-screenplay-line${labelKey ? ` is-${kind}` : ""}`}
    >
      {labelKey ? <small>{t(labelKey)}</small> : null}
      <span>{text}</span>
    </div>
  );
}

function emptyTree(): PlayableStoryTree {
  return { version: 1, chapters: [], links: [] };
}

function openAllStoryTreeItems(
  tree: PlayableStoryTree | undefined,
): Set<string> {
  return new Set(
    tree?.chapters.flatMap((chapter) => [
      chapter.id,
      ...chapter.episodes.map((episode) => episode.id),
    ]) ?? [],
  );
}

function displayChapterTitle(title: string): string {
  if (title === "待命名篇章") return t("storyTree.untitledChapter");
  if (title === "未分章") return t("storyTree.unassignedChapter");
  return title;
}

function uniqueId(base: string): string {
  const suffix =
    globalThis.crypto?.randomUUID?.().replaceAll("-", "") ?? `${Date.now()}`;
  return `${base.slice(0, 90)}-${suffix.slice(0, 24)}`;
}

function nextEpisodeNumber(tree: PlayableStoryTree | undefined): number {
  return (
    Math.max(
      0,
      ...(tree?.chapters.flatMap((chapter) =>
        chapter.episodes.map((episode) => episode.number),
      ) ?? []),
    ) + 1
  );
}

function findParentIds(tree: PlayableStoryTree, episodeId: string): string[] {
  for (const chapter of tree.chapters) {
    if (chapter.episodes.some((episode) => episode.id === episodeId)) {
      return [chapter.id, episodeId];
    }
  }
  return [];
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
