import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Check,
  Columns2,
  Diskette,
  Download,
  FileText,
  Film,
  GitBranch,
  LoaderCircle,
  Maximize,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "./icons.js";
import {
  diffPlayableStoryTrees,
  disambiguatePlayableStoryTreeEpisodeTitles,
  findNewPlayableScreenplayDuplicates,
  normalizePlayableStoryTreeSceneTitles,
  playableStoryTreeSections,
  playableStoryTreeScreenplayText,
  playableStoryTreeCanvasStatus,
  reconcilePlayableStoryTree,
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
} from "../shared/playable-story-tree.js";
import type { RankedPlayableStoryVideo } from "../shared/playable-story-video-match.js";
import type { AgentModelRef } from "../shared/contracts.js";
import {
  assignPlayableStoryTreeVideos,
  createPlayableStory,
  exportPlayableStoryTreeWord,
  getPlayableStoryCreationMaterials,
  getPlayableStoryTree,
  savePlayableStoryTree,
  syncPlayableStoryTree,
  writePlayableScreenplaySection,
} from "./api.js";
import { downloadAssetBlob, loadLibraryAssets } from "./library-assets.js";
import { rankPlayableStoryVideos } from "../shared/playable-story-video-match.js";
import {
  importPlayableScreenplay,
  readPlayableNovelText,
} from "./playable-script-import.js";
import {
  PlayableStoryTreeOutline,
} from "./playable-story-tree-outline.js";
import { StoryTreeInlineNameEditor } from "./playable-story-tree-inline-name-editor.js";
import { StoryTreePanes } from "./story-tree-panes.js";
import { t } from "./i18n.js";
import type { PlayableStoryCreationResult } from "../shared/playable-story-generation.js";

interface PlayableStoryTreePanelProps {
  projectId: string;
  visible: boolean;
  screenplayMaximized?: boolean;
  refreshRevision?: number;
  creationId?: string;
  model?: AgentModelRef;
  canvasNodeIds?: readonly string[];
  canvasEndingNodeIds?: readonly string[];
  canvasEdges?: readonly PlayableStoryTreeCanvasEdge[];
  onBeforeSync?: () => Promise<void>;
  onCanvasSyncComplete?: (mode: "generate" | "update" | "videos") => void;
  onCanvasSyncProgressChange?: (
    mode: "generate" | "update" | "videos" | undefined,
  ) => void;
  onCanvasStatusChange?: (status: PlayableStoryTreeCanvasStatus) => void;
  onScreenplayMaximizedChange?: (maximized: boolean) => void;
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
  skippedVideoAssignments: number;
  unmatched: number;
};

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

