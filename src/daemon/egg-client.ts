import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { eggImage, eggVideos, type EggInput } from "./egg-media.js";
import {
  ImageGenerationError,
  type ImageGenerationInput,
} from "./openai-image.js";
import {
  VideoGenerationError,
  type VideoGenerationInput,
} from "./video-generation.js";

export function eggClient(socketPath: string) {
  function call(input?: EggInput, signal?: AbortSignal) {
    return new Promise<{ bytes: Buffer; requestId?: string }>(
      (resolve, reject) => {
        const body = input ? JSON.stringify(input) : undefined;
        const req = http.request(
          {
            socketPath,
            path: "/",
            agent: false,
            method: body ? "POST" : "GET",
            headers: body
              ? {
                  "content-type": "application/json",
                  "content-length": Buffer.byteLength(body),
                }
              : {},
            signal,
          },
          (res) => {
            const parts: Buffer[] = [];
            res.on("data", (part) => parts.push(part));
            res.on("error", reject);
            res.on("end", () => {
              const bytes = Buffer.concat(parts);
              if (res.statusCode !== 200)
                return reject(
                  new Error(
                    res.headers["content-type"]?.startsWith("text/plain")
                      ? bytes.toString()
                      : "EggAPI request rejected.",
                  ),
                );
              resolve({
                bytes,
                requestId: res.headers["x-task-id"]?.toString(),
              });
            });
          },
        );
        req.on("error", reject);
        req.end(body);
      },
    );
  }
  return {
    async configured() {
      return (
        JSON.parse(
          (await call(undefined, AbortSignal.timeout(3000))).bytes.toString(),
        ).configured === true
      );
    },
    async image(input: ImageGenerationInput, signal?: AbortSignal) {
      if (input.imageModel?.id !== eggImage.id)
        throw new ImageGenerationError("Unknown EggAPI image model", 400);
      try {
        const aspectRatio =
          input.aspectRatio ??
          (input.size
            ? input.size === "1024x1024"
              ? "1:1"
              : input.size === "1536x1024"
                ? "16:9"
                : "9:16"
            : undefined);
        return {
          ...(await call(
            {
              model: eggImage.id,
              prompt: input.prompt,
              aspectRatio,
              resolution: input.resolution,
              images: input.images,
            },
            signal,
          )),
          mediaType: "image/png" as const,
        };
      } catch (e) {
        throw new ImageGenerationError((e as Error).message);
      }
    },
    async video(input: VideoGenerationInput, signal?: AbortSignal) {
      const refs = input.references ?? [];
      const model = eggVideos.find(m=>m.id===input.model?.id);
      if (
        !model ||
        refs.length > 1 ||
        refs.some((r) => r.type !== "image")
      )
        throw new VideoGenerationError(
          "Expected a supported EggAPI video model and at most one first frame",
          400,
        );
      const images = await Promise.all(
        refs.map(async (r) => {
          if ((await stat(r.absolutePath)).size > 32 * 1024 * 1024)
            throw new VideoGenerationError("First frame too large", 400);
          return {
            mediaType: r.mediaType,
            data: await readFile(r.absolutePath, "base64"),
          };
        }),
      );
      try {
        return {
          ...(await call(
            {
              model: model.id,
              prompt: input.prompt,
              aspectRatio:
                input.aspectRatio === "adaptive" ? "16:9" : input.aspectRatio,
              resolution: input.resolution,
              duration: input.duration,
              images,
            },
            signal,
          )),
          mediaType: "video/mp4" as const,
        };
      } catch (e) {
        throw new VideoGenerationError((e as Error).message);
      }
    },
  };
}
export const egg =
  process.env.HUDONG_EGG_RELAY === "1"
    ? eggClient("/run/hudong-tenant/egg.sock")
    : undefined;
