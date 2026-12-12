import type { NodePlayerDefinition } from "../shared/playable-player-protocol.js";
import { playableBackdropAsset } from "../shared/playable-backdrop.js";
import { playableBrowserAssetSource } from "../shared/playable-nodes.js";
import { apiUrl, getLibraryAsset, readVideoStart } from "./api.js";

export interface PreviewVideo {
  id: string;
  url: string;
  connect: (port: MessagePort, signal: AbortSignal, first?: Response) => void;
}

/** Keep the authenticated endpoint and short-lived OSS redirect in the editor.
 * The frame can request the next segment or a time, never a URL or asset ID. */
export function previewVideo(
  definition: NodePlayerDefinition,
  nodeId: string,
  cache?: Map<string, Blob>,
): PreviewVideo | undefined {
  const backdrop = playableBackdropAsset(
    definition.compiled.nodes[nodeId]?.html ?? "",
  );
  if (backdrop?.type !== "video") return;
  const id = backdrop.assetId;
  const asset = definition.graph.assets[id];
  if (
    asset?.type !== "video" ||
    !definition.graph.nodes.find((n) => n.id === nodeId)?.assets.includes(id)
  )
    return;
  const source = playableBrowserAssetSource(asset);
  if (source.kind !== "library" || cache?.has("library:" + source.assetId))
    return;
  const url = apiUrl(
    "/library/assets/" + encodeURIComponent(source.assetId) + "/content",
  );
  return {
    id,
    url,
    connect: (port, signal, first) =>
      servePreviewVideo(port, url, source.assetId, signal, first),
  };
}

/** Prime the first MP4 range on navigation. The frame consumes this same
 * response, including a complete file from a server without range support. */
export async function prepareSceneVideo(video: PreviewVideo, signal: AbortSignal) {
  const first = await readVideoStart(video.url, 256 * 1024, signal);
  return (port: MessagePort) => video.connect(port, signal, first);
}

function servePreviewVideo(
  port: MessagePort,
  url: string,
  assetId: string,
  session: AbortSignal,
  first?: Response,
) {
  const controller = new AbortController();
  const signal = controller.signal;
  const stop = () => controller.abort();
  if (session.aborted) {
    port.close();
    return;
  }
  session.addEventListener("abort", stop, { once: true });
  let endpoint = url;
  let complete: Blob | undefined;
  const read = async (start: number, end: number) => {
    signal.throwIfAborted();
    const init = { headers: { Range: `bytes=${start}-${end - 1}` }, signal };
    let response = first ?? await fetch(endpoint, init).catch((cause) => {
      if (signal.aborted || endpoint === url) throw cause;
      return fetch(url, init);
    });
    first = undefined;
    if (!response.ok && endpoint !== url) response = await fetch(url, init);
    if (response.status === 200) {
      complete = await response.blob();
      throw new Error("Server returned full video");
    }
    if (response.status !== 206) throw new Error("Video range unavailable");
    if (response.redirected && response.url.startsWith("https://"))
      endpoint = response.url;
    return response.arrayBuffer();
  };
  let movie:
    | Awaited<ReturnType<typeof import("./playable-mp4.js").openMp4Segments>>
    | undefined;
  let busy = false;
  const fallback = async () => {
    if (first?.status === 200) complete = await first.blob();
    else if (first) await first.body?.cancel();
    first = undefined;
    const blob = complete ?? (await getLibraryAsset(assetId, signal));
    if (!signal.aborted) port.postMessage({ kind: "file", blob });
  };
  port.onmessage = async ({ data }) => {
    if (data === "close") {
      controller.abort();
      return;
    }
    if (busy || signal.aborted) return;
    busy = true;
    try {
      if (data === "file") await fallback();
      else if (data === "open" && !movie) {
        const { openMp4Segments } = await import("./playable-mp4.js");
        movie = await openMp4Segments(read);
        if (!signal.aborted)
          port.postMessage(
            {
              kind: "init",
              mime: movie.mime,
              duration: movie.duration,
              bytes: movie.init,
            },
            [movie.init],
          );
      } else if (
        movie &&
        (data === "next" ||
          (typeof data === "number" && data >= 0 && data <= movie.duration))
      ) {
        const segment = await movie.segment(data === "next" ? undefined : data);
        if (!signal.aborted)
          port.postMessage({ kind: "segment", ...segment }, [segment.bytes]);
      }
    } catch {
      if (!signal.aborted)
        port.postMessage({ kind: data === "file" ? "error" : "unsupported" });
    } finally {
      busy = false;
    }
  };
  signal.addEventListener("abort", () => {
    session.removeEventListener("abort", stop);
    port.close();
  }, { once: true });
}
