import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ApiError, playableSandboxUrl } from "./api.js";
import {
  openProjectPreview,
  type DouyinPreviewSource,
} from "./douyin-preview-source.js";
import { FolderOpen, RotateCcw, Smartphone } from "./icons.js";
import { t } from "./i18n.js";
import { createMemoryStorage } from "./playable-player.js";
import { PublishedNodePlayer } from "./published-player.js";
import "./douyin-web-preview.css";

type PreviewInput =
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

type ProjectInput = Extract<PreviewInput, { kind: "project" }>;

export function ExportPhoneSimulator({
  projectId,
  projectName,
  beforePreview,
  blocked,
}: {
  projectId: string;
  projectName: string;
  beforePreview: () => Promise<void>;
  blocked?: string;
}) {
  // Editing AppID, starting a download or receiving an editor update must not restart a playing scene.
  const save = useRef(beforePreview);
  useLayoutEffect(() => {
    save.current = beforePreview;
  }, [beforePreview]);
  const input = useMemo<ProjectInput>(
    () => ({ kind: "project", id: projectId, save: () => save.current() }),
    [projectId],
  );
  return (
    <PreviewPanel
      key={projectId}
      input={input}
      projectName={projectName}
      blocked={blocked}
    />
  );
}

export default function DouyinWebPreview() {
  const [input, setInput] = useState<Extract<PreviewInput, { kind: "file" }>>();
  const picker = useRef<HTMLInputElement>(null);
  return (
    <main className="douyin-preview-standalone">
      <header>
        <h1>{t("storyPreview.title")}</h1>
      </header>
      <input
        type="file"
        accept=".zip,application/zip"
        hidden
        ref={picker}
        aria-label={t("storyPreview.chooseZip")}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) setInput({ kind: "file", file });
        }}
      />
      <PreviewPanel input={input} choose={() => picker.current?.click()} />
    </main>
  );
}

function PreviewPanel({
  input,
  projectName,
  blocked,
  choose,
}: {
  input?: PreviewInput;
  projectName?: string;
  blocked?: string;
  choose?: () => void;
}) {
  const [unfinished, setUnfinished] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<ViewState>({
    status: input ? "loading" : "empty",
  });
  const [title, setTitle] = useState("");
  const [landscape, setLandscape] = useState(false);
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (!input || blocked) {
      setView({ status: input ? "loading" : "empty" });
      return;
    }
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
  }, [input, unfinished, attempt, blocked]);

  const ready = !blocked && view.status === "ready";
  let screen: ReactNode;
  if (view.status === "ready" && !blocked) {
    screen = (
      <EmbeddedStory key={run} source={view.source} setTitle={setTitle} />
    );
  } else {
    screen = (
      <div className="douyin-preview-message">
        <Smartphone size={26} aria-hidden="true" />
        {blocked ? (
          <p role="status">{blocked}</p>
        ) : view.status === "empty" ? (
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
  const content = (
    <div
      className="douyin-preview-device"
      data-landscape={landscape}
      data-empty={!input}
      role="region"
      aria-label={t("storyPreview.simulator")}
    >
      <div className="douyin-device-status" aria-hidden="true">
        <span>9:41</span>
        <i className="douyin-device-speaker" />
        <i className="douyin-device-battery" />
      </div>
      <div className="douyin-preview-navigation">
        <span>{title || projectName || t("storyPreview.title")}</span>
        <span className="douyin-preview-capsule" aria-hidden="true">
          <i>•••</i><i>◉</i>
        </span>
      </div>
      <div className="douyin-preview-screen">{screen}</div>
      <div className="douyin-device-home" aria-hidden="true">
        <i />
      </div>
    </div>
  );
  return (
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
        {choose && view.status !== "empty" && (
          <button type="button" onClick={choose}>
            <FolderOpen size={15} aria-hidden="true" />
            {t("storyPreview.chooseZip")}
          </button>
        )}
      </div>
      <div className="douyin-preview-stage">{content}</div>
      <p className="douyin-preview-caption">
        {unfinished && input?.kind === "project"
          ? t("storyPreview.unfinishedLabel") + " "
          : ""}
        {t(
          input?.kind === "project"
            ? "storyPreview.inlineHint"
            : "storyPreview.boundary",
        )}
      </p>
    </div>
  );
}
