import { demoHoldProgress, PLAYABLE_MOTION_ATTRIBUTES as attrs } from "../shared/playable-motion.js";
import type { PlayableRuntimeAsset } from "../shared/playable-player-protocol.js";
import { parseDelaySeconds, parseOptionalTimingSeconds } from "../shared/playable-sandbox.js";
import { demoSelector, type DemoAction } from "./demo-route.js";

export interface DemoFrame {
  time: number;
  ended: boolean;
  revisit: boolean;
  action?: DemoAction;
  progress?: number;
  release?: boolean;
  blink: boolean;
}

export interface DemoLayer {
  bitmap: ImageBitmap;
}

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function gesturePath(button: HTMLElement, action: DemoAction) {
  const box = button.getBoundingClientRect();
  if (!box.width || !box.height) throw new Error(action.label);
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  if (action.gesture !== "swipe") return { ...center, dx: 0, dy: 0 };
  const direction = button.getAttribute(attrs.interaction);
  const vertical = direction === "swipe-up" || direction === "swipe-down";
  const rail = button.querySelector("[data-putenggame-swipe-rail]")?.getBoundingClientRect();
  const thumb = button.querySelector("[data-putenggame-swipe-thumb]")?.getBoundingClientRect();
  const start = thumb?.width ? { x: thumb.x + thumb.width / 2, y: thumb.y + thumb.height / 2 } : center;
  const axis = vertical ? "y" : "x";
  const offset = rail && thumb?.width ? (vertical ? rail.y + rail.height / 2 : rail.x + rail.width / 2) - start[axis] : 0;
  const sign = Math.abs(offset) > 1 ? Math.sign(offset) : direction === "swipe-right" || direction === "swipe-down" ? 1 : -1;
  const travel = rail?.width ? Math.max(42, Math.abs(offset) * 2 + 2, (vertical ? rail.height : rail.width) * 0.4)
    : Math.max(44, Math.max(box.width, box.height) * 1.2 + 2);
  const distance = sign * (action.failed ? Math.min(travel * 0.32, button.getAttribute(attrs.buttonTheme) === "industrial" ? travel : 24) : travel);
  return { ...start, dx: vertical ? 0 : distance, dy: vertical ? distance : 0 };
}

