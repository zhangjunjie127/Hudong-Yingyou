import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { choicePreambleLines, classifyStoryTreeBeatLine, formatPlayableScreenplayText, playableStoryTreeSections, type PlayableStoryTree } from "../shared/playable-story-tree.js";
import type { AgentModelRef } from "../shared/contracts.js";
import {
  type PlayableScreenplayTranslationDirection,
  type PlayableScreenplayTranslationResult,
} from "../shared/playable-screenplay-translation.js";
import { translatePlayableScreenplay } from "./api.js";
import { t } from "./i18n.js";
import { workspaceStorageKey } from "./local-tenant-session.js";
import { Maximize, X } from "./icons.js";
import { PanelResizeHandle } from "./panel-resize-handle.js";
import { previewScreenplayEdit, type ScreenplayEditPreview } from "./screenplay-edit.js";

type Draft = { revision: string; text: string; translation?: true };
const DEFAULT_EDITOR_HEIGHT = 440;

function readDraft(key: string): Draft | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (value && typeof value === "object" && "revision" in value && "text" in value &&
      typeof value.revision === "string" && typeof value.text === "string") {
      return { revision: value.revision, text: value.text,
        ...("translation" in value && value.translation === true ? { translation: true } : {}) };
    }
  } catch { /* Storage can be unavailable. */ }
  return undefined;
}

