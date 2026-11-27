import { t } from "./i18n.js";
const BASE = "./downloads/DouyinWorkbench";
const MAX_ZIP = 4 * 1024 ** 3;
export type WindowsStoryContainer = "windows-exe" | "windows-preview-exe";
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
async function downloadLauncher(): Promise<Uint8Array> {
  const [info, template] = await Promise.all([
    fetch(BASE + ".json", { cache: "no-cache" }),
    fetch(BASE + ".exe", { cache: "no-cache" }),
  ]);
  if (!info.ok || !template.ok)
    throw new Error(t("storyPreview.windowsUnavailable"));
  const meta = await info.json();
  const b = new Uint8Array(await template.arrayBuffer());
  const pe =
    b.byteLength >= 64 ? new DataView(b.buffer).getUint32(60, true) : 0;
  if (
    meta.format !== "HDIDE001" ||
    b.length !== meta.bytes ||
    b.length < 256 ||
    b.length > 64 * 1024 ** 2 ||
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
  return b;
}

export async function windowsStoryDownload(
  downloadUrl: string,
  container: WindowsStoryContainer = "windows-exe",
): Promise<ReadableStream<Uint8Array>> {
  // Claim the short-lived, single-use archive before waiting for the launcher.
  const archive = await fetch(downloadUrl);
  if (
    !archive.ok ||
    !archive.body ||
    !archive.headers.get("content-type")?.includes("application/zip")
  ) {
    await archive.body?.cancel().catch(() => {});
    throw new Error(t("storyPreview.windowsZipFailed"));
  }
  try {
    const launcher = await downloadLauncher();
    return wrapWindowsStory(launcher, archive.body, container);
  } catch (error) {
    await archive.body.cancel().catch(() => {});
    throw error;
  }
}
