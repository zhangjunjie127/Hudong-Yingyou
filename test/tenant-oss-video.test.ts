import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { expect, it, vi } from "vitest";
import { createApp } from "../src/daemon/app.js";
import { AssetLibrary } from "../src/daemon/asset-library.js";
import {
  connectMediaRelay,
  startMediaRelay,
} from "../src/daemon/tenant-media-relay.js";
import {
  MediaStoreError,
  type TenantVideoStore,
} from "../src/daemon/tenant-media.js";
import { VIDEO_PART_BYTES } from "../src/shared/video-upload.js";

it("exposes direct media only after completion, redirects browser reads and lazily caches files for export", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "oss-video-library-"));
  const bytes = Buffer.from("....ftypisom..test movie");
  let complete = false;
  const store: TenantVideoStore = {
    begin: async () => ["https://example.invalid/part"],
    finish: async () => {
      if (!complete) throw new MediaStoreError(409, "Incomplete");
    },
    readUrl: async (_id, method) => "https://example.invalid/read/" + method,
    read: vi.fn(async () => Readable.from([bytes])),
    release: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
  };
  const sock = path.join(dir, "media.sock");
  const stop = await startMediaRelay(sock, store);
  const relay = connectMediaRelay(sock);
  const app = createApp({ dataDirectory: dir, tenantMedia: relay });
  const root = "/library/video-uploads";
  try {
    const payload = {
      name: "background.mp4",
      mediaType: "video/mp4",
      size: bytes.length,
      direct: true,
    };
    const start = await app.inject({ method: "POST", url: root, payload });
    expect(start.statusCode).toBe(201);
    const { id, partUrls } = start.json();
    expect(partUrls).toEqual(["https://example.invalid/part"]);
    const finish = () =>
      app.inject({ method: "POST", url: root + "/" + id + "/finish" });
    expect((await finish()).statusCode).toBe(409);
    expect((await app.inject("/library/assets")).json()).toHaveLength(0);
    complete = true;
    expect((await finish()).json()).toMatchObject({ id, storage: "oss" });
    expect((await finish()).json().id).toBe(id);
    for (const method of ["GET", "HEAD"] as const) {
      const response = await app.inject({
        method,
        url: "/library/assets/" + id + "/content",
        headers: { range: "bytes=0-5" },
      });
      expect(response.statusCode).toBe(307);
      expect(response.headers.location).toBe(
        "https://example.invalid/read/" + method,
      );
    }
    expect(store.read).not.toHaveBeenCalled();
    expect(await readdir(path.join(dir, "library/files"))).toEqual([]);
    const lib = new AssetLibrary(dir, relay);
    await lib.load();
    const [file, again] = await Promise.all([lib.content(id), lib.content(id)]);
    expect(file.absolutePath).toBe(again.absolutePath);
    expect(await readFile(file.absolutePath)).toEqual(bytes);
    expect(store.read).toHaveBeenCalledTimes(1);
    await lib.delete(id);
    expect(store.remove).toHaveBeenCalledWith(id);
    // An old client never receives direct part URLs.
    expect(
      (
        await app.inject({
          method: "POST",
          url: root,
          payload: { ...payload, direct: false, size: VIDEO_PART_BYTES },
        })
      ).json().partUrls,
    ).toBeUndefined();
  } finally {
    await app.close();
    await stop();
    await rm(dir, { recursive: true, force: true });
  }
});
