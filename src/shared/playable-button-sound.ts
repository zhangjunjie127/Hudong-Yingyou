import { DEFAULT_PLAYABLE_GAME_SETTINGS } from "./playable-settings.js";

export const BUTTON_SOUNDS = ["tap", "pop", "switch", "chime", "confirm"] as const;
export type ButtonSound = (typeof BUTTON_SOUNDS)[number];

export function isButtonSound(value: unknown): value is ButtonSound {
  return BUTTON_SOUNDS.some((id) => id === value);
}

export const BUTTON_SOUND_RATE = 48000;
const samples = new Map<ButtonSound, Float32Array>();

// The player, editor preview and offline demo use the same short, mono sounds.
export function buttonSoundSamples(id: ButtonSound): Float32Array {
  const cached = samples.get(id);
  if (cached) return cached;
  const rate = BUTTON_SOUND_RATE;
  const pcm = new Float32Array(Math.round(0.2 * rate));
  function tone(start: number, duration: number, hz: number, endHz: number, gain: number) {
    const offset = Math.round(start * rate);
    const length = Math.round(duration * rate);
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      const envelope = Math.min(1, t / 0.002) * (1 - i / length) ** 3;
      const phase = 2 * Math.PI * t * (hz + (endHz - hz) * i / (2 * length));
      pcm[offset + i] += gain * envelope * Math.sin(phase);
    }
  }
  switch (id) {
    case "tap":
      tone(0, 0.055, 560, 190, 0.42);
      tone(0, 0.018, 1340, 870, 0.14);
      break;
    case "pop":
      tone(0, 0.105, 320, 1150, 0.4);
      break;
    case "switch":
      tone(0, 0.021, 2350, 700, 0.24);
      tone(0.022, 0.04, 780, 160, 0.4);
      break;
    case "chime":
      tone(0, 0.2, 1175, 1175, 0.22);
      tone(0, 0.13, 1760, 1760, 0.1);
      break;
    case "confirm":
      tone(0, 0.09, 660, 660, 0.3);
      tone(0.064, 0.136, 988, 988, 0.26);
      break;
  }
  samples.set(id, pcm);
  return pcm;
}

let context: AudioContext | undefined;

export function playButtonSound(id: ButtonSound, volume = DEFAULT_PLAYABLE_GAME_SETTINGS.uiSoundVolume): void {
  if (!(volume > 0) || typeof AudioContext === "undefined") return;
  try {
    if (!context || context.state === "closed") context = new AudioContext();
    if (context.state === "suspended") void context.resume().catch(() => {});
    const pcm = buttonSoundSamples(id);
    const source = context.createBufferSource();
    source.buffer = context.createBuffer(1, pcm.length, BUTTON_SOUND_RATE);
    source.buffer.getChannelData(0).set(pcm);
    const gain = context.createGain();
    gain.gain.value = volume;
    source.connect(gain);
    gain.connect(context.destination);
    source.start();
  } catch {
    // Audio may be unavailable in an embedded player. Never interrupt navigation.
  }
}
