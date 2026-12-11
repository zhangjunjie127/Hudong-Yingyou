import OSS from "ali-oss";
import { readFile } from "node:fs/promises";
import {
  VIDEO_PART_BYTES,
  VIDEO_UPLOAD_TYPES,
  type VideoUploadType,
} from "../shared/video-upload.js";
import {
  mediaId,
  MAX_OSS_VIDEO_BYTES,
  MediaStoreError,
  type TenantVideoStore,
  videoFileHeaderMatches,
} from "./tenant-media.js";

type Pending = {
  size: number;
  type: VideoUploadType;
  uploadId?: string;
  ready?: boolean;
  expires: number;
};
const hour = 60 * 60 * 1000;
const remoteCode = (err: unknown) => (err as { code?: string } | null)?.code;

/** Only the gateway reads these credentials. Every worker gets its own fixed tenant prefix. */
export async function configuredOssClient(
  file?: string,
): Promise<OSS | undefined> {
  if (!file) return undefined;
  const config = JSON.parse(await readFile(file, "utf8")) as Record<
    string,
    unknown
  >;
  const { region, bucket, accessKeyId, accessKeySecret } = config;
  if (
    typeof region !== "string" ||
    !/^[a-z]{2}-[a-z0-9-]+$/.test(region) ||
    typeof bucket !== "string" ||
    !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) ||
    typeof accessKeyId !== "string" ||
    !accessKeyId ||
    typeof accessKeySecret !== "string" ||
    !accessKeySecret
  )
    throw new Error("Invalid tenant OSS configuration.");
  return new OSS({
    region: "oss-" + region,
    bucket,
    accessKeyId,
    accessKeySecret,
    secure: true,
    authorizationV4: true,
    timeout: 60_000,
  });
}

export function tenantOssStore(
  client: OSS,
  tenant: string,
): TenantVideoStore & { close(): Promise<void> } {
  if (!mediaId.test(tenant))
    throw new Error("Invalid tenant for media storage.");
  const active = new Map<string, Pending>();
  const key = (id: string) => {
    if (!mediaId.test(id)) throw new MediaStoreError(400, "Invalid media ID.");
    return `hudong-media/v1/${tenant}/${id}`;
  };
  async function release(id: string, published: boolean) {
    const object = key(id),
      p = active.get(id);
    if (!p) return;
    if (!p.ready && p.uploadId) {
      try {
        await client.abortMultipartUpload(object, p.uploadId);
      } catch (e) {
        if (remoteCode(e) !== "NoSuchUpload") throw e;
      }
    } else if (p.ready && !published) await client.delete(object);
    active.delete(id);
  }
  const timer = setInterval(() => {
    for (const [id, p] of active)
      if (p.expires < Date.now()) void release(id, true).catch(() => {});
  }, 60_000);
  timer.unref();
  return {
    async begin(id, size, type) {
      const object = key(id);
      if (
        !Number.isSafeInteger(size) ||
        size <= 0 ||
        size > MAX_OSS_VIDEO_BYTES ||
        !VIDEO_UPLOAD_TYPES.includes(type)
      )
        throw new MediaStoreError(400, "Invalid direct video upload.");
      if (active.has(id) || active.size >= 8)
        throw new MediaStoreError(429, "Too many direct uploads.");
      const p: Pending = { size, type, expires: Date.now() + hour };
      active.set(id, p);
      try {
        const { uploadId } = await client.initMultipartUpload(object, {
          mime: type,
          headers: { "Cache-Control": "private" },
        });
        p.uploadId = uploadId;
        const count = Math.ceil(size / VIDEO_PART_BYTES);
        return await Promise.all(
          Array.from({ length: count }, (_, index) =>
            client.signatureUrlV4(
              "PUT",
              3600,
              {
                headers: {
                  "content-type": "application/octet-stream",
                  "content-length": String(
                    Math.min(VIDEO_PART_BYTES, size - index * VIDEO_PART_BYTES),
                  ),
                },
                queries: { uploadId, partNumber: String(index + 1) },
              },
              object,
              ["content-length"],
            ),
          ),
        );
      } catch (err) {
        await release(id, false);
        throw err;
      }
    },
    async finish(id) {
      const object = key(id),
        p = active.get(id);
      if (!p?.uploadId)
        throw new MediaStoreError(404, "Direct upload expired.");
      if (p.ready) return;
      const count = Math.ceil(p.size / VIDEO_PART_BYTES);
      try {
        const list = await client.listParts(object, p.uploadId);
        const parts = (Array.isArray(list.parts) ? list.parts : [list.parts])
          .map((row) => ({
            number: Number(row.PartNumber),
            etag: row.ETag,
            size: Number(
              (row as typeof row & { Size?: number }).Size ?? row.size,
            ),
          }))
          .sort((a, b) => a.number - b.number);
        if (
          parts.length !== count ||
          parts.some(
            (v, i) =>
              v.number !== i + 1 ||
              !v.etag ||
              v.size !==
                Math.min(VIDEO_PART_BYTES, p.size - i * VIDEO_PART_BYTES),
          )
        )
          throw new MediaStoreError(409, "Direct upload is incomplete.");
        await client.completeMultipartUpload(object, p.uploadId, parts, {
          headers: { "x-oss-forbid-overwrite": "true" },
        });
      } catch (err) {
        // A lost completion response consumes the upload ID. Verify the immutable object below.
        if (remoteCode(err) !== "NoSuchUpload") throw err;
      }
      const head = await client.head(object);
      const sample = await client.get(object, {
        headers: { Range: "bytes=0-15" },
      });
      if (
        Number(
          (head.res.headers as Record<string, string>)["content-length"],
        ) !== p.size ||
        sample.res.status !== 206 ||
        !Buffer.isBuffer(sample.content) ||
        !videoFileHeaderMatches(p.type, sample.content)
      ) {
        await client.delete(object);
        active.delete(id);
        throw new MediaStoreError(
          400,
          "File data does not match its video type or size.",
        );
      }
      p.ready = true;
    },
    release,
    readUrl: (id, method) =>
      client.signatureUrlV4(method as OSS.HTTPMethods, 900, {}, key(id)),
    async read(id) {
      return (await client.getStream(key(id))).stream;
    },
    async remove(id) {
      await client.delete(key(id));
    },
    async close() {
      clearInterval(timer);
      await Promise.allSettled(
        [...active.keys()].map((id) => release(id, true)),
      );
    },
  };
}
