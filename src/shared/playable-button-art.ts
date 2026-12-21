import { ANCIENT_BUTTON_ART } from "./ancient-button-art.generated.js";
import { INDUSTRIAL_BUTTON_ART } from "./industrial-button-art.generated.js";
import { MODERN_BUTTON_ART } from "./modern-button-art.generated.js";
import {
  SYSTEM_BUTTON_ART,
  SYSTEM_BUTTON_PROGRESS,
} from "./system-button-art.generated.js";

export interface PlayableButtonArt {
  system: typeof SYSTEM_BUTTON_ART;
  progress: typeof SYSTEM_BUTTON_PROGRESS;
  ancient: typeof ANCIENT_BUTTON_ART;
  industrial: typeof INDUSTRIAL_BUTTON_ART;
  modern: typeof MODERN_BUTTON_ART;
}

// Only the editor preview build omits the PNGs. The canvas already has them,
// and sends them once per new frame, including for buttons inserted later.
declare const __PLAYABLE_ART_FROM_HOST__: boolean;
let frameArt: PlayableButtonArt | undefined =
  typeof __PLAYABLE_ART_FROM_HOST__ !== "undefined" &&
  __PLAYABLE_ART_FROM_HOST__
    ? undefined
    : {
        system: SYSTEM_BUTTON_ART,
        progress: SYSTEM_BUTTON_PROGRESS,
        ancient: ANCIENT_BUTTON_ART,
        industrial: INDUSTRIAL_BUTTON_ART,
        modern: MODERN_BUTTON_ART,
      };

export function installFrameButtonArt(art: PlayableButtonArt): void {
  frameArt ??= art;
}

export function playableButtonArt(): PlayableButtonArt {
  if (!frameArt) throw new Error("Missing Scene preview button artwork.");
  return frameArt;
}
