import { MAX_OSS_VIDEO_BYTES, videoFileHeaderMatches } from "./tenant-media.js";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import type { LibraryAsset } from "../shared/contracts.js";
import { VIDEO_PART_BYTES, VIDEO_UPLOAD_TYPES, type VideoUploadType } from "../shared/video-upload.js";
import { AssetLibraryError, type AssetLibrary } from "./asset-library.js";
import { workspaceMediaInfo } from "./workspace.js";

type Metadata = { name: string; mediaType: VideoUploadType; size: number; duration?: number; direct?: boolean };
type Upload = Metadata & { file: string; direct?: boolean; parts: Map<number, string>; tail: Promise<void>; touched: number; result?: LibraryAsset };
const ttl = 60 * 60 * 1000;
const partSize = VIDEO_PART_BYTES;
const route = "/library/video-uploads";

export function registerVideoUploads(app: FastifyInstance, dataDirectory: string, library: AssetLibrary) {
  const directory = path.join(dataDirectory, "library", "video-uploads");
  const active = new Map<string, Upload>();
  let initialized: Promise<void> | undefined;
  async function discard(id: string, u: Upload) {
    if (u.direct) await library.remote!.release(id, u.result?.id === id);
    else await rm(u.file, { force: true });
  }
  async function sweep() {
    const cutoff = Date.now() - ttl;
    for (const [id, upload] of active) {
      if (upload.touched >= cutoff) continue;
      await upload.tail;
      if (upload.touched >= cutoff) continue;
      await discard(id, upload);
      active.delete(id);
    }
    // A worker may have exited mid-upload. Remove only expired staging files.
    for (const name of await readdir(directory).catch(() => [] as string[])) {
      if (!/^[a-f0-9-]{36}\.part$/.test(name) || active.has(name.slice(0, -5))) continue;
      const file = path.join(directory, name);
      const info = await stat(file).catch(() => undefined);
      if (info && info.mtimeMs < cutoff) await rm(file, { force: true });
    }
  }
  const timer = setInterval(() => { void sweep().catch(err => app.log.warn({ err }, "Video upload cleanup failed")); }, ttl);
  timer.unref();
  app.addHook("onClose", async () => {
    clearInterval(timer);
    await Promise.all([...active].map(async ([id, u]) => { await u.tail; await discard(id, u); }));
  });
  // Network transfers overlap; serialize short disk writes and the final commit per upload.
  function run<T>(id: string, operation: (u: Upload) => Promise<T>): Promise<T> {
    const u = active.get(id);
    if (!u) throw new AssetLibraryError("Video upload has expired.", 404);
    u.touched = Date.now();
    const work = u.tail.then(() => {
      if (active.get(id) !== u) throw new AssetLibraryError("Video upload has expired.", 404);
      return operation(u);
    });
    u.tail = work.then(() => {}, () => {});
    return work;
  }
  app.post<{ Body: Metadata }>(route, {
    schema: { body: { type: "object", additionalProperties: false, required: ["name", "mediaType", "size"], properties: {
      direct: { type: "boolean" }, name: { type: "string", minLength: 1, maxLength: 200 }, mediaType: { enum: [...VIDEO_UPLOAD_TYPES] },
      size: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER }, duration: { type: "number", minimum: 0 },
    } } },
  }, async (req, reply) => {
    const { name, size, mediaType, duration } = req.body;
    if (name !== path.basename(name) || workspaceMediaInfo(name)?.contentType !== mediaType)
      return reply.code(400).send({ error: "File name does not match video type." });
    initialized ??= mkdir(directory, { recursive: true }).then(sweep).catch(err => { initialized = undefined; throw err; });
    await initialized;
    if ([...active.values()].filter(u => !u.result).length >= 8) return reply.code(429).send({ error: "Too many concurrent video uploads." });
    const id = randomUUID();
    const file = path.join(directory, id + ".part");
    // Reserve the slot before yielding to another create request.
    const direct = !!(library.remote && req.body.direct && size <= MAX_OSS_VIDEO_BYTES);
    active.set(id, { direct, file, name, size, mediaType, duration, touched: Date.now(), parts: new Map(), tail: Promise.resolve() });
    try {
      if (direct) {
        const partUrls = await library.remote!.begin(id, size, mediaType);
        return reply.code(201).header("cache-control", "no-store").send({ id, partUrls });
      }
      await (await open(file, "wx", 0o600)).close();
    } catch (err) { active.delete(id); throw err; }
    return reply.code(201).send({ id });
  });
  app.put<{ Params: { id: string; part: string }; Body: Buffer }>(route + "/:id/parts/:part", { bodyLimit: partSize }, async (req, reply) => {
    await run(req.params.id, async u => {
      if (u.direct) throw new AssetLibraryError("Use the direct part URL.", 409);
      const n = Number(req.params.part), offset = n * partSize, body = req.body;
      if (!/^\d+$/.test(req.params.part) || !Number.isSafeInteger(offset) || offset >= u.size ||
          !Buffer.isBuffer(body) || body.length !== Math.min(partSize, u.size - offset))
        throw new AssetLibraryError("Invalid video part or length.", 400);
      const digest = createHash("sha256").update(body).digest("hex");
      if (u.parts.has(n)) {
        if (u.parts.get(n) !== digest) throw new AssetLibraryError("Video part differs from the accepted part.", 409);
        return;
      }
      if (n === 0 && !videoFileHeaderMatches(u.mediaType, body))
        throw new AssetLibraryError("File data does not match its video type.", 400);
      const handle = await open(u.file, "r+");
      try {
        for (let written = 0; written < body.length;) {
          const { bytesWritten } = await handle.write(body, written, body.length - written, offset + written);
          if (!bytesWritten) throw new Error("Could not write video upload.");
          written += bytesWritten;
        }
      } finally { await handle.close(); }
      u.parts.set(n, digest);
    });
    return reply.code(204).send();
  });
  app.post<{ Params: { id: string } }>(route + "/:id/finish", async req => run(req.params.id, async u => {
    if (u.result) return u.result;
    if (u.direct) {
      await library.remote!.finish(req.params.id);
      u.result = await library.addRemoteVideo(req.params.id, u.name, u.size, u.duration);
      return u.result;
    }
    if (u.parts.size !== Math.ceil(u.size / partSize)) throw new AssetLibraryError("Video upload is incomplete.", 409);
    u.result = await library.addFile(u.name, u.file, { origin: "uploaded", duration: u.duration }, true);
    await rm(u.file, { force: true });
    return u.result;
  }));
  app.delete<{ Params: { id: string } }>(route + "/:id", async (req, reply) => {
    if (active.has(req.params.id)) await run(req.params.id, async u => {
      await discard(req.params.id, u);
      active.delete(req.params.id);
    });
    return reply.code(204).send();
  });
}
