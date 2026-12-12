export const RESOURCE_EXPORT_FORMATS = [
  "video-assets",
  "ui-assets",
  "all-assets",
] as const;
export type ResourceExportFormat = (typeof RESOURCE_EXPORT_FORMATS)[number];

const STORY_ARCHIVE_FORMATS = [
  ...RESOURCE_EXPORT_FORMATS,
  "tomato-handoff",
  "douyin-mini-app",
  "web-playtest",
] as const;
// Video is composed locally, not by the daemon's archive endpoint.
export const STORY_EXPORT_FORMATS = [...STORY_ARCHIVE_FORMATS, "demo-video"] as const;
export type StoryExportFormat = (typeof STORY_EXPORT_FORMATS)[number];

export const STORY_DOWNLOAD_FORMATS = ["editable", ...STORY_ARCHIVE_FORMATS] as const;
export type StoryDownloadFormat = (typeof STORY_DOWNLOAD_FORMATS)[number];

export const WINDOWS_STORY_CONTAINERS = [
  "windows-exe",
  "windows-preview-exe",
] as const;
export type WindowsStoryContainer = (typeof WINDOWS_STORY_CONTAINERS)[number];

export function isWindowsStoryContainer(
  value: string,
): value is WindowsStoryContainer {
  return WINDOWS_STORY_CONTAINERS.some((container) => container === value);
}

export function isStoryDownloadFormat(
  value: string,
): value is StoryDownloadFormat {
  return STORY_DOWNLOAD_FORMATS.some((format) => format === value);
}

export interface DouyinMiniAppOptions {
  playerUrl?: string;
  appId?: string;
  previewUnconnected?: true;
}

export function validDouyinPlayerUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      value.length <= 2048 &&
      url.protocol === "https:" &&
      !!url.hostname &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export function validDouyinAppId(value: string): boolean {
  return /^tt[A-Za-z0-9]{2,64}$/.test(value);
}
