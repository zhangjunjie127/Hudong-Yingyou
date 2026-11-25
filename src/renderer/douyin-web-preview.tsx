import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiError, playableSandboxUrl } from "./api.js";
import {
  openProjectPreview,
  type DouyinPreviewSource,
} from "./douyin-preview-source.js";
import { FolderOpen, RotateCcw, Smartphone } from "./icons.js";
import { t } from "./i18n.js";
import { createMemoryStorage } from "./playable-player.js";
import { ProjectSettingsDialogFrame } from "./project-settings-dialog.js";
import { PublishedNodePlayer } from "./published-player.js";
import "./douyin-web-preview.css";

export type PreviewInput =
  | { kind: "project"; id: string; save: () => Promise<void> }
  | { kind: "file"; file: File };
type ViewState =
  | { status: "loading" | "empty" }
  | { status: "error"; message: string; unconnected: boolean }
  | { status: "ready"; source: DouyinPreviewSource };

function EmbeddedStory({
  source,
  setTitle,
}: {
  source: DouyinPreviewSource;
  setTitle: (title: string) => void;
}) {
  const [storage] = useState(createMemoryStorage);
  const embedded = useMemo(
    () => ({
      storage,
      frameUrl: playableSandboxUrl(),
      readFile: source.readFile,
      onTitle: setTitle,
    }),
    [storage, source, setTitle],
  );
  return <PublishedNodePlayer manifest={source.manifest} embedded={embedded} />;
}

export default function DouyinWebPreview({
  initial,
  onClose,
}: {
  initial?: PreviewInput;
  onClose?: () => void;
}) {
  const [input, setInput] = useState(initial);
  const [unfinished, setUnfinished] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<ViewState>({
    status: initial ? "loading" : "empty",
  });
  const [title, setTitle] = useState("");
  const [landscape, setLandscape] = useState(false);
  const [run, setRun] = useState(0);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!input) return;
    const controller = new AbortController();
    const { signal } = controller;
    let owned: DouyinPreviewSource | undefined;
    setView({ status: "loading" });
    setTitle("");
    void (async () => {
      if (input.kind === "project") {
        await input.save();
        signal.throwIfAborted();
        return openProjectPreview(input.id, unfinished, signal);
      }
      const { openPreviewZip } = await import("./douyin-preview-zip.js");
      return openPreviewZip(input.file, signal);
    })()
      .then((source) => {
        if (signal.aborted) {
          void source.close().catch(() => {});
          return;
        }
        owned = source;
        setView({ status: "ready", source });
      })
      .catch((cause: unknown) => {
        if (signal.aborted) return;
        const unconnected =
          cause instanceof ApiError &&
          cause.code === "export_unconnected_exits";
        setView({
          status: "error",
          unconnected,
          message: unconnected
            ? t("storyPreview.unconnected")
            : cause instanceof ApiError && cause.code === "preview_limit"
              ? t("storyPreview.limit")
              : cause instanceof Error && cause.message !== "Failed to fetch"
                ? cause.message
                : t("storySettings.exportRequestFailed"),
        });
      });
    return () => {
      controller.abort();
      void owned?.close().catch(() => {});
    };
  }, [input, unfinished, attempt]);

  const ready = view.status === "ready";
  const choose = () => picker.current?.click();
  let content: ReactNode;
  if (view.status === "ready") {
    content = (
      <div className="douyin-preview-device" data-landscape={landscape}>
        <div className="douyin-preview-navigation">
          <span>{title || t("storyPreview.title")}</span>
        </div>
        <div className="douyin-preview-screen">
          <EmbeddedStory key={run} source={view.source} setTitle={setTitle} />
        </div>
      </div>
    );
  } else {
    content = (
      <div className="douyin-preview-message">
        <Smartphone size={28} aria-hidden="true" />
        {view.status === "empty" ? (
          <>
            <h2>{t("storyPreview.openPackage")}</h2>
            <p>{t("storyPreview.empty")}</p>
            <button type="button" onClick={choose}>
              {t("storyPreview.chooseZip")}
            </button>
          </>
        ) : view.status === "error" ? (
          <>
            <p role="alert">{view.message}</p>
            <button
              type="button"
              onClick={() =>
                view.unconnected
                  ? setUnfinished(true)
                  : setAttempt((n) => n + 1)
              }
            >
              {t(
                view.unconnected
                  ? "storyPreview.continueUnconnected"
                  : "common.retry",
              )}
            </button>
          </>
        ) : (
          <p role="status">{t("storyPreview.loading")}</p>
        )}
      </div>
    );
  }
  const body = (
    <div className="douyin-preview-body">
      <div className="douyin-preview-toolbar">
        <div className="douyin-preview-tools">
          <button
            type="button"
            onClick={() => setLandscape(!landscape)}
            disabled={!ready}
            aria-pressed={landscape}
          >
            <Smartphone size={15} aria-hidden="true" />
            {t(landscape ? "storyPreview.portrait" : "storyPreview.landscape")}
          </button>
          <button
            type="button"
            onClick={() => setRun((n) => n + 1)}
            disabled={!ready}
          >
            <RotateCcw size={15} aria-hidden="true" />
            {t("storyPreview.restart")}
          </button>
        </div>
        {view.status !== "empty" && (
          <button type="button" onClick={choose}>
            <FolderOpen size={15} aria-hidden="true" />
            {t("storyPreview.chooseZip")}
          </button>
        )}
        <input
          type="file"
          accept=".zip,application/zip"
          hidden
          ref={picker}
          aria-label={t("storyPreview.chooseZip")}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) {
              setUnfinished(false);
              setInput({ kind: "file", file });
            }
          }}
        />
      </div>
      <div className="douyin-preview-stage">{content}</div>
      <p className="douyin-preview-caption">
        {unfinished && input?.kind === "project"
          ? t("storyPreview.unfinishedLabel") + " "
          : ""}
        {t("storyPreview.boundary")}
      </p>
    </div>
  );
  return onClose ? (
    <ProjectSettingsDialogFrame
      className="douyin-preview-dialog"
      title={t("storyPreview.title")}
      onClose={onClose}
    >
      {body}
    </ProjectSettingsDialogFrame>
  ) : (
    <main className="douyin-preview-standalone">
      <header>
        <h1>{t("storyPreview.title")}</h1>
      </header>
      {body}
    </main>
  );
}
