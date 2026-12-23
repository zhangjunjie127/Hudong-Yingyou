import { setTimeout as wait } from "node:timers/promises";
import { readFile } from "node:fs/promises";
import type { VideoModel } from "../shared/contracts.js";
import { VideoGenerationError, type GeneratedVideo, type VideoGenerationInput } from "./video-generation.js";

type Vendor = "pixverse" | "kling" | "happywan";
type Connection = { baseUrl: string; apiKey: string; authentication?: string };

async function call(vendor: Vendor, source: Connection, request: typeof fetch, signal: AbortSignal, path: string, payload?: object) {
  const headers = new Headers();
  if (!(payload instanceof FormData)) headers.set("Content-Type", "application/json");
  if (vendor === "pixverse") headers.set("Ai-trace-id", crypto.randomUUID());
  if (vendor === "happywan" && payload) headers.set("X-DashScope-Async", "enable");
  if (source.authentication !== "none") {
    if (vendor === "pixverse") headers.set("API-KEY", source.apiKey);
    else headers.set("Authorization", `Bearer ${source.apiKey}`);
  }
  const response = await request(source.baseUrl + path, {
    signal, headers, redirect: "error", method: payload ? "POST" : "GET", body: payload instanceof FormData ? payload : JSON.stringify(payload),
  });
  if (!response.ok) throw new VideoGenerationError(`${vendor} HTTP ${response.status}`, response.status);
  const result = await response.json();
  if (vendor === "happywan") return result?.output;
  const code = vendor === "pixverse" ? result?.ErrCode : result?.code;
  if (code !== 0) throw new VideoGenerationError(`${vendor} API error: ${Number.isInteger(code) ? code : "invalid response"}`);
  return vendor === "pixverse" ? result.Resp : result.data;
}

export async function testVideoConnection(vendor: Exclude<Vendor,"happywan">, source: Connection, request: typeof fetch) {
  const signal = AbortSignal.timeout(15000);
  const now = Date.now();
  const data = vendor === "pixverse" ? await call(vendor, source, request, signal, "/account/balance")
    : await call(vendor, source, request, signal, "/tasks", { start_time: String(now - 60000), end_time: String(now), cursor: "", limit: 1 });
  if (!data || typeof data !== "object") throw new VideoGenerationError("Invalid API response");
}

export async function generateVendorVideo(vendor: Vendor, source: Connection, model: VideoModel, input: VideoGenerationInput,
  request: typeof fetch, cancel?: AbortSignal): Promise<GeneratedVideo> {
  const pix = vendor === "pixverse";
  const wan = vendor === "happywan";
  const duration = input.duration ?? model.durations[0]!;
  const resolution = input.resolution ?? model.resolutions[0]!;
  const aspect_ratio = input.aspectRatio ?? model.aspectRatios[0]!;
  const frame = input.references?.[0];
  if ((input.references?.length ?? 0) > Math.min(1, model.maxImageReferences) || (frame && frame.type !== "image")
    || duration < (wan ? 2 : 3) || duration > (pix ? 60 : 45) || !model.durations.includes(duration) || !model.resolutions.includes(resolution)
    || !model.aspectRatios.includes(aspect_ratio) || !/^[a-z0-9][\w.-]*$/i.test(model.id)) {
    throw new VideoGenerationError("Unsupported text-to-video input", 400);
  }
  const timeout = AbortSignal.timeout(30 * 60_000);
  const signal = cancel ? AbortSignal.any([cancel, timeout]) : timeout;
  const api = (path: string, body?: object) => call(vendor, source, request, signal, path, body);
  const submit = async () => {
    const { prompt } = input;
    if (wan) {
      const media = [];
      if (frame) {
        const bytes = await readFile(frame.absolutePath, {signal});
        if (!["image/png","image/jpeg","image/webp"].includes(frame.mediaType) || bytes.length > 30 * 1024 ** 2)
          throw new VideoGenerationError("Unsupported first frame format or size",400);
        media.push({type:"first_frame",url:`data:${frame.mediaType};base64,${bytes.toString("base64")}`});
      }
      return api("/services/aigc/video-generation/video-synthesis", {
        model:model.id, input:{prompt,...(frame ? {media} : {})},
        parameters:{duration,resolution:resolution.toUpperCase(),ratio:frame?"adaptive":aspect_ratio,audio:true},
      });
    }
    const params = { model: model.id, prompt, duration, quality: resolution.toLowerCase() };
    if (!frame) return pix ? api("/video/text/generate", { ...params, aspect_ratio })
      : api(`/text-to-video/${model.id}`, { prompt, settings: { duration, resolution, aspect_ratio } });
    const bytes = await readFile(frame.absolutePath, { signal });
    if (bytes.length > (pix ? 20 : 30) * 1024 ** 2 || !["image/jpeg", "image/png", ...(pix ? ["image/webp"] : [])].includes(frame.mediaType))
      throw new VideoGenerationError("Unsupported first frame format or size", 400);
    if (!pix) return api(`/image-to-video/${model.id}`, {
      contents: [{type: "prompt", text: prompt}, {type: "first_frame", url: bytes.toString("base64")}],
      settings: {duration, resolution},
    });
    const form = new FormData();
    form.append("image", new Blob([new Uint8Array(bytes)], {type: frame.mediaType}), frame.name);
    const upload = await api("/image/upload", form);
    if (!Number.isSafeInteger(upload?.img_id)) throw new VideoGenerationError("Invalid PixVerse image ID");
    return api("/video/img/generate", {...params, img_id: upload.img_id, generate_audio_switch: true});
  };
  const job = await submit();
  const id = wan ? job?.task_id : pix ? job?.video_id : job?.id;
  if (!(typeof id === "string" && id.trim()) && !Number.isSafeInteger(id)) throw new VideoGenerationError("Invalid video task ID");
  const requestId = String(id);
  const key = encodeURIComponent(requestId);
  for (;;) {
    signal.throwIfAborted();
    const result = await api(wan ? `/tasks/${key}` : pix ? `/video/result/${key}` : `/tasks?task_ids=${key}`);
    const task = pix || wan ? result : Array.isArray(result) && result.find(item => item.id === requestId);
    if (wan ? ["PENDING","RUNNING"].includes(task?.task_status) : pix ? task?.status === 5 : ["submitted", "processing"].includes(task?.status)) {
      await wait(pix || wan ? 5000 : 30000, undefined, { signal });
      continue;
    }
    const url = wan ? task?.task_status === "SUCCEEDED" && task.video_url : pix ? task?.status === 1 && task.url : task?.status === "succeeded" && task.outputs?.[0]?.url;
    if (typeof url !== "string" || !url.startsWith("https://")) throw new VideoGenerationError(`${vendor}: video task ${requestId} failed or missing output`);
    const file = await request(url, { signal, redirect: "error" });
    if (!file.ok || !file.body || !/^(video\/mp4|application\/octet-stream)/i.test(file.headers.get("content-type") ?? "")) throw new VideoGenerationError("Invalid video download");
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = file.body.getReader();
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > 512 * 1024 * 1024) {
        await reader.cancel();
        throw new VideoGenerationError("Video exceeds 512 MB");
      }
      chunks.push(part.value);
    }
    if (!size) throw new VideoGenerationError("Empty video");
    return { bytes: Buffer.concat(chunks), mediaType: "video/mp4", requestId };
  }
}