export function PlayableStoryTreePanel({
  projectId,
  visible,
  screenplayMaximized: controlledScreenplayMaximized,
  refreshRevision = 0,
  creationId,
  model,
  canvasNodeIds,
  canvasEndingNodeIds,
  canvasEdges,
  onBeforeSync,
  onCanvasSyncComplete,
  onCanvasSyncProgressChange,
  onCanvasStatusChange,
  onScreenplayMaximizedChange,
}: PlayableStoryTreePanelProps) {
  const [tree, setTree] = useState<PlayableStoryTree>();
  const [revision, setRevision] = useState<string>();
  const [selectedSectionId, setSelectedSectionId] = useState<string>();
  const [editingSectionId, setEditingSectionId] = useState<string>();
  const [openItems, setOpenItems] = useState<Set<string>>(new Set());
  const [diff, setDiff] = useState<PlayableStoryTreeDiff>();
  const [pendingScreenplayDraft, setPendingScreenplayDraft] =
    useState<PlayableScreenplayDraft>();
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
  const [videoMatchBusy, setVideoMatchBusy] = useState(false);
  const [creationReview, setCreationReview] =
    useState<Pick<PlayableStoryCreationResult, "materials" | "savedFiles">>();
  const [dirty, setDirty] = useState(false);
  const [localScreenplayMaximized, setLocalScreenplayMaximized] =
    useState(false);
  const screenplayMaximized =
    controlledScreenplayMaximized ?? localScreenplayMaximized;
  const [operation, setOperation] = useState<"chapters" | "tree">("chapters");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const novelFileInput = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const handledRefreshRevision = useRef(refreshRevision);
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
    if (tree)
      onCanvasStatusChange?.(
        playableStoryTreeCanvasStatus(tree, existingCanvasNodeIds),
      );
  }, [tree, existingCanvasNodeIds, onCanvasStatusChange]);

  useEffect(() => {
    let disposed = false;
    setLoading(true);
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
    if (handledRefreshRevision.current === refreshRevision) return;
    if (dirty || busy) return;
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
  }, [projectId, refreshRevision, dirty, busy]);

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
    setTree((current) => (current ? change(current) : current));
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
      if (tree && playableStoryTreeSections(tree).length) {
        const reconciled = reconcilePlayableStoryTree(tree, parsed.tree);
        setTree(reconciled.tree);
        setDiff(reconciled.diff);
        setSelectedSectionId(undefined);
        setOpenItems(openAllStoryTreeItems(reconciled.tree));
        setEditingSectionId(undefined);
        setNotice(t("storyTree.importMerged"));
      } else {
        setTree(parsed.tree);
        setSelectedSectionId(undefined);
        setOpenItems(openAllStoryTreeItems(parsed.tree));
        setEditingSectionId(undefined);
        setNotice(t("storyTree.importComplete"));
      }
      setDirty(true);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function createStoryFromNovel(
    text: string,
    fileName: string,
  ): Promise<void> {
    if (!revision || busy) return;
    setBusy(true);
    setOperation("tree");
    setError("");
    setNotice(t("storyTree.creationReadingNovel"));
    try {
      const result = await createPlayableStory(
        projectId,
        revision,
        { kind: "novel", text, fileName },
        model,
      );
      setTree(result.tree);
      setRevision(result.revision);
      setDirty(false);
      setDiff(undefined);
      setPendingScreenplayDraft(undefined);
      setConfirmations([]);
      setVideoMatchReview(undefined);
      setSelectedVideoIds({});
      setCreationReview({
        materials: result.materials,
        savedFiles: result.savedFiles,
      });
      setSelectedSectionId(undefined);
      setOpenItems(openAllStoryTreeItems(result.tree));
      setEditingSectionId(undefined);
      setNotice(
        t("storyTree.creationComplete", {
          novel: result.savedFiles.novel,
          bible: result.savedFiles.storyBible,
          points: result.materials.branchPointCount,
          branches: result.materials.branchCount,
        }),
      );
    } catch (cause) {
      const message = errorText(cause);
      setError(
        message === "No language model is configured"
          ? t("storyTree.screenplayWriterNoModel")
          : message.includes("1 MB")
            ? t("storyTree.errorNovelTooLarge")
          : message,
      );
      setNotice("");
    } finally {
      setBusy(false);
    }
  }

  async function importNovel(file?: File): Promise<void> {
    if (!file || busy) return;
    setError("");
    setNotice(t("storyTree.creationReadingNovel"));
    try {
      const text = await readPlayableNovelText(file);
      await createStoryFromNovel(text, file.name);
    } catch (cause) {
      setError(errorText(cause));
      setNotice("");
    } finally {
      if (novelFileInput.current) novelFileInput.current.value = "";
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
    setPendingScreenplayDraft(undefined);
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
      const assets = await loadLibraryAssets();
      const videos = assets
        .filter(
          (asset) =>
            asset.mediaType === "video" &&
            asset.purpose !== "reference" &&
            !asset.referenceOnly,
        )
        .map(({ id, name }) => ({ id, name }));
      const assignments: Record<string, string> = {};
      const candidates: VideoMatchCandidate[] = [];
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
              },
              videos,
            );
            if (match.recommendedAssetId) {
              assignments[section.id] = match.recommendedAssetId;
              continue;
            }
            const possible = match.candidates.filter(
              (candidate) => candidate.score >= 90,
            );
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
      const assignmentResult = Object.keys(assignments).length
        ? await assignPlayableStoryTreeVideos(projectId, revision, assignments)
        : { addedVideos: 0, skippedVideoAssignments: 0 };
      if (assignmentResult.addedVideos) onCanvasSyncComplete?.("videos");
      const review = {
        candidates,
        addedVideos: assignmentResult.addedVideos,
        skippedVideoAssignments: assignmentResult.skippedVideoAssignments,
        unmatched,
      };
      if (candidates.length) {
        setVideoMatchReview(review);
        setSelectedVideoIds({});
        setNotice(
          t("storyTree.videoMatchReviewReady", {
            added: review.addedVideos,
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
          skipped:
            videoMatchReview.skippedVideoAssignments +
            result.skippedVideoAssignments +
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
        <StoryTreePanes screenplayMaximized={screenplayMaximized}>
          <section
            className="story-tree-pane story-tree-chapters-pane"
            aria-label={t("storyTree.chapterTab")}
          >
            <header className="story-tree-header">
              <div className="story-tree-heading">
                <strong>{t("storyTree.chapterTab")}</strong>
              </div>
              <div className="story-tree-header-actions">
                <span className="story-tree-chapter-count">
                  {tree?.chapters.length ?? 0}
                </span>
                {!sections.length ? (
                  <>
                    <button
                      type="button"
                      title={t("storyTree.importNovel")}
                      aria-label={t("storyTree.importNovel")}
                      disabled={busy}
                      onClick={() => novelFileInput.current?.click()}
                    >
                      <FileText size={15} />
                    </button>
                    <input
                      ref={novelFileInput}
                      className="story-tree-file-input"
                      type="file"
                      accept=".docx,.txt"
                      onChange={(event) =>
                        void importNovel(event.currentTarget.files?.[0])
                      }
                    />
                  </>
                ) : null}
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
                <button
                  className="story-tree-maximize-button"
                  type="button"
                  title={t(
                    screenplayMaximized
                      ? "storyTree.restoreScreenplaySplit"
                      : "storyTree.maximizeScreenplay",
                  )}
                  aria-label={t(
                    screenplayMaximized
                      ? "storyTree.restoreScreenplaySplit"
                      : "storyTree.maximizeScreenplay",
                  )}
                  aria-pressed={screenplayMaximized}
                  onClick={() => {
                    const maximized = !screenplayMaximized;
                    setLocalScreenplayMaximized(maximized);
                    onScreenplayMaximizedChange?.(maximized);
                  }}
                >
                  {screenplayMaximized ? (
                    <Columns2 size={15} aria-hidden="true" />
                  ) : (
                    <Maximize size={15} aria-hidden="true" />
                  )}
                </button>
              </div>
            </header>
            <div
              className="story-tree-chapter-list"
              aria-label={t("storyTree.chapterTab")}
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
                            <small className="story-tree-row-count">
                              {chapter.episodes.reduce(
                                (count, episode) =>
                                  count +
                                  episode.sections.filter(
                                    (section) => !section.sourceRemoved,
                                  ).length,
                                0,
                              )}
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
                      onClick={() => novelFileInput.current?.click()}
                    >
                      <FileText size={14} />
                      {t("storyTree.importNovel")}
                    </button>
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
            <footer className="story-tree-footer story-tree-chapter-footer">
              <button
                className="story-tree-icon-action"
                type="button"
                title={t("storyTree.downloadWord")}
                aria-label={t("storyTree.downloadWord")}
                disabled={!tree || !sections.length || busy}
                onClick={() => void downloadScreenplay("word")}
              >
                <FileText size={14} aria-hidden="true" />
              </button>
              <button
                className="story-tree-icon-action"
                type="button"
                title={t("storyTree.downloadText")}
                aria-label={t("storyTree.downloadText")}
                disabled={!tree || !sections.length || busy}
                onClick={() => void downloadScreenplay("text")}
              >
                <Download size={14} aria-hidden="true" />
              </button>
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
          </section>

          <section
            className="story-tree-pane story-tree-outline-pane"
            aria-label={t("storyTree.treeTab")}
          >
            <header className="story-tree-header">
              <div className="story-tree-heading">
                <GitBranch size={16} />
                <strong>{t("storyTree.treeTab")}</strong>
                <span>{sections.length}</span>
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
                  {creationReview.savedFiles.originalNovel ? (
                    <p>
                      {t("storyTree.creationSavedOriginalNovel", {
                        path: creationReview.savedFiles.originalNovel,
                      })}
                    </p>
                  ) : null}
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
