import {
  isPublishedNodeManifest,
  type PublishedNodeManifest,
} from "../shared/playable-publish.js";
import { ApiError, readStoryPreviewFile, request } from "./api.js";
import { t } from "./i18n.js";
import type { ReadPublishedFile } from "./published-player.js";

export interface DouyinPreviewSource {
  manifest: PublishedNodeManifest;
  readFile: ReadPublishedFile;
  close: () => Promise<void>;
}

export async function openProjectPreview(
  projectId: string,
  unfinished: boolean,
  signal: AbortSignal,
): Promise<DouyinPreviewSource> {
  const base = `/projects/${encodeURIComponent(projectId)}/interactive-story/douyin-previews`;
  // Receive the ID even if the viewer closes during the build, so its temporary files can be released immediately.
  const { id, manifest } = await request<{ id: string; manifest: unknown }>(
    base,
    {
      method: "POST",
      body: JSON.stringify(unfinished ? { previewUnconnected: true } : {}),
    },
  );
  const location = `${base}/${encodeURIComponent(id)}`;
  const close = () => request<void>(location, { method: "DELETE" });
  if (signal.aborted || !isPublishedNodeManifest(manifest)) {
    await close();
    signal.throwIfAborted();
    throw new Error(t("publishedPlayer.invalidManifest"));
  }
  return {
    manifest,
    close,
    async readFile(path) {
      try {
        return await readStoryPreviewFile(location, path, signal);
      } catch (cause) {
        if (cause instanceof ApiError && cause.code === "preview_expired")
          throw new Error(t("storyPreview.expired"));
        throw cause;
      }
    },
  };
}
