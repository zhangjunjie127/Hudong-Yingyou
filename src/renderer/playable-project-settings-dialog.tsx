import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import type { ProjectState } from "../shared/contracts.js";
import type { NodeGraph } from "../shared/playable-nodes.js";
import {
  canvasFormatForViewport,
  canvasFormatPreset,
  canvasFormatSummary,
  type CanvasFormatPresetId,
  type Viewport,
} from "../shared/canvas-formats.js";
import {
  STORY_EXPORT_FORMATS,
  validDouyinAppId,
  validDouyinPlayerUrl,
  type DouyinMiniAppOptions,
  type StoryExportFormat,
} from "../shared/story-download-formats.js";
import { ApiError } from "./api.js";
import { CanvasFormatOptions } from "./canvas-format-options.js";
import { Download, FolderOpen, LoaderCircle, Smartphone } from "./icons.js";
import { chooseExportFolder, rememberedExportFolder, supportsExportFolder, type ExportDirectory } from "./browser-export-folder.js";
import { ProjectSettingsDialogFrame } from "./project-settings-dialog.js";
import { t, translateText } from "./i18n.js";
import type { WindowsStoryContainer } from "./windows-workbench-export.js";

const exportCopy = {
  "video-assets": ["storySettings.exportVideos", "storySettings.exportVideosHint"],
  "ui-assets": ["storySettings.exportUi", "storySettings.exportUiHint"],
  "all-assets": ["storySettings.exportResources", "storySettings.exportResourcesHint"],
  "tomato-handoff": ["storySettings.exportTomato", "storySettings.exportTomatoHint"],
  "douyin-mini-app": ["storySettings.exportDouyin", "storySettings.exportDouyinHint"],
} as const satisfies Record<StoryExportFormat, readonly [string, string]>;

export interface StoryExportStage {
  kind: "saving" | "preparing" | "writing" | "downloading";
  writtenBytes?: number;
  totalBytes?: number;
}

function formatExportBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, "")} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1).replace(/\.0$/, "")} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2).replace(/\.00$/, "")} GB`;
}

function formatExportStage(
  stage: StoryExportStage | undefined,
  fallbackKey: "storySettings.preparingDownload" | "storyPreview.windowsPacking",
): string {
  if (stage?.kind === "saving") return t("storySettings.savingProject");
  if (stage?.kind === "writing") {
    const written = formatExportBytes(stage.writtenBytes ?? 0);
    return stage.totalBytes
      ? t("storySettings.writingProgressTotal", { written, total: formatExportBytes(stage.totalBytes) })
      : t("storySettings.writingProgress", { size: written });
  }
  return fallbackKey === "storySettings.preparingDownload"
    ? t("storySettings.preparingDownload")
    : t("storyPreview.windowsPacking");
}

const ExportPhoneSimulator = lazy(() => import("./douyin-web-preview.js").then(module => ({ default: module.ExportPhoneSimulator })));

export function PlayableProjectSettingsDialog({
  project,
  graph,
  exporting,
  exportStage,
  canExport,
  onSave,
  onExport,
  beforeWebPreview,
  onClose,
}: {
  project: ProjectState;
  graph: NodeGraph;
  exporting: boolean;
  exportStage?: StoryExportStage;
  canExport: boolean;
  onSave: (viewport: Viewport) => Promise<void>;
  onExport: (format: StoryExportFormat, miniApp?: DouyinMiniAppOptions, folder?: ExportDirectory, container?: WindowsStoryContainer) => Promise<void>;
  beforeWebPreview: () => Promise<void>;
  onClose: () => void;
}) {
  const [selection, setSelection] = useState<CanvasFormatPresetId | undefined>(
    () => canvasFormatForViewport(graph.viewport)?.id,
  );
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const [exportFolder, setExportFolder] = useState<ExportDirectory>();
  const [folderLoading, setFolderLoading] = useState(supportsExportFolder);
  useEffect(() => {
    if (!supportsExportFolder()) return;
    let active = true;
    void rememberedExportFolder().then((folder) => { if (active) setExportFolder(folder); })
      .catch(() => {}).finally(() => { if (active) setFolderLoading(false); });
    return () => { active = false; };
  }, []);
  async function selectExportFolder(): Promise<void> {
    try { setExportFolder(await chooseExportFolder(exportFolder)); setError(undefined); }
    catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setError(t("storySettings.exportFolderSelectFailed"));
    }
  }
  const [error, setError] = useState<string>();
  const [requestedFormat, setRequestedFormat] = useState<StoryExportFormat>();
  const [playerUrl, setPlayerUrl] = useState("");
  const [appId, setAppId] = useState("");
  const [canPreviewUnconnected, setCanPreviewUnconnected] = useState(false);
  const [unconnectedExits, setUnconnectedExits] = useState<string[]>([]);
  const [exportFormat, setExportFormat] = useState<StoryExportFormat>(STORY_EXPORT_FORMATS[0]);
  const [windowsMode, setWindowsMode] = useState<WindowsStoryContainer>();
  const [exportPending, setExportPending] = useState(false);
  const exportPendingRef = useRef(false);
  const withSimulator = exportFormat === "douyin-mini-app";
  const viewport = selection ? canvasFormatPreset(selection).viewport : graph.viewport;
  const changed = viewport.width !== graph.viewport.width || viewport.height !== graph.viewport.height;
  const busy = saving || exporting || exportPending;
  const exportDisabled = !canExport || busy || changed;
  const strictFooterDisabled = exportDisabled || (withSimulator && canPreviewUnconnected);
  const graphExitSignature = useMemo(
    () =>
      JSON.stringify([
        graph.nodes.map((node) => [
          node.id,
          node.title,
          node.signals.map((signal) => [signal.id, signal.label, signal.role ?? ""]),
        ]),
        graph.edges.map((edge) => [edge.source.nodeId, edge.source.signal, edge.targetNodeId]),
      ]),
    [graph],
  );
  useEffect(() => {
    setCanPreviewUnconnected(false);
    setUnconnectedExits([]);
  }, [graphExitSignature]);

  function chooseExportFormat(format: StoryExportFormat): void {
    setExportFormat(format);
    setError(undefined);
    setCanPreviewUnconnected(false);
    setUnconnectedExits([]);
  }

  function previewTargetLabel(target?: WindowsStoryContainer): string {
    if (target === "windows-exe") return t("storySettings.exportPreviewWindowsExe");
    if (target === "windows-preview-exe") return t("storySettings.exportPreviewLocalExe");
    return t("storySettings.exportPreviewDouyinZip");
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setSaving(true);
    setError(undefined);
    try {
      if (changed) await onSave(viewport);
      if (withSimulator) setSaving(false);
      else onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setSaving(false);
    }
  }

  async function exportProject(previewUnconnected = false, container?: WindowsStoryContainer): Promise<void> {
    if (exportDisabled || exportPendingRef.current) return;
    exportPendingRef.current = true;
    setExportPending(true);
    setWindowsMode(container);
    setError(undefined);
    setRequestedFormat(undefined);
    if (!previewUnconnected) {
      setCanPreviewUnconnected(false);
      setUnconnectedExits([]);
    }
    try {
      if (exportFolder && await exportFolder.requestPermission({ mode: "readwrite" }) !== "granted") {
        setError(t("storySettings.exportFolderDenied"));
        return;
      }
      if (exportFormat === "douyin-mini-app") {
        const url = container === "windows-preview-exe" ? "" : playerUrl.trim();
        const id = container === "windows-preview-exe" ? "" : appId.trim();
        if (url && !validDouyinPlayerUrl(url)) {
          setError(t("storySettings.invalidPlayerUrl"));
          return;
        }
        if (id && !validDouyinAppId(id)) {
          setError(t("storySettings.invalidAppId"));
          return;
        }
        const options: DouyinMiniAppOptions = {
          ...(url ? { playerUrl: url } : {}),
          ...(id ? { appId: id } : {}),
          ...(previewUnconnected ? { previewUnconnected: true } : {}),
        };
        if (container) await onExport(exportFormat, options, exportFolder, container);
        else if (exportFolder) await onExport(exportFormat, options, exportFolder);
        else await onExport(exportFormat, options);
      } else {
        if (exportFolder) await onExport(exportFormat, undefined, exportFolder);
        else await onExport(exportFormat);
      }
      setRequestedFormat(exportFormat);
    } catch (cause) {
      if (exportFormat === "douyin-mini-app" && cause instanceof ApiError && cause.code === "export_unconnected_exits") {
        const routes = new Set(graph.edges.map((edge) => JSON.stringify([edge.source.nodeId, edge.source.signal])));
        const exits = graph.nodes.flatMap((node) =>
          node.signals
            .filter((signal) => !signal.role && !routes.has(JSON.stringify([node.id, signal.id])))
            .map((signal) => `${node.title} / ${signal.label || signal.id}`),
        );
        setUnconnectedExits(exits.length ? exits : [cause.message]);
        setCanPreviewUnconnected(true);
      } else if (cause instanceof ApiError && cause.code === "export_no_resources") {
        setError(t(exportFormat === "video-assets" ? "storySettings.noVideos" : exportFormat === "ui-assets" ? "storySettings.noUi" : "storySettings.noResources"));
      } else {
        const detail = cause instanceof Error ? cause.message : String(cause);
        setError(detail === "Failed to fetch" ? t("storySettings.exportRequestFailed") : detail);
      }
    } finally {
      exportPendingRef.current = false;
      setExportPending(false);
    }
  }

  const sizeControls = (
    <fieldset className="project-settings-section" disabled={busy}>
      <legend>{translateText("Screen size")}</legend>
      <p className="project-settings-hint">{canvasFormatSummary(viewport)}</p>
      <CanvasFormatOptions
        value={selection}
        disabled={busy}
        onChange={setSelection}
      />
      {changed && graph.nodes.length > 0 ? (
        <p className="project-settings-hint">
          {translateText("Review each Scene after changing screen size.")}
        </p>
      ) : null}
    </fieldset>
  );
  const zipExporting = exporting && !windowsMode;
  const windowsIdeExporting = exporting && windowsMode === "windows-exe";
  const windowsPreviewExporting = exporting && windowsMode === "windows-preview-exe";

  const downloadAction = (
    <button
      className={
        withSimulator
          ? "project-settings-submit project-settings-browser"
          : "project-settings-browser"
      }
      type="button"
      disabled={strictFooterDisabled}
      title={withSimulator && canPreviewUnconnected ? t("storySettings.unconnectedExitsDisabledHint") : undefined}
      onClick={() => void exportProject()}
    >
      {zipExporting ? (
        <LoaderCircle className="spin" size={14} />
      ) : (
        <Download size={14} />
      )}
      {zipExporting
        ? formatExportStage(exportStage, "storySettings.preparingDownload")
        : t(withSimulator ? "storyPreview.exportZip" : "storySettings.exportSelected")}
    </button>
  );
  const downloadStatus = requestedFormat === exportFormat && (
    <p className="project-settings-hint" role="status">
      {exportFolder
        ? t("storySettings.exportFolderSaved", { name: exportFolder.name })
        : t("storySettings.downloadRequested")}
      {withSimulator && windowsMode
        ? " " + t(windowsMode === "windows-preview-exe" ? "storyPreview.windowsLocalAfterDownload" : "storyPreview.windowsAfterDownload")
        : ""}
    </p>
  );
  return (
    <ProjectSettingsDialogFrame
      className={`is-playable-project-settings${withSimulator ? " has-export-simulator" : ""}`}
      busy={busy}
      onClose={onClose}
    >
      <div className="playable-settings-panels">
        {withSimulator && (
          <aside
            className="playable-export-simulator"
            aria-label={t("storyPreview.simulator")}
          >
            <div className="playable-export-simulator-heading">
              <Smartphone size={15} aria-hidden="true" />
              <h2>{t("storyPreview.simulator")}</h2>
            </div>
            <Suspense
              fallback={
                <p role="status" className="project-settings-hint">
                  {t("storyPreview.loading")}
                </p>
              }
            >
              <ExportPhoneSimulator
                projectId={project.id}
                projectName={project.name}
                beforePreview={beforeWebPreview}
                blocked={
                  changed
                    ? t("storyPreview.applyBeforePreview")
                    : !canExport && !exporting
                      ? t("storyPreview.waitForProject")
                      : undefined
                }
              />
            </Suspense>
          </aside>
        )}
        <form
          id={formId}
          className="playable-project-settings-form"
          onSubmit={(event) => void submit(event)}
        >
          <div className="playable-settings-fixed">
            <section
              className="project-settings-project"
              aria-label={translateText("Project")}
            >
              <span>{translateText("Project")}</span>
              <strong title={project.name}>{project.name}</strong>
            </section>
            {withSimulator ? (
              <details className="simulator-size-settings">
                <summary>
                  {translateText("Screen size")} ·{" "}
                  {canvasFormatSummary(viewport)}
                </summary>
                {sizeControls}
              </details>
            ) : (
              sizeControls
            )}
          </div>
          <div className="playable-settings-export-scroll">
            <fieldset
              className="project-settings-section project-settings-export-section"
              disabled={busy}
            >
              <legend>{t("storySettings.export")}</legend>
              <button
                className="project-settings-export-folder-button"
                type="button"
                disabled={!supportsExportFolder() || folderLoading || busy}
                aria-label={t(
                  exportFolder
                    ? "storySettings.changeExportFolder"
                    : "storySettings.chooseExportFolder",
                )}
                title={
                  !supportsExportFolder()
                    ? t("storySettings.exportFolderUnsupported")
                    : exportFolder
                      ? `${t("storySettings.changeExportFolder")}：${exportFolder.name}`
                      : t("storySettings.chooseExportFolder")
                }
                onClick={() => void selectExportFolder()}
              >
                <FolderOpen size={16} aria-hidden="true" />
              </button>
              <div
                className="project-settings-export-formats"
                role="radiogroup"
                aria-label={t("storySettings.exportFormat")}
              >
                {STORY_EXPORT_FORMATS.map((format) => {
                  const [title, description] = exportCopy[format];
                  return (
                    <label
                      className="project-settings-export-format"
                      key={format}
                    >
                      <input
                        type="radio"
                        name="playable-export-format"
                        value={format}
                        checked={exportFormat === format}
                        onChange={() => chooseExportFormat(format)}
                      />
                      <span>
                        <strong>{t(title)}</strong>
                        <small>{t(description)}</small>
                      </span>
                    </label>
                  );
                })}
              </div>
              {exportFormat === "douyin-mini-app" ? (
                <div className="project-settings-export-target">
                  <label>
                    {t("storySettings.miniAppUrl")}
                    <input
                      type="text"
                      inputMode="url"
                      value={playerUrl}
                      placeholder="https://example.com/story/"
                      onChange={(event) =>
                        setPlayerUrl(event.currentTarget.value)
                      }
                    />
                  </label>
                  <label>
                    {t("storySettings.miniAppId")}
                    <input
                      type="text"
                      value={appId}
                      placeholder="tt…"
                      onChange={(event) => setAppId(event.currentTarget.value)}
                    />
                  </label>
                  <p className="project-settings-hint">
                    {t("storySettings.miniAppSetup")}
                  </p>
                  <p className="project-settings-hint">
                    {t("storyPreview.windowsLocalExportHint")}
                  </p>
                  <a
                    className="studio-text-link"
                    href="./douyin-preview.html"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <FolderOpen size={14} aria-hidden="true" />
                    {t("storyPreview.chooseZip")}
                  </a>
                  <a className="studio-text-link" href="./downloads/douyin-workbench-skill.zip" download>{t("storyPreview.windowsSkill")}</a>
                </div>
              ) : null}
              {changed ? (
                <p className="project-settings-hint">
                  {translateText(
                    "Save project setting changes before exporting.",
                  )}
                </p>
              ) : null}
              {!withSimulator && (
                <>
                  {downloadAction}
                  {downloadStatus}
                </>
              )}
            </fieldset>
            {error && !(canPreviewUnconnected && withSimulator) ? (
              <p className="project-settings-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        </form>
      </div>
      {canPreviewUnconnected && withSimulator ? (
        <section className="playable-settings-export-blocker" role="alert" aria-live="polite">
          <p className="playable-settings-export-blocker-title">
            {t("storySettings.unconnectedExitsSummary", { count: unconnectedExits.length })}
          </p>
          <ul className="playable-settings-export-blocker-list">
            {unconnectedExits.map((exit, index) => (
              <li key={`${index}-${exit}`}>{exit}</li>
            ))}
          </ul>
          {error ? (
            <p className="project-settings-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="playable-settings-export-blocker-actions">
            {(
              [undefined, "windows-exe", "windows-preview-exe"] as const
            ).map((candidate) => (
              <button
                key={candidate ?? "zip"}
                type="button"
                className={
                  candidate === windowsMode
                    ? "project-settings-submit playable-settings-export-blocker-primary"
                    : "playable-settings-export-blocker-secondary"
                }
                aria-disabled={exportDisabled || undefined}
                onClick={() => void exportProject(true, candidate)}
              >
                <Download size={14} aria-hidden="true" />
                {previewTargetLabel(candidate)}
              </button>
            ))}
          </div>
        </section>
      ) : null}
      <footer>
        {withSimulator && downloadStatus}
        <button type="button" disabled={busy} onClick={onClose}>
          {withSimulator ? t("common.close") : translateText("Cancel")}
        </button>
        {(!withSimulator || changed) && (
          <button
            className="project-settings-submit"
            type="submit"
            form={formId}
            disabled={busy}
          >
            {saving ? <LoaderCircle className="spin" size={14} /> : null}
            {withSimulator
              ? t("storyPreview.applySize")
              : translateText("Save")}
          </button>
        )}
        {withSimulator && downloadAction}
        {withSimulator && <button type="button" disabled={strictFooterDisabled} onClick={() => void exportProject(false, "windows-exe")} title={canPreviewUnconnected ? t("storySettings.unconnectedExitsDisabledHint") : t("storyPreview.windowsExportHint")}>
          {windowsIdeExporting ? <LoaderCircle className="spin" size={14} /> : <Download size={14} />}
          {windowsIdeExporting
            ? formatExportStage(exportStage, "storyPreview.windowsPacking")
            : t("storyPreview.windowsExport")}
        </button>}
        {withSimulator && <button type="button" className="project-settings-submit" disabled={strictFooterDisabled} onClick={() => void exportProject(false, "windows-preview-exe")} title={canPreviewUnconnected ? t("storySettings.unconnectedExitsDisabledHint") : t("storyPreview.windowsLocalExportHint")}>
          {windowsPreviewExporting ? <LoaderCircle className="spin" size={14} /> : <Download size={14} />}
          {windowsPreviewExporting
            ? formatExportStage(exportStage, "storyPreview.windowsPacking")
            : t("storyPreview.windowsLocalExport")}
        </button>}
      </footer>
    </ProjectSettingsDialogFrame>
  );
}
