import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Box, Film, FolderOpen, Image as ImageIcon, Layers3, LoaderCircle, Music2, RefreshCw, X } from "./icons.js";
import type { LibrarySourceFolderCategory, LibrarySourceFolders } from "../shared/contracts.js";
import { readLanguage, t, translateText } from "./i18n.js";

export function LibrarySourceFoldersControl({
  folders,
  onChoose,
  onClear,
  onRefresh,
  categories: visibleCategories,
  compact = false,
}: {
  folders: LibrarySourceFolders;
  onChoose: (category: LibrarySourceFolderCategory) => void;
  onClear: (category: LibrarySourceFolderCategory) => void;
  onRefresh?: () => Promise<void>;
  categories?: readonly LibrarySourceFolderCategory[];
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number }>();
  const trigger = useRef<HTMLButtonElement>(null);
  const language = readLanguage();
  const categories: readonly {
    id: LibrarySourceFolderCategory;
    label:
      | "library.sourceFolders.video"
      | "library.sourceFolders.audio"
      | "library.sourceFolders.image"
      | "library.sourceFolders.ui"
      | "library.sourceFolders.model";
    Icon: typeof Film;
  }[] = [
    { id: "video", label: "library.sourceFolders.video", Icon: Film },
    { id: "audio", label: "library.sourceFolders.audio", Icon: Music2 },
    { id: "image", label: "library.sourceFolders.image", Icon: ImageIcon },
    { id: "ui", label: "library.sourceFolders.ui", Icon: Layers3 },
    { id: "model", label: "library.sourceFolders.model", Icon: Box },
  ];
  const shownCategories = visibleCategories
    ? categories.filter(({ id }) => visibleCategories.includes(id))
    : categories;
  const hasSelectedFolder = shownCategories.some(({ id }) => folders[id]);
  const popover = open ? (
    <section
      className={`library-folder-popover${compact ? " is-compact-popup" : ""}`}
      style={
        compact && position
          ? { left: position.left, top: position.top }
          : undefined
      }
      role="dialog"
      aria-label={translateText("Local asset folders", language)}
    >
      <header>
        <strong>{translateText("Local asset folders", language)}</strong>
        <button type="button" aria-label={translateText("Close", language)} onClick={() => setOpen(false)}>
          <X size={14} />
        </button>
      </header>
      <div className="library-folder-list">
        {shownCategories.map(({ id, label, Icon }) => {
          const folder = folders[id];
          const actionLabel = folder ? "Change folder" : "Choose folder";
          return (
            <div
              className={`library-folder-row${folder ? " is-set" : ""}`}
              data-folder-category={id}
              key={id}
            >
              <span className={`library-folder-kind-icon is-${id}`}>
                <Icon size={18} />
              </span>
              <div className="library-folder-details">
                <div className="library-folder-heading">
                  <strong>{t(label, { lng: language })}</strong>
                  <span className="library-folder-status">
                    {translateText(folder ? "Folder selected" : "Not set", language)}
                  </span>
                </div>
                <div
                  className={`library-folder-path${folder ? "" : " is-empty"}`}
                  title={folder}
                >
                  <FolderOpen size={13} />
                  <span>{folder || translateText("No folder selected", language)}</span>
                </div>
              </div>
              <div className="library-folder-actions">
                <button
                  type="button"
                  className="library-folder-action"
                  aria-label={`${translateText(actionLabel, language)}: ${t(label, { lng: language })}`}
                  title={translateText(actionLabel, language)}
                  onClick={() => onChoose(id)}
                >
                  <FolderOpen size={15} />
                </button>
                {folder ? (
                  <button
                    type="button"
                    className="library-folder-action is-clear"
                    aria-label={`${t("library.sourceFolders.remove", { lng: language })}: ${t(label, { lng: language })}`}
                    title={t("library.sourceFolders.remove", { lng: language })}
                    onClick={() => onClear(id)}
                  >
                    <X size={14} />
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
      <p className="library-folder-help">
        {translateText("If browser access expires, select the folder again to reconnect.", language)}
      </p>
    </section>
  ) : null;
  return (
    <div className={`library-source-folders${compact ? " is-compact" : ""}`}>
      {onRefresh ? (
        <button
          className="library-folder-refresh"
          type="button"
          title={t("library.refreshLocalAssets")}
          aria-label={t("library.refreshLocalAssets")}
          disabled={refreshing || !hasSelectedFolder}
          onClick={() => {
            if (refreshing) return;
            setRefreshing(true);
            void onRefresh().catch(() => undefined).finally(() => setRefreshing(false));
          }}
        >
          {refreshing ? <LoaderCircle size={15} className="spin" /> : <RefreshCw size={15} />}
        </button>
      ) : null}
      <button
        ref={trigger}
        className="library-folder-trigger"
        type="button"
        title={translateText("Local asset folders", language)}
        aria-label={translateText("Local asset folders", language)}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          if (open) {
            setOpen(false);
            return;
          }
          if (compact) {
            const bounds = trigger.current?.getBoundingClientRect();
            if (bounds) {
              setPosition({
                left: Math.max(8, Math.min(bounds.right - 360, window.innerWidth - 368)),
                top: Math.max(8, Math.min(bounds.bottom + 6, window.innerHeight - 280)),
              });
            }
          }
          setOpen(true);
        }}
      >
        <FolderOpen size={15} />
      </button>
      {compact && popover ? createPortal(popover, document.body) : popover}
    </div>
  );
}
