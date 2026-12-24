import { test, expect, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { eggClient } from "../src/daemon/egg-client.js";
import { startEggRelay } from "../src/daemon/egg-relay.js";
import { eggImage, eggVideo, eggKling, generateEgg } from "../src/daemon/egg-media.js";

test("account relay handles text and reference images, text and first-frame video, and revocation", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "egg-run-"));
  const socket = path.join(root, "egg.sock");
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  const mp4 = Buffer.from("0000001866747970", "hex");
  const frame = path.join(root, "ref.png");
  await writeFile(frame, png);
  let key: string | undefined = "fixture";
  const jobs: Record<string, unknown>[] = [];
  let uploads = 0;
  const request = vi.fn(async (url: string, init: RequestInit) => {
    if (url.startsWith("https://file.eggapi.ai/")) {
      expect(init.headers).toBeUndefined();
      return new Response(url.endsWith(".png") ? png : mp4);
    }
    expect(init.headers).toMatchObject({ Authorization: "Bearer fixture" });
    if (url.endsWith("/uploads")) {
      uploads++;
      expect((init.body as FormData).getAll("files[]")).toHaveLength(1);
      return Response.json({
        data: { files: [{ url: "https://file.eggapi.ai/uploads/x.png" }] },
      });
    }
    if (url.endsWith("/generate")) {
      jobs.push(JSON.parse(String(init.body)));
      return Response.json({ data: { id: "gen_abc" } });
    }
    expect(url).toBe("https://api.eggapi.ai/v1/tasks/gen_abc");
    const ext = jobs.at(-1)?.model === eggImage.id ? "png" : "mp4";
    return Response.json({
      data: {
        status: "completed",
        output: { url: "https://file.eggapi.ai/x." + ext },
      },
    });
  });
  const close = await startEggRelay(
    socket,
    async () => key,
    request as unknown as typeof fetch,
  );
  try {
    const client = eggClient(socket);
    expect(await client.configured()).toBe(true);
    const prompt = "landscape";
    for (const ref of [false, true]) {
      expect(
        (
          await client.image({
            prompt,
            imageModel: eggImage,
            images: ref
              ? [{ data: png.toString("base64"), mediaType: "image/png" }]
              : [],
          })
        ).bytes,
      ).toEqual(png);
      expect(
        (
          await client.video({
            prompt,
            model: eggVideo,
            duration: 6,
            references: ref
              ? [
                  {
                    name: "frame",
                    absolutePath: frame,
                    type: "image",
                    mediaType: "image/png",
                  },
                ]
              : [],
          })
        ).bytes,
      ).toEqual(mp4);
    }
    expect(uploads).toBe(2);
    expect(jobs[0]).not.toHaveProperty("image_urls");
    expect(jobs[2]).toMatchObject({
      resolution: "1k",
      image_urls: ["https://file.eggapi.ai/uploads/x.png"],
    });
    expect(jobs[3]).toMatchObject({
      duration: 6,
      resolution: "720p",
      image_urls: ["https://file.eggapi.ai/uploads/x.png"],
    });
    expect(jobs.map(j=>j.model)).toEqual(["gpt-image-2","pixverse-v7","gpt-image-2","pixverse-v7"]);
    await client.video({prompt,model:eggKling,duration:45});
    expect(jobs[4]).toMatchObject({model:"kling-4.5-preview",duration:45,resolution:"1080p"});
    key = undefined;
    expect(await client.configured()).toBe(false);
    await expect(
      client.image({ prompt, imageModel: eggImage }),
    ).rejects.toThrow();
    expect(jobs).toHaveLength(5);
  } finally {
    await close();
    await rm(root, { recursive: true, force: true });
  }
});
test("rejects unsupported durations and external download URLs", async () => {
  const req = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ data: { id: "gen_test" } }))
    .mockResolvedValueOnce(
      Response.json({
        data: {
          status: "completed",
          output: { url: "https://example.org/out" },
        },
      }),
    );
  const run = (duration: number) =>
    generateEgg(
      { model: eggVideo.id, prompt: "test", duration },
      "fixture",
      AbortSignal.timeout(3000),
      req,
    );
  await expect(run(61)).rejects.toThrow("Unsupported");
  await expect(generateEgg({model:eggKling.id,prompt:"test",duration:46},"fixture",AbortSignal.timeout(3000),req)).rejects.toThrow("Unsupported");
  expect(req).not.toHaveBeenCalled();
  await expect(run(5)).rejects.toThrow("invalid media URL");
  expect(req).toHaveBeenCalledTimes(2);
});
