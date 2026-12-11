/** Bound each request and retry without retransmitting the whole video. */
export const VIDEO_PART_BYTES = 4 * 1024 * 1024;
export const CHUNKED_VIDEO_BYTES = 16 * 1024 * 1024;
export const VIDEO_UPLOAD_TYPES = ["video/mp4", "video/quicktime", "video/webm"] as const;
export type VideoUploadType = (typeof VIDEO_UPLOAD_TYPES)[number];