export function ScreenplayEditor({ projectId, tree, revision, busy, treeDirty, model, startMaximized = false, onClose, onPendingChange, onDraftChange, onCommit }: {
  projectId: string;
  tree: PlayableStoryTree;
  revision: string;
  busy: boolean;
  treeDirty: boolean;
  model?: AgentModelRef;
  startMaximized?: boolean;
  onClose?: () => void;
  onPendingChange: (pending: boolean) => void;
  onDraftChange?: (draft: Draft) => void;
  onCommit: (tree: PlayableStoryTree, revision: string) => Promise<string | undefined>;
}) {
  const key = workspaceStorageKey(`screenplay-editor-draft:${projectId}`);
  const source = tree.source?.screenplayText ?? formatPlayableScreenplayText(tree);
  const [draft, setDraft] = useState<Draft>(() => readDraft(key) ?? { revision, text: source });
  const previousSource = useRef({ key, revision, source });
  const highlightRef = useRef<HTMLPreElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editorRef = useRef<HTMLElement>(null);
  const hasChangedMaximized = useRef(false);
  const scrollPosition = useRef({ top: 0, left: 0 });
  const [editorHeight, setEditorHeight] = useState(DEFAULT_EDITOR_HEIGHT);
  const [maximized, setMaximized] = useState(startMaximized);
  const [preview, setPreview] = useState<Extract<ScreenplayEditPreview, { ok: true }>>();
  const [error, setError] = useState<string>();
  const [translationDirection, setTranslationDirection] =
    useState<PlayableScreenplayTranslationDirection>("zh-en");
  const [translationBusy, setTranslationBusy] = useState(false);
  const [translationError, setTranslationError] = useState<string>();
  const [translationResult, setTranslationResult] =
    useState<PlayableScreenplayTranslationResult>();
  const changed = draft.text !== source || draft.revision !== revision;
  const stale = draft.revision !== revision;

  useEffect(() => {
    setDraft(readDraft(key) ?? { revision, text: source });
    previousSource.current = { key, revision, source };
    setPreview(undefined);
    setError(undefined);
  }, [key]);
  useEffect(() => {
    const previous = previousSource.current;
    previousSource.current = { key, revision, source };
    if (previous.key !== key || (previous.revision === revision && previous.source === source)) return;
    setDraft((current) => (current.revision === previous.revision && current.text === previous.source) || current.text === source
      ? { revision, text: source }
      : current);
    setPreview(undefined);
  }, [key, revision, source]);
  useEffect(() => {
    onPendingChange(changed);
    return () => onPendingChange(false);
  }, [changed, onPendingChange]);
  useEffect(() => { onDraftChange?.(draft); }, [draft, onDraftChange]);
  useLayoutEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.scrollTop = scrollPosition.current.top;
      textareaRef.current.scrollLeft = scrollPosition.current.left;
    }
    if (highlightRef.current) {
      highlightRef.current.scrollTop = scrollPosition.current.top;
      highlightRef.current.scrollLeft = scrollPosition.current.left;
    }
    if (maximized || hasChangedMaximized.current) {
      editorRef.current?.querySelector<HTMLButtonElement>(".screenplay-editor-maximize")?.focus();
      hasChangedMaximized.current = true;
    }
  }, [maximized]);
  useEffect(() => {
    if (!maximized) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (onClose) onClose();
        else setMaximized(false);
      }
      if (event.key !== "Tab") return;
      const controls = editorRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
      );
      if (!controls?.length) return;
      const first = controls[0]!;
      const last = controls[controls.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [maximized, onClose]);

  function change(text: string, translation = draft.translation): void {
    const next = { revision: draft.revision, text, translation };
    setDraft(next);
    setPreview(undefined);
    setError(undefined);
    setTranslationResult(undefined);
    setTranslationError(undefined);
    try {
      if (text === source && draft.revision === revision) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(next));
    } catch {
      setError(t("storyTree.screenplayDraftStorageUnavailable"));
    }
  }

  function discard(): void {
    try { localStorage.removeItem(key); } catch { /* Nothing else can be done. */ }
    setDraft({ revision, text: source });
    setPreview(undefined);
    setError(undefined);
    setTranslationResult(undefined);
    setTranslationError(undefined);
  }

  function prepare(): void {
    if (stale || treeDirty) return;
    const result = previewScreenplayEdit(tree, draft.text, draft.translation ? "translation" : "edit");
    if (!result.ok) {
      if (result.error === "duplicate") {
        setError(t("storyTree.screenplayDuplicateText", { text: result.text }));
        return;
      }
      setError(result.error === "no-scenes"
        ? t("storyTree.warningNoScenes")
        : result.error === "scene-limit"
          ? t("storyTree.overviewMergedSceneLimit", { count: 500 })
          : result.error === "translation-structure" ? t("storyTree.screenplayTranslationStructure") : t("storyTree.screenplayInvalid"));
      return;
    }
    setError(undefined);
    setPreview(result);
  }

  async function apply(): Promise<void> {
    if (!preview || stale || treeDirty || busy) return;
    const savedRevision = await onCommit(preview.tree, draft.revision);
    if (savedRevision) {
      try { localStorage.removeItem(key); } catch { /* Saved project is authoritative. */ }
      setDraft({ revision: savedRevision, text: preview.tree.source?.screenplayText ?? draft.text });
      setPreview(undefined);
    }
  }

  async function translate(): Promise<void> {
    if (!model || translationBusy || !draft.text.trim()) return;
    setTranslationBusy(true);
    setTranslationError(undefined);
    setTranslationResult(undefined);
    try {
      setTranslationResult(
        await translatePlayableScreenplay(projectId, {
          direction: translationDirection,
          scriptText: draft.text,
          model,
        }),
      );
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      setTranslationError(
        message.includes("No language model is configured")
          ? t("storyTree.screenplayWriterNoModel")
          : /too large|output limit/iu.test(message)
            ? t("storyTree.screenplayTranslationTooLarge")
            : /invalid screenplay translation/iu.test(message)
              ? t("storyTree.screenplayTranslationInvalid")
              : /timed out/iu.test(message)
                ? t("storyTree.screenplayTranslationTimeout")
                : message || t("storyTree.screenplayTranslationFailed"),
      );
    } finally {
      setTranslationBusy(false);
    }
  }

  function adoptTranslation(): void {
    if (!translationResult) return;
    change(translationResult.translatedText, true);
  }

  const titles = (ids: string[]) => ids.map((id) =>
    playableStoryTreeSections(preview?.tree ?? tree).find((section) => section.id === id)?.title
      ?? playableStoryTreeSections(tree).find((section) => section.id === id)?.title ?? id,
  ).join("、");
  const lines = draft.text.split("\n");

  const editor = <section ref={editorRef} className={`screenplay-full-editor${maximized ? " is-maximized" : ""}`}
    aria-label={t("storyTree.screenplayEditor")} {...(maximized ? { role: "dialog", "aria-modal": true } : {})}>
    <div className="screenplay-editor-heading">
      <h2>{t("storyTree.screenplayEditor")}</h2>
      <button type="button" className="screenplay-editor-maximize"
        title={t(maximized && onClose ? "storyTree.closeScreenplayEditor" : maximized ? "storyTree.screenplayRestore" : "storyTree.screenplayMaximize")}
        aria-label={t(maximized && onClose ? "storyTree.closeScreenplayEditor" : maximized ? "storyTree.screenplayRestore" : "storyTree.screenplayMaximize")}
        onClick={() => {
          if (maximized && onClose) onClose();
          else setMaximized((current) => !current);
        }}>
        {maximized ? <X size={16} /> : <Maximize size={16} />}
      </button>
    </div>
    {!tree.source?.screenplayText && playableStoryTreeSections(tree).length
      ? <p role="status">{t("storyTree.screenplayReconstructed")}</p>
      : tree.source?.screenplayText ? <p>{t("storyTree.screenplaySourceNotice")}</p> : null}
    <div className="screenplay-editor-text-layer" style={maximized ? undefined : { height: editorHeight }}>
      <pre ref={highlightRef} className="screenplay-editor-highlight" aria-hidden="true">{(() => {
        let inChoiceList = false;
        const preamble = choicePreambleLines(lines);
        return lines.map((line, index) => {
          const classified = classifyStoryTreeBeatLine(line, inChoiceList);
          inChoiceList = classified.nextInChoiceList;
          const kind = !preamble.has(index) && (classified.kind === "choice" || classified.kind === "operation") ? classified.kind : undefined;
          return <span key={index} className={kind ? `screenplay-line-${kind}` : undefined}>{line || " "}{index < lines.length - 1 ? "\n" : ""}</span>;
        });
      })()}</pre>
      <textarea ref={textareaRef} aria-label={t("storyTree.screenplayEditor")} value={draft.text} spellCheck={false}
        placeholder={t("storyTree.screenplayEditorPlaceholder")} disabled={busy || translationBusy}
        onChange={(event) => change(event.target.value)}
        onScroll={(event) => {
          scrollPosition.current = { top: event.currentTarget.scrollTop, left: event.currentTarget.scrollLeft };
          if (highlightRef.current) {
            highlightRef.current.scrollTop = event.currentTarget.scrollTop;
            highlightRef.current.scrollLeft = event.currentTarget.scrollLeft;
          }
        }} />
    </div>
    <section className="screenplay-translation-tools" aria-label={t("storyTree.translateScreenplay")}>
      <div className="screenplay-translation-heading">
        <h3>{t("storyTree.translateScreenplay")}</h3>
        <div className="screenplay-translation-controls">
          <div className="screenplay-translation-directions" role="group" aria-label={t("storyTree.translationDirection")}>
            {(["zh-en", "en-zh"] as const).map((direction) => (
              <button key={direction} type="button"
                aria-pressed={translationDirection === direction}
                className={translationDirection === direction ? "is-active" : ""}
                disabled={translationBusy}
                onClick={() => {
                  setTranslationDirection(direction);
                  setTranslationResult(undefined);
                  setTranslationError(undefined);
                }}>
                {t(direction === "zh-en"
                  ? "storyTree.translationChineseToEnglish"
                  : "storyTree.translationEnglishToChinese")}
              </button>
            ))}
          </div>
          <button type="button" className="screenplay-translation-run"
            disabled={!model || busy || translationBusy || !draft.text.trim()}
            title={!model ? t("storyTree.overviewNoModel") : undefined}
            onClick={() => void translate()}>
            {translationBusy ? t("storyTree.translationInProgress") : t("storyTree.translationRun")}
          </button>
        </div>
      </div>
      {translationError ? <p role="alert">{translationError}</p> : null}
      {translationResult ? (
        <div className="screenplay-translation-result">
          <h3>{t("storyTree.translationResult")}</h3>
          <textarea readOnly aria-label={t("storyTree.translationResult")}
            value={translationResult.translatedText} />
          <div className="screenplay-translation-review">
            <strong>{t("storyTree.translationReview")}</strong>
            {translationResult.reviewNotes.length ? (
              <ul>{translationResult.reviewNotes.map((note, index) => <li key={index}>{note}</li>)}</ul>
            ) : <p>{t("storyTree.translationReviewNone")}</p>}
          </div>
          <div className="screenplay-editor-actions">
            <button type="button" disabled={busy} onClick={() => setTranslationResult(undefined)}>
              {t("storyTree.translationDiscard")}
            </button>
            <button type="button" disabled={busy} onClick={adoptTranslation}>
              {t("storyTree.useTranslationDraft")}
            </button>
          </div>
        </div>
      ) : null}
    </section>
    {!maximized ? <PanelResizeHandle label={t("storyTree.screenplayResize")} orientation="horizontal"
      value={editorHeight} minimum={300} maximum={3000} onChange={setEditorHeight}
      onReset={() => setEditorHeight(DEFAULT_EDITOR_HEIGHT)} /> : null}
    {stale ? <p role="alert">{t("storyTree.screenplayFullDraftStale")}</p> : null}
    {error ? <p role="alert">{error}</p> : null}
    <div className="screenplay-editor-actions">
      {changed ? <button type="button" disabled={busy} onClick={discard}>{t("storyTree.screenplayDiscardDraft")}</button> : null}
      <button type="button" disabled={busy || stale || treeDirty || !changed} onClick={prepare}>
        {t("storyTree.screenplayPreview")}
      </button>
    </div>
    {preview ? <div className="story-tree-analysis-preview" role="region" aria-label={t("storyTree.screenplayPreview")}>
      <strong>{t("storyTree.screenplayPreview")}</strong>
      <p>{t("storyTree.diffSummary", {
        added: preview.diff.added.length, changed: preview.diff.changed.length,
        unchanged: preview.diff.unchanged.length, removed: preview.diff.removed.length,
      })}</p>
      {(["added", "changed", "removed"] as const).map((kind) => preview.diff[kind].length
        ? <p key={kind}>{t(`storyTree.screenplayDiff.${kind}`)}：{titles(preview.diff[kind])}</p> : null)}
      <p>{t("storyTree.screenplayPreviewNotice")}</p>
      <div className="screenplay-editor-actions">
        <button type="button" disabled={busy} onClick={() => setPreview(undefined)}>{t("common.cancel")}</button>
        <button type="button" disabled={busy || stale || treeDirty} onClick={() => void apply()}>{t("storyTree.screenplayApply")}</button>
      </div>
    </div> : null}
  </section>;
  return maximized ? createPortal(editor, document.body) : editor;
}
