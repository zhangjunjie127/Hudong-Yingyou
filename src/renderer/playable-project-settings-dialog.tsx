import { lazy, Suspense, useEffect, useId, useState, type FormEvent } from "react";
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

const ExportPhoneSimulator = lazy(() => import("./douyin-web-preview.js").then(module => ({ default: module.ExportPhoneSimulator })));

export function PlayableProjectSettingsDialog({
  project,
  graph,
  exporting,
  canExport,
  onSave,
  onExport,
  beforeWebPreview,
  onClose,
}: {
  project: ProjectState;
  graph: NodeGraph;
  exporting: boolean;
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
  const [exportFormat, setExportFormat] = useState<StoryExportFormat>(STORY_EXPORT_FORMATS[0]);
  const [windowsMode, setWindowsMode] = useState<WindowsStoryContainer>();
  const withSimulator = exportFormat === "douyin-mini-app";
  const viewport = selection ? canvasFormatPreset(selection).viewport : graph.viewport;
  const changed = viewport.width !== graph.viewport.width || viewport.height !== graph.viewport.height;
  const busy = saving || exporting;
  const exportDisabled = !canExport || busy || changed;

  function chooseExportFormat(format: StoryExportFormat): void {
    setExportFormat(format);
    setError(undefined);
    setCanPreviewUnconnected(false);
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
    if (exportDisabled) return;
    setWindowsMode(container);
    setError(undefined);
    setRequestedFormat(undefined);
    setCanPreviewUnconnected(false);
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
            .filter((signal) => signal.role !== "navigation" && !routes.has(JSON.stringify([node.id, signal.id])))
            .map((signal) => `${node.title} / ${signal.label || signal.id}`),
        );
        setError(t("storySettings.unconnectedExits", { exits: exits.join("; ") || cause.message }));
        setCanPreviewUnconnected(true);
      } else if (cause instanceof ApiError && cause.code === "export_no_resources") {
        setError(t(exportFormat === "video-assets" ? "storySettings.noVideos" : exportFormat === "ui-assets" ? "storySettings.noUi" : "storySettings.noResources"));
      } else {
        const detail = cause instanceof Error ? cause.message : String(cause);
        setError(detail === "Failed to fetch" ? t("storySettings.exportRequestFailed") : detail);
      }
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
  const downloadAction = (
    <button
      className={
        withSimulator
          ? "project-settings-submit project-settings-browser"
          : "project-settings-browser"
      }
      type="button"
      disabled={exportDisabled}
      onClick={() => void exportProject()}
    >
      {exporting ? (
        <LoaderCircle className="spin" size={14} />
      ) : (
        <Download size={14} />
      )}
      {t(
        exporting
          ? "storySettings.preparingDownload"
          : withSimulator
            ? "storyPreview.exportZip"
            : "storySettings.exportSelected",
      )}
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
            {error ? (
              <p className="project-settings-error" role="alert">
                {error}
              </p>
            ) : null}
            {canPreviewUnconnected && exportFormat === "douyin-mini-app" ? (
              <button
                type="button"
                className="project-settings-browser"
                disabled={exportDisabled}
                onClick={() => void exportProject(true, windowsMode)}
              >
                {t("storySettings.exportPreviewProject")}
              </button>
            ) : null}
          </div>
        </form>
      </div>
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
        {withSimulator && <button type="button" disabled={exportDisabled} onClick={() => void exportProject(false, "windows-exe")} title={t("storyPreview.windowsExportHint")}>
          <Download size={14} />{t(exporting && windowsMode === "windows-exe" ? "storyPreview.windowsPacking" : "storyPreview.windowsExport")}
        </button>}
        {withSimulator && <button type="button" className="project-settings-submit" disabled={exportDisabled} onClick={() => void exportProject(false, "windows-preview-exe")} title={t("storyPreview.windowsLocalExportHint")}>
          <Download size={14} />{t(exporting && windowsMode === "windows-preview-exe" ? "storyPreview.windowsPacking" : "storyPreview.windowsLocalExport")}
        </button>}
      </footer>
    </ProjectSettingsDialogFrame>
  );
}
