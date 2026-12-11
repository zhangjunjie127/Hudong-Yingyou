import type { Readable } from "node:stream";
import type { VideoUploadType } from "../shared/video-upload.js";
import { VIDEO_PART_BYTES } from "../shared/video-upload.js";

/** One ListParts page; larger videos retain the existing disk upload path. */
export const MAX_OSS_VIDEO_BYTES = 1000 * VIDEO_PART_BYTES;
export const MEDIA_SOCKET = "media.sock";
export const mediaId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export interface TenantVideoStore {
  begin(id: string, size: number, type: VideoUploadType): Promise<string[]>;
  finish(id: string): Promise<void>;
  release(id: string, published: boolean): Promise<void>;
  readUrl(id: string, method: "GET" | "HEAD"): Promise<string>;
  read(id: string): Promise<Readable>;
  remove(id: string): Promise<void>;
}
export class MediaStoreError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}
export function videoFileHeaderMatches(
  type: VideoUploadType,
  bytes: Buffer,
): boolean {
  return type === "video/webm"
    ? bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
    : bytes.subarray(4, 8).toString("ascii") === "ftyp";
}
