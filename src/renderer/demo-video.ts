import {
  MP4, QTFF, WEBM, MATROSKA, MPEG_TS, OGG, AudioBufferSink, AudioBufferSource, UrlSource, BufferTarget, CanvasSource,
  Input, Mp4OutputFormat, Output, Quality, StreamTarget, VideoSampleSink, canEncodeAudio, canEncodeVideo,
  type InputAudioTrack, type InputVideoTrack, type StreamTargetChunk,
} from "mediabunny";
import { playableBackdropAsset } from "../shared/playable-backdrop.js";
import type { NodePlayerDefinition, PlayableHostMessage } from "../shared/playable-player-protocol.js";
import { PLAYABLE_IFRAME_SANDBOX } from "../shared/playable-sandbox.js";
import { apiUrl, getNodeRuntime } from "./api.js";
import { DEMO_ANIMATION_FPS, DEMO_PRESS_DELAY, demoClips, demoOutputSize, demoRoute, demoSourceFrames, writeDemoButtonSound, type DemoClip, type DemoSegment } from "./demo-route.js";
import { BUTTON_SOUND_RATE as rate } from "../shared/playable-button-sound.js";
import type { DemoFrame, DemoLayer } from "./demo-surface.js";
import { t } from "./i18n.js";
import { loadPlayableAssets } from "./playable-assets.js";
import { loadPlayableEmbeddedFontAssets } from "./playable-embedded-font-assets.js";

type Progress = (value: { current: number; total: number; percent: number }) => void;
type LayerMetadata = { boundaries: number[]; prompt: boolean };

// The encoder streams the active backdrop directly. Never materialize the movie
// (or obsolete video IDs on a copied node) a second time in the preview iframe.
function demoDefinition(definition: NodePlayerDefinition): NodePlayerDefinition {
  const { graph } = definition;
  const nodes = graph.nodes.map((node) => ({
    ...node, assets: node.assets.filter((id) => graph.assets[id]?.type !== "video"),
  }));
  return { ...definition, graph: { ...graph, nodes } };
}

function openVideo(projectId: string, definition: NodePlayerDefinition, id: string) {
  const asset = definition.graph.assets[id];
  if (!asset || asset.type !== "video") throw new Error(id);
  const source = asset.source;
  const url = source.kind === "library"
    ? apiUrl(`/library/assets/${encodeURIComponent(source.assetId)}/content`)
    : apiUrl(`/projects/${encodeURIComponent(projectId)}/files/raw?path=${encodeURIComponent(source.path)}`);
  return new Input({
    formats: [MP4, QTFF, WEBM, MATROSKA, MPEG_TS, OGG],
    source: new UrlSource(new URL(url, location.href), {
      maxCacheSize: 32 * 1024 * 1024,
      // UrlSource only retries rejected fetches, not transient HTTP errors.
      async fetchFn(resource, init) {
        const response = await fetch(resource, init);
        if (response.status >= 500 && response.status <= 504) {
          await response.body?.cancel();
          throw new Error(`HTTP ${response.status} ${response.statusText}`);
        }
        return response;
      },
      getRetryDelay: (n) => n <= 5 ? 0.5 * 2 ** (n - 1) : null,
    }),
  });
}

async function movieSize(projectId: string, definition: NodePlayerDefinition, route: DemoSegment[], signal: AbortSignal) {
  const seen = new Set<string>();
  const sizes = [];
  for (const { node } of route) {
    signal.throwIfAborted();
    const backdrop = playableBackdropAsset(definition.compiled.nodes[node.id]!.html);
    if (backdrop?.type !== "video" || seen.has(backdrop.assetId)) continue;
    seen.add(backdrop.assetId);
    const input = openVideo(projectId, definition, backdrop.assetId);
    const abort = () => input.dispose();
    signal.addEventListener("abort", abort, { once: true });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error(t("storySettings.demoUnsupported"));
      sizes.push({ width: await track.getDisplayWidth(), height: await track.getDisplayHeight() });
    } catch (error) {
      signal.throwIfAborted();
      throw new Error(t("storySettings.demoSceneError", {
        name: node.title, detail: error instanceof Error ? error.message : String(error),
      }));
    } finally {
      signal.removeEventListener("abort", abort);
      input.dispose();
    }
  }
  return demoOutputSize(definition.graph.viewport, sizes);
}

