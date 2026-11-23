import { useRef, useState, type FormEvent } from "react";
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
  ANDROID_STORY_APK_IMPLEMENTED,
  PLAYABLE_EXPORT_TARGETS,
  isPlayableExportTargetImplemented,
  type PlayableExportTargetDelivery,
  type PlayableExportTargetId,
} from "../shared/playable-export-platforms.js";
import { isStoryDownloadFormat, validDouyinAppId, validDouyinPlayerUrl, type DouyinMiniAppOptions } from "../shared/story-download-formats.js";
import { ApiError } from "./api.js";
import { CanvasFormatOptions } from "./canvas-format-options.js";
import { Download, LoaderCircle } from "./icons.js";
import { ProjectSettingsDialogFrame } from "./project-settings-dialog.js";
import { t, translateText } from "./i18n.js";
import type {
  AndroidStoryExportFormat,
  InteractiveStoryExportFormat,
} from "./api.js";

const exportTargetCopy: Record<
  PlayableExportTargetId,
  { name: string; details: string }
> = {
  web: {
    name: t("storySettings.exportTargetNames.web"),
    details: t("storySettings.exportTargetDetails.web"),
  },
  itch: {
    name: t("storySettings.exportTargetNames.itch"),
    details: t("storySettings.exportTargetDetails.itch"),
  },
  steam: {
    name: t("storySettings.exportTargetNames.steam"),
    details: t("storySettings.exportTargetDetails.steam"),
  },
  epic: {
    name: t("storySettings.exportTargetNames.epic"),
    details: t("storySettings.exportTargetDetails.epic"),
  },
  "google-play": {
    name: t("storySettings.exportTargetNames.google-play"),
    details: t("storySettings.exportTargetDetails.google-play"),
  },
  "app-store": {
    name: t("storySettings.exportTargetNames.app-store"),
    details: t("storySettings.exportTargetDetails.app-store"),
  },
  "wechat-mini-game": {
    name: t("storySettings.exportTargetNames.wechat-mini-game"),
    details: t("storySettings.exportTargetDetails.wechat-mini-game"),
  },
  "douyin-mini-game": {
    name: t("storySettings.exportTargetNames.douyin-mini-game"),
    details: t("storySettings.exportTargetDetails.douyin-mini-game"),
  },
  "kuaishou-mini-game": {
    name: t("storySettings.exportTargetNames.kuaishou-mini-game"),
    details: t("storySettings.exportTargetDetails.kuaishou-mini-game"),
  },
  "china-android-stores": {
    name: t("storySettings.exportTargetNames.china-android-stores"),
    details: t("storySettings.exportTargetDetails.china-android-stores"),
  },
  "bilibili-interactive-video": {
    name: t("storySettings.exportTargetNames.bilibili-interactive-video"),
    details: t("storySettings.exportTargetDetails.bilibili-interactive-video"),
  },
  "china-short-drama": {
    name: t("storySettings.exportTargetNames.china-short-drama"),
    details: t("storySettings.exportTargetDetails.china-short-drama"),
  },
  "tiktok-minis-drama": {
    name: t("storySettings.exportTargetNames.tiktok-minis-drama"),
    details: t("storySettings.exportTargetDetails.tiktok-minis-drama"),
  },
  "tiktok-mini-game": {
    name: t("storySettings.exportTargetNames.tiktok-mini-game"),
    details: t("storySettings.exportTargetDetails.tiktok-mini-game"),
  },
  "global-short-drama": {
    name: t("storySettings.exportTargetNames.global-short-drama"),
    details: t("storySettings.exportTargetDetails.global-short-drama"),
  },
  "pico-webxr": {
    name: t("storySettings.exportTargetNames.pico-webxr"),
    details: t("storySettings.exportTargetDetails.pico-webxr"),
  },
  "pico-apk": {
    name: t("storySettings.exportTargetNames.pico-apk"),
    details: t("storySettings.exportTargetDetails.pico-apk"),
  },
};

