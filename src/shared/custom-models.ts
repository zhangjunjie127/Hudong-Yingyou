import {
  IMAGE_ASPECT_RATIOS, IMAGE_MAX_REFERENCE_IMAGES, IMAGE_OUTPUT_COUNTS, IMAGE_RESOLUTIONS, VIDEO_ASPECT_RATIOS, VIDEO_RESOLUTIONS,
  type CustomImageModelSettings, type CustomModelUsages, type CustomProviderModel,
  type CustomProviderSettings, type CustomVideoModelSettings, type ImageModel, type ImageProtocol,
  type ProviderCapability, type VideoModel, type VideoProtocol,
} from "./contracts.js";
import { knownImageReferenceLimit } from "./image-reference-limits.js";

export const IMAGE_PROTOCOL_LABELS: Record<ImageProtocol, string> = {
  "openai-images": "OpenAI Images", "gemini-generate-content": "Gemini Generate Content",
  "openrouter-images": "OpenRouter Images", "volcengine-images": "Seedream",
};
export const VIDEO_PROTOCOL_LABELS: Record<VideoProtocol, string> = { "openrouter-videos": "OpenRouter Videos", seedance: "Seedance" };

export function modelUsages(model: CustomProviderModel): CustomModelUsages {
  return model.usages ?? { language: true };
}
export function modelUsageList(model: CustomProviderModel): ProviderCapability[] {
  const usages = modelUsages(model);
  return (["language", "image", "video"] as const).filter((usage) => Boolean(usages[usage]));
}
export function defaultImageSettings(protocol: ImageProtocol = "openai-images", modelId = ""): CustomImageModelSettings {
  return { protocol, resolutions: ["1K"], aspectRatios: ["1:1", "3:2", "2:3"], maxReferenceImages: knownImageReferenceLimit(modelId) ?? 1, maxOutputs: 1 };
}
export function defaultVideoSettings(protocol: VideoProtocol = "openrouter-videos"): CustomVideoModelSettings {
  return { protocol, resolutions: ["720p"], aspectRatios: ["16:9", "9:16", "1:1"], durations: [6], maxReferenceImages: 1, referenceModes: ["reference"] };
}
export function customImageModel(provider: CustomProviderSettings, model: CustomProviderModel): ImageModel | undefined {
  const config = model.usages?.image;
  return config ? { provider: provider.id, providerName: provider.name, id: model.id, name: model.name,
    protocol: config.protocol, sizes: ["1024x1024", "1536x1024", "1024x1536"],
    generationOptions: config.resolutions.flatMap((resolution) => config.aspectRatios.map((aspectRatio) => ({ resolution, aspectRatio }))),
    supportsReferenceImage: config.maxReferenceImages > 0, maxReferenceImages: config.maxReferenceImages, maxOutputs: config.maxOutputs } : undefined;
}
export function customVideoModel(provider: CustomProviderSettings, model: CustomProviderModel): VideoModel | undefined {
  const config = model.usages?.video;
  return config ? { provider: provider.id, providerName: provider.name, id: model.id, name: model.name,
    resolutions: config.resolutions, aspectRatios: config.aspectRatios, durations: config.durations,
    maxImageReferences: config.maxReferenceImages, imageReferenceMode: config.referenceModes[0]!, referenceModes: config.referenceModes } : undefined;
}
/** Shared validation keeps saved configuration and the editor's controls in agreement. */
export function normalizeModelUsages(value: unknown): CustomModelUsages | undefined {
  if (value === undefined) return undefined;
  if (!object(value) || Object.keys(value).some((key) => !["language", "image", "video", "3d"].includes(key))) throw new Error("Invalid model uses");
  const usages: CustomModelUsages = {};
  if (value.language !== undefined) {
    if (typeof value.language !== "boolean") throw new Error("Invalid language capability");
    if (value.language) usages.language = true;
  }
  if (value.image !== undefined) {
    const config = value.image;
    if (!object(config) || !Object.hasOwn(IMAGE_PROTOCOL_LABELS, String(config.protocol))) throw new Error("Choose an image protocol");
    usages.image = { protocol: config.protocol as ImageProtocol, ...endpoint(config),
      resolutions: choices(config.resolutions, IMAGE_RESOLUTIONS.filter((value) => value !== "512" || config.protocol === "gemini-generate-content" || config.protocol === "openrouter-images"), "image resolutions"),
      aspectRatios: choices(config.aspectRatios, IMAGE_ASPECT_RATIOS, "image aspect ratios"),
      maxReferenceImages: integer(config.maxReferenceImages, 0, IMAGE_MAX_REFERENCE_IMAGES, "reference image limit"),
      maxOutputs: choices([config.maxOutputs], IMAGE_OUTPUT_COUNTS, "image output count")[0]! };
  }
  if (value.video !== undefined) {
    const config = value.video;
    if (!object(config) || !Object.hasOwn(VIDEO_PROTOCOL_LABELS, String(config.protocol))) throw new Error("Choose a video protocol");
    if (!Array.isArray(config.durations) || !config.durations.length || config.durations.length > 30) throw new Error("Choose video durations");
    const maxReferenceImages = integer(config.maxReferenceImages, 0, 30, "reference image limit");
    const referenceModes = choices(config.referenceModes, ["frame", "reference"] as const, "video reference modes");
    if (referenceModes.includes("frame") && maxReferenceImages > 2 && !referenceModes.includes("reference")) throw new Error("Frame mode accepts at most two reference images");
    usages.video = { protocol: config.protocol as VideoProtocol, ...endpoint(config),
      resolutions: choices(config.resolutions, VIDEO_RESOLUTIONS, "video resolutions"),
      aspectRatios: choices(config.aspectRatios, VIDEO_ASPECT_RATIOS, "video aspect ratios"),
      durations: [...new Set(config.durations.map((duration) => integer(duration, 1, 30, "video duration")))].sort((a, b) => a - b),
      maxReferenceImages, referenceModes };
  }
  // Existing provider settings may still contain the retired 3D capability.
  // Ignore it during migration so older configurations remain loadable.
  return usages;
}

export function normalizeEndpoint(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("Base URL is required");
  const url = new URL(value.trim());
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error("Base URL must be an HTTP(S) URL without credentials, query or fragment");
  return value.trim().replace(/\/+$/, "");
}
function endpoint(config: Record<string, unknown>): { baseUrl?: string } {
  return config.baseUrl === undefined || config.baseUrl === "" ? {} : { baseUrl: normalizeEndpoint(config.baseUrl) };
}
function object(value: unknown): value is Record<string, unknown> { return Boolean(value && typeof value === "object" && !Array.isArray(value)); }
function integer(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) throw new Error(`Check ${label} (${min}–${max})`);
  return value;
}
function choices<T extends string | number>(value: unknown, allowed: readonly T[], label: string): T[] {
  if (!Array.isArray(value) || !value.length || value.length > allowed.length || value.some((item) => !allowed.includes(item))) throw new Error(`Choose supported ${label}`);
  return [...new Set(value)] as T[];
}