function readPort<T>(port: MessagePort, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => finish(signal.reason);
    const timer = window.setTimeout(() => finish(new Error(t("storySettings.demoTimeout"))), 30000);
    function finish(error?: unknown, value?: T) {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      port.onmessage = null;
      if (error) reject(error);
      else resolve(value!);
    }
    signal.addEventListener("abort", abort, { once: true });
    port.onmessage = ({ data }) => finish(data.error && new Error(data.error), data);
  });
}

async function previewLayer(definition: NodePlayerDefinition, segment: DemoSegment, assets: Record<string, Blob>, signal: AbortSignal) {
  const fontAssets = await loadPlayableEmbeddedFontAssets();
  const frame = document.createElement("iframe");
  const { width, height } = definition.graph.viewport;
  frame.sandbox.value = PLAYABLE_IFRAME_SANDBOX;
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = `position:fixed;inset:0;width:${width}px;height:${height}px;border:0;opacity:0;pointer-events:none`;
  const channel = new MessageChannel();
  const port = channel.port1;
  frame.onload = () => {
    frame.contentWindow?.postMessage({
      kind: "putenggame:playable:init", instanceId: crypto.randomUUID(), definition,
      preview: { policy: "report", startNodeId: segment.node.id },
      demoPort: channel.port2,
      assets: {
        ...fontAssets,
        ...Object.fromEntries(Object.entries(assets).map(([id, blob]) => [id, { blob, contentType: blob.type }])),
      },
    } satisfies PlayableHostMessage, "*", [channel.port2]);
  };
  frame.src = "./playable-sandbox.html";
  document.body.append(frame);
  let layer: DemoLayer | undefined;
  let lastKey = "";
  return {
    ready: () => readPort<LayerMetadata>(port, signal),
    async draw(ctx: CanvasRenderingContext2D, meta: LayerMetadata, request: DemoFrame) {
      const key = JSON.stringify([meta.boundaries.filter((x) => x <= request.time).length,
        request.ended, request.action?.index, request.progress, request.release, request.blink]);
      if (!layer || key !== lastKey) {
        port.postMessage({ ...request, width: ctx.canvas.width, height: ctx.canvas.height });
        const next = await readPort<DemoLayer>(port, signal);
        layer?.bitmap.close();
        layer = next;
        lastKey = key;
      }
      ctx.drawImage(layer.bitmap, 0, 0, ctx.canvas.width, ctx.canvas.height);
    },
    close() {
      layer?.bitmap.close();
      frame.onload = null;
      frame.remove();
      port.close();
    },
  };
}

function gesture(clip: DemoClip, seconds: number): Pick<DemoFrame, "action" | "progress" | "release"> {
  const { action } = clip;
  if (!action) return {};
  const elapsed = seconds - DEMO_PRESS_DELAY;
  if (elapsed < 0) return {};
  const ratio = Math.min(1, elapsed / action.duration);
  if (action.gesture === "tap") {
    const phase = ratio * action.count;
    const release = ratio === 1 || phase % 1 >= 0.77;
    return { action, progress: release ? Math.ceil(phase) / action.count : Math.floor(phase) / action.count, release };
  }
  return { action, progress: action.failed && action.gesture === "hold" ? ratio * 0.45 : ratio, release: elapsed >= action.duration + 0.1 };
}

// Render short, sample-aligned blocks so adjacent videos can use different
// channel layouts and sample rates without retaining a feature-length PCM buffer.
export async function audioBlock(track: InputAudioTrack | null, start: number, length: number, signal: AbortSignal) {
  if (!track) return new AudioBuffer({ length, sampleRate: rate, numberOfChannels: 2 });
  const mix = new OfflineAudioContext(2, length, rate);
  const end = start + length / rate;
  for await (const { timestamp, buffer } of new AudioBufferSink(track).buffers(Math.max(0, start - 0.1), end)) {
    signal.throwIfAborted();
    if (timestamp + buffer.duration <= start) continue;
    const source = mix.createBufferSource();
    source.buffer = buffer;
    source.connect(mix.destination);
    source.start(Math.max(0, timestamp - start), Math.max(0, start - timestamp));
  }
  return mix.startRendering();
}

