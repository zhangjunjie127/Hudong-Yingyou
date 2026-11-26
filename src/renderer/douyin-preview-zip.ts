import {
  BlobReader,
  ZipReader,
  type FileEntry,
} from "@zip.js/zip.js/index-native.js";
import { isPublishedNodeManifest } from "../shared/playable-publish.js";
import { t } from "./i18n.js";
import type { DouyinPreviewSource } from "./douyin-preview-source.js";

const MAX_ENTRIES = 20_000;
const MAX_MEDIA = 512 * 1024 * 1024;
const unsupported = () => new Error(t("storyPreview.unsupportedZip"));

/** Only read published story data. Never mount the archive's HTML, scripts, launcher, or configured external URL. */
export async function openPreviewZip(
  file: File,
  signal: AbortSignal,
): Promise<DouyinPreviewSource> {
  const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  const entries = new Map<string, FileEntry>();
  const close = () => reader.close();
  async function read(name: string, limit: number) {
    signal.throwIfAborted();
    const entry = entries.get(name);
    if (!entry || entry.encrypted) throw unsupported();
    if (entry.uncompressedSize > limit)
      throw new Error(t("storyPreview.entryTooLarge"));
    let size = 0;
    const chunks: Blob[] = [];
    await entry.getData(
      new WritableStream<Uint8Array<ArrayBuffer>>({
        write(chunk) {
          size += chunk.byteLength;
          if (size > limit || size > entry.uncompressedSize)
            throw new Error(t("storyPreview.entryTooLarge"));
          chunks.push(new Blob([chunk]));
        },
      }),
      { signal, checkSignature: true },
    );
    if (size !== entry.uncompressedSize) throw unsupported();
    return new Blob(chunks).arrayBuffer();
  }
  try {
    let count = 0;
    for await (const entry of reader.getEntriesGenerator()) {
      signal.throwIfAborted();
      if (++count > MAX_ENTRIES)
        throw new Error(t("storyPreview.tooManyEntries"));
      if (entry.directory) continue;
      if (entries.has(entry.filename)) throw unsupported();
      entries.set(entry.filename, entry);
    }
    const manifests = [...entries.keys()].filter(
      (name) =>
        /^(?:[^/\\]+\/)*web\/manifest\.json$/.test(name) &&
        !name.split("/").some((p) => p === "." || p === ".."),
    );
    if (manifests.length !== 1) throw unsupported();
    const web = manifests[0]!.slice(0, -"manifest.json".length);
    const root = web.slice(0, -"web/".length);
    const configs = [...entries.keys()].filter(
      (name) =>
        name.startsWith(root) &&
        /^[^/\\]+\/project\.config\.json$/.test(name.slice(root.length)) &&
        entries.has(name.replace(/project\.config\.json$/, "app.json")),
    );
    if (configs.length !== 1) throw unsupported();
    const config = JSON.parse(
      new TextDecoder().decode(await read(configs[0]!, 1024 * 1024)),
    );
    if (config?.compileType !== "miniprogram") throw unsupported();
    const manifest: unknown = JSON.parse(
      new TextDecoder().decode(
        await read(web + "manifest.json", 4 * 1024 * 1024),
      ),
    );
    if (!isPublishedNodeManifest(manifest) || manifest.mediaLoading !== "scene")
      throw unsupported();
    const allowed = new Set([
      manifest.definition.path,
      ...Object.values(manifest.assets).map((a) => a.path),
    ]);
    for (const path of allowed) {
      if (
        path
          .slice(2)
          .split("/")
          .some((p) => p === "." || p === "..") ||
        !entries.has(web + path.slice(2))
      )
        throw unsupported();
    }
    return {
      manifest,
      close,
      readFile(path, maxBytes) {
        if (!allowed.has(path)) throw unsupported();
        return read(web + path.slice(2), Math.min(MAX_MEDIA, maxBytes));
      },
    };
  } catch (cause) {
    await close();
    signal.throwIfAborted();
    if (
      cause instanceof Error &&
      [
        t("storyPreview.tooManyEntries"),
        t("storyPreview.entryTooLarge"),
      ].includes(cause.message)
    )
      throw cause;
    throw unsupported();
  }
}
