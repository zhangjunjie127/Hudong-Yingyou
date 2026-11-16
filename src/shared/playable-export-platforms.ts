export const PLAYABLE_EXPORT_TARGETS = [
  { id: "web", region: "universal", delivery: "playable", implemented: true },
  { id: "itch", region: "global", delivery: "playable", implemented: true },
  { id: "steam", region: "global", delivery: "desktop-handoff", implemented: false },
  { id: "epic", region: "global", delivery: "desktop-handoff", implemented: false },
  { id: "google-play", region: "global", delivery: "mobile-handoff", implemented: false },
  { id: "app-store", region: "global", delivery: "mobile-handoff", implemented: false },
  { id: "wechat-mini-game", region: "china", delivery: "mini-game-handoff", implemented: false },
  { id: "douyin-mini-game", region: "china", delivery: "mini-game-handoff", implemented: false },
  { id: "kuaishou-mini-game", region: "china", delivery: "mini-game-handoff", implemented: false },
  { id: "china-android-stores", region: "china", delivery: "mobile-handoff", implemented: false },
  { id: "bilibili-interactive-video", region: "china", delivery: "story-map-handoff", implemented: false },
  { id: "china-short-drama", region: "china", delivery: "story-map-handoff", implemented: false },
  { id: "tiktok-minis-drama", region: "global", delivery: "mini-drama-handoff", implemented: false },
  { id: "tiktok-mini-game", region: "global", delivery: "mini-game-handoff", implemented: false },
  { id: "global-short-drama", region: "global", delivery: "story-map-handoff", implemented: false },
  { id: "pico-webxr", region: "global", delivery: "pico-web", implemented: true },
  { id: "pico-apk", region: "global", delivery: "pico-apk", implemented: false },
] as const;

export const ANDROID_STORY_APK_IMPLEMENTED = false;

export type PlayableExportTargetId =
  (typeof PLAYABLE_EXPORT_TARGETS)[number]["id"];

export type PlayableExportTargetRegion =
  (typeof PLAYABLE_EXPORT_TARGETS)[number]["region"];

export type PlayableExportTargetDelivery =
  (typeof PLAYABLE_EXPORT_TARGETS)[number]["delivery"];

export function playableExportTarget(
  id: string | undefined,
): (typeof PLAYABLE_EXPORT_TARGETS)[number] | undefined {
  return PLAYABLE_EXPORT_TARGETS.find((target) => target.id === id);
}

export function isPlayableExportTargetImplemented(
  id: string | undefined,
): boolean {
  return playableExportTarget(id)?.implemented === true;
}

export function isPlayableExportTargetId(
  value: unknown,
): value is PlayableExportTargetId {
  return PLAYABLE_EXPORT_TARGETS.some((target) => target.id === value);
}

export const PLAYABLE_EXPORT_HANDOFF_TARGETS = PLAYABLE_EXPORT_TARGETS.filter(
  (target) =>
    target.delivery !== "playable" &&
    target.delivery !== "pico-web" &&
    target.delivery !== "pico-apk",
);

export type PlayableExportHandoffTargetId =
  (typeof PLAYABLE_EXPORT_HANDOFF_TARGETS)[number]["id"];
