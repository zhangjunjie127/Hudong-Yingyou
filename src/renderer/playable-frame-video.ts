/** A frame owns only a MediaSource and a private channel for this backdrop.
 * It never has to fetch media or receive a signed URL. */
export function createFrameVideo(port: MessagePort, onError: () => void) {
  const source =
    typeof MediaSource === "undefined" ? undefined : new MediaSource();
  const url = URL.createObjectURL(source ?? new Blob());
  let video: HTMLVideoElement | undefined;
  let buffer: SourceBuffer | undefined;
  let busy = false,
    ended = false,
    fallback = false,
    closed = false;
  let seek: number | undefined;
  let fileUrl: string | undefined;
  function request(action: string | number) {
    if (closed || busy) return;
    busy = true;
    port.postMessage(action);
  }
  function useFile() {
    if (fallback || closed) return;
    fallback = true;
    request("file");
  }
  function pump() {
    if (
      closed ||
      busy ||
      !video ||
      !source ||
      fallback ||
      !buffer ||
      buffer.updating ||
      source.readyState === "closed"
    )
      return;
    const t = video.currentTime;
    const ranges = buffer.buffered;
    let ahead = 0;
    for (let i = 0; i < ranges.length; i++) {
      if (ranges.start(i) <= t + 0.08 && ranges.end(i) > t)
        ahead = ranges.end(i) - t;
    }
    try {
      if (seek !== undefined) {
        ended = false;
        if (ranges.length) {
          buffer.remove(0, Infinity);
          return;
        }
        request(seek);
        seek = undefined;
        return;
      }
      if (ended) {
        if (source.readyState === "open") source.endOfStream();
        return;
      }
      if (ranges.length && t - ranges.start(0) > 18) {
        buffer.remove(0, t - 10);
        return;
      }
      if (ahead < (video.paused ? 0.25 : 3)) request("next");
    } catch {
      useFile();
    }
  }
  function reposition() {
    if (!video || !source || fallback || closed) return;
    const time = video.currentTime;
    if (!Number.isFinite(source.duration)) return;
    let buffered = false;
    for (let i = 0; i < video.buffered.length; i++) {
      if (video.buffered.start(i) <= time && time < video.buffered.end(i))
        buffered = true;
    }
    // A second drag may land back inside the current range before the
    // outstanding request completes. Only honor the most recent target.
    seek = buffered ? undefined : Math.min(time, source.duration);
    pump();
  }
  function attach(el: HTMLVideoElement) {
    if (closed || el.src !== url || el === video) return;
    video = el;
    video.addEventListener("seeking", reposition);
    video.addEventListener("timeupdate", pump);
    video.addEventListener("play", pump);
    video.addEventListener("error", useFile);
    if (fileUrl) replaceSource();
    else if (!source) useFile();
    else pump();
  }
  function replaceSource() {
    if (!video || !fileUrl || video.src !== url) return;
    const wasPlaying = !video.paused || !!video.error;
    const position = video.currentTime;
    video.src = fileUrl;
    if (position > 0) video.currentTime = position;
    if (wasPlaying) void video.play().catch(() => {});
  }
  port.onmessage = ({ data }) => {
    busy = false;
    if (closed) return;
    if (data.kind === "error") {
      onError();
      return;
    }
    if (data.kind === "file") {
      fileUrl = URL.createObjectURL(data.blob);
      replaceSource();
      return;
    }
    if (fallback) {
      request("file");
      return;
    }
    if (!source || data.kind === "unsupported") {
      useFile();
      return;
    }
    try {
      if (data.kind === "init") {
        source.duration = data.duration;
        buffer = source.addSourceBuffer(data.mime);
        buffer.addEventListener("updateend", pump);
        buffer.addEventListener("error", useFile);
      } else {
        if (seek !== undefined) {
          pump();
          return;
        }
        ended = data.end;
      }
      if (!buffer) throw new Error("Missing video initialization segment");
      buffer.appendBuffer(data.bytes);
    } catch {
      useFile();
    }
  };
  source?.addEventListener("sourceopen", () => request("open"), { once: true });
  return {
    url,
    attach,
    dispose() {
      closed = true;
      port.postMessage("close");
      port.close();
      buffer?.removeEventListener("updateend", pump);
      video?.removeEventListener("seeking", reposition);
      video?.removeEventListener("timeupdate", pump);
      video?.removeEventListener("play", pump);
      video?.removeEventListener("error", useFile);
      if (fileUrl) URL.revokeObjectURL(fileUrl);
    },
  };
}