// The preview handles gestures locally and returns only the rendered pixels.
export async function attachDemoSurface(
  port: MessagePort,
  assets: Record<string, PlayableRuntimeAsset>,
  urls: Record<string, string>,
) {
  const host = document.querySelector<HTMLElement>("[data-demo-surface]")!;
  const root = host.shadowRoot!;
  const buttons = [...root.querySelectorAll<HTMLElement>(demoSelector)];
  const style = document.createElement("style");
  style.textContent = `*, *::before, *::after { animation:none!important; transition:none!important }
    [data-playable-timing-hidden] { visibility:hidden!important }
    [data-demo-backdrop], [data-demo-backdrop] ~ .continue-hint,
    [data-media="backdrop"][data-asset]:not([data-asset=""]) { visibility:hidden!important }
    :is(main,.stage,.scene):has([data-demo-backdrop], [data-media="backdrop"][data-asset]:not([data-asset=""])) { background:transparent!important }`;
  root.append(style);
  for (const media of root.querySelectorAll<HTMLMediaElement>("video,audio")) {
    media.muted = true;
    media.pause();
    media.addEventListener("play", () => media.pause());
  }
  const images = await Promise.all(Object.entries(assets).filter(([, asset]) =>
    asset.contentType.startsWith("image/")).map(async ([id, asset]) => [urls[id]!, await dataUrl(asset.blob)] as const));
  await Promise.all([...root.querySelectorAll<HTMLImageElement>("img")].filter((img) =>
    !!img.src && !img.closest('[data-media="backdrop"]')).map((img) => img.decode()));
  await document.fonts.ready;
  const timed = [...root.querySelectorAll<HTMLElement>(
    `[style*='--putenggame-appear-at'], [style*='--putenggame-disappear-at'], [${attrs.showAfterVideoEnd}]`,
  )].map((el) => ({
    el, back: el.hasAttribute(attrs.showAfterVideoEnd),
    start: parseDelaySeconds(el.style.getPropertyValue("--putenggame-appear-at")),
    end: parseOptionalTimingSeconds(el.style.getPropertyValue("--putenggame-disappear-at")),
  }));
  let path: ReturnType<typeof gesturePath> | undefined;
  const canvas = new OffscreenCanvas(innerWidth, innerHeight);
  const context = canvas.getContext("2d")!;
  type RenderFrame = DemoFrame & { width: number; height: number };
  async function render(frame: RenderFrame): Promise<DemoLayer> {
    if (frame.revisit) {
      for (const el of root.querySelectorAll("[data-playable-step-hidden]")) el.removeAttribute("data-playable-step-hidden");
    }
    for (const { el, start, end, back } of timed) {
      el.toggleAttribute("data-playable-timing-hidden", back ? !frame.ended : frame.time < start || (end !== undefined && frame.time >= end));
    }
    const { action, progress } = frame;
    if (action && progress !== undefined) {
      const button = buttons[action.index];
      if (!button || button.closest("[data-playable-timing-hidden]")) throw new Error(action.label);
      button.removeAttribute("data-playable-step-hidden");
      const down = !path;
      path ??= gesturePath(button, action);
      const touch = { x: path.x + path.dx * progress, y: path.y + path.dy * progress };
      const send = (name: string) => button.dispatchEvent(new PointerEvent(name, {
        bubbles: true, composed: true, cancelable: true, pointerId: 1, pointerType: "touch", isPrimary: true,
        buttons: name === "pointerup" ? 0 : 1, clientX: touch.x, clientY: touch.y,
      }));
      if (down) send("pointerdown");
      if (action.gesture === "hold") demoHoldProgress.get(button)?.(progress);
      if (action.gesture === "swipe") send("pointermove");
      if (frame.release) {
        send("pointerup");
        if (action.gesture === "tap" && !action.failed) {
          button.click();
          if (action.count === 2 && progress === 1) button.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        }
        path = undefined;
      }
    }
    const copy = document.createElement("div");
    copy.className = "demo-host";
    copy.style.cssText = "position:relative;width:100%;height:100%;container-type:size";
    for (const child of root.childNodes) copy.append(child.cloneNode(true));
    for (const sheet of copy.querySelectorAll("style")) {
      sheet.textContent = sheet.textContent?.replaceAll(":host(:not([data-playable-editing]))", ".demo-host")
        .replaceAll(":host", ".demo-host") ?? "";
    }
    for (const media of copy.querySelectorAll('video,audio,script,[data-media="backdrop"][data-asset] img')) media.remove();
    for (const prompt of copy.querySelectorAll<HTMLElement>("[data-putenggame-industrial-prompt]"))
      prompt.style.opacity = frame.blink ? "0.2" : "1";
    let html = new XMLSerializer().serializeToString(copy);
    for (const [url, data] of images) html = html.replaceAll(url, data);
    // Rasterize at export resolution, keeping layout and gesture coordinates in scene pixels.
    if (canvas.width !== frame.width) canvas.width = frame.width;
    if (canvas.height !== frame.height) canvas.height = frame.height;
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.width}" height="${frame.height}" viewBox="0 0 ${innerWidth} ${innerHeight}" preserveAspectRatio="none"><foreignObject width="${innerWidth}" height="${innerHeight}">${html}</foreignObject></svg>`;
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(markup);
    await image.decode();
    context.drawImage(image, 0, 0);
    return { bitmap: canvas.transferToImageBitmap() };
  }
  port.onmessage = async ({ data }: MessageEvent<RenderFrame>) => {
    try {
      const frame = await render(data);
      port.postMessage(frame, [frame.bitmap]);
    } catch (error) {
      port.postMessage({ error: String(error) });
    }
  };
  port.postMessage({ boundaries: timed.flatMap(({ start, end }) => end === undefined ? [start] : [start, end]),
    prompt: !!root.querySelector("[data-putenggame-industrial-prompt]") });
}
