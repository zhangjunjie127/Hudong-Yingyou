import { startDouyinStoryPrototype, type DouyinPrototypePlatform } from "../../shared/douyin-story-prototype.js";

declare const tt: Omit<DouyinPrototypePlatform, "requestFrame" | "cancelFrame">;
declare const __DOUYIN_SCENES__: Parameters<typeof startDouyinStoryPrototype>[1];
declare const __DOUYIN_ENTRY__: string;
declare function requestAnimationFrame(callback: () => void): number;
declare function cancelAnimationFrame(id: number): void;

startDouyinStoryPrototype({
  createCanvas: () => tt.createCanvas(),
  createOffscreenVideo: () => tt.createOffscreenVideo(),
  onTouchEnd: (listener) => tt.onTouchEnd(listener),
  offTouchEnd: (listener) => tt.offTouchEnd(listener),
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (id) => cancelAnimationFrame(id),
}, __DOUYIN_SCENES__, __DOUYIN_ENTRY__, (error) =>
  console.error("Experimental video playback failed:", error),
);
