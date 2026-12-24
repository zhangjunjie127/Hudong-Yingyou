import { setTimeout as delay } from "node:timers/promises";
import type { ImageModel, VideoModel } from "../shared/contracts.js";

export const eggProvider = {
  provider: "eggapi",
  providerName: "EggAPI",
  state: "ready" as const,
};
const ratios = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"] as const;
export const eggImage: ImageModel = {
  ...eggProvider,
  id: "gpt-image-2",
  name: "GPT Image 2",
  protocol: "openai-images",
  sizes: [],
  generationOptions: [...ratios,"3:2" as const,"2:3" as const].map((aspectRatio) => ({
    resolution: "1K",
    aspectRatio,
  })),
  supportsReferenceImage: true,
  maxReferenceImages: 1,
  maxOutputs: 1,
  supportsResolution: true,
  supportsAspectRatio: true,
};
export const eggVideo: VideoModel = {
  ...eggProvider,
  id: "pixverse-v7",
  name: "PixVerse V7",
  resolutions: ["720p", "480p", "1080p", "2K"],
  aspectRatios: [...ratios, "3:2", "2:3"],
  durations: Array.from({ length: 57 }, (_, i) => i + 4),
  maxImageReferences: 1,
  imageReferenceMode: "frame",
  referenceModes: ["frame"],
};

export const eggKling: VideoModel = {
  ...eggVideo,
  id: "kling-4.5-preview",
  name: "可灵 4.5 (Preview)",
  resolutions: ["1080p"],
  aspectRatios: ["16:9","9:16","1:1","4:3","3:4","3:2","2:3"],
  durations: Array.from({ length: 42 }, (_, i) => i + 4),
};
export const eggVideos = [eggVideo, eggKling];

export type EggInput = {
  model: string;
  prompt: string;
  resolution?: string;
  aspectRatio?: string;
  duration?: number;
  images?: { mediaType: string; data: string }[];
};

export class EggError extends Error {}
function mediaUrl(value: unknown) {
  if (typeof value === "string") {
    const url = new URL(value);
    if (
      url.origin === "https://file.eggapi.ai" &&
      !url.username &&
      !url.password
    )
      return url.href;
  }
  throw new EggError("EggAPI returned an invalid media URL.");
}
export async function generateEgg(
  input: EggInput,
  key: string,
  signal: AbortSignal,
  request = fetch,
) {
  const video = eggVideos.find(m => m.id === input.model);
  const {
    prompt,
    images = [],
    duration = 5,
    aspectRatio = "16:9",
    resolution = video?.resolutions[0] ?? "1K",
  } = input;
  if (
    (!video && input.model !== eggImage.id) ||
    typeof prompt !== "string" ||
    !prompt.trim() ||
    prompt.length > 20000 ||
    !Array.isArray(images) ||
    images.length > 1 ||
    (video
      ? !video.durations.includes(duration) ||
        !video.resolutions.some((r) => r === resolution) ||
        !video.aspectRatios.some((r) => r === aspectRatio)
      : !eggImage.generationOptions.some(o=>o.resolution===resolution && o.aspectRatio===aspectRatio))
  )
    throw new EggError("Unsupported EggAPI generation settings.");
  async function api(path: string, body?: FormData | string) {
    const response = await request("https://api.eggapi.ai/v1/" + path, {
      signal,
      redirect: "error",
      method: body ? "POST" : "GET",
      body,
      headers: {
        Authorization: "Bearer " + key,
        ...(typeof body === "string"
          ? { "Content-Type": "application/json" }
          : {}),
      },
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new EggError(
        "EggAPI " + path.split("/")[0] + " HTTP " + response.status,
      );
    }
    return (await response.json()).data;
  }
  let urls: string[] | undefined;
  if (images.length) {
    const form = new FormData();
    for (const { mediaType, data } of images) {
      if (
        !/^image\/(png|jpeg|webp)$/.test(mediaType) ||
        typeof data !== "string" ||
        !data.length
      )
        throw new EggError("Expected PNG, JPEG or WebP references.");
      form.append(
        "files[]",
        new Blob([Buffer.from(data, "base64")], { type: mediaType }),
        "input." + mediaType.slice(6),
      );
    }
    const files = (await api("uploads", form))?.files;
    if (!Array.isArray(files) || files.length !== images.length)
      throw new EggError("EggAPI reference upload failed.");
    urls = files.map((f) => mediaUrl(f.url));
  }
  const created = await api(
    "generate",
    JSON.stringify({
      model: input.model,
      prompt,
      aspect_ratio: aspectRatio,
      resolution: resolution.toLowerCase(),
      image_urls: urls,
      ...(video ? { duration } : { parameters: { output_format: "png" } }),
    }),
  );
  const id = created?.id;
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(id))
    throw new EggError("Missing EggAPI task ID.");
  for (;;) {
    signal.throwIfAborted();
    const task = await api("tasks/" + id);
    if (task?.status === "completed") {
      const response = await request(
        mediaUrl(task.output?.url ?? task.output?.urls?.[0]),
        { signal, redirect: "error" },
      );
      if (!response.ok || !response.body)
        throw new EggError("EggAPI download failed.");
      const reader = response.body.getReader(),
        parts: Buffer[] = [];
      let size = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if ((size += value.length) > (video ? 256 : 32) * 1024 * 1024)
            throw new EggError("EggAPI file too large.");
          parts.push(Buffer.from(value));
        }
      } finally {
        await reader.cancel();
      }
      const bytes = Buffer.concat(parts);
      if (
        video
          ? bytes.toString("ascii", 4, 8) !== "ftyp"
          : bytes.toString("hex", 0, 8) !== "89504e470d0a1a0a"
      )
        throw new EggError("Unexpected EggAPI file format.");
      return { bytes, id };
    }
    if (
      ![
        "pending",
        "queued",
        "processing",
        "running",
        "submitted",
        "in_progress",
      ].includes(task?.status)
    )
      throw new EggError("EggAPI task failed: " + id);
    await delay(3000, undefined, { signal });
  }
}
