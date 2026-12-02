import { t } from "./i18n.js";
import type { WindowsStoryContainer } from "../shared/story-download-formats.js";
export type { WindowsStoryContainer };
const BASE = "./downloads/DouyinWorkbench";
const MAX_ZIP = 4 * 1024 ** 3;
export function wrapWindowsStory(
  launcher: Uint8Array,
  zip: ReadableStream<Uint8Array>,
  container: WindowsStoryContainer = "windows-exe",
): ReadableStream<Uint8Array> {
  const reader = zip.getReader();
  let header = true,
    size = 0;
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      if (header) {
        header = false;
        c.enqueue(launcher);
        return;
      }
      try {
        const part = await reader.read();
        if (!part.done) {
          size += part.value.byteLength;
          if (size > MAX_ZIP)
            throw new Error(t("storyPreview.windowsTooLarge"));
          c.enqueue(part.value);
          return;
        }
        if (!size) throw new Error(t("storyPreview.windowsEmpty"));
        const tail = new Uint8Array(16);
        tail.set(new TextEncoder().encode(
          container === "windows-preview-exe" ? "HDWBPK01" : "HDIDE001",
        ));
        new DataView(tail.buffer).setBigUint64(8, BigInt(size), true);
        c.enqueue(tail);
        c.close();
        reader.releaseLock();
      } catch (e) {
        await reader.cancel(e).catch(() => {});
        c.error(e);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}
let verifiedLauncher: { sha256: string; bytes: Uint8Array } | undefined;

async function downloadLauncher(): Promise<Uint8Array> {
  const info = await fetch(BASE + ".json", { cache: "no-cache" });
  if (!info.ok) throw new Error(t("storyPreview.windowsUnavailable"));
  const meta = await info.json();
  if (meta?.format !== "HDIDE001" || !Number.isSafeInteger(meta.bytes) ||
      meta.bytes < 256 || meta.bytes > 64 * 1024 ** 2 ||
      typeof meta.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(meta.sha256))
    throw new Error(t("storyPreview.windowsInvalid"));
  if (verifiedLauncher && verifiedLauncher.sha256 === meta.sha256 && verifiedLauncher.bytes.length === meta.bytes)
    return verifiedLauncher.bytes;
  const template = await fetch(BASE + ".exe", { cache: "no-cache" });
  if (!template.ok) throw new Error(t("storyPreview.windowsUnavailable"));
  const b = new Uint8Array(await template.arrayBuffer());
  const pe =
    b.byteLength >= 64 ? new DataView(b.buffer).getUint32(60, true) : 0;
  if (
    b.length !== meta.bytes ||
    b[0] !== 77 ||
    b[1] !== 90 ||
    pe + 4 > b.length ||
    b[pe] !== 80 ||
    b[pe + 1] !== 69
  )
    throw new Error(t("storyPreview.windowsInvalid"));
  const hash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", b)),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  if (hash !== meta.sha256) throw new Error(t("storyPreview.windowsInvalid"));
  verifiedLauncher = { sha256: hash, bytes: b };
  return b;
}

export async function windowsStoryDownload(
  prepareArchive: () => Promise<string>,
  container: WindowsStoryContainer = "windows-exe",
): Promise<ReadableStream<Uint8Array>> {
  // A prepared link expires; an opened response can also time out while unread.
  // Start neither until the launcher is ready to stream into the export.
  const launcher = await downloadLauncher();
  const archive = await fetch(await prepareArchive());
  if (
    !archive.ok ||
    !archive.body ||
    !archive.headers.get("content-type")?.includes("application/zip")
  ) {
    await archive.body?.cancel().catch(() => {});
    throw new Error(t("storyPreview.windowsZipFailed"));
  }
  return wrapWindowsStory(launcher, archive.body, container);
}
