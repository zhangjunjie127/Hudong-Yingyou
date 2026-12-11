import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { createApp } from "../src/daemon/app.js";
import { VIDEO_PART_BYTES } from "../src/shared/video-upload.js";

it("assembles video parts in order, retries idempotently and never publishes an incomplete upload", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "video-parts-"));
  const app = await createApp({ dataDirectory: directory });
  try {
    const first = Buffer.alloc(VIDEO_PART_BYTES, 8);
    first.write("ftyp", 4);
    const last = Buffer.from("final video bytes");
    const root = "/library/video-uploads";
    const meta = { name: "clip.mp4", mediaType: "video/mp4", duration: 2, size: first.length + last.length };
    const start = async () => (await app.inject({ method: "POST", url: root, payload: meta })).json().id as string;
    const id = await start();
    const put = (upload: string, n: number, payload: Buffer) => app.inject({ method: "PUT", url: root + "/" + upload + "/parts/" + n, headers: { "content-type": "application/octet-stream" }, payload });
    const finish = (upload: string) => app.inject({ method: "POST", url: root + "/" + upload + "/finish" });
    expect((await put(id, 1, last)).statusCode).toBe(204);
    expect((await put(id, 1, last)).statusCode).toBe(204);
    expect((await put(id, 1, Buffer.alloc(last.length))).statusCode).toBe(409);
    expect((await finish(id)).statusCode).toBe(409);
    expect((await app.inject({ method: "GET", url: "/library/assets" })).json()).toHaveLength(0);
    expect((await put(id, 0, Buffer.alloc(first.length))).statusCode).toBe(400);
    expect((await put(id, 0, Buffer.alloc(first.length + 1))).statusCode).toBe(413);
    expect((await put(id, 0, first)).statusCode).toBe(204);
    const committed = await finish(id);
    expect(committed.statusCode, committed.body).toBe(200);
    const asset = committed.json();
    expect(asset).toMatchObject({ name: meta.name, size: meta.size, duration: 2, origin: "uploaded" });
    expect((await finish(id)).json().id).toBe(asset.id);
    const loaded = await app.inject({ method: "GET", url: "/library/assets/" + asset.id + "/content" });
    expect(loaded.rawPayload.equals(Buffer.concat([first, last]))).toBe(true);
    const duplicate = await start();
    await Promise.all([put(duplicate, 0, first), put(duplicate, 1, last)]);
    expect((await finish(duplicate)).json().id).toBe(asset.id);
    const aborted = await start();
    await put(aborted, 1, last);
    expect((await app.inject({ method: "DELETE", url: root + "/" + aborted })).statusCode).toBe(204);
    expect((await put(aborted, 0, first)).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/library/assets" })).json()).toHaveLength(1);
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});