async function* backgrounds(track: InputVideoTrack | null, start: number, duration: number, clip: DemoClip) {
  const sink = track && new VideoSampleSink(track);
  if (sink && clip.moving) {
    const from = start + clip.time;
    yield* demoSourceFrames(sink.samples(from, from + clip.duration), from, clip.duration);
    return;
  }
  // Only stills and gestures have a synthetic frame clock.
  const sample = await sink?.getSample(start + Math.min(Math.max(0, duration - 0.001), clip.time));
  try {
    for (let i = 0; i < Math.ceil(clip.duration * DEMO_ANIMATION_FPS - 1e-6); i++) {
      const elapsed = i / DEMO_ANIMATION_FPS;
      yield { sample, elapsed, duration: Math.min(1 / DEMO_ANIMATION_FPS, clip.duration - elapsed) };
    }
  } finally {
    sample?.close();
  }
}

async function renderSegment(
  projectId: string, definition: NodePlayerDefinition, segment: DemoSegment, assets: Record<string, Blob>,
  ctx: CanvasRenderingContext2D, video: CanvasSource, audio: AudioBufferSource, offset: number,
  signal: AbortSignal, progress: (percent: number) => void,
) {
  const backdrop = playableBackdropAsset(definition.compiled.nodes[segment.node.id]!.html);
  const input = backdrop?.type === "video" ? openVideo(projectId, definition, backdrop.assetId) : undefined;
  const abort = () => input?.dispose();
  signal.addEventListener("abort", abort, { once: true });
  const surface = await previewLayer(definition, segment, assets, signal);
  let still: ImageBitmap | undefined;
  try {
    const meta = await surface.ready();
    if (backdrop?.type === "image") still = await createImageBitmap(assets[backdrop.assetId]!);
    const track = await input?.getPrimaryVideoTrack() ?? null;
    const sound = await input?.getPrimaryAudioTrack() ?? null;
    const start = await track?.getFirstTimestamp() ?? 0;
    const duration = track ? (await track.computeDuration()) - start : undefined;
    if ((input && (!track || !duration || !Number.isFinite(duration) || !await track.canDecode())) ||
        (sound && !await sound.canDecode())) throw new Error(t("storySettings.demoUnsupported"));
    const clips = demoClips(segment, duration);
    for (const { action } of clips) {
      if (action && ((action.end !== undefined && action.end <= action.start) ||
          (duration !== undefined && action.start > duration + 0.05))) {
        throw new Error(t("storySettings.demoMissingControl", { name: action.label }));
      }
    }
    const total = clips.reduce((n, clip) => n + clip.duration, 0);
    let done = 0;
    let lastPercent = 0;
    for (const clip of clips) {
      const clipStart = offset + done;
      // Round absolute PCM boundaries, never the lengths of individual frames or clips.
      const audioStart = Math.round(clipStart * rate);
      const audioEnd = Math.round((clipStart + clip.duration) * rate);
      let cursor = audioStart;
      let rendered = false;
      for await (const { sample, elapsed, duration: span } of backgrounds(track, start, duration ?? 0, clip)) {
        signal.throwIfAborted();
        while (cursor < audioEnd && cursor < Math.round((clipStart + elapsed + span) * rate)) {
          const length = Math.min(rate * 2, audioEnd - cursor);
          const block = await audioBlock(clip.moving ? sound : null,
            start + clip.time + (cursor - audioStart) / rate, length, signal);
          if (clip.action?.buttonSound) {
            writeDemoButtonSound(clip.action, cursor - audioStart, block.getChannelData(0));
            block.copyToChannel(block.getChannelData(0), 1);
          }
          await audio.add(block);
          cursor += length;
        }
        const { width, height } = ctx.canvas;
        ctx.fillStyle = "black";
        ctx.fillRect(0, 0, width, height);
        if (sample) {
          sample.drawWithFit(ctx, { fit: "cover" });
          // Finish the GPU copy before the decoder reuses its surface. Otherwise
          // some hardware-decoded HEVC frames show a later picture, then jump back.
          if (clip.moving) ctx.getImageData(0, 0, 1, 1);
        } else if (track) throw new Error(t("storySettings.demoUnsupported"));
        else if (still) {
          const scale = Math.max(width / still.width, height / still.height);
          const w = still.width * scale, h = still.height * scale;
          ctx.drawImage(still, (width - w) / 2, (height - h) / 2, w, h);
        }
        const time = clip.time + (clip.moving ? elapsed : 0);
        await surface.draw(ctx, meta, {
          time, ended: duration !== undefined && time >= duration, revisit: segment.revisit,
          blink: meta.prompt && Math.floor((done + elapsed) * DEMO_ANIMATION_FPS / 13) % 2 === 1, ...gesture(clip, elapsed),
        });
        await video.add(clipStart + elapsed, span);
        rendered = true;
        const percent = Math.floor(100 * (done + elapsed + span) / total);
        if (percent > lastPercent) {
          lastPercent = percent;
          progress(percent);
        }
      }
      if (!rendered) throw new Error(t("storySettings.demoUnsupported"));
      done += clip.duration;
    }
    return done;
  } finally {
    signal.removeEventListener("abort", abort);
    surface.close();
    still?.close();
    input?.dispose();
  }
}

