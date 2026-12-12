import type { LibraryAsset } from "../shared/contracts.js";
import { VIDEO_PART_BYTES, type VideoUploadType } from "../shared/video-upload.js";

type Send = <T>(path: string, init?: RequestInit) => Promise<T>;

async function retry<T>(run: () => Promise<T>, signal: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try { return await run(); }
    catch (err) {
      const status = (err as { status?: number } | null)?.status;
      if (attempt >= 2 || signal.aborted || !(err instanceof TypeError || status === 408 || status === 429 || (status !== undefined && status >= 500))) throw err;
      await new Promise(resolve => setTimeout(resolve, 300 * 2 ** attempt));
    }
  }
}

export async function uploadVideoParts(
  file: File, mediaType: VideoUploadType, duration: number | undefined, send: Send,
  onProgress?: (uploaded: number, total: number) => void,
  beginUpload: <T>(path: string, init: RequestInit) => Promise<T> = send,
): Promise<LibraryAsset> {
  const { id, partUrls } = await beginUpload<{ id: string; partUrls?: string[] }>("/library/video-uploads", {
    method: "POST", body: JSON.stringify({ direct: true, name: file.name, size: file.size, mediaType, duration }),
  });
  const base = "/library/video-uploads/" + encodeURIComponent(id);
  const controller = new AbortController();
  let next = 0;
  let uploaded = 0;
  async function worker() {
    while (next * VIDEO_PART_BYTES < file.size) {
      controller.signal.throwIfAborted();
      const index = next++;
      const start = index * VIDEO_PART_BYTES;
      const body = file.slice(start, Math.min(file.size, start + VIDEO_PART_BYTES));
      if (partUrls) {
        const url = partUrls[index];
        if (!url || new URL(url).protocol !== "https:") throw new Error("Invalid direct video part URL.");
        await retry(async () => {
          const response = await fetch(url, { method: "PUT", body, headers: { "content-type": "application/octet-stream" },
            credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", signal: controller.signal });
          if (!response.ok) throw Object.assign(new Error("Direct video part upload failed."), {status:response.status});
        }, controller.signal);
      } else await retry(() => send(base + "/parts/" + index, {
        method: "PUT", headers: { "content-type": "application/octet-stream" }, body, signal: controller.signal,
      }), controller.signal);
      uploaded += body.size;
      onProgress?.(uploaded, file.size);
    }
  }
  try {
    onProgress?.(0, file.size);
    await Promise.all(Array.from({ length: 3 }, worker));
    return await retry(() => send<LibraryAsset>(base + "/finish", { method: "POST", signal: controller.signal }), controller.signal);
  } finally {
    controller.abort();
    // A closed tab or unavailable network is covered by the worker's staging expiry.
    void send(base, { method: "DELETE" }).catch(() => {});
  }
}