export function PlayableProjectSettingsDialog({
  project,
  graph,
  exporting,
  canExport,
  onSave,
  onExport,
  onClose,
}: {
  project: ProjectState;
  graph: NodeGraph;
  exporting: boolean;
  canExport: boolean;
  onSave: (viewport: Viewport) => Promise<void>;
  onExport: (
    format: InteractiveStoryExportFormat,
    target?: PlayableExportTargetId,
    androidFormat?: AndroidStoryExportFormat,
    miniApp?: DouyinMiniAppOptions,
  ) => Promise<void>;
  onClose: () => void;
}) {
  const [selection, setSelection] = useState<CanvasFormatPresetId | undefined>(
    () => canvasFormatForViewport(graph.viewport)?.id,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [requestedFormat, setRequestedFormat] = useState<InteractiveStoryExportFormat>();
  const [playerUrl, setPlayerUrl] = useState("");
  const [appId, setAppId] = useState("");
  const [canPreviewUnconnected, setCanPreviewUnconnected] = useState(false);
  const [exportFormat, setExportFormat] =
    useState<InteractiveStoryExportFormat>("playable");
  const [exportMode, setExportMode] = useState<"format" | "platform">("format");
  const exportScrollRef = useRef<HTMLDivElement>(null);
  const [exportTarget, setExportTarget] =
    useState<PlayableExportTargetId>("web");
  const [androidExportFormat, setAndroidExportFormat] =
    useState<AndroidStoryExportFormat>("aab");
  const viewport = selection
    ? canvasFormatPreset(selection).viewport
    : graph.viewport;
  const viewportChanged =
    viewport.width !== graph.viewport.width ||
    viewport.height !== graph.viewport.height;
  const changed = viewportChanged;
  const selectedTarget: {
    delivery: PlayableExportTargetDelivery;
    implemented: boolean;
  } = PLAYABLE_EXPORT_TARGETS.find((target) => target.id === exportTarget)!;
  const selectedTargetCopy = exportTargetCopy[exportTarget];
  const isAndroidTarget =
    exportTarget === "google-play" || exportTarget === "china-android-stores";

  function changeExportMode(mode: "format" | "platform"): void {
    if (mode === exportMode) return;
    if (exportScrollRef.current) exportScrollRef.current.scrollTop = 0;
    setError(undefined);
    setCanPreviewUnconnected(false);
    setExportMode(mode);
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (saving || exporting) return;
    setSaving(true);
    setError(undefined);
    try {
      if (changed) await onSave(viewport);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setSaving(false);
    }
  }

  async function exportProject(previewUnconnected = false): Promise<void> {
    setError(undefined);
    setRequestedFormat(undefined);
    setCanPreviewUnconnected(false);
    if (exportMode === "platform" && !selectedTarget.implemented) {
      setError(t("storySettings.exportTargetUnavailable"));
      return;
    }
    if (
      exportMode === "format" &&
      exportFormat === "pico-apk" &&
      !isPlayableExportTargetImplemented("pico-apk")
    ) {
      setError(t("storySettings.exportTargetUnavailable"));
      return;
    }
    if (
      exportMode === "format" &&
      exportFormat === "android-apk" &&
      !ANDROID_STORY_APK_IMPLEMENTED
    ) {
      setError(t("storySettings.androidApkUnavailable"));
      return;
    }
    try {
      if (exportMode === "platform") {
        if (isAndroidTarget) {
          await onExport("platform", exportTarget, androidExportFormat);
        } else {
          await onExport("platform", exportTarget);
        }
      } else if (exportFormat === "douyin-mini-app") {
        const url = playerUrl.trim(), id = appId.trim();
        if (url && !validDouyinPlayerUrl(url)) { setError(t("storySettings.invalidPlayerUrl")); return; }
        if (id && !validDouyinAppId(id)) { setError(t("storySettings.invalidAppId")); return; }
        await onExport(exportFormat, undefined, undefined, { ...(url ? { playerUrl: url } : {}), ...(id ? { appId: id } : {}), ...(previewUnconnected ? { previewUnconnected: true } : {}) });
      } else {
        await onExport(exportFormat);
      }
      if (exportMode === "format" && isStoryDownloadFormat(exportFormat)) setRequestedFormat(exportFormat);
    } catch (cause) {
      if (exportFormat === "douyin-mini-app" && cause instanceof ApiError && cause.code === "export_unconnected_exits") {
        const routes = new Set(graph.edges.map((edge) => JSON.stringify([edge.source.nodeId, edge.source.signal])));
        const exits = graph.nodes.flatMap((node) => node.signals.filter((signal) => signal.role !== "navigation" && !routes.has(JSON.stringify([node.id, signal.id])))
          .map((signal) => `${node.title} / ${signal.label || signal.id}`));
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

  return (
    <ProjectSettingsDialogFrame
      className="is-playable-project-settings"
      busy={saving || exporting}
      onClose={onClose}
    >
      <form
        className="playable-project-settings-form"
        onSubmit={(event) => void submit(event)}
      >
        <div className="playable-settings-fixed">
          <section className="project-settings-project" aria-label={translateText("Project")}>
            <span>{translateText("Project")}</span>
            <strong title={project.name}>{project.name}</strong>
          </section>
          <fieldset
            className="project-settings-section"
            disabled={saving || exporting}
          >
            <legend>{translateText("Screen size")}</legend>
            <p className="project-settings-hint">
              {canvasFormatSummary(viewport)}
            </p>
            <CanvasFormatOptions
              value={selection}
              disabled={saving || exporting}
              onChange={setSelection}
            />
            {viewportChanged && graph.nodes.length > 0 ? (
              <p className="project-settings-hint">
                {translateText("Review each Scene after changing screen size.")}
              </p>
            ) : null}
          </fieldset>
        </div>
        <div
          className="playable-settings-export-scroll"
          ref={exportScrollRef}
        >
        <fieldset className="project-settings-section">
          <legend>{translateText("Export")}</legend>
          <div
            className="project-settings-export-modes"
            role="radiogroup"
            aria-label={t("storySettings.export")}
          >
            <label>
              <input
                type="radio"
                name="playable-export-mode"
                value="format"
                checked={exportMode === "format"}
                disabled={saving || exporting}
                onChange={() => changeExportMode("format")}
              />
              <span>{t("storySettings.exportModeGeneral")}</span>
            </label>
            <label>
              <input
                type="radio"
                name="playable-export-mode"
                value="platform"
                checked={exportMode === "platform"}
                disabled={saving || exporting}
                onChange={() => changeExportMode("platform")}
              />
              <span>{t("storySettings.exportModePlatform")}</span>
            </label>
          </div>
          {exportMode === "format" ? (
            <div
              className="project-settings-export-formats"
              role="radiogroup"
              aria-label={t("storySettings.exportFormat")}
            >
              {([
                ["playable", "storySettings.exportPlayable", "storySettings.exportPlayableHint"],
                ["editable", "storySettings.exportEditable", "storySettings.exportEditableHint"],
                ["video-assets", "storySettings.exportVideos", "storySettings.exportVideosHint"],
                ["ui-assets", "storySettings.exportUi", "storySettings.exportUiHint"],
                ["all-assets", "storySettings.exportResources", "storySettings.exportResourcesHint"],
                ["douyin-mini-app", "storySettings.exportDouyin", "storySettings.exportDouyinHint"],
                ["pico-web", "storySettings.exportPico", "storySettings.exportPicoHint"],
                ["pico-apk", "storySettings.exportPicoApk", "storySettings.exportPicoApkHint"],
                ["android-apk", "storySettings.exportAndroidApk", "storySettings.exportAndroidApkHint"],
              ] as const).map(([format, title, description]) => (
                <label className="project-settings-export-format" key={format}>
                  <input
                    type="radio"
                    name="playable-export-format"
                    value={format}
                    checked={exportFormat === format}
                    disabled={saving || exporting}
                    onChange={() => { setExportFormat(format); setError(undefined); setCanPreviewUnconnected(false); }}
                  />
                  <span>
                    <strong>{t(title)}</strong>
                    <small>
                      {t(description)}
                      {((format === "pico-apk" &&
                        !isPlayableExportTargetImplemented("pico-apk")) ||
                        (format === "android-apk" &&
                          !ANDROID_STORY_APK_IMPLEMENTED))
                        ? ` ${t("storySettings.exportTargetUnavailableSuffix")}`
                        : ""}
                    </small>
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <>
              <label className="project-settings-export-target">
                <span>{t("storySettings.exportTarget")}</span>
                <select
                  value={exportTarget}
                  disabled={saving || exporting}
                  onChange={(event) =>
                    setExportTarget(event.currentTarget.value as PlayableExportTargetId)
                  }
                >
                  <optgroup label={t("storySettings.exportGroupUniversal")}>
                    {PLAYABLE_EXPORT_TARGETS.filter(
                      (target) => target.region === "universal",
                    ).map((target) => (
                      <option
                        value={target.id}
                        key={target.id}
                      >
                        {exportTargetCopy[target.id].name}
                        {target.implemented
                          ? ""
                          : ` ${t("storySettings.exportTargetUnavailableSuffix")}`}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={t("storySettings.exportGroupChina")}>
                    {PLAYABLE_EXPORT_TARGETS.filter(
                      (target) => target.region === "china",
                    ).map((target) => (
                      <option
                        value={target.id}
                        key={target.id}
                      >
                        {exportTargetCopy[target.id].name}
                        {target.implemented
                          ? ""
                          : ` ${t("storySettings.exportTargetUnavailableSuffix")}`}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={t("storySettings.exportGroupGlobal")}>
                    {PLAYABLE_EXPORT_TARGETS.filter(
                      (target) => target.region === "global",
                    ).map((target) => (
                      <option
                        value={target.id}
                        key={target.id}
                      >
                        {exportTargetCopy[target.id].name}
                        {target.implemented
                          ? ""
                          : ` ${t("storySettings.exportTargetUnavailableSuffix")}`}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>
              <div
                className={`project-settings-export-target-info is-${selectedTarget.delivery}${isAndroidTarget ? " is-android-target" : ""}${selectedTarget.implemented ? "" : " is-unavailable"}`}
                aria-live="polite"
              >
                <strong>{selectedTargetCopy.name}</strong>
                <span>{selectedTargetCopy.details}</span>
                <small>
                  {!selectedTarget.implemented
                    ? t("storySettings.exportTargetUnavailable")
                    : selectedTarget.delivery === "playable" ||
                        selectedTarget.delivery === "pico-web" ||
                        selectedTarget.delivery === "pico-apk" ||
                        isAndroidTarget
                      ? t("storySettings.exportTargetStatusDirect")
                      : t("storySettings.exportTargetStatusHandoff")}
                </small>
              </div>
              {isAndroidTarget && selectedTarget.implemented ? (
                <>
                  <fieldset className="project-settings-export-formats" aria-label={t("storySettings.androidFormat")}>
                    {([
                      ["apk", "storySettings.androidApk", "storySettings.androidApkHint"],
                      ["aab", "storySettings.androidAab", "storySettings.androidAabHint"],
                      ["update", "storySettings.androidUpdate", "storySettings.androidUpdateHint"],
                    ] as const).map(([format, title, description]) => (
                      <label className="project-settings-export-format" key={format}>
                        <input
                          type="radio"
                          name="android-story-export-format"
                          value={format}
                          checked={androidExportFormat === format}
                          disabled={saving || exporting}
                          onChange={() => setAndroidExportFormat(format)}
                        />
                        <span>
                          <strong>{t(title)}</strong>
                          <small>{t(description)}</small>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                  <p className="project-settings-hint project-settings-export-notice">
                    {t("storySettings.androidBuildRequirement")}
                  </p>
                </>
              ) : null}
              {isPlayableExportTargetImplemented(exportTarget) && !isAndroidTarget && selectedTarget.delivery !== "playable" &&
              selectedTarget.delivery !== "pico-web" &&
              selectedTarget.delivery !== "pico-apk" ? (
                <p className="project-settings-hint project-settings-export-notice">
                  {t("storySettings.exportPlatformRequirement")}
                </p>
              ) : null}
            </>
          )}
          {exportMode === "format" && exportFormat === "douyin-mini-app" ? (
            <div className="project-settings-export-target">
              <label>{t("storySettings.miniAppUrl")}
                <input type="text" inputMode="url" value={playerUrl} placeholder="https://example.com/story/" disabled={saving || exporting} onChange={(event) => setPlayerUrl(event.currentTarget.value)} />
              </label>
              <label>{t("storySettings.miniAppId")}
                <input type="text" value={appId} placeholder="tt…" disabled={saving || exporting} onChange={(event) => setAppId(event.currentTarget.value)} />
              </label>
              <p className="project-settings-hint">{t("storySettings.miniAppSetup")}</p>
            </div>
          ) : null}
          {exportMode === "format" &&
          (exportFormat === "pico-web" ||
            exportFormat === "pico-apk" ||
            exportFormat === "android-apk") ? (
            <p className="project-settings-hint project-settings-export-notice">
              {exportFormat === "android-apk" &&
              !ANDROID_STORY_APK_IMPLEMENTED
                ? t("storySettings.androidApkUnavailable")
                : exportFormat === "pico-apk" &&
              !isPlayableExportTargetImplemented("pico-apk")
                ? t("storySettings.exportTargetUnavailable")
                : t(
                    exportFormat === "pico-web"
                      ? "storySettings.exportPicoRequirement"
                      : "storySettings.exportPicoApkRequirement",
                  )}
            </p>
          ) : null}
          {changed ? (
            <p className="project-settings-hint">
              {translateText("Save project setting changes before exporting.")}
            </p>
          ) : null}
          <button
            className="project-settings-browser"
            type="button"
            disabled={
              !canExport ||
              saving ||
              exporting ||
              changed ||
              (exportMode === "platform" && !selectedTarget.implemented) ||
              (exportMode === "format" &&
                exportFormat === "pico-apk" &&
                !isPlayableExportTargetImplemented("pico-apk")) ||
              (exportMode === "format" &&
                exportFormat === "android-apk" &&
                !ANDROID_STORY_APK_IMPLEMENTED)
            }
            onClick={() => void exportProject()}
          >
            {exporting ? (
              <LoaderCircle className="spin" size={14} />
            ) : (
              <Download size={14} />
            )}
            {exporting
              ? t(exportMode === "format" && isStoryDownloadFormat(exportFormat) ? "storySettings.preparingDownload" : "storySettings.exporting")
              : exportMode === "platform"
                ? isAndroidTarget
                  ? t("storySettings.exportAndroidTarget")
                  : t("storySettings.exportPlatformTarget")
                : t("storySettings.exportSelected")}
          </button>
          {requestedFormat === exportFormat && exportMode === "format" ? (
            <p className="project-settings-hint" role="status">{t("storySettings.downloadRequested")}</p>
          ) : null}
        </fieldset>
        {error ? (
          <p className="project-settings-error" role="alert">
            {error}
          </p>
        ) : null}
        {canPreviewUnconnected && exportMode === "format" && exportFormat === "douyin-mini-app" ? (
          <button type="button" className="project-settings-browser" disabled={!canExport || saving || exporting || changed} onClick={() => void exportProject(true)}>
            {t("storySettings.exportPreviewProject")}
          </button>
        ) : null}
        </div>
        <footer>
          <button
            type="button"
            disabled={saving || exporting}
            onClick={onClose}
          >
          {translateText("Cancel")}
          </button>
          <button
            className="project-settings-submit"
            type="submit"
            disabled={saving || exporting}
          >
            {saving ? <LoaderCircle className="spin" size={14} /> : null}
            {translateText("Save")}
          </button>
        </footer>
      </form>
    </ProjectSettingsDialogFrame>
  );
}