type Picker = (options: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle>;

export async function exportDemoVideo(
  projectId: string, name: string, signal: AbortSignal, save: () => Promise<void>, progress: Progress,
) {
  const filename = `${name}-demo.mp4`.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_");
  signal.throwIfAborted();
  const file = await (window as Window & { showSaveFilePicker?: Picker }).showSaveFilePicker?.({
    suggestedName: filename, types: [{ description: "MP4", accept: { "video/mp4": [".mp4"] } }],
  });
  signal.throwIfAborted();
  await save();
  const result = await getNodeRuntime(projectId);
  if (!result.available) throw new Error(t("sceneWorkbench.noScenes"));
  const definition = demoDefinition(result.definition);
  const route = demoRoute(definition);
  if (!route.length) throw new Error(t("sceneWorkbench.noScenes"));
  const canvas = document.createElement("canvas");
  const { width, height } = await movieSize(projectId, definition, route, signal);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true })!;
  // Request minimum quantization. The bitrate is only for encoders without QP control.
  const quality = new Quality({ quantizer: 0, bitrate: Math.max(20_000_000, width * height * 12) });
  const audioBitrate = 192000;
  if (!await canEncodeVideo("avc", { width, height, quality }) ||
      !await canEncodeAudio("aac", { sampleRate: rate, numberOfChannels: 2, bitrate: audioBitrate }))
    throw new Error(t("storySettings.demoUnsupported"));
  const video = new CanvasSource(canvas, { codec: "avc", quality, keyFrameInterval: 2 });
  const audio = new AudioBufferSource({ codec: "aac", bitrate: audioBitrate });
  const stream = await file?.createWritable();
  const target = stream ? new StreamTarget(new WritableStream<StreamTargetChunk>({
    write: (chunk) => stream.write(chunk),
  }), { chunked: true, chunkSize: 4 * 1024 * 1024 }) : new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
  try {
    // A fixed track frameRate would snap mixed 24/25/30 fps timestamps back onto one grid.
    output.addVideoTrack(video);
    output.addAudioTrack(audio);
    await output.start();
    let offset = 0;
    for (const [index, segment] of route.entries()) {
      signal.throwIfAborted();
      const update = (percent: number) => progress({ current: index + 1, total: route.length, percent });
      update(0);
      try {
        const assets = await loadPlayableAssets(projectId, definition.graph, undefined, segment.node.assets, signal);
        offset += await renderSegment(projectId, definition, segment, assets, ctx, video, audio, offset, signal, update);
      } catch (error) {
        signal.throwIfAborted();
        throw new Error(t("storySettings.demoSceneError", {
          name: segment.node.title, detail: error instanceof Error ? error.message : String(error),
        }));
      }
    }
    signal.throwIfAborted();
    await output.finalize();
    signal.throwIfAborted();
    if (stream) await stream.close();
    else if (target instanceof BufferTarget && target.buffer) {
      const link = document.createElement("a");
      link.download = filename;
      link.href = URL.createObjectURL(new Blob([target.buffer], { type: "video/mp4" }));
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    }
  } catch (cause) {
    if (output.state === "started") await output.cancel().catch(() => {});
    await stream?.abort().catch(() => {});
    throw cause;
  }
}
