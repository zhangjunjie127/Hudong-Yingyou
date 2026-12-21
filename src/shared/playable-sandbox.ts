import type { CompiledPlayableSurface } from "./playable-compiled.js";
import { effectVariables, readTextEffects, renderTextEffects, validTextEffect } from "./playable-text-effects.js";
import { isButtonSound, playButtonSound } from "./playable-button-sound.js";
import type { PlayableCleanup, PlayableNodeContext } from "./playable-nodes.js";
import {
  describePlayableSourceTarget,
  describePlayableAppearanceTarget,
  describePlayablePick,
  type PlayablePickResult,
} from "./playable-picker.js";
import {
  normalizePlayableEndSeconds,
  parsePlayableRotation,
  parsePlayableTranslate,
  PLAYABLE_TEXT_SIZE,
  PLAYABLE_TEXT_COLOR,
  PLAYABLE_TEXT_STROKE,
  PLAYABLE_TEXT_STROKE_COLOR,
  playableCenteredScaleFactor,
  playableTransformOriginCorrection,
  roundRotation,
  roundScale,
  playableTranslateValue,
  roundOffset,
  type PlayableTransform,
  type PlayableTranslate,
} from "./playable-move.js";
import type {
  PlayableDeleteEdit,
  PlayableElementCopy,
  PlayableHistoryCommand,
  PlayableMove,
  PlayablePreviewTool,
  PlayableTextEdit,
  PlayableTextCreate,
  PlayableTextSelection,
  PlayableInteractionSelection,
  PlayableAppearanceTimingUpdate,
  PlayableMotionCommand,
  PlayableMediaCommand,
  PlayableMediaState,
  PlayableTextStyleCommand,
  PlayableTransformEdit,
  PlayableVrButton,
} from "./playable-player-protocol.js";
import { playableOriginalText } from "./playable-text-source.js";
import { parsePlayableSourceLocation } from "./playable-text-edit.js";
import {
  PLAYABLE_BUTTON_PRESET_STYLE,
  PLAYABLE_BUTTON_PRESET_Z_INDEX,
  clearRemovedButtonEffectAttributes,
  mountPlayableMotionElement,
  PLAYABLE_MOTION_ATTRIBUTES,
  PLAYABLE_EDITOR_FEEDBACK_ANIMATION_ID,
  PLAYABLE_MOTION_HOLDING_ATTRIBUTE,
  PLAYABLE_MOTION_TIMING_UPDATE_EVENT,
  PLAYABLE_MOTION_WINDOW_EVENT,
  circularHoldChargeAssetFrame,
  playableButtonAssetScales,
  playableElementRuntimeScale,
  restoreCopiedButtonFrame,
  updatePlayableButtonLabelScale,
} from "./playable-motion.js";
import { PLAYABLE_SOURCE_ATTRIBUTE } from "./playable-source-locations.js";
import { cssFontFamilyName } from "./playable-fonts.js";
import { createPlayableSettingsService } from "./playable-settings.js";
import type {
  PlayableMountedSurface,
  PlayableSurfaceHost,
} from "./playable-runtime.js";

export const PLAYABLE_SANDBOX_CSP =
  "default-src 'none'; img-src data: blob:; media-src data: blob:; font-src data: blob:; style-src 'unsafe-inline'; script-src 'self' blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
export const PLAYABLE_IFRAME_SANDBOX = "allow-scripts";
const INACTIVE_CONTROL = ":disabled, [aria-disabled=true], [hidden], [data-playable-timing-hidden], [data-playable-step-hidden]";
export interface PlayableSurfaceModule {
  mount(context: PlayableNodeContext): unknown;
}

export type PlayableModuleLoader = (javascript: string) => Promise<unknown>;

export class DocumentPlayableSurfaceHost implements PlayableSurfaceHost {
  readonly #document: Document;
  readonly #loadModule: PlayableModuleLoader;
  readonly #projectRoot: HTMLElement;
  readonly #nodeLayer: HTMLElement;
  #picking?: {
    previewTiming?: boolean;
    stop: () => void;
    refresh: () => void;
    delete: (pick: PlayablePickResult) => void;
    copy: () => void;
    paste: () => Promise<void>;
  };
  #mediaListener?: (state: PlayableMediaState, video?: HTMLVideoElement) => void;
  #vrButtonIds = new WeakMap<HTMLButtonElement, string>();
  #nextVrButtonId = 0;
  #mediaBindings = new WeakSet<HTMLVideoElement>();
  #mediaObservers: MutationObserver[] = [];
  #motionDraft?: {
    element: HTMLElement;
    window?: PlayableMotionCommand["previewWindow"];
    restore: (remount: boolean) => void;
  };
  #motionCleanups = new WeakMap<HTMLElement, () => void>();
  #motionContexts = new WeakMap<HTMLElement, PlayableNodeContext>();
  #motionContextsBySurface = new Map<string, PlayableNodeContext>();
  #buttonPresetCleanups = new WeakMap<HTMLElement, () => void>();
  #motionAssetUrlsByElement = new WeakMap<HTMLElement, string>();
  #ringMotionAssetUrlsByElement = new WeakMap<HTMLElement, string>();
  #barMotionAssetUrlsByElement = new WeakMap<HTMLElement, string>();
  #swipeMotionAssetUrlsByElement = new WeakMap<HTMLElement, { id: string; url: string }>();
  #swipeThumbMotionAssetUrlsByElement = new WeakMap<HTMLElement, { id: string; url: string }>();
  #pressedMotionAssetUrlsByElement = new WeakMap<HTMLElement, string>();
  #motionAssetUrls = new Set<string>();
  #surfaceStartedAt = new WeakMap<HTMLElement, number>();
  #surfacePausedAt = new WeakMap<HTMLElement, number>();
  #pendingInputWait = new WeakSet<HTMLElement>();
  #choosingAgain = new WeakSet<Element>();
  #pausedAnimations = new WeakMap<HTMLElement, Animation[]>();
  #pausedVideos = new WeakMap<HTMLElement, HTMLVideoElement[]>();
  #timingTimer?: number;
  #globalFontFamily?: string;
  #globalFontFamilyOverridden = false;
  #playerPaused = false;

  constructor(
    document: Document,
    loadModule: PlayableModuleLoader = loadPlayableModule,
  ) {
    this.#document = document;
    this.#loadModule = loadModule;
    assertPlayableSandboxDocument(document);
    installPlayableSandboxCsp(document);
    const scaffold = createSandboxScaffold(document);
    this.#projectRoot = scaffold.projectRoot;
    this.#nodeLayer = scaffold.nodeLayer;
  }

  mountNode(
    surface: CompiledPlayableSurface,
    context: Omit<PlayableNodeContext, "root">,
    onBackdropVideoEnded?: () => void,
  ): Promise<PlayableMountedSurface> {
    return this.#mount(this.#nodeLayer, surface, context, onBackdropVideoEnded).then(
      (mounted) => {
        if (this.#playerPaused) {
          const host = [
            ...this.#nodeLayer.querySelectorAll<HTMLElement>(
              "[data-playable-surface]",
            ),
          ].find((candidate) => candidate.dataset.playableSurface === surface.id);
          if (host?.shadowRoot)
            this.#pauseSurface(host, host.shadowRoot);
        }
        return mounted;
      },
    );
  }

  setMediaStateListener(
    listener: ((state: PlayableMediaState, video?: HTMLVideoElement) => void) | undefined,
  ): void {
    this.#mediaListener = listener;
    this.#syncMedia();
  }

  setPlayerPaused(paused: boolean): void {
    if (this.#playerPaused === paused) return;
    this.#playerPaused = paused;
    for (const host of this.#nodeLayer.querySelectorAll<HTMLElement>(
      "[data-playable-surface]",
    )) {
      const root = host.shadowRoot;
      if (!root) continue;
      const stage = this.#stage(root);
      if (paused) this.#pauseSurface(host, root);
      else if (stage && !stage.hasAttribute("data-putenggame-awaiting-input"))
        this.#resumeSurface(host, root, stage);
    }
  }

  inspectVrButtons(
    nodeId: string,
    viewport: { width: number; height: number },
  ): PlayableVrButton[] {
    const surface = [...this.#nodeLayer.querySelectorAll<HTMLElement>(
      "[data-playable-surface]",
    )].find((candidate) => candidate.dataset.playableSurface === nodeId);
    const root = surface?.shadowRoot;
    if (!surface || !root) return [];
    const bounds = surface.getBoundingClientRect();
    const view = this.#document.defaultView;
    if (!bounds.width || !bounds.height || !view) return [];
    return [...root.querySelectorAll<HTMLButtonElement>("button")]
      .flatMap((button) => {
        const rect = button.getBoundingClientRect();
        const style = view.getComputedStyle(button);
        if (!rect.width || !rect.height || style.display === "none" || style.visibility === "hidden")
          return [];
        let id = this.#vrButtonIds.get(button);
        if (!id) {
          id = `vr-button-${++this.#nextVrButtonId}`;
          this.#vrButtonIds.set(button, id);
        }
        const imageDataUrl = buttonImageDataUrl(button);
        const pressedImageDataUrl = buttonImageDataUrl(
          button,
          "[data-putenggame-button-pressed-image] img",
        );
        const position = (value: number, size: number) =>
          Math.max(0, Math.min(1, value / size));
        return [{
          id,
          label: (button.getAttribute("aria-label") || button.textContent || button.title || "Button").trim().slice(0, 256),
          x: position(rect.left - bounds.left, bounds.width),
          y: position(rect.top - bounds.top, bounds.height),
          width: position(rect.width, bounds.width),
          height: position(rect.height, bounds.height),
          color: style.color.slice(0, 128),
          backgroundColor: style.backgroundColor.slice(0, 128),
          ...(button.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind) ===
          "hold-charge"
            ? { holdToCharge: true }
            : {}),
          ...(imageDataUrl ? { imageDataUrl } : {}),
          ...(pressedImageDataUrl ? { pressedImageDataUrl } : {}),
        }];
      })
      .slice(0, 256);
  }

  activateVrButton(nodeId: string, buttonId: string): void {
    const surface = [...this.#nodeLayer.querySelectorAll<HTMLElement>(
      "[data-playable-surface]",
    )].find((candidate) => candidate.dataset.playableSurface === nodeId);
    const button = [...(surface?.shadowRoot?.querySelectorAll<HTMLButtonElement>("button") ?? [])]
      .find((candidate) => this.#vrButtonIds.get(candidate) === buttonId);
    if (button && !button.disabled) button.click();
  }

  pressVrButton(
    nodeId: string,
    buttonId: string,
    phase: "start" | "end",
  ): void {
    const surface = [...this.#nodeLayer.querySelectorAll<HTMLElement>(
      "[data-playable-surface]",
    )].find((candidate) => candidate.dataset.playableSurface === nodeId);
    const button = [...(surface?.shadowRoot?.querySelectorAll<HTMLButtonElement>("button") ?? [])]
      .find((candidate) => this.#vrButtonIds.get(candidate) === buttonId);
    const view = button?.ownerDocument.defaultView;
    if (!button || button.disabled || !view) return;
    const type = phase === "start" ? "pointerdown" : "pointerup";
    const event = view.PointerEvent
      ? new view.PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: -1,
          pointerType: "xr",
          isPrimary: true,
          button: 0,
          buttons: phase === "start" ? 1 : 0,
        })
      : new view.Event(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
        });
    button.dispatchEvent(event);
  }

  controlMedia(command: PlayableMediaCommand): void {
    if (command.command === "set-backdrop") {
      const surface = [
        ...this.#nodeLayer.querySelectorAll<HTMLElement>(
          "[data-playable-surface]",
        ),
      ].find(
        (candidate) => candidate.dataset.playableSurface === command.nodeId,
      );
      const root = surface?.shadowRoot;
      const backdrop = root?.querySelector<HTMLElement>(
        '[data-media="backdrop"]',
      );
      if (!backdrop) return;
      const currentAssetId = backdrop.getAttribute("data-asset");
      const currentType = backdrop.getAttribute("data-type");
      const nextAsset = command.asset;
      backdrop.removeAttribute("data-loop");
      if (
        nextAsset &&
        currentAssetId === nextAsset.assetId &&
        currentType === nextAsset.type
      ) {
        const video = backdrop.querySelector("video");
        if (video) video.loop = false;
        return;
      }
      const previousVideo = backdrop.querySelector<HTMLVideoElement>("video");
      previousVideo?.pause();
      const previousUrl = backdrop.dataset.putenggameBackdropUrl;
      if (previousUrl) {
        URL.revokeObjectURL(previousUrl);
        this.#motionAssetUrls.delete(previousUrl);
        delete backdrop.dataset.putenggameBackdropUrl;
      }
      if (!nextAsset) {
        backdrop.removeAttribute("data-asset");
        backdrop.removeAttribute("data-type");
        backdrop.replaceChildren();
        this.#syncMedia();
        return;
      }
      const url = URL.createObjectURL(
        new Blob(["blob" in nextAsset.transfer ? nextAsset.transfer.blob : nextAsset.transfer.bytes], {
          type: nextAsset.transfer.contentType,
        }),
      );
      this.#motionAssetUrls.add(url);
      backdrop.dataset.putenggameBackdropUrl = url;
      backdrop.setAttribute("data-asset", nextAsset.assetId);
      backdrop.setAttribute("data-type", nextAsset.type);
      if (nextAsset.type === "image") {
        const image = this.#document.createElement("img");
        image.src = url;
        image.alt = "";
        backdrop.replaceChildren(image);
      } else {
        const video = this.#document.createElement("video");
        video.src = url;
        video.playsInline = true;
        video.loop = false;
        backdrop.replaceChildren(video);
        void video.play?.().catch(() => {
          video.muted = true;
          return video.play?.();
        }).catch(() => {});
      }
      this.#syncMedia();
      return;
    }
    if (command.command === "insert-button-preset") {
      this.#clearMotionDraft();
      const surface = [
        ...this.#nodeLayer.querySelectorAll<HTMLElement>(
          "[data-playable-surface]",
        ),
      ].find(
        (candidate) => candidate.dataset.playableSurface === command.nodeId,
      );
      const root = surface?.shadowRoot;
      const context = this.#motionContextsBySurface.get(command.nodeId);
      if (!root || !context) return;
      if (root.getElementById(command.id)) return;
      const element = this.#document.createElement("button");
      element.id = command.id;
      element.type = "button";
      element.textContent = command.buttonText ?? command.label;
      element.setAttribute(PLAYABLE_SOURCE_ATTRIBUTE, command.source);
      if (command.signal) element.setAttribute("data-signal", command.signal);
      element.setAttribute("data-putenggame-button-preset", "");
      if (
        command.motion?.buttonTheme === "system" ||
        command.motion?.buttonTheme === "modern" ||
        command.motion?.buttonTheme === "industrial"
      )
        element.setAttribute("data-putenggame-system-art", "");
      if (command.buttonAction)
        element.setAttribute(
          PLAYABLE_MOTION_ATTRIBUTES.buttonAction,
          command.buttonAction,
        );
      if (command.buttonAction === "back")
        element.setAttribute(
          PLAYABLE_MOTION_ATTRIBUTES.showAfterVideoEnd,
          "",
        );
      Object.assign(element.style, {
        position: "absolute",
        zIndex: PLAYABLE_BUTTON_PRESET_Z_INDEX,
        left: "50cqw",
        top: "50cqh",
        transform: "translate(-50%, -50%)",
        ...(command.buttonAction === "back" &&
        (command.motion?.buttonTheme !== "system" &&
          command.motion?.buttonTheme !== "modern" &&
          command.motion?.buttonTheme !== "industrial" ||
          command.assetId)
          ? {
              width: "14cqw",
              height: "auto",
              minWidth: "0",
              minHeight: "0",
              padding: "0",
              borderRadius: "0",
              aspectRatio: "auto",
            }
          : { minWidth: "14cqw", minHeight: "2.8125cqw", boxSizing: "border-box", whiteSpace: "pre", overflow: "visible", padding: "0.5625cqw 2cqw" }),
        ...PLAYABLE_BUTTON_PRESET_STYLE,
      });
      if (command.fontFamily) element.style.fontFamily = command.fontFamily;
      if (command.motion) {
        element.setAttribute(
          PLAYABLE_MOTION_ATTRIBUTES.kind,
          command.motion.kind,
        );
        element.setAttribute(
          PLAYABLE_MOTION_ATTRIBUTES.mode,
          command.motion.mode,
        );
        element.setAttribute(
          PLAYABLE_MOTION_ATTRIBUTES.duration,
          String(command.motion.duration),
        );
      }
      (this.#stage(root) ?? root).append(element);
      this.#buttonPresetCleanups.set(
        element,
        this.#bindButtonPreset(element, context),
      );
      if (command.motion)
        this.updateMotion({
          sequence: 0,
          target: {
            kind: "create",
            id: command.id,
            nodeId: command.nodeId,
            source: command.source,
          },
          config: command.motion,
          ...(command.assetId ? { assetId: command.assetId } : {}),
          ...(command.asset ? { asset: command.asset } : {}),
          ...(command.pressedAssetId
            ? { pressedAssetId: command.pressedAssetId }
            : {}),
          ...(command.pressedAsset
            ? { pressedAsset: command.pressedAsset }
            : {}),
          ...(command.motion.ringAssetId && command.ringAsset
            ? { ringAsset: command.ringAsset }
            : {}),
          ...(command.motion.barAssetId && command.barAsset
            ? { barAsset: command.barAsset }
            : {}),
          ...(command.motion.swipeAssetId && command.swipeAsset
            ? { swipeAsset: command.swipeAsset }
            : {}),
          ...(command.motion.swipeThumbAssetId && command.swipeThumbAsset
            ? { swipeThumbAsset: command.swipeThumbAsset }
            : {}),
        });
      this.#updateTimedVisibility();
      this.#picking?.refresh();
      return;
    }
    if (command.command === "continue-without-input") {
      for (const host of this.#nodeLayer.querySelectorAll<HTMLElement>(
        "[data-playable-surface]",
      )) {
        const root = host.shadowRoot;
        if (host.dataset.playableSurface !== command.nodeId || !root) continue;
        const stage =
          root.querySelector<HTMLElement>("main, .stage") ??
          [...root.children].find(
            (element): element is HTMLElement =>
              element instanceof HTMLElement && element.tagName !== "STYLE",
          );
        if (!stage) return;
        this.#setNoInputMode(
          host,
          root,
          stage,
          command.enabled ? "continue" : undefined,
        );
        return;
      }
      return;
    }
    if (command.command === "no-input-mode") {
      for (const host of this.#nodeLayer.querySelectorAll<HTMLElement>(
        "[data-playable-surface]",
      )) {
        const root = host.shadowRoot;
        if (host.dataset.playableSurface !== command.nodeId || !root) continue;
        const stage = this.#stage(root);
        if (stage)
          this.#setNoInputMode(host, root, stage, command.mode);
        return;
      }
      return;
    }
    if (command.command === "button-asset-scale") {
      const host = [
        ...this.#nodeLayer.querySelectorAll<HTMLElement>(
          "[data-playable-surface]",
        ),
      ].find(
        (candidate) => candidate.dataset.playableSurface === command.nodeId,
      );
      const root = host?.shadowRoot;
      if (!root) return;
      try {
        const element = root.querySelector<HTMLElement>(command.cssPath);
        if (
          element?.tagName.toLowerCase() !== "button" ||
          element.getAttribute(PLAYABLE_SOURCE_ATTRIBUTE) !== command.source
        )
          return;
        const previousAssetScale = playableButtonAssetScales(element);
        const [renderedScaleX, renderedScaleY] = parseScaleAxes(
          element.style.scale,
        );
        const frameScaleX = renderedScaleX / (previousAssetScale.x / 100);
        const frameScaleY = renderedScaleY / (previousAssetScale.y / 100);
        if (!element.querySelector("[data-putenggame-button-asset-image] img"))
          return;
        element.setAttribute(
          PLAYABLE_MOTION_ATTRIBUTES.assetScaleX,
          String(command.scaleX),
        );
        element.setAttribute(
          PLAYABLE_MOTION_ATTRIBUTES.assetScaleY,
          String(command.scaleY),
        );
        element.style.scale = `${frameScaleX * (command.scaleX / 100)} ${frameScaleY * (command.scaleY / 100)}`;
        updatePlayableButtonLabelScale(element);
        this.#picking?.refresh();
      } catch {
        return;
      }
      return;
    }
    if (command.command === "element-scale-preview") {
      const host = [
        ...this.#nodeLayer.querySelectorAll<HTMLElement>(
          "[data-playable-surface]",
        ),
      ].find(
        (candidate) => candidate.dataset.playableSurface === command.nodeId,
      );
      const root = host?.shadowRoot;
      if (!root) return;
      try {
        const element = root.querySelector<HTMLElement>(command.cssPath);
        if (
          !element ||
          element.getAttribute(PLAYABLE_SOURCE_ATTRIBUTE) !== command.source
        )
          return;
        const [x, y] = parseScaleAxes(element.style.scale || this.#document.defaultView?.getComputedStyle(element).scale || "1");
        const assets = element.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset)
          ? playableButtonAssetScales(element) : { x: 100, y: 100 };
        const authoredX = x / (assets.x / 100);
        const authoredY = y / (assets.y / 100);
        const average = (authoredX + authoredY) / 2 || 1;
        element.style.scale = playableElementRuntimeScale(
          element, authoredX * command.scale / average, authoredY * command.scale / average,
        );
        this.#picking?.refresh();
      } catch {
        return;
      }
      return;
    }
    if (command.command === "motion-progress-preview") {
      const host = [
        ...this.#nodeLayer.querySelectorAll<HTMLElement>(
          "[data-playable-surface]",
        ),
      ].find((candidate) => candidate.dataset.playableSurface === command.nodeId);
      const root = host?.shadowRoot;
      if (!root) return;
      try {
        const element = root.querySelector<HTMLElement>(command.cssPath);
        if (
          !element ||
          element.getAttribute(PLAYABLE_SOURCE_ATTRIBUTE) !== command.source
        )
          return;
        let preview = element.querySelector<HTMLElement>(
          "[data-putenggame-motion-progress-preview]",
        );
        if (!preview) {
          if (this.#document.defaultView?.getComputedStyle(element).position === "static")
            element.style.position = "relative";
          preview = this.#document.createElement("span");
          preview.dataset.putenggameMotionProgressPreview = "";
          Object.assign(preview.style, {
            position: "absolute",
            display: "grid",
            placeItems: "center",
            overflow: "visible",
            pointerEvents: "none",
          });
          element.append(preview);
        }
        preview.style.zIndex = command.barLayer === "bottom" ? "-2" : "2";
        const buttonBaseImage = element.querySelector<HTMLElement>(
          "[data-putenggame-button-asset-image]",
        );
        if (buttonBaseImage) element.style.isolation = "isolate";
        const oldUrl = preview.dataset.assetUrl;
        if (oldUrl) {
          URL.revokeObjectURL(oldUrl);
          this.#motionAssetUrls.delete(oldUrl);
        }
        const motionUi = element.querySelector<HTMLElement>(
          "[data-putenggame-motion-ui]",
        );
        if (motionUi)
          motionUi.style.zIndex =
            command.barLayer === "bottom" ? "-2" : "2";
        const url = URL.createObjectURL(
          new Blob([command.asset.bytes], { type: command.asset.contentType }),
        );
        this.#motionAssetUrls.add(url);
        preview.dataset.assetUrl = url;
        if (command.circular) {
          Object.assign(preview.style, {
            inset: "0",
            left: "",
            right: "",
            bottom: "",
            width: "100%",
            height: "100%",
          });
          const frame = circularHoldChargeAssetFrame({
            scale: command.scale,
            offsetX: command.offsetX,
            offsetY: command.offsetY,
          });
          const svg = this.#document.createElementNS(
            "http://www.w3.org/2000/svg",
            "svg",
          );
          svg.setAttribute("viewBox", "0 0 100 100");
          Object.assign(svg.style, {
            position: "absolute",
            inset: "0",
            width: "100%",
            height: "100%",
          });
          const image = this.#document.createElementNS(
            "http://www.w3.org/2000/svg",
            "image",
          );
          image.setAttribute("data-putenggame-motion-bar-preview", "");
          image.setAttribute("href", url);
          image.setAttribute("x", String(frame.x));
          image.setAttribute("y", String(frame.y));
          image.setAttribute("width", String(frame.width));
          image.setAttribute("height", String(frame.height));
          image.setAttribute("preserveAspectRatio", "xMidYMid meet");
          svg.append(image);
          preview.replaceChildren(svg);
          return;
        }
        Object.assign(preview.style, {
          inset: "",
          left: "8%",
          right: "8%",
          bottom: "0.2em",
          width: "",
          height: "1em",
        });
        preview.replaceChildren();
        const fill = element.querySelector<HTMLElement>(
          "[data-putenggame-motion-fill]",
        );
        let image = fill?.querySelector<HTMLImageElement>(
          "[data-putenggame-motion-bar]",
        );
        if (fill && !image) {
          image = this.#document.createElement("img");
          image.dataset.putenggameMotionBar = "";
          image.alt = "";
          image.draggable = false;
          Object.assign(image.style, {
            display: "block",
            width: "100%",
            height: "100%",
            objectFit: "fill",
            transformOrigin: "center",
          });
          fill.append(image);
        }
        if (image) {
          const previousUrl = image.dataset.previewAssetUrl;
          if (previousUrl) {
            URL.revokeObjectURL(previousUrl);
            this.#motionAssetUrls.delete(previousUrl);
          }
          image.dataset.previewAssetUrl = url;
          image.src = url;
          image.style.transform = `translate(${command.offsetX ?? 0}%, ${command.offsetY ?? 0}%) scale(${command.scale / 100})`;
          image.style.transformOrigin = "center";
          preview.remove();
          return;
        }
        image = preview.querySelector("img");
        if (!image) {
          image = this.#document.createElement("img");
          image.alt = "";
          image.draggable = false;
          Object.assign(image.style, {
            width: "100%",
            height: "100%",
            objectFit: "contain",
          });
          preview.append(image);
        }
        image.src = url;
        image.style.transform = `translate(${command.offsetX ?? 0}%, ${command.offsetY ?? 0}%) scale(${command.scale / 100})`;
        image.style.transformOrigin = "center";
      } catch {
        return;
      }
      return;
    }
    const video = this.#targetBackdropVideo();
    if (!video) return;
    if (this.#isRestoredChoice(video)) return;
    if (command.command === "seek") {
      // Only a timeline scrub previews timing. Restoring the saved playhead
      // after a source update must not hide the control being edited.
      if (this.#picking && command.previewTiming)
        this.#picking.previewTiming = true;
      video.currentTime = Math.min(
        Math.max(0, command.time),
        Number.isFinite(video.duration) ? video.duration : command.time,
      );
      this.#emitMediaState(video);
      return;
    }
    if (command.command === "pause") {
      video.pause();
      this.#emitMediaState(video);
      return;
    }
    void video.play().catch(() => this.#emitMediaState(video));
  }

  setGlobalFontFamily(family: string | undefined): void {
    this.#globalFontFamily = family;
    this.#globalFontFamilyOverridden = true;
    const style = globalFontStyleText(family);
    for (const host of this.#projectRoot.querySelectorAll<HTMLElement>(
      "[data-playable-surface]",
    )) {
      const fontStyle = host.shadowRoot?.querySelector<HTMLStyleElement>(
        "style[data-playable-global-font]",
      );
      if (fontStyle) fontStyle.textContent = style;
    }
  }

  destroy(): void {
    this.stopPicking();
    if (this.#timingTimer !== undefined)
      this.#document.defaultView!.clearTimeout(this.#timingTimer);
    for (const observer of this.#mediaObservers) observer.disconnect();
    this.#mediaObservers = [];
    for (const url of this.#motionAssetUrls) URL.revokeObjectURL(url);
    this.#motionAssetUrls.clear();
    this.#mediaListener = undefined;
    this.#projectRoot.remove();
  }

  /**
   * Hands the preview's input to an authoring tool until it is stopped. The
   * element under the pointer is outlined and surfaces receive no pointer or
   * keyboard input. With `select`, each click reports an element; holding
   * Shift, Command, or Control adds it to the selection, and dragging across
   * the preview selects every visible source element inside the rectangle.
   * With `text`, a click
   * makes an element's text editable in place; Enter or leaving the element
   * reports the edit and Escape reverts it. With `move`, dragging an element
   * moves it and reports where it ended up; Escape during a drag puts it
   * back. Escape otherwise cancels the tool.
   */
  startPicking(
    tool: PlayablePreviewTool,
    handlers: {
      onPick: (result: PlayablePickResult, additive: boolean) => void;
      onTextSelect: (selection: PlayableTextSelection | undefined) => void;
      onInteractionSelect: (
        selection: PlayableInteractionSelection,
        additive: boolean,
      ) => void;
      onTextEdit: (edit: PlayableTextEdit) => void;
      onTextCreate: (text: PlayableTextCreate) => void;
      onMove: (move: PlayableMove) => void;
      onTransform: (edit: PlayableTransformEdit) => void;
      onDelete: (edit: PlayableDeleteEdit) => void;
      onDeleteSelection?: () => void;
      onContextMenu?: (position: {
        x: number;
        y: number;
        viewportWidth: number;
        viewportHeight: number;
      }) => void;
      onPasteElements: (
        copies: PlayableElementCopy[],
      ) => Promise<Record<string, string> | undefined>;
      onHistoryCommand?: (command: PlayableHistoryCommand) => void;
      onCancel: () => void;
    },
  ): void {
    this.stopPicking();
    const view = this.#document.defaultView!;
    const outline = this.#document.createElement("div");
    outline.dataset.playablePickOutline = "true";
    Object.assign(outline.style, {
      position: "absolute",
      zIndex: "2",
      pointerEvents: "none",
      boxSizing: "border-box",
      border: "2px solid #4f8cff",
      background: tool === "text" ? "transparent" : "rgba(79, 140, 255, 0.12)",
      display: "none",
    });
    const handles =
      tool === "select" ? createTransformHandles(this.#document) : [];
    outline.append(...handles);
    this.#projectRoot.append(outline);
    const selectionOutlines = new Map<string, HTMLDivElement>();
    const marquee = this.#document.createElement("div");
    marquee.dataset.playablePickMarquee = "true";
    Object.assign(marquee.style, {
      position: "absolute",
      zIndex: "4",
      pointerEvents: "none",
      boxSizing: "border-box",
      border: "1px dashed #4f8cff",
      background: "rgba(79, 140, 255, 0.12)",
      display: "none",
    });
    this.#projectRoot.append(marquee);
    const previousCursor = this.#projectRoot.style.cursor;
    const idleCursor =
      tool === "text" ? "text" : tool === "move" ? "grab" : "crosshair";
    this.#projectRoot.style.cursor = idleCursor;
    const temporaryButtonLabels =
      tool === "move" ? [] : wrapButtonLabelsForPicking(this.#projectRoot);
    const selectableElements = new Set(
      selectableSourceTargets(this.#projectRoot),
    );
    const movableElements = tool === "move" ? selectableElements : undefined;
    let editing: TextEditing | undefined;
    let dragging: Dragging | undefined;
    let selected: SelectedElement | undefined;
    let selectedElements: SelectedElement[] = [];
    let transforming: Transforming | undefined;
    let marqueeDrag: MarqueeDrag | undefined;
    let pendingClickPath: readonly EventTarget[] | undefined;
    let textSequence = 0;
    let copySequence = 0;
    let copiedElements: SelectedElement[] = [];

    const inside = (event: Event) =>
      Boolean(editing && event.composedPath().includes(editing.element));
    const block = (event: Event) => {
      // Input to the element being edited keeps its default action, such as
      // typing, but still never reaches the surface's own listeners.
      if (!inside(event)) event.preventDefault();
      event.stopImmediatePropagation();
    };
    const projectScale = (root: DOMRect) => ({
      x:
        root.width > 0 && this.#projectRoot.clientWidth > 0
          ? this.#projectRoot.clientWidth / root.width
          : 1,
      y:
        root.height > 0 && this.#projectRoot.clientHeight > 0
          ? this.#projectRoot.clientHeight / root.height
          : 1,
    });
    const place = (box: PlayablePickResult["box"] | undefined) => {
      for (const handle of handles) {
        handle.style.display =
          handle.dataset.playableTransformHandle === "rotate" &&
          selected?.pick.tag === "button"
            ? "none"
            : "";
      }
      if (!box) {
        outline.style.display = "none";
        return;
      }
      const root = this.#projectRoot.getBoundingClientRect();
      const scale = projectScale(root);
      Object.assign(outline.style, {
        display: "block",
        left: `${(box.x - root.x) * scale.x}px`,
        top: `${(box.y - root.y) * scale.y}px`,
        width: `${box.width * scale.x}px`,
        height: `${box.height * scale.y}px`,
      });
    };
    const placeSelectionBox = (
      target: HTMLElement,
      box: PlayablePickResult["box"] | undefined,
    ) => {
      if (!box) {
        target.style.display = "none";
        return;
      }
      const root = this.#projectRoot.getBoundingClientRect();
      const scale = projectScale(root);
      Object.assign(target.style, {
        display: "block",
        left: `${(box.x - root.x) * scale.x}px`,
        top: `${(box.y - root.y) * scale.y}px`,
        width: `${box.width * scale.x}px`,
        height: `${box.height * scale.y}px`,
      });
    };
    const selectionKey = (
      pick: PlayablePickResult,
      part?: SelectedElement["part"],
    ) =>
      `${pick.nodeId}:${pick.cssPath}:${part ?? pick.part ?? "element"}:${pick.partId ?? ""}`;
    const createSelectionOutline = () => {
      const target = this.#document.createElement("div");
      target.dataset.playablePickOutline = "multiple";
      Object.assign(target.style, {
        position: "absolute",
        zIndex: "2",
        pointerEvents: "none",
        boxSizing: "border-box",
        border: "2px solid #4f8cff",
        background: "rgba(79, 140, 255, 0.08)",
        display: "none",
      });
      this.#projectRoot.append(target);
      return target;
    };
    const selectionBox = (element: HTMLElement) =>
      element.closest("[data-playable-draft-hidden]") ||
      (this.#picking?.previewTiming && element.closest("[data-playable-timing-hidden]"))
        ? undefined
        : selectedBox(element);
    const placeSelectionOutlines = () => {
      const activeKey = selected
        ? selectionKey(selected.pick, selected.part)
        : undefined;
      const currentKeys = new Set(
        selectedElements
          .filter(
            (item) =>
              selectionKey(item.pick, item.part) !== activeKey,
          )
          .map((item) => selectionKey(item.pick, item.part)),
      );
      for (const [key, target] of selectionOutlines) {
        if (!currentKeys.has(key)) {
          target.remove();
          selectionOutlines.delete(key);
        }
      }
      for (const item of selectedElements) {
        const key = selectionKey(item.pick, item.part);
        if (key === activeKey) continue;
        const target = selectionOutlines.get(key) ?? createSelectionOutline();
        selectionOutlines.set(key, target);
        placeSelectionBox(target, selectionBox(item.element));
      }
      place(selected ? selectionBox(selected.element) : undefined);
    };
    const placeSelected = () => placeSelectionOutlines();
    const placeMarquee = () => {
      const current = marqueeDrag;
      if (!current) {
        marquee.style.display = "none";
        return;
      }
      const box = rectangle(current.start, current.current);
      const root = this.#projectRoot.getBoundingClientRect();
      const scale = projectScale(root);
      Object.assign(marquee.style, {
        display: "block",
        left: `${(box.x - root.x) * scale.x}px`,
        top: `${(box.y - root.y) * scale.y}px`,
        width: `${box.width * scale.x}px`,
        height: `${box.height * scale.y}px`,
      });
    };
    const hover = (event: Event) => {
      block(event);
      if (editing) return;
      if (transforming) return dragTransform(event as PointerEvent);
      if (dragging) return drag(event as PointerEvent);
      if (marqueeDrag) {
        const pointer = event as PointerEvent;
        if (pointer.pointerId === marqueeDrag.pointerId) {
          marqueeDrag.current = { x: pointer.clientX, y: pointer.clientY };
          placeMarquee();
        }
        return;
      }
      if (tool === "select" && selected) return placeSelected();
      if (tool === "move")
        return place(
          movableElements
            ? movableTarget(
                event.composedPath(),
                movableElements,
                (event as PointerEvent).clientX,
                (event as PointerEvent).clientY,
              )?.pick.box
            : undefined,
        );
      const path = event.composedPath();
      const pointer = event as PointerEvent;
      const hitTarget =
        tool === "select"
          ? selectableElementAtPoint(
              path,
              selectableElements,
              pointer.clientX,
              pointer.clientY,
            )
          : undefined;
      const buttonTarget =
        tool === "select"
          ? path.find(
              (target): target is HTMLElement =>
                target instanceof HTMLElement &&
                target.matches('button, [role="button"]'),
            )
          : undefined;
      const pointTarget = buttonTarget ?? hitTarget;
      const pick = pointTarget
        ? pickForElement(pointTarget)
        : describePlayablePick(path);
      const target = path[0];
      if (pick && tool === "select" && !pick.source) {
        place(undefined);
        return;
      }
      const sourceTarget = describePlayableSourceTarget(path);
      if (
        sourceTarget?.pick.mediaSlot === "backdrop" ||
        pick?.mediaSlot === "backdrop"
      ) {
        place(undefined);
        return;
      }
      place(
        pick && (tool === "select" || isTextTarget(target))
          ? pick.box
          : undefined,
      );
    };
    const finish = (commit: boolean) => {
      const current = editing;
      if (!current) return;
      editing = undefined;
      const { element, editor, pick, before, inPlace } = current;
      editor.removeEventListener("blur", current.onBlur);
      const after = (editor.textContent ?? "").trim();
      const changed = commit && after && after !== before.trim();
      if (current.creation) {
        editor.removeAttribute("contenteditable");
        if (changed)
          handlers.onTextCreate({ ...current.creation, text: after });
        else element.remove();
        place(undefined);
        return;
      }
      editor.remove();
      current.placeholders.forEach((placeholder, index) => {
        if (changed && index === 0) {
          placeholder.replaceWith(
            this.#document.createTextNode(
              `${current.leadingText}${after}${current.trailingText}`,
            ),
          );
        } else if (changed) {
          placeholder.remove();
        } else {
          placeholder.replaceWith(current.originalNodes[index]!);
        }
      });
      place(commit ? selectedBox(element) : undefined);
      if (changed)
        handlers.onTextEdit({
          pick,
          before,
          after,
          sourceBefore: current.sourceBefore,
          inPlace,
        });
    };
    const contextMenu = (event: Event) => {
      const mouse = event as MouseEvent;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (tool !== "select" || mouse.button !== 2) return;
      const path = event.composedPath();
      if (!selectedElements.some(({ element }) => path.includes(element))) {
        const target = path.find(
          (item): item is Element => item instanceof Element,
        );
        target?.dispatchEvent(
          new view.MouseEvent("click", {
            bubbles: true,
            composed: true,
            clientX: mouse.clientX,
            clientY: mouse.clientY,
          }),
        );
      }
      if (selectedElements.length)
        handlers.onContextMenu?.({
          x: mouse.clientX,
          y: mouse.clientY,
          viewportWidth: view.innerWidth,
          viewportHeight: view.innerHeight,
        });
    };
    const createText = (event: Event) => {
      block(event);
      if (tool !== "text" || editing) return;
      const path = event.composedPath();
      const surfaceIndex = path.findIndex(
        (target) =>
          target instanceof HTMLElement &&
          target.hasAttribute("data-playable-surface"),
      );
      if (surfaceIndex < 0) return;
      const inside = path
        .slice(0, surfaceIndex)
        .filter(
          (target): target is HTMLElement => target instanceof HTMLElement,
        );
      if (
        inside.some(
          (element) =>
            !isBackdropElement(element) &&
            (isFrameText(element) ||
              isFrameMedia(element) ||
              isFrameInteraction(element)),
        )
      )
        return;
      const surface = path[surfaceIndex] as HTMLElement;
      const parent = Array.from(surface.shadowRoot?.children ?? []).find(
        (element) => element.tagName.toLowerCase() !== "style",
      ) as HTMLElement | undefined;
      const bounds = surface.getBoundingClientRect();
      if (
        !parent ||
        !bounds.width ||
        !bounds.height ||
        !surface.dataset.playableSurface
      )
        return;
      const mouse = event as MouseEvent;
      const creation = {
        id: `putenggame-text-${Date.now()}-${++textSequence}`,
        nodeId: surface.dataset.playableSurface,
        x: Math.max(
          0,
          Math.min(100, ((mouse.clientX - bounds.left) / bounds.width) * 100),
        ),
        y: Math.max(
          0,
          Math.min(100, ((mouse.clientY - bounds.top) / bounds.height) * 100),
        ),
      };
      const element = this.#document.createElement("p");
      element.id = creation.id;
      Object.assign(element.style, {
        position: "absolute",
        left: `${creation.x}cqw`,
        top: `${creation.y}cqh`,
        margin: "0",
        minWidth: "1em",
        minHeight: "1.2em",
        whiteSpace: "pre-wrap",
      });
      parent.append(element);
      const onBlur = () => finish(true);
      editing = {
        element,
        editor: element,
        placeholders: [],
        originalNodes: [],
        leadingText: "",
        trailingText: "",
        pick: {
          nodeId: creation.nodeId,
          cssPath: `#${creation.id}`,
          tag: "p",
          text: "",
          box: selectedBox(element),
        },
        before: "",
        inPlace: false,
        creation,
        onBlur,
      };
      element.setAttribute("contenteditable", "plaintext-only");
      element.addEventListener("blur", onBlur);
      element.focus();
      place(selectedBox(element));
    };
    const press = (event: Event) => {
      const pointer = event as PointerEvent;
      const handle = transformHandle(event.composedPath());
      if (tool === "select" && handle && selected && pointer.button === 0) {
        block(event);
        startTransform(handle.kind, pointer);
        return;
      }
      block(event);
      if (tool === "select" && pointer.button === 0 && !transforming) {
        pendingClickPath = undefined;
        marqueeDrag = {
          pointerId: pointer.pointerId,
          start: { x: pointer.clientX, y: pointer.clientY },
          current: { x: pointer.clientX, y: pointer.clientY },
          additive: pointer.shiftKey || pointer.metaKey || pointer.ctrlKey,
          targetPath: event.composedPath(),
        };
        this.#projectRoot.setPointerCapture?.(pointer.pointerId);
        placeMarquee();
        return;
      }
      if (tool !== "move" || dragging || pointer.button !== 0) return;
      const target = movableElements
        ? movableTarget(
            event.composedPath(),
            movableElements,
            pointer.clientX,
            pointer.clientY,
          )
        : undefined;
      const root = target?.element.getRootNode();
      const size =
        root instanceof ShadowRoot
          ? root.host.getBoundingClientRect()
          : undefined;
      if (!target || !size?.width || !size.height) return;
      const { element } = target;
      const original = {
        translate: element.style.translate,
        transition: element.style.transition,
      };
      const base = parsePlayableTranslate(original.translate, size);
      dragging = {
        ...target,
        pointerId: pointer.pointerId,
        start: { x: pointer.clientX, y: pointer.clientY },
        delta: { x: 0, y: 0 },
        box: selectedBox(element),
        size: { width: size.width, height: size.height },
        base: base ?? { x: 0, y: 0 },
        original,
        inPlace:
          base !== undefined &&
          (target.part === "button-label"
            ? Boolean(
                element.parentElement?.hasAttribute(PLAYABLE_SOURCE_ATTRIBUTE),
              )
            : element.hasAttribute(PLAYABLE_SOURCE_ATTRIBUTE)),
      };
      // A transition on the element would make it trail the pointer.
      element.style.transition = "none";
      element.setPointerCapture(pointer.pointerId);
      this.#projectRoot.style.cursor = "grabbing";
    };
    const drag = (pointer: PointerEvent) => {
      const current = dragging;
      if (!current || pointer.pointerId !== current.pointerId) return;
      const delta = {
        x: pointer.clientX - current.start.x,
        y: pointer.clientY - current.start.y,
      };
      current.delta = delta;
      current.element.style.translate = `calc(${current.base.x}cqw + ${delta.x}px) calc(${current.base.y}cqh + ${delta.y}px)`;
      place({
        ...current.box,
        x: current.box.x + delta.x,
        y: current.box.y + delta.y,
      });
    };
    const endDrag = (commit: boolean) => {
      const current = dragging;
      if (!current) return;
      dragging = undefined;
      const { element, delta, size, base, original } = current;
      if (element.hasPointerCapture(current.pointerId))
        element.releasePointerCapture(current.pointerId);
      this.#projectRoot.style.cursor = idleCursor;
      const moved = commit && Math.hypot(delta.x, delta.y) >= MOVE_THRESHOLD;
      const translate = {
        x: roundOffset(base.x + (delta.x / size.width) * 100),
        y: roundOffset(base.y + (delta.y / size.height) * 100),
      };
      const inPlace = current.inPlace && !overridesTranslate(element);
      // The source will say the same once the preview reloads; a move the Agent makes goes back until it does.
      element.style.translate =
        moved && inPlace
          ? (playableTranslateValue(translate) ?? "")
          : original.translate;
      element.style.transition = original.transition;
      place(undefined);
      if (moved)
        handlers.onMove({
          pick: current.pick,
          ...(current.part ? { part: current.part } : {}),
          translate,
          inPlace,
        });
    };
    const startTransform = (
      kind: TransformHandleKind,
      pointer: PointerEvent,
    ) => {
      if (!selected || transforming) return;
      const element = selected.element;
      const computed = view.getComputedStyle(element);
      const box = selectedBox(element);
      const center = {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
      };
      const centeredButton = element.hasAttribute(
        "data-putenggame-button-preset",
      );
      const { x: originX, y: originY } = centeredButton
        ? { x: 50, y: 50 }
        : parseTransformOrigin(
            computed.transformOrigin,
            element.offsetWidth,
            element.offsetHeight,
          );
      const original = {
        scale: element.style.scale,
        rotate: element.style.rotate,
        transformOrigin: element.style.transformOrigin,
        transformOriginPriority: element.style.getPropertyPriority(
          "transform-origin",
        ),
        transition: element.style.transition,
      };
      element.style.setProperty(
        "transform-origin",
        `${originX}% ${originY}%`,
        "important",
      );
      const [renderedX, renderedY] = parseScaleAxes(element.style.scale || computed.scale);
      const assets = element.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset)
        ? playableButtonAssetScales(element) : { x: 100, y: 100 };
      const baseScaleX = renderedX / (assets.x / 100);
      const baseScaleY = renderedY / (assets.y / 100);
      transforming = {
        kind,
        baseScaleX,
        baseScaleY,
        element,
        pick: selected.pick,
        pointerId: pointer.pointerId,
        start: { x: pointer.clientX, y: pointer.clientY },
        box,
        center,
        base: {
          scale: roundScale((baseScaleX + baseScaleY) / 2),
          ...(Math.abs(baseScaleX - baseScaleY) > 0.0001
            ? { scaleX: baseScaleX, scaleY: baseScaleY }
            : {}),
          rotation: parsePlayableRotation(
            element.style.rotate || computed.rotate,
          ),
          originX,
          originY,
        },
        transform: {
          scale: roundScale((baseScaleX + baseScaleY) / 2),
          ...(Math.abs(baseScaleX - baseScaleY) > 0.0001
            ? { scaleX: baseScaleX, scaleY: baseScaleY }
            : {}),
          rotation: parsePlayableRotation(
            element.style.rotate || computed.rotate,
          ),
          originX,
          originY,
        },
        original,
        inPlace: element.hasAttribute(PLAYABLE_SOURCE_ATTRIBUTE),
      };
      element.style.transition = "none";
      element.setPointerCapture(pointer.pointerId);
      this.#projectRoot.style.cursor =
        kind === "rotate" ? "crosshair" : "nwse-resize";
    };
    const dragTransform = (pointer: PointerEvent) => {
      const current = transforming;
      if (!current || pointer.pointerId !== current.pointerId) return;
      if (current.kind === "rotate") {
        const startAngle = Math.atan2(
          current.start.y - current.center.y,
          current.start.x - current.center.x,
        );
        const nextAngle = Math.atan2(
          pointer.clientY - current.center.y,
          pointer.clientX - current.center.x,
        );
        const delta = ((nextAngle - startAngle) * 180) / Math.PI;
        current.transform.rotation = roundRotation(
          current.base.rotation + delta,
        );
        current.element.style.rotate = `${current.transform.rotation}deg`;
      } else {
        const axis = current.kind === "e" || current.kind === "w" ? "x"
          : current.kind === "n" || current.kind === "s" ? "y" : undefined;
        const angle = current.base.rotation * Math.PI / 180;
        const project = (x: number, y: number) => axis === "y"
          ? -x * Math.sin(angle) + y * Math.cos(angle)
          : x * Math.cos(angle) + y * Math.sin(angle);
        const startAxis = project(current.start.x - current.center.x, current.start.y - current.center.y);
        const nextAxis = project(pointer.clientX - current.center.x, pointer.clientY - current.center.y);
        const factor = axis
          ? (Math.abs(startAxis) < 0.001 ? 1 : Math.max(0.05, nextAxis / startAxis))
          : playableCenteredScaleFactor(current.center, current.start, { x: pointer.clientX, y: pointer.clientY });
        const nextX = roundScale(current.baseScaleX * (axis === "y" ? 1 : factor));
        const nextY = roundScale(current.baseScaleY * (axis === "x" ? 1 : factor));
        current.transform.scale = roundScale((nextX + nextY) / 2);
        if (axis || Math.abs(nextX - nextY) > 0.0001) {
          current.transform.scaleX = nextX;
          current.transform.scaleY = nextY;
        }
        current.element.style.scale = playableElementRuntimeScale(
          current.element, nextX, nextY,
        );
        const box = selectedBox(current.element);
        const [scaleX, scaleY] = parseScaleAxes(
          current.element.style.scale || view.getComputedStyle(current.element).scale,
        );
        const size = {
          width: current.element.offsetWidth,
          height: current.element.offsetHeight,
        };
        const correctedOrigin = current.element.hasAttribute(
          "data-putenggame-button-preset",
        )
          ? { x: 50, y: 50 }
          : playableTransformOriginCorrection(
              {
                x: current.transform.originX ?? 50,
                y: current.transform.originY ?? 50,
              },
              size,
              { x: scaleX, y: scaleY },
              current.transform.rotation,
              linearTransformMatrix(
                view.getComputedStyle(current.element).transform,
              ),
              {
                x: current.center.x - (box.x + box.width / 2),
                y: current.center.y - (box.y + box.height / 2),
              },
            );
        current.transform.originX = roundOffset(correctedOrigin.x);
        current.transform.originY = roundOffset(correctedOrigin.y);
        current.element.style.setProperty(
          "transform-origin",
          `${current.transform.originX}% ${current.transform.originY}%`,
          "important",
        );
      }
      place(selectedBox(current.element));
    };
    const endTransform = (commit: boolean) => {
      const current = transforming;
      if (!current) return;
      transforming = undefined;
      if (current.element.hasPointerCapture(current.pointerId))
        current.element.releasePointerCapture(current.pointerId);
      this.#projectRoot.style.cursor = idleCursor;
      const changed =
        commit &&
        (current.transform.scale !== current.base.scale ||
          (current.transform.scaleX !== undefined && current.transform.scaleX !== current.baseScaleX) ||
          (current.transform.scaleY !== undefined && current.transform.scaleY !== current.baseScaleY) ||
          current.transform.rotation !== current.base.rotation);
      const inPlace = current.inPlace && !overridesTransform(current.element);
      current.element.style.scale =
        changed && inPlace
          ? playableElementRuntimeScale(
              current.element,
              current.transform.scaleX ?? current.transform.scale,
              current.transform.scaleY ?? current.transform.scale,
            )
          : current.original.scale;
      current.element.style.rotate =
        changed && inPlace
          ? `${current.transform.rotation}deg`
          : current.original.rotate;
      if (!changed || !inPlace)
        current.element.style.setProperty(
          "transform-origin",
          current.original.transformOrigin,
          current.original.transformOriginPriority,
        );
      current.element.style.transition = current.original.transition;
      if (changed) {
        placeSelected();
        handlers.onTransform({
          pick: current.pick,
          transform: current.transform,
          inPlace,
        });
      } else {
        placeSelected();
      }
    };
    const release = (event: Event) => {
      block(event);
      const pointer = event as PointerEvent;
      if (pointer.pointerId === transforming?.pointerId)
        return endTransform(event.type === "pointerup");
      if (pointer.pointerId === dragging?.pointerId)
        endDrag(event.type === "pointerup");
      if (pointer.pointerId === marqueeDrag?.pointerId)
        endMarquee(event.type === "pointerup");
    };
    const endMarquee = (commit: boolean) => {
      const current = marqueeDrag;
      if (!current) return;
      marqueeDrag = undefined;
      if (this.#projectRoot.hasPointerCapture?.(current.pointerId))
        this.#projectRoot.releasePointerCapture(current.pointerId);
      marquee.style.display = "none";
      if (!commit) return;
      const box = rectangle(current.start, current.current);
      if (box.width < MOVE_THRESHOLD && box.height < MOVE_THRESHOLD) {
        // Pointer capture can retarget the following click to the project
        // root. Keep the original hit path so a click still selects the item.
        pendingClickPath = current.targetPath;
        return;
      }
      const frameTargets = selectableSourceTargets(this.#projectRoot);
      const targets = frameTargets.flatMap((element) => {
        const button = element.closest<HTMLElement>('button, [role="button"]');
        if (
          element.hasAttribute("data-putenggame-button-label") ||
          (button && button !== element)
        )
          return [];
        const label = element.hasAttribute("data-putenggame-button-label")
          ? element
          : undefined;
        const pick = label
          ? buttonLabelPick(label)
          : pickForElement(element);
        const targetBox = selectedBox(element);
        return pick?.source &&
          pick.mediaSlot !== "backdrop" &&
          intersects(box, targetBox)
          ? [
              {
                element,
                pick: label ? { ...pick, box: targetBox } : pick,
                ...(label ? { part: "button-label" as const } : {}),
              },
            ]
          : [];
      });
      if (!targets.length) return;
      if (!current.additive) selectedElements = [];
      targets.forEach(({ element, pick, part }, index) => {
        const additive = current.additive || index > 0;
        handlers.onPick(pick, additive);
        const appearance = interactionForElement(element);
        if (appearance) handlers.onInteractionSelect(appearance, additive);
        const key = selectionKey(pick, part);
        const existing = selectedElements.some(
          (item) => selectionKey(item.pick, item.part) === key,
        );
        if (current.additive && existing) {
          selectedElements = selectedElements.filter(
            (item) => selectionKey(item.pick, item.part) !== key,
          );
        } else if (!existing) {
          selectedElements = [
            ...selectedElements,
            { element, pick, ...(part ? { part } : {}) },
          ];
        }
      });
      selected = selectedElements.at(-1);
      placeSelected();
    };
    const deleteSelected = () => {
      if (tool !== "select" || !selected || transforming || dragging) return;
      const current = selected;
      if (current.pick.mediaSlot === "backdrop") return;
      selectedElements = selectedElements.filter(
        (item) =>
          selectionKey(item.pick, item.part) !==
          selectionKey(current.pick, current.part),
      );
      selected = selectedElements.at(-1);
      this.#motionCleanups.get(current.element)?.();
      this.#motionCleanups.delete(current.element);
      this.#motionContexts.delete(current.element);
      this.#buttonPresetCleanups.get(current.element)?.();
      this.#buttonPresetCleanups.delete(current.element);
      current.element.remove();
      placeSelected();
      handlers.onDelete({
        pick: current.pick,
        ...(current.part ?? current.pick.part
          ? { part: current.part ?? current.pick.part }
          : {}),
        inPlace: Boolean(current.pick.source),
      });
    };
    const copySelected = () => {
      if (tool !== "select" || !selectedElements.length) return;
      if (
        selectedElements.some(
          ({ pick, part }) =>
            part || !pick.source || pick.mediaSlot === "backdrop",
        )
      ) {
        copiedElements = [];
        return;
      }
      copiedElements = [...selectedElements];
    };
    const pasteCopied = async () => {
      if (
        tool !== "select" ||
        !copiedElements.length ||
        copiedElements.length > 32
      )
        return;
      const copies: PlayableElementCopy[] = copiedElements.map(
        ({ element, pick }) => {
          const clone = element.cloneNode(true) as HTMLElement;
          restoreCopiedButtonFrame(element, clone);
          for (const runtimeElement of clone.querySelectorAll<HTMLElement>(
            [
              "[data-putenggame-button-asset-image]",
              "[data-putenggame-button-pressed-image]",
              "[data-putenggame-industrial-prompt]",
              "[data-putenggame-highlight]",
              "[data-putenggame-motion-ui]",
              "[data-putenggame-motion-progress-preview]",
              "[data-putenggame-motion-bar-preview]",
              "[data-putenggame-motion-fill]",
              "[data-putenggame-motion-bar]",
              "[data-putenggame-motion-ring]",
              "[data-putenggame-ripple-hint]",
              "[data-putenggame-swipe-rail]",
              "[data-putenggame-swipe-thumb]",
            ].join(","),
          ))
            runtimeElement.remove();
          for (const label of clone.querySelectorAll<HTMLElement>(
            "[data-putenggame-button-label]",
          ))
            label.replaceWith(...Array.from(label.childNodes));
          clone.removeAttribute(PLAYABLE_MOTION_HOLDING_ATTRIBUTE);
          if (clone.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset))
            clone.style.scale = authoredButtonScale(element);
          const subtree = [
            clone,
            ...Array.from(clone.querySelectorAll<HTMLElement>("*")),
          ];
          const idMap = new Map<string, string>();
          const ids = subtree.map((target) => {
            const oldId = target.id;
            const id = `putenggame-copy-${Date.now()}-${++copySequence}`;
            if (oldId) idMap.set(oldId, id);
            target.id = id;
            target.removeAttribute(PLAYABLE_SOURCE_ATTRIBUTE);
            target.removeAttribute("contenteditable");
            target.removeAttribute("data-playable-timing-hidden");
            return id;
          });
          for (const target of subtree) {
            for (const attribute of Array.from(target.attributes)) {
              const name = attribute.name.toLowerCase();
              const rewritten = [
                "for",
                "headers",
                "list",
                "aria-labelledby",
                "aria-describedby",
                "aria-controls",
                "aria-owns",
                "aria-flowto",
                "aria-details",
                "aria-errormessage",
              ].includes(name)
                ? attribute.value.replace(
                    /[A-Za-z][\w-]*/g,
                    (id) => idMap.get(id) ?? id,
                  )
                : name === "href" || name === "xlink:href"
                  ? attribute.value.replace(
                      /^#([A-Za-z][\w-]*)$/,
                      (match, id: string) =>
                        idMap.has(id) ? `#${idMap.get(id)}` : match,
                    )
                  : attribute.value.replace(
                      /url\(#([A-Za-z][\w-]*)\)/g,
                      (match, id: string) =>
                        idMap.has(id) ? `url(#${idMap.get(id)})` : match,
                    );
              if (rewritten !== attribute.value)
                target.setAttribute(attribute.name, rewritten);
            }
          }
          const root = element.getRootNode();
          const bounds =
            root instanceof ShadowRoot
              ? root.host.getBoundingClientRect()
              : undefined;
          const computedTranslate = view.getComputedStyle(element).translate;
          const translate =
            bounds && parsePlayableTranslate(computedTranslate, bounds);
          const [translateX = "0px", translateY = "0px"] =
            computedTranslate === "none" ? [] : computedTranslate.split(/\s+/);
          clone.style.translate = translate
            ? (playableTranslateValue({
                x: translate.x + 2,
                y: translate.y + 2,
              }) ?? "")
            : `calc(${translateX} + 2cqw) calc(${translateY} + 2cqh)`;
          const previewHtml = clone.outerHTML;
          const sourceClone = clone.cloneNode(true) as HTMLElement;
          for (const target of [
            sourceClone,
            ...Array.from(sourceClone.querySelectorAll<HTMLElement>("*")),
          ]) {
            if (target.getAttribute("src")?.startsWith("blob:"))
              target.removeAttribute("src");
          }
          return { pick, html: sourceClone.outerHTML, previewHtml, ids };
        },
      );
      if (
        copies.some(
          (copy) =>
            copy.html.length > 256 * 1024 ||
            copy.previewHtml.length > 256 * 1024,
        ) ||
        copies.reduce(
          (size, copy) => size + copy.html.length + copy.previewHtml.length,
          0,
        ) >
          2 * 1024 * 1024
      )
        return;
      const sources = await handlers.onPasteElements(copies);
      if (!sources) return;

      const pasted: SelectedElement[] = [];
      for (let index = 0; index < copies.length; index += 1) {
        const copy = copies[index]!;
        const original = copiedElements[index]!;
        if (!original.element.isConnected) continue;
        const template = this.#document.createElement("template");
        template.innerHTML = copy.previewHtml;
        const clone = template.content.firstElementChild as HTMLElement | null;
        if (!clone) continue;
        for (const id of copy.ids) {
          const source = sources[id];
          const target =
            clone.id === id
              ? clone
              : clone.querySelector<HTMLElement>(`#${id}`);
          if (target && source)
            target.setAttribute(PLAYABLE_SOURCE_ATTRIBUTE, source);
        }
        original.element.after(clone);
        const context =
          this.#motionContexts.get(original.element) ??
          this.#motionContextsBySurface.get(original.pick.nodeId);
        if (context) {
          if (clone.hasAttribute("data-putenggame-button-preset"))
            this.#buttonPresetCleanups.set(
              clone,
              this.#bindButtonPreset(clone, context),
            );
          if (
            clone.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind) ||
            clone.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset) ||
            clone.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.pressedAsset)
          ) {
            this.#motionContexts.set(clone, context);
            const assetUrl = this.#motionAssetUrlsByElement.get(
              original.element,
            );
            const pressedAssetUrl = this.#pressedMotionAssetUrlsByElement.get(
              original.element,
            );
            const ringAssetUrl = this.#ringMotionAssetUrlsByElement.get(
              original.element,
            );
            const barAssetUrl = this.#barMotionAssetUrlsByElement.get(
              original.element,
            );
            const swipeAssetUrl = this.#swipeMotionAssetUrlsByElement.get(
              original.element,
            );
            const swipeThumbAssetUrl = this.#swipeThumbMotionAssetUrlsByElement.get(
              original.element,
            );
            if (assetUrl)
              this.#motionAssetUrlsByElement.set(clone, assetUrl);
            if (pressedAssetUrl)
              this.#pressedMotionAssetUrlsByElement.set(
                clone,
                pressedAssetUrl,
              );
            if (ringAssetUrl)
              this.#ringMotionAssetUrlsByElement.set(clone, ringAssetUrl);
            if (barAssetUrl)
              this.#barMotionAssetUrlsByElement.set(clone, barAssetUrl);
            if (swipeAssetUrl)
              this.#swipeMotionAssetUrlsByElement.set(clone, swipeAssetUrl);
            if (swipeThumbAssetUrl)
              this.#swipeThumbMotionAssetUrlsByElement.set(clone, swipeThumbAssetUrl);
            this.#motionCleanups.set(
              clone,
              mountPlayableMotionElement(
                clone,
                context,
                assetUrl,
                pressedAssetUrl,
                ringAssetUrl,
                barAssetUrl,
                swipeAssetUrl?.url,
                swipeThumbAssetUrl?.url,
              ),
            );
          }
        }
        const pick = pickForElement(clone);
        if (!pick?.source) continue;
        pasted.push({ element: clone, pick });
      }
      if (!pasted.length) return;
      selectedElements = pasted;
      selected = pasted.at(-1);
      pasted.forEach(({ element, pick }, index) => {
        handlers.onPick(pick, index > 0);
        const appearance = interactionForElement(element);
        if (appearance) handlers.onInteractionSelect(appearance, index > 0);
      });
      placeSelected();
    };
    const click = (event: Event) => {
      block(event);
      if (tool === "move") return;
      if (transformHandle(event.composedPath())) return;
      if (inside(event)) return;
      finish(true);
      const eventPath = event.composedPath();
      const path = describePlayablePick(eventPath)
        ? eventPath
        : pendingClickPath;
      pendingClickPath = undefined;
      const label = path ? buttonLabelInPath(path) : undefined;
      const pick = label?.parentElement
        ? pickForElement(label.parentElement)
        : path
          ? describePlayablePick(path)
          : undefined;
      if (!pick) {
        if (tool === "text") {
          handlers.onTextSelect(undefined);
          place(undefined);
        }
        return;
      }
      if (tool === "select") {
        const mouse = event as MouseEvent;
        const buttonTarget = path?.find(
          (target): target is HTMLElement =>
            target instanceof HTMLElement &&
            target.matches('button, [role="button"]'),
        );
        const pointTarget = path
          ? selectableElementAtPoint(
              path,
              selectableElements,
              mouse.clientX,
              mouse.clientY,
            )
          : undefined;
        const appearance =
          pointTarget?.hasAttribute("data-putenggame-selectable")
            ? undefined
            : pointTarget
          ? describePlayableAppearanceTarget(elementPath(pointTarget))
          : path
            ? describePlayableAppearanceTarget(path)
            : undefined;
        const selectionTarget = buttonTarget ?? pointTarget;
        const pointPick = selectionTarget
          ? pickForElement(selectionTarget)
          : undefined;
        const sourceTarget =
          selectionTarget && pointPick
            ? { element: selectionTarget, pick: pointPick }
            : path
              ? describePlayableSourceTarget(path)
              : undefined;
        const selectedPick = sourceTarget?.pick ?? pick;
        if (selectedPick.mediaSlot === "backdrop") return;
        const additive = mouse.shiftKey || mouse.metaKey || mouse.ctrlKey;
        handlers.onPick(selectedPick, additive);
        const selectedElement =
          (sourceTarget?.element as HTMLElement | undefined) ??
          path?.find(
            (target): target is HTMLElement =>
              target instanceof HTMLElement &&
              target.getAttribute("data-playable-surface") === null,
          );
        if (selectedElement) {
          const next = {
            element: selectedElement,
            pick: selectedPick,
          };
          const key = selectionKey(next.pick);
          const existing = selectedElements.some(
            (item) => selectionKey(item.pick, item.part) === key,
          );
          if (!additive) selectedElements = [next];
          else if (existing)
            selectedElements = selectedElements.filter(
              (item) => selectionKey(item.pick, item.part) !== key,
            );
          else selectedElements = [...selectedElements, next];
          selected = selectedElements.at(-1);
          placeSelected();
        } else if (!additive) {
          selectedElements = [];
          selected = undefined;
          placeSelected();
        }
        if (appearance) {
          const element = appearance.element as Element;
          const computed = view.getComputedStyle(element);
          const rawDelay =
            element instanceof HTMLElement
              ? element.style.getPropertyValue("--putenggame-appear-at") ||
                computed.getPropertyValue("--putenggame-appear-at") ||
                element.style.getPropertyValue("--delay") ||
                computed.getPropertyValue("--delay") ||
                computed.animationDelay
              : computed.getPropertyValue("--putenggame-appear-at") ||
                computed.getPropertyValue("--delay") ||
                computed.animationDelay;
          const rawEnd =
            element instanceof HTMLElement
              ? element.style.getPropertyValue("--putenggame-disappear-at") ||
                computed.getPropertyValue("--putenggame-disappear-at")
              : computed.getPropertyValue("--putenggame-disappear-at");
          const endSeconds = parseOptionalTimingSeconds(rawEnd);
          handlers.onInteractionSelect(
            {
              pick: appearance.pick,
              delaySeconds: parseDelaySeconds(rawDelay),
              ...(endSeconds === undefined ? {} : { endSeconds }),
              inPlace: Boolean(appearance.pick.source),
            },
            additive,
          );
        }
        return;
      }
      const textLabel =
        tool === "text"
          ? (label ??
            path
              ?.filter(
                (target): target is HTMLElement =>
                  target instanceof HTMLElement,
              )
              .map((element) =>
                element.querySelector<HTMLElement>(
                  "[data-putenggame-button-label]",
                ),
              )
              .find((element): element is HTMLElement => Boolean(element)))
          : undefined;
      const textTarget =
        tool === "text"
          ? path?.find(
              (target): target is HTMLElement =>
                target instanceof HTMLElement &&
                target.hasAttribute(PLAYABLE_SOURCE_ATTRIBUTE) &&
                isTextTarget(target),
            )
          : undefined;
      const target = textTarget ?? textLabel ?? path?.[0];
      if (!isTextTarget(target)) {
        handlers.onTextSelect(undefined);
        place(undefined);
        return;
      }
      const element = target as HTMLElement;
      const textPick = pickForElement(element) ?? pick;
      const originalNodes = Array.from(element.childNodes).filter(
        (child): child is Text => child.nodeType === 3,
      );
      if (!originalNodes.some((node) => node.textContent?.trim())) return;
      const original = originalNodes
        .map((node) => node.nodeValue ?? "")
        .join("");
      const sourceBefore = originalNodes
        .map((node) => playableOriginalText(node))
        .join("");
      const leadingText = /^\s*/.exec(original)![0];
      const trailingText = /\s*$/.exec(original.slice(leadingText.length))![0];
      const editor = this.#document.createElement("span");
      editor.setAttribute("contenteditable", "plaintext-only");
      editor.textContent = original;
      const placeholders = originalNodes.map(() =>
        this.#document.createComment("playable-text"),
      );
      originalNodes.forEach((node, index) =>
        node.replaceWith(placeholders[index]!),
      );
      placeholders[0]!.parentNode?.insertBefore(editor, placeholders[0]!);
      const onBlur = () => finish(true);
      const inPlace = holdsSourceText(element);
      const computed = view.getComputedStyle(element);
      handlers.onTextSelect({
        pick: textPick,
        fontFamily:
          computed.fontFamily
            .split(",")[0]
            ?.trim()
            .replace(/^['"]|['"]$/g, "") || "sans-serif",
        fontSize: computed.fontSize,
        ...readTextEffects(element),
        ...(element.style.getPropertyValue(PLAYABLE_TEXT_COLOR).trim()
          ? { textColor: element.style.getPropertyValue(PLAYABLE_TEXT_COLOR).trim() }
          : {}),
        ...(element.style.getPropertyValue(PLAYABLE_TEXT_STROKE).trim()
          ? { textStroke: element.style.getPropertyValue(PLAYABLE_TEXT_STROKE).trim() }
          : {}),
        ...(element.style.getPropertyValue(PLAYABLE_TEXT_STROKE_COLOR).trim()
          ? { textStrokeColor: element.style.getPropertyValue(PLAYABLE_TEXT_STROKE_COLOR).trim() }
          : {}),
        inPlace,
      });
      editing = {
        element,
        editor,
        placeholders,
        originalNodes,
        pick: textPick,
        leadingText,
        trailingText,
        before: original.replace(/\s+/g, " ").trim(),
        sourceBefore: sourceBefore.replace(/\s+/g, " ").trim(),
        inPlace,
        onBlur,
      };
      editor.addEventListener("blur", onBlur);
      editor.focus();
      view.getSelection()?.selectAllChildren(editor);
      place(textPick.box);
    };
    const key = (event: Event) => {
      const keyboard = event as KeyboardEvent;
      if (editing) {
        block(event);
        if (keyboard.key === "Enter" && !keyboard.shiftKey) {
          keyboard.preventDefault();
          finish(true);
        } else if (keyboard.key === "Escape") {
          keyboard.preventDefault();
          finish(false);
        }
        return;
      }
      block(event);
      if ((keyboard.ctrlKey || keyboard.metaKey) && !keyboard.altKey) {
        const shortcut = keyboard.key.toLowerCase();
        if (shortcut === "z") {
          handlers.onHistoryCommand?.(keyboard.shiftKey ? "redo" : "undo");
          return;
        }
        if (shortcut === "y" && keyboard.ctrlKey && !keyboard.metaKey) {
          handlers.onHistoryCommand?.("redo");
          return;
        }
        if (tool === "select") {
          if (shortcut === "c") {
            copySelected();
            return;
          }
          if (shortcut === "v") {
            void pasteCopied().catch(() => {});
            return;
          }
        }
      }
      if (
        (keyboard.key === "Delete" || keyboard.key === "Backspace") &&
        tool === "select" &&
        selected
      ) {
        keyboard.preventDefault();
        if (handlers.onDeleteSelection) handlers.onDeleteSelection();
        else deleteSelected();
        return;
      }
      if (keyboard.key !== "Escape") return;
      if (dragging) return endDrag(false);
      if (transforming) return endTransform(false);
      if (marqueeDrag) return endMarquee(false);
      this.stopPicking();
      handlers.onCancel();
    };
    const resumeEditing = () => {
      if (!this.#picking?.previewTiming) return;
      this.#picking.previewTiming = false;
      this.#updateTimedVisibility();
      placeSelected();
    };
    const leavePreview = () => (marqueeDrag ? placeMarquee() : placeSelected());
    const listeners: Array<[string, (event: Event) => void]> = [
      ["pointermove", hover],
      ["pointerover", hover],
      ["pointerdown", resumeEditing],
      ["pointerdown", press],
      ["pointerup", release],
      ["pointercancel", release],
      ["dblclick", createText],
      ["click", click],
      ["contextmenu", contextMenu],
      ["keydown", key],
      ...BLOCKED_PICK_EVENTS.map(
        (type) => [type, block] as [string, (event: Event) => void],
      ),
    ];
    for (const [type, listener] of listeners)
      view.addEventListener(type, listener, { capture: true });
    this.#projectRoot.addEventListener("pointerleave", leavePreview);
    this.#projectRoot.addEventListener("putenggame:button-sized", placeSelected);
    this.#picking = {
      copy: copySelected,
      paste: pasteCopied,
      refresh: () => {
        if (editing) place(selectedBox(editing.element));
        else placeSelected();
      },
      delete: (pick) => {
        const key = selectionKey(pick, pick.part);
        const current = selectedElements.find(
          (item) => selectionKey(item.pick, item.part) === key,
        );
        if (!current) return;
        current.element.remove();
        selectedElements = selectedElements.filter(
          (item) => selectionKey(item.pick, item.part) !== key,
        );
        selected = selectedElements.at(-1);
        placeSelected();
      },
      stop: () => {
        finish(true);
        endTransform(false);
        endDrag(false);
        for (const [type, listener] of listeners)
          view.removeEventListener(type, listener, { capture: true });
        this.#projectRoot.removeEventListener("pointerleave", leavePreview);
        this.#projectRoot.removeEventListener("putenggame:button-sized", placeSelected);
        outline.remove();
        for (const target of selectionOutlines.values()) target.remove();
        selectionOutlines.clear();
        marquee.remove();
        temporaryButtonLabels.forEach((label) =>
          label.replaceWith(...Array.from(label.childNodes)),
        );
        this.#projectRoot.style.cursor = previousCursor;
      },
    };
    this.#updateTimedVisibility();
  }

  stopPicking(): void {
    this.#clearMotionDraft();
    const picking = this.#picking;
    this.#picking = undefined;
    picking?.stop();
    this.#updateTimedVisibility();
  }

  get isPicking(): boolean {
    return this.#picking !== undefined;
  }

  deletePicked(pick: PlayablePickResult): void {
    this.#picking?.delete(pick);
  }

  copyPickedElements(): void {
    this.#picking?.copy();
  }

  pastePickedElements(): Promise<void> | undefined {
    return this.#picking?.paste();
  }

  setTextSource(id: string, source: string | undefined): void {
    for (const surface of this.#nodeLayer.querySelectorAll<HTMLElement>(
      "[data-playable-surface]",
    )) {
      const element = surface.shadowRoot?.getElementById(id);
      if (!element) continue;
      if (source) element.setAttribute(PLAYABLE_SOURCE_ATTRIBUTE, source);
      else element.remove();
    }
  }

  updateAppearanceTiming(
    updates: readonly PlayableAppearanceTimingUpdate[],
  ): void {
    for (const { pick, delaySeconds, endSeconds } of updates) {
      if (
        !Number.isFinite(delaySeconds) ||
        delaySeconds < 0 ||
        delaySeconds > 3600 ||
        (endSeconds !== undefined &&
          (!Number.isFinite(endSeconds) ||
            endSeconds <= delaySeconds ||
            endSeconds > 3600)) ||
        pick.tag === "video"
      )
        continue;

      for (const surface of this.#nodeLayer.querySelectorAll<HTMLElement>(
        "[data-playable-surface]",
      )) {
        if (surface.dataset.playableSurface !== pick.nodeId) continue;
        const root = surface.shadowRoot;
        if (!root) continue;
        let target: HTMLElement | undefined;
        try {
          const candidate = root.querySelector<HTMLElement>(pick.cssPath);
          if (
            candidate?.tagName.toLowerCase() === pick.tag &&
            candidate.getAttribute(PLAYABLE_SOURCE_ATTRIBUTE) === pick.source &&
            !isBackdropElement(candidate)
          )
            target = candidate;
        } catch {
          continue;
        }
        if (!target) continue;

        target.classList.add("rise");
        target.style.setProperty("--delay", "0s");
        target.style.setProperty(
          "--putenggame-appear-at",
          `${Math.round(delaySeconds * 10) / 10}s`,
        );
        if (endSeconds === undefined)
          target.style.removeProperty("--putenggame-disappear-at");
        else
          target.style.setProperty(
            "--putenggame-disappear-at",
            `${Math.round(endSeconds * 10) / 10}s`,
          );
        break;
      }
    }
    this.#updateTimedVisibility();
  }

  updateTextStyle(command: PlayableTextStyleCommand): void {
    const { pick, property, value } = command;
    if (!pick.source) return;
    const surface = [
      ...this.#nodeLayer.querySelectorAll<HTMLElement>(
        "[data-playable-surface]",
      ),
    ].find((candidate) => candidate.dataset.playableSurface === pick.nodeId);
    const root = surface?.shadowRoot;
    if (!root) return;
    try {
      const element = root.querySelector<HTMLElement>(pick.cssPath);
      if (
        !element ||
        element.tagName.toLowerCase() !== pick.tag ||
        element.getAttribute(PLAYABLE_SOURCE_ATTRIBUTE) !== pick.source
      )
        return;
      const setLocal = (name: string, next: string) => {
        if (next) element.style.setProperty(name, next);
        else element.style.removeProperty(name);
      };
      if (property === "fontFamily") {
        if (value) element.style.fontFamily = value;
        else element.style.removeProperty("font-family");
      } else if (property === "fontSize") {
        setLocal(PLAYABLE_TEXT_SIZE, value);
      } else if (property === "textColor") {
        setLocal(PLAYABLE_TEXT_COLOR, value);
      } else if (property === "textStroke") {
        setLocal(PLAYABLE_TEXT_STROKE, value);
      } else if (property === "textStrokeColor") {
        setLocal(PLAYABLE_TEXT_STROKE_COLOR, value);
      } else if (!value || validTextEffect(property, value)) {
        setLocal(effectVariables[property], value);
        renderTextEffects(element);
      }
      this.#picking?.refresh();
    } catch {
      return;
    }
  }

  #clearMotionDraft(next?: HTMLElement): void {
    const draft = this.#motionDraft;
    if (!draft) return;
    this.#motionDraft = undefined;
    draft.restore(draft.element !== next);
    this.#updateTimedVisibility();
    this.#picking?.refresh();
  }

  updateMotion(command: PlayableMotionCommand): void {
    if (command.preview === "clear") {
      this.#clearMotionDraft();
      return;
    }
    const target = command.target;
    const surfaceId =
      target.kind === "element" ? target.pick.nodeId : target.nodeId;
    const surface = [
      ...this.#nodeLayer.querySelectorAll<HTMLElement>(
        "[data-playable-surface]",
      ),
    ].find((candidate) => candidate.dataset.playableSurface === surfaceId);
    const root = surface?.shadowRoot;
    if (!root) return;
    let element: HTMLElement | null = null;
    if (target.kind === "element") {
      try {
        const candidate = root.querySelector<HTMLElement>(target.pick.cssPath);
        const candidateSource = candidate?.getAttribute(PLAYABLE_SOURCE_ATTRIBUTE);
        const expectedSource = target.pick.source;
        const expectedFile = expectedSource
          ? parsePlayableSourceLocation(expectedSource)?.file
          : undefined;
        const sameIdentifiedButton =
          candidate?.tagName.toLowerCase() === "button" &&
          /^button#[a-z][\w-]*$/i.test(target.pick.cssPath) &&
          root.querySelectorAll(target.pick.cssPath).length === 1 &&
          Boolean(expectedFile && candidateSource) &&
          expectedFile === parsePlayableSourceLocation(candidateSource!)?.file;
        if (
          candidate?.tagName.toLowerCase() === target.pick.tag &&
          (candidateSource === expectedSource || sameIdentifiedButton)
        )
          element = candidate;
      } catch {
        return;
      }
    } else if (command.preview === "draft") {
      // A visual sample only. Never bind an exit or a session action to it.
      element = this.#document.createElement("button");
      element.setAttribute("data-putenggame-button-preset", "");
      element.setAttribute("aria-hidden", "true");
      element.inert = true;
      if (command.previewAction) element.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction, command.previewAction);
      Object.assign(element.style, {
        ...PLAYABLE_BUTTON_PRESET_STYLE,
        position: "absolute", zIndex: PLAYABLE_BUTTON_PRESET_Z_INDEX,
        left: "50cqw", top: "50cqh", transform: "translate(-50%, -50%)",
        pointerEvents: "none",
      });
      (this.#stage(root) ?? root).append(element);
    } else {
      element = root.getElementById(target.id);
      if (!element) {
        element = this.#document.createElement("div");
        element.id = target.id;
        element.setAttribute(PLAYABLE_SOURCE_ATTRIBUTE, target.source);
        Object.assign(element.style, {
          position: "absolute",
          left: "40cqw",
          top: "40cqh",
          width: "20cqw",
          height: "5cqh",
          display: "grid",
          placeItems: "center",
        });
        (
          root.querySelector<HTMLElement>(".stage") ??
          root.firstElementChild ??
          root
        ).append(element);
      }
    }
    if (!element) return;

    const contentOnly = command.preview === "draft" && !command.config;
    const previewFeedback = command.config?.feedback !== element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.feedback);
    this.#clearMotionDraft(command.buttonTextOnly || contentOnly ? undefined : element);
    if (contentOnly) {
      const edited = element;
      const undo = command.buttonText === undefined ? undefined :
        updatePlayableButtonText(edited, command.buttonText, true);
      this.#motionDraft = {
        element: edited, window: command.previewWindow,
        restore: () => {
          undo?.();
          edited.removeAttribute("data-playable-draft-hidden");
        },
      };
      this.#updateTimedVisibility();
      this.#picking?.refresh();
      return;
    }
    if (command.buttonTextOnly && command.buttonText !== undefined) {
      updatePlayableButtonText(element, command.buttonText);
      return;
    }

    const progressPreview = element.querySelector<HTMLElement>(
      "[data-putenggame-motion-progress-preview]",
    );
    const progressPreviewUrl = progressPreview?.dataset.assetUrl;
    if (progressPreviewUrl) {
      URL.revokeObjectURL(progressPreviewUrl);
      this.#motionAssetUrls.delete(progressPreviewUrl);
    }
    const progressImagePreviewUrl = element
      .querySelector<HTMLImageElement>("[data-putenggame-motion-bar]")
      ?.dataset.previewAssetUrl;
    if (progressImagePreviewUrl) {
      URL.revokeObjectURL(progressImagePreviewUrl);
      this.#motionAssetUrls.delete(progressImagePreviewUrl);
    }
    progressPreview?.remove();
    // Cleanup restores the scale at mount time, before any live resize edits.
    const buttonScale = element.tagName === "BUTTON" ? authoredButtonScale(element) : undefined;
    this.#motionCleanups.get(element)?.();
    if (buttonScale !== undefined) element.style.scale = buttonScale;
    const context = this.#motionContexts.get(element) ?? this.#motionContextsBySurface.get(surfaceId);
    const draftUrls: string[] = [];
    let undoText: (() => void) | undefined;
    if (command.preview === "draft") {
      const button = element;
      const attrs = [...Object.values(PLAYABLE_MOTION_ATTRIBUTES), "data-putenggame-system-art", "data-signal"]
        .map(name => [name, button.getAttribute(name)] as const);
      this.#motionDraft = { element, restore: (remount) => {
        const scale = button.tagName === "BUTTON" ? authoredButtonScale(button) : undefined;
        this.#motionCleanups.get(button)?.();
        this.#motionCleanups.delete(button);
        if (scale !== undefined) button.style.scale = scale;
        undoText?.();
        for (const [name, value] of attrs) {
          if (value === null) button.removeAttribute(name);
          else button.setAttribute(name, value);
        }
        button.removeAttribute("data-playable-draft-hidden");
        for (const url of draftUrls) URL.revokeObjectURL(url);
        if (target.kind === "create") {
          button.remove();
          return;
        }
        if (remount && context && button.isConnected)
          this.#motionCleanups.set(button, mountPlayableMotionElement(
            button, context, this.#motionAssetUrlsByElement.get(button),
            this.#pressedMotionAssetUrlsByElement.get(button), this.#ringMotionAssetUrlsByElement.get(button),
            this.#barMotionAssetUrlsByElement.get(button), this.#swipeMotionAssetUrlsByElement.get(button)?.url,
            this.#swipeThumbMotionAssetUrlsByElement.get(button)?.url,
          ));
      }, window: command.previewWindow };
    }
    if (command.buttonSignal !== undefined) element.setAttribute("data-signal", command.buttonSignal);
    if (command.applyButtonPreset && element.tagName.toLowerCase() === "button") {
      if (
        command.config?.buttonTheme === "system" ||
        command.config?.buttonTheme === "modern" ||
        command.config?.buttonTheme === "industrial"
      )
        element.setAttribute("data-putenggame-system-art", "");
      else
        element.removeAttribute("data-putenggame-system-art");
    }
    if (command.buttonText !== undefined) {
      undoText = updatePlayableButtonText(element, command.buttonText, command.preview === "draft");
    }
    clearRemovedButtonEffectAttributes(element);
    for (const [name, value] of Object.entries({
      [PLAYABLE_MOTION_ATTRIBUTES.kind]: command.config?.kind,
      [PLAYABLE_MOTION_ATTRIBUTES.mode]: command.config?.mode,
      [PLAYABLE_MOTION_ATTRIBUTES.duration]:
        command.config === undefined
          ? undefined
          : String(command.config.duration),
      [PLAYABLE_MOTION_ATTRIBUTES.signal]: command.config?.signal,
      [PLAYABLE_MOTION_ATTRIBUTES.timeoutSignal]: command.config?.timeoutSignal,
      [PLAYABLE_MOTION_ATTRIBUTES.timeoutDuration]:
        command.config?.timeoutDuration === undefined
          ? undefined
          : String(command.config.timeoutDuration),
      [PLAYABLE_MOTION_ATTRIBUTES.interaction]: command.config?.interaction,
      [PLAYABLE_MOTION_ATTRIBUTES.requiredCount]:
        command.config?.requiredCount === undefined
          ? undefined
          : String(command.config.requiredCount),
      [PLAYABLE_MOTION_ATTRIBUTES.ringAsset]: command.config?.ringAssetId,
      [PLAYABLE_MOTION_ATTRIBUTES.ringAssetScale]:
        command.config?.ringAssetScale === undefined
          ? undefined
          : String(command.config.ringAssetScale),
      [PLAYABLE_MOTION_ATTRIBUTES.barAsset]: command.config?.barAssetId,
      [PLAYABLE_MOTION_ATTRIBUTES.barAssetScale]:
        command.config?.barAssetScale === undefined
          ? undefined
          : String(command.config.barAssetScale),
      [PLAYABLE_MOTION_ATTRIBUTES.barAssetOffsetX]:
        command.config?.barAssetOffsetX === undefined
          ? undefined
          : String(command.config.barAssetOffsetX),
      [PLAYABLE_MOTION_ATTRIBUTES.barAssetOffsetY]:
        command.config?.barAssetOffsetY === undefined
          ? undefined
          : String(command.config.barAssetOffsetY),
      [PLAYABLE_MOTION_ATTRIBUTES.barLayer]: command.config?.barLayer,
      [PLAYABLE_MOTION_ATTRIBUTES.swipeAsset]:
        command.config?.swipeAssetId,
      [PLAYABLE_MOTION_ATTRIBUTES.swipeThumbAsset]:
        command.config?.swipeThumbAssetId,
      [PLAYABLE_MOTION_ATTRIBUTES.swipeStyle]: command.config?.swipeStyle,
      [PLAYABLE_MOTION_ATTRIBUTES.disappearAfterSwipe]: command.config?.disappearAfterSwipe ? "true" : undefined,
      [PLAYABLE_MOTION_ATTRIBUTES.swipeBehavior]:
        command.config?.swipeBehavior,
      [PLAYABLE_MOTION_ATTRIBUTES.ringFill]: command.config?.ringFill,
      [PLAYABLE_MOTION_ATTRIBUTES.ringRotation]: command.config?.ringRotation,
      [PLAYABLE_MOTION_ATTRIBUTES.feedback]: command.config?.feedback,
      [PLAYABLE_MOTION_ATTRIBUTES.buttonShape]:
        command.config?.buttonShape,
      [PLAYABLE_MOTION_ATTRIBUTES.buttonTheme]:
        command.config?.buttonTheme,
      [PLAYABLE_MOTION_ATTRIBUTES.buttonVariant]:
        command.config?.buttonVariant,
      [PLAYABLE_MOTION_ATTRIBUTES.buttonSound]: command.config?.buttonSound,
      [PLAYABLE_MOTION_ATTRIBUTES.asset]: command.assetId,
      [PLAYABLE_MOTION_ATTRIBUTES.pressedAsset]: command.pressedAssetId,
      [PLAYABLE_MOTION_ATTRIBUTES.assetScaleX]:
        command.assetScaleX === undefined
          ? undefined
          : String(command.assetScaleX),
      [PLAYABLE_MOTION_ATTRIBUTES.assetScaleY]:
        command.assetScaleY === undefined
          ? undefined
          : String(command.assetScaleY),
    }))
      if (value === undefined) element.removeAttribute(name);
      else element.setAttribute(name, value);

    if (command.preview === "draft" && context) {
      // Never put unsaved images into the committed asset cache.
      const previewUrl = (asset: PlayableMotionCommand["asset"], fallback?: string) => {
        if (!asset) return fallback;
        const url = URL.createObjectURL(new Blob([asset.bytes], { type: asset.contentType }));
        draftUrls.push(url);
        return url;
      };
      const normal = previewUrl(command.asset, this.#motionAssetUrlsByElement.get(element));
      const pressed = previewUrl(command.pressedAsset, this.#pressedMotionAssetUrlsByElement.get(element));
      this.#motionCleanups.set(element, mountPlayableMotionElement(
        element, {
          ...context,
          navigation: { ...context.navigation, emit: async () => {}, fail: async () => {} },
        }, command.previewPressed && pressed ? pressed : normal, pressed,
        previewUrl(command.ringAsset, this.#ringMotionAssetUrlsByElement.get(element)),
        previewUrl(command.barAsset, this.#barMotionAssetUrlsByElement.get(element)),
        previewUrl(command.swipeAsset, this.#swipeMotionAssetUrlsByElement.get(element)?.url),
        previewUrl(command.swipeThumbAsset, this.#swipeThumbMotionAssetUrlsByElement.get(element)?.url),
        previewFeedback,
      ));
      this.#updateTimedVisibility();
      this.#picking?.refresh();
      return;
    }
    let assetUrl: string | undefined;
    if (command.asset && command.assetId) {
      assetUrl = URL.createObjectURL(
        new Blob([command.asset.bytes], { type: command.asset.contentType }),
      );
      this.#motionAssetUrls.add(assetUrl);
      this.#motionAssetUrlsByElement.set(element, assetUrl);
    }
    assetUrl ??= this.#motionAssetUrlsByElement.get(element);
    let pressedAssetUrl: string | undefined;
    if (command.pressedAsset && command.pressedAssetId) {
      pressedAssetUrl = URL.createObjectURL(
        new Blob([command.pressedAsset.bytes], {
          type: command.pressedAsset.contentType,
        }),
      );
      this.#motionAssetUrls.add(pressedAssetUrl);
      this.#pressedMotionAssetUrlsByElement.set(element, pressedAssetUrl);
    }
    pressedAssetUrl ??= this.#pressedMotionAssetUrlsByElement.get(element);
    let ringAssetUrl: string | undefined;
    if (command.ringAsset && command.config?.ringAssetId) {
      ringAssetUrl = URL.createObjectURL(
        new Blob([command.ringAsset.bytes], {
          type: command.ringAsset.contentType,
        }),
      );
      this.#motionAssetUrls.add(ringAssetUrl);
      this.#ringMotionAssetUrlsByElement.set(element, ringAssetUrl);
    }
    ringAssetUrl ??= this.#ringMotionAssetUrlsByElement.get(element);
    let barAssetUrl: string | undefined;
    if (command.barAsset && command.config?.barAssetId) {
      barAssetUrl = URL.createObjectURL(
        new Blob([command.barAsset.bytes], {
          type: command.barAsset.contentType,
        }),
      );
      this.#motionAssetUrls.add(barAssetUrl);
      this.#barMotionAssetUrlsByElement.set(element, barAssetUrl);
    }
    barAssetUrl ??= this.#barMotionAssetUrlsByElement.get(element);
    let swipeAssetUrl: string | undefined;
    if (command.swipeAsset && command.config?.swipeAssetId) {
      swipeAssetUrl = URL.createObjectURL(
        new Blob([command.swipeAsset.bytes], {
          type: command.swipeAsset.contentType,
        }),
      );
      this.#motionAssetUrls.add(swipeAssetUrl);
      this.#swipeMotionAssetUrlsByElement.set(element, { id: command.config.swipeAssetId, url: swipeAssetUrl });
    }
    const cachedSwipe = this.#swipeMotionAssetUrlsByElement.get(element);
    if (!command.config?.swipeAssetId) this.#swipeMotionAssetUrlsByElement.delete(element);
    else if (cachedSwipe?.id === command.config.swipeAssetId) swipeAssetUrl ??= cachedSwipe.url;
    let swipeThumbAssetUrl: string | undefined;
    if (command.swipeThumbAsset && command.config?.swipeThumbAssetId) {
      swipeThumbAssetUrl = URL.createObjectURL(
        new Blob([command.swipeThumbAsset.bytes], {
          type: command.swipeThumbAsset.contentType,
        }),
      );
      this.#motionAssetUrls.add(swipeThumbAssetUrl);
      this.#swipeThumbMotionAssetUrlsByElement.set(element, { id: command.config.swipeThumbAssetId, url: swipeThumbAssetUrl });
    }
    const cachedSwipeThumb = this.#swipeThumbMotionAssetUrlsByElement.get(element);
    if (!command.config?.swipeThumbAssetId) this.#swipeThumbMotionAssetUrlsByElement.delete(element);
    else if (cachedSwipeThumb?.id === command.config.swipeThumbAssetId) swipeThumbAssetUrl ??= cachedSwipeThumb.url;
    if (context) this.#motionContexts.set(element, context);
    if (context)
      this.#motionCleanups.set(
        element,
        mountPlayableMotionElement(
          element,
          context,
          assetUrl,
          pressedAssetUrl,
          ringAssetUrl,
          barAssetUrl,
          swipeAssetUrl,
          swipeThumbAssetUrl,
        ),
      );
  }

  async #mount(
    layer: HTMLElement,
    surface: CompiledPlayableSurface,
    context: Omit<PlayableNodeContext, "root">,
    onBackdropVideoEnded?: () => void,
  ): Promise<PlayableMountedSurface> {
    const host = this.#document.createElement("div");
    host.dataset.playableSurface = surface.id;
    if (this.#document.documentElement.hasAttribute("data-demo-render"))
      host.dataset.demoSurface = "";
    host.style.width = "100%";
    host.style.height = "100%";
    const root = host.attachShadow({ mode: "open" });
    const style = this.#document.createElement("style");
    style.textContent = `${surface.css}
/* Older project styles paint the template even under a loading video. */
.backdrop[data-media="backdrop"][data-asset]:not([data-asset=""]) {
  background-image: none;
  background-color: #000;
}
/* Themes supply defaults only. A motion remount must not reset an edited family. */
:where(button[data-putenggame-button-theme="ancient"]:not([style*="font-family:"])) {
  font-family: serif !important;
}
:where(button:is([data-putenggame-button-theme="modern"], [data-putenggame-button-theme="industrial"]):not([style*="font-family:"])) {
  font-family: inherit !important;
}
button[style*="font-family:"] :is([data-putenggame-button-label], [data-pt-text], small) {
  font-family: inherit !important;
}
[style*="${PLAYABLE_TEXT_SIZE}:"] {
  font-size: var(${PLAYABLE_TEXT_SIZE}) !important;
}
[style*="${PLAYABLE_TEXT_COLOR}:"] {
  color: var(${PLAYABLE_TEXT_COLOR}) !important;
}
[style*="${PLAYABLE_TEXT_STROKE}:"] {
  /* The stroke straddles the glyph edge. Fill its inner half to preserve
     the original face and the authored outside width. */
  -webkit-text-stroke: calc(var(${PLAYABLE_TEXT_STROKE}) * 2) var(${PLAYABLE_TEXT_STROKE_COLOR}, #000) !important;
  paint-order: stroke fill !important;
}
[style*="${PLAYABLE_TEXT_STROKE}:"], [style*="--pt-shadows:"] {
  text-shadow: var(--pt-shadows, none) !important;
}
[data-pt-relative] { position: relative; }
/* Only the fill is duplicated. The original glyphs still paint the exact
   same outline, glow and shadow, with no chained drop-shadow filters. */
[data-pt-fill] {
  -webkit-text-fill-color: transparent !important;
}
[data-pt-fill]::after {
  content: attr(data-pt-fill) / "";
  position: absolute;
  inset: 0;
  padding: inherit;
  box-sizing: border-box;
  font: inherit;
  line-height: inherit;
  letter-spacing: inherit;
  white-space: inherit;
  text-align: inherit;
  pointer-events: none;
  background-image: var(--pt-gradient) !important;
  background-clip: text !important;
  -webkit-background-clip: text !important;
  -webkit-text-fill-color: transparent !important;
  -webkit-text-stroke: 0 transparent !important;
  text-shadow: none !important;
}
[data-putenggame-button-preset] {
  white-space: pre-wrap;
  overflow: visible;
  overflow-wrap: anywhere;
}
[data-putenggame-button-preset]:not([data-putenggame-button-shape="circle"]):not([data-putenggame-motion-feedback="ripple-hint"]):not([data-putenggame-button-action="back"]) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
[data-putenggame-button-label] {
  min-width: 0;
  max-width: 86%;
}
[data-putenggame-button-preset][data-playable-industrial-frame],
[data-putenggame-button-preset][data-playable-industrial-frame] > small {
  letter-spacing: 0;
  text-align: center;
}
/* The idle 230 x 115 PNG includes a drop shadow. Its visible rim is
   centered at (118, 53.5); the pressed image has symmetric margins. */
[data-playable-industrial-frame] > :is([data-putenggame-button-label], small) {
  position: relative;
  top: -0.04em;
}
[data-playable-industrial-frame="default"] > :is([data-putenggame-button-label], small) {
  left: 1.3%;
  top: calc(-3.48% - 0.04em);
}
/* Existing projects may dim the entire disabled action in their own CSS. */
[data-putenggame-button-preset][data-putenggame-button-action="continue"][aria-disabled="true"] {
  opacity: 1 !important;
  color: #92979d !important;
  cursor: default;
}
:host(:not([data-playable-editing])) [data-playable-timing-hidden],
:host(:not([data-playable-editing])) [data-playable-timing-hidden] * {
  visibility: hidden !important;
  pointer-events: none !important;
}
[data-playable-draft-hidden], [data-playable-draft-hidden] * { visibility: hidden !important; }
[data-playable-step-hidden] { display: none !important; }
.playable-settings-subtitle {
  position: absolute;
  z-index: 20;
  right: 8cqw;
  bottom: 5cqw;
  left: 8cqw;
  margin: 0;
  padding: 0.8cqw 1.4cqw;
  border-radius: 0.35cqw;
  background: rgb(0 0 0 / 58%);
  color: #fff;
  font: 600 calc(var(--text-line, 2.2cqw) * var(--subtitle-scale, 1)) / 1.45 system-ui, sans-serif;
  text-align: center;
  text-shadow: 0 1px 3px #000;
  pointer-events: none;
}`;
    const globalFontStyle = this.#document.createElement("style");
    globalFontStyle.dataset.playableGlobalFont = "";
    globalFontStyle.textContent = globalFontStyleText(
      this.#globalFontFamilyOverridden
        ? this.#globalFontFamily
        : context.globalFontFamily,
    );
    const template = this.#document.createElement("template");
    template.innerHTML = surface.html;
    if (host.hasAttribute("data-demo-surface")) {
      const movie = template.content.querySelector('[data-media="backdrop"][data-type="video"][data-asset]');
      movie?.setAttribute("data-demo-backdrop", "");
      movie?.removeAttribute("data-asset");
    }
    root.append(style, globalFontStyle, template.content.cloneNode(true));
    let backdropVideo: HTMLVideoElement | undefined;
    const attachBackdropVideoEnded = () => {
      const next = root.querySelector<HTMLVideoElement>(
        '[data-media="backdrop"] video',
      );
      if (next === backdropVideo) return;
      backdropVideo?.removeEventListener("ended", onBackdropVideoEnded!);
      backdropVideo = next ?? undefined;
      if (backdropVideo && onBackdropVideoEnded)
        backdropVideo.addEventListener("ended", onBackdropVideoEnded);
    };
    const backdropObserver = onBackdropVideoEnded
      ? new MutationObserver(attachBackdropVideoEnded)
      : undefined;
    backdropObserver?.observe(root, { childList: true, subtree: true });
    for (const media of root.querySelectorAll<
      HTMLImageElement | HTMLVideoElement
    >("[data-putenggame-asset]")) {
      const assetId = media.getAttribute("data-putenggame-asset");
      if (assetId) media.src = context.assets.url(assetId);
    }
    for (const element of root.querySelectorAll<HTMLElement>(
      "[style*='--putenggame-appear-at'], [style*='--putenggame-disappear-at']",
    ))
      element.style.setProperty("--delay", "0s");
    this.#surfaceStartedAt.set(
      host,
      this.#document.defaultView!.performance.now(),
    );
    layer.append(host);
    this.#updateTimedVisibility();

    try {
      const module = await this.#loadModule(surface.javascript);
      if (!isPlayableSurfaceModule(module))
        throw new Error(
          `Playable surface "${surface.id}" does not export a mount function.`,
        );
      const playerSettings =
        context.settings ?? createPlayableSettingsService();
      const transcription = context.transcription ?? {
        available: false,
        async transcribe() {
          throw new Error(
            "No subtitle transcription provider is configured.",
          );
        },
      };
      const stage = this.#stage(root);
      let stepButtons: HTMLElement[] = [];
      let storyChoices: HTMLElement[] = [];
      let currentStep = 0;
      const showStep = () => {
        stepButtons.forEach((button, index) => button.toggleAttribute("data-playable-step-hidden", index !== currentStep));
        storyChoices.forEach((button) => button.toggleAttribute("data-playable-step-hidden", currentStep < stepButtons.length));
      };
      const nodeContext: PlayableNodeContext = {
        ...context,
        root,
        settings: playerSettings,
        transcription,
        navigation: {
          ...context.navigation,
          emit: (signal) => {
            if (!context.navigation.inScene?.(signal)) return context.navigation.emit(signal);
            for (const group of root.querySelectorAll<HTMLElement>(".choices.is-made")) {
              const picked = [...group.querySelectorAll<HTMLElement>("[data-signal].is-picked")];
              if (
                picked.some((el) => el.getAttribute("data-signal") === signal) &&
                picked.every((el) =>
                  Boolean(context.navigation.inScene?.(el.getAttribute("data-signal") ?? "")),
                )
              ) {
                group.classList.remove("is-made");
              }
            }
            const isStepButton = stepButtons.some((el) => el.getAttribute("data-signal") === signal);
            const isCurrentStep = stepButtons[currentStep]?.getAttribute("data-signal") === signal;
            if (isCurrentStep) {
              currentStep++;
              showStep();
            }
            if ((!isStepButton || isCurrentStep) && stage?.hasAttribute("data-putenggame-awaiting-input")) {
              this.#resumeSurface(host, root, stage);
            }
            return Promise.resolve();
          },
          fail: (signal) => {
            const stage = this.#stage(root);
            // An authored incorrect swipe is a branch, not a generic input timeout.
            const swipeExit = Array.from(root.querySelectorAll(
              `[${PLAYABLE_MOTION_ATTRIBUTES.kind}="swipe-button"][${PLAYABLE_MOTION_ATTRIBUTES.timeoutSignal}]`,
            )).some((button) => button.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.timeoutSignal) === signal);
            const suppress = stage?.hasAttribute("data-putenggame-awaiting-input") ||
              (!swipeExit && stage?.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.continueWithoutInput) === "true");
            return suppress && context.navigation.connected(signal)
              ? Promise.resolve()
              : context.navigation.fail(signal);
          },
        },
      };
      const soundOnPress = (event: Event) => {
        if (this.isPicking || this.#playerPaused || host.hasAttribute("data-demo-surface")) return;
        const view = this.#document.defaultView!;
        if (event instanceof view.KeyboardEvent) {
          if (event.repeat || (event.key !== "Enter" && event.key !== " ")) return;
        } else if (event instanceof view.MouseEvent && event.button !== 0) return;
        const target = event.target;
        if (!(target instanceof view.Element)) return;
        const button = target.closest(`button[${PLAYABLE_MOTION_ATTRIBUTES.buttonSound}]`);
        if (!button || button.closest(INACTIVE_CONTROL)) return;
        const id = button.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonSound);
        if (!isButtonSound(id)) return;
        const volume = playerSettings.get("uiSoundVolume");
        if (volume > 0 && playerSettings.get("uiSoundEnabled")) playButtonSound(id, volume);
      };
      const unlockOnInput = (event: Event) => {
        // A returned choice stays paused through pointerdown and until navigation.
        if (this.#choosingAgain.has(host)) return;
        const configured = event.composedPath().some((target) => {
          const ElementClass = this.#document.defaultView!.Element;
          if (!(target instanceof ElementClass)) return false;
          const control = target.closest(
            `[data-signal], [${PLAYABLE_MOTION_ATTRIBUTES.mode}="interactive"]`,
          );
          if (!control || !stage?.contains(control)) return false;
          const signal = control.getAttribute("data-signal") ?? "";
          const timeoutSignal =
            control.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.timeoutSignal) ?? "";
          return (
            !context.navigation.inScene?.(signal) ||
            Boolean(timeoutSignal && context.navigation.connected(timeoutSignal))
          );
        });
        if (configured && stage?.hasAttribute("data-putenggame-awaiting-input"))
          this.#resumeSurface(host, root, stage);
      };
      const onMotionTimingUpdate = () => this.#updateTimedVisibility();
      root.addEventListener(
        PLAYABLE_MOTION_TIMING_UPDATE_EVENT,
        onMotionTimingUpdate,
        true,
      );
      for (const type of ["pointerdown", "keydown"])
        root.addEventListener(type, soundOnPress, true);
      for (const type of ["pointerdown", "keydown", "click"])
        root.addEventListener(type, unlockOnInput, true);
      if (stage && layer === this.#nodeLayer) {
        const mode = stage.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.noInputMode);
        const legacyContinue = stage.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.continueWithoutInput) === "true";
        if (mode === "continue" || (mode !== "wait" && legacyContinue))
          stage.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.continueWithoutInput, "true");
        else
          this.#setNoInputMode(host, root, stage, "wait");
      }
      const cleanup = await module.mount(nodeContext);
      // The runtime keeps the outgoing surface mounted until this one resolves.
      // Start the new controls' clocks only once their backdrop can be shown.
      if (host.previousElementSibling) await waitForBackdrop(root);
      const generated = [...root.querySelectorAll<HTMLElement>('button[data-putenggame-story-tree-generated="true"][data-signal]')];
      stepButtons = generated.filter((el) => context.navigation.inScene?.(el.getAttribute("data-signal")!));
      if (stepButtons.length) {
        storyChoices = [...generated.filter((el) => !stepButtons.includes(el)), ...root.querySelectorAll<HTMLElement>("[data-affection-choice]")];
        showStep();
      }
      this.#motionContextsBySurface.set(surface.id, nodeContext);
      const subtitle = this.#document.createElement("p");
      subtitle.className = "playable-settings-subtitle";
      subtitle.dataset.playerSubtitle = "true";
      subtitle.setAttribute("aria-live", "polite");
      subtitle.hidden = true;
      if (stage) stage.append(subtitle);
      const settingsVideo = root.querySelector<HTMLVideoElement>(
        '[data-media="backdrop"] video',
      );
      const keepChoicePaused = () => settingsVideo?.pause();
      const updatePlayerSettings = () => {
        const settings = playerSettings.get();
        for (const hint of root.querySelectorAll<HTMLElement>(
          "[data-playable-hint], .continue-hint",
        ))
          hint.hidden =
            !settings.messageHints ||
            hint.dataset.playableContinueHint === "false";
        host.style.filter =
          settings.brightness === 100
            ? ""
            : `brightness(${settings.brightness}%)`;
        subtitle.style.setProperty(
          "--subtitle-scale",
          String(settings.subtitleFontSize / 100),
        );
        if (settingsVideo) {
          settingsVideo.volume = settings.videoVolume;
          settingsVideo.muted = settings.videoVolume === 0;
        }
        for (const media of root.querySelectorAll<
          HTMLAudioElement | HTMLVideoElement
        >("[data-playable-audio]")) {
          const role = media.dataset.playableAudio;
          if (role === "music") {
            media.volume = settings.musicVolume;
            media.muted =
              !settings.musicEnabled || settings.musicVolume === 0;
          } else if (role === "ui") {
            media.volume = settings.uiSoundVolume;
            media.muted =
              !settings.uiSoundEnabled || settings.uiSoundVolume === 0;
          }
        }
        const backdropAssetId = root
          .querySelector<HTMLElement>('[data-media="backdrop"]')
          ?.getAttribute("data-asset");
        const time = settingsVideo?.currentTime ?? 0;
        const cue = settings.subtitlesEnabled
          ? settings.subtitleCues.find(
              (item) =>
                (!item.assetId || item.assetId === backdropAssetId) &&
                time >= item.startSeconds &&
                time < item.endSeconds,
            )
          : undefined;
        subtitle.textContent = cue?.text ?? "";
        subtitle.hidden = !cue?.text;
      };
      const unsubscribeSettings = playerSettings.subscribe(
        updatePlayerSettings,
      );
      settingsVideo?.addEventListener("timeupdate", updatePlayerSettings);
      settingsVideo?.addEventListener("seeked", updatePlayerSettings);
      updatePlayerSettings();
      const buttonPresetElements = [
        ...root.querySelectorAll<HTMLElement>(
          "[data-putenggame-button-preset]",
        ),
      ];
      for (const element of buttonPresetElements)
        this.#buttonPresetCleanups.set(
          element,
          this.#bindButtonPreset(element, nodeContext),
        );
      for (const element of root.querySelectorAll<HTMLElement>(
        `button[data-signal], button[data-putenggame-button-preset], [${PLAYABLE_MOTION_ATTRIBUTES.kind}], [${PLAYABLE_MOTION_ATTRIBUTES.asset}], [${PLAYABLE_MOTION_ATTRIBUTES.pressedAsset}]`,
      )) {
        this.#motionContexts.set(element, nodeContext);
        const cleanup = mountPlayableMotionElement(element, nodeContext);
        this.#motionCleanups.set(element, cleanup);
      }
      root.querySelectorAll<HTMLElement>('[style*="--putenggame-text-"]').forEach(renderTextEffects);
      if (stage?.hasAttribute("data-putenggame-awaiting-input"))
        this.#pauseSurface(host, root);
      this.#observeMedia(root);
      attachBackdropVideoEnded();
      return {
        choiceTime: () => settingsVideo?.currentTime,
        restoreChoice: (signal, time) => {
          if (!stage) return;
          const choice = [...stage.querySelectorAll<HTMLElement>("[data-signal]")]
            .find((button) => button.getAttribute("data-signal") === signal);
          if (!choice) return;
          currentStep = stepButtons.length;
          showStep();
          this.#pendingInputWait.delete(host);
          this.#choosingAgain.add(host);
          stage.setAttribute("data-putenggame-awaiting-input", "");
          const style = this.#document.defaultView!.getComputedStyle(choice);
          const start = parseDelaySeconds(style.getPropertyValue("--putenggame-appear-at"));
          const end = parseOptionalTimingSeconds(style.getPropertyValue("--putenggame-disappear-at"));
          const at = time !== undefined && time >= start && (end === undefined || time < end)
            ? time : start;
          if (settingsVideo) {
            // The scene's autoplay fallback can retry after pause() interrupts play().
            settingsVideo.addEventListener("play", keepChoicePaused);
            settingsVideo.currentTime = at;
          } else {
            this.#surfaceStartedAt.set(host, this.#document.defaultView!.performance.now() - at * 1000);
          }
          this.#pauseSurface(host, root);
          if (settingsVideo) this.#emitMediaState(settingsVideo);
        },
        cleanup: async () => {
          backdropObserver?.disconnect();
          if (backdropVideo && onBackdropVideoEnded)
            backdropVideo.removeEventListener("ended", onBackdropVideoEnded);
          for (const type of ["pointerdown", "keydown"])
            root.removeEventListener(type, soundOnPress, true);
          for (const type of ["pointerdown", "keydown", "click"])
            root.removeEventListener(type, unlockOnInput, true);
          root.removeEventListener(
            PLAYABLE_MOTION_TIMING_UPDATE_EVENT,
            onMotionTimingUpdate,
            true,
          );
          unsubscribeSettings();
          settingsVideo?.removeEventListener(
            "timeupdate",
            updatePlayerSettings,
          );
          settingsVideo?.removeEventListener("seeked", updatePlayerSettings);
          settingsVideo?.removeEventListener("play", keepChoicePaused);
          subtitle.remove();
          for (const element of root.querySelectorAll<HTMLElement>(
            `button[data-signal], button[data-putenggame-button-preset], [${PLAYABLE_MOTION_ATTRIBUTES.kind}], [${PLAYABLE_MOTION_ATTRIBUTES.asset}], [${PLAYABLE_MOTION_ATTRIBUTES.pressedAsset}]`,
          )) {
            this.#motionCleanups.get(element)?.();
            this.#motionContexts.delete(element);
            this.#motionCleanups.delete(element);
          }
          for (const element of root.querySelectorAll<HTMLElement>(
            "[data-putenggame-button-preset]",
          )) {
            this.#buttonPresetCleanups.get(element)?.();
            this.#buttonPresetCleanups.delete(element);
          }
          this.#motionContextsBySurface.delete(surface.id);
          await (cleanup as PlayableCleanup | undefined)?.();
        },
        destroy: () => host.remove(),
      };
    } catch (cause) {
      host.remove();
      throw cause;
    }
  }

  #stage(root: ShadowRoot): HTMLElement | undefined {
    return (
      root.querySelector<HTMLElement>("main, .stage") ??
      [...root.children].find(
        (element): element is HTMLElement =>
          element instanceof this.#document.defaultView!.HTMLElement &&
          element.tagName !== "STYLE",
      )
    );
  }

  #setNoInputMode(
    host: HTMLElement,
    root: ShadowRoot,
    stage: HTMLElement,
    mode: "continue" | "wait" | undefined,
  ): void {
    this.#pendingInputWait.delete(host);
    if (mode === "continue") {
      stage.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.continueWithoutInput, "true");
      stage.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.noInputMode, "continue");
      this.#resumeSurface(host, root, stage);
    } else if (mode === "wait") {
      stage.removeAttribute(PLAYABLE_MOTION_ATTRIBUTES.continueWithoutInput);
      stage.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.noInputMode, "wait");
      if (!stage.hasAttribute("data-putenggame-awaiting-input"))
        this.#pendingInputWait.add(host);
      this.#updateTimedVisibility();
    } else {
      stage.removeAttribute(PLAYABLE_MOTION_ATTRIBUTES.continueWithoutInput);
      stage.removeAttribute(PLAYABLE_MOTION_ATTRIBUTES.noInputMode);
      this.#resumeSurface(host, root, stage);
    }
  }

  #pauseSurface(host: HTMLElement, root: ShadowRoot): void {
    const view = this.#document.defaultView!;
    const now = view.performance.now();
    const stage = this.#stage(root);
    if (!this.#surfacePausedAt.has(host)) {
      this.#surfacePausedAt.set(host, now);
      stage?.dispatchEvent(
        new view.CustomEvent("putenggame:motion-pause", {
          bubbles: true,
          detail: now,
        }),
      );
    }
    const paused = this.#pausedAnimations.get(host) ?? [];
    const waiting = stage?.hasAttribute("data-putenggame-awaiting-input");
    for (const animation of root.getAnimations()) {
      if (animation.playState !== "running") continue;
      const target = (animation.effect as KeyframeEffect | null)?.target;
      // Waiting freezes the scene, not the cue asking the player to click.
      if (waiting && target?.matches("[data-putenggame-industrial-prompt], [data-putenggame-highlight]")) continue;
      // A control must not wait for its own click on the transparent first frame.
      if (
        waiting &&
        "animationName" in animation &&
        (animation.animationName === "rise" || animation.animationName === "rise-up")
      ) {
        const control = 'button, [data-signal], [data-putenggame-motion-mode="interactive"]';
        if (
          target?.matches(".rise") &&
          (target.matches(control) || target.querySelector(control)) &&
          animation.playbackRate !== 0 &&
          animation.effect?.getComputedTiming().endTime !== Infinity
        ) {
          animation.finish();
          continue;
        }
      }
      animation.pause();
      paused.push(animation);
    }
    this.#pausedAnimations.set(host, paused);
    const pausedVideos = this.#pausedVideos.get(host) ?? [];
    for (const video of root.querySelectorAll<HTMLVideoElement>("video")) {
      if (!video.paused && !pausedVideos.includes(video))
        pausedVideos.push(video);
      video.pause();
    }
    this.#pausedVideos.set(host, pausedVideos);
    this.#updateTimedVisibility();
  }

  #resumeSurface(
    host: HTMLElement,
    root: ShadowRoot,
    stage: HTMLElement,
  ): void {
    const now = this.#document.defaultView!.performance.now();
    stage.dispatchEvent(
      new this.#document.defaultView!.CustomEvent(
        "putenggame:motion-resume",
        { bubbles: true, detail: now },
      ),
    );
    stage.removeAttribute("data-putenggame-awaiting-input");
    const pausedAt = this.#surfacePausedAt.get(host);
    if (pausedAt !== undefined) {
      this.#surfaceStartedAt.set(
        host,
        (this.#surfaceStartedAt.get(host) ?? pausedAt) +
          now -
          pausedAt,
      );
      this.#surfacePausedAt.delete(host);
    }
    for (const animation of this.#pausedAnimations.get(host) ?? [])
      animation.play();
    this.#pausedAnimations.delete(host);
    for (const video of this.#pausedVideos.get(host) ?? []) {
      // play() at the last frame would rewind and hide the choice before click.
      if (!videoAtEnd(video)) void video.play().catch(() => {});
    }
    this.#pausedVideos.delete(host);
    this.#updateTimedVisibility();
  }

  #bindButtonPreset(
    element: HTMLElement,
    context: PlayableNodeContext,
  ): () => void {
    // Scene scripts already handle these buttons, including delayed and conditional exits.
    if (element.getAttribute("data-putenggame-button-preset") === "script") return () => {};
    element.style.setProperty("transform-origin", "50% 50%", "important");
    const click = () => {
      if (
        element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction) ===
        "new-game"
      ) {
        void context.session
          .reset()
          .then(() => {
            const signal = element.getAttribute("data-signal");
            if (signal) return context.navigation.emit(signal);
          })
          .catch(() => {});
        return;
      }
      if (
        element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction) ===
        "continue"
      ) {
        if (context.session.hasSave())
          void context.session.continue().catch(() => {});
        return;
      }
      if (
        element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction) ===
        "back"
      ) {
        void context.navigation.back().catch(() => {});
        return;
      }
      const signal = element.getAttribute("data-signal");
      if (signal) void context.navigation.emit(signal).catch(() => {});
    };
    if (
      element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction) ===
        "continue" &&
      !context.session.hasSave()
    )
      element.setAttribute("aria-disabled", "true");
    else if (
      element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction) ===
      "continue"
    )
      element.removeAttribute("aria-disabled");
    element.addEventListener("click", click);
    return () => element.removeEventListener("click", click);
  }

  #observeMedia(root: ShadowRoot): void {
    const observer = new MutationObserver(() => this.#syncMedia());
    observer.observe(root, { childList: true, subtree: true });
    this.#mediaObservers.push(observer);
    this.#syncMedia();
  }

  #mediaVideos(): HTMLVideoElement[] {
    const roots: (Document | ShadowRoot)[] = [this.#document];
    for (let index = 0; index < roots.length; index += 1) {
      for (const element of Array.from(roots[index]!.querySelectorAll("*"))) {
        if (element.shadowRoot) roots.push(element.shadowRoot);
      }
    }
    return roots.flatMap((root) => Array.from(root.querySelectorAll("video")));
  }

  #syncMedia(): void {
    const videos = this.#mediaVideos();
    for (const video of videos) {
      if (this.#mediaBindings.has(video)) continue;
      this.#mediaBindings.add(video);
      for (const type of [
        "timeupdate",
        "seeking",
        "seeked",
        "loadedmetadata",
        "durationchange",
        "play",
        "playing",
        "ratechange",
        "pause",
        "ended",
      ])
        video.addEventListener(type, () =>
          this.#emitMediaState(
            this.#targetBackdropVideo(),
            type === "timeupdate" || type === "ended" ? video : undefined,
          ),
        );
    }
    this.#emitMediaState(this.#targetBackdropVideo());
  }

  #targetBackdropVideo(): HTMLVideoElement | undefined {
    const videos: HTMLVideoElement[] = [];
    for (const surface of this.#nodeLayer.querySelectorAll<HTMLElement>(
      "[data-playable-surface]",
    )) {
      const backdrop = surface.shadowRoot?.querySelector<HTMLElement>(
        '[data-media="backdrop"]',
      );
      const video =
        backdrop?.tagName.toLowerCase() === "video"
          ? (backdrop as HTMLVideoElement)
          : backdrop?.querySelector<HTMLVideoElement>("video");
      if (video) videos.push(video);
    }
    return videos.find((video) => !video.paused) ?? videos[0];
  }

  #isRestoredChoice(video: HTMLVideoElement): boolean {
    const root = video.getRootNode();
    return root instanceof this.#document.defaultView!.ShadowRoot && this.#choosingAgain.has(root.host);
  }

  #updateTimedVisibility(advancingVideo?: HTMLVideoElement): void {
    const now = this.#document.defaultView!.performance.now();
    let nextUpdateAt = Number.POSITIVE_INFINITY;
    let nextVideo: HTMLVideoElement | undefined;
    for (const surface of this.#nodeLayer.querySelectorAll<HTMLElement>(
      "[data-playable-surface]",
    )) {
      const root = surface.shadowRoot;
      if (!root) continue;
      surface.toggleAttribute(
        "data-playable-editing",
        this.isPicking && !this.#picking?.previewTiming,
      );
      const stage = this.#stage(root);
      const isWaiting = stage?.hasAttribute("data-putenggame-awaiting-input");
      const checkInputWait = stage && !this.#playerPaused && !this.#choosingAgain.has(surface) &&
        (isWaiting || this.#pendingInputWait.has(surface));
      const controlSelector = '[data-signal], [data-putenggame-motion-mode="interactive"], [data-putenggame-show-after-video-end]';
      let pendingControlTiming = false;
      const effectiveNow = this.#surfacePausedAt.get(surface) ?? now;
      const backdrop = root.querySelector<HTMLElement>(
        '[data-media="backdrop"]',
      );
      const video =
        backdrop?.tagName.toLowerCase() === "video"
          ? (backdrop as HTMLVideoElement)
          : backdrop?.querySelector<HTMLVideoElement>("video");
      surface.toggleAttribute(
        "data-playable-timing-paused",
        this.isPicking || this.#playerPaused || Boolean(video?.paused),
      );
      const currentTime =
        video && Number.isFinite(video.currentTime)
          ? video.currentTime
          : Math.max(
              0,
              (effectiveNow - (this.#surfaceStartedAt.get(surface) ?? now)) / 1000,
            );
      const draft = this.#motionDraft;
      if (draft?.window && draft.element.getRootNode() === root) {
        draft.element.toggleAttribute("data-playable-draft-hidden",
          currentTime < draft.window.start || (draft.window.end !== undefined && currentTime >= draft.window.end));
      }
      // timeupdate alone can be a quarter second late. Schedule only the
      // next boundary, then read the media clock again before changing state.
      const rate = !video ? 1 : !video.paused && !video.seeking && video.readyState >= 3
        ? video.playbackRate
        : 0;
      const schedule = (time: number | undefined) => {
        if (
          time === undefined ||
          time <= currentTime ||
          rate <= 0 ||
          this.#surfacePausedAt.has(surface)
        ) return;
        const at = now + (time - currentTime) * 1000 / rate;
        if (at < nextUpdateAt) {
          nextUpdateAt = at;
          nextVideo = video ?? undefined;
        }
      };
      const videoEnded = video && videoAtEnd(video);
      const playingThrough = video && video === advancingVideo && !video.seeking &&
        (!video.paused || video.ended) && !this.isPicking && !this.#playerPaused;
      for (const element of root.querySelectorAll<HTMLElement>(
        "[style*='--putenggame-appear-at'], [style*='--putenggame-disappear-at'], [data-putenggame-show-after-video-end]",
      )) {
        // A Back preset may still carry a timed window that expires before the last frame.
        if (element.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.showAfterVideoEnd)) {
          element.toggleAttribute("data-playable-timing-hidden", !videoEnded);
          continue;
        }
        const style = this.#document.defaultView!.getComputedStyle(element);
        const appearAt = parseDelaySeconds(
          element.style.getPropertyValue("--putenggame-appear-at") ||
            style.getPropertyValue("--putenggame-appear-at"),
        );
        const rawDisappearAt =
          element.style.getPropertyValue("--putenggame-disappear-at") ||
          style.getPropertyValue("--putenggame-disappear-at");
        const disappearAt = parseOptionalTimingSeconds(rawDisappearAt);
        schedule(appearAt);
        schedule(disappearAt);
        const expired = disappearAt !== undefined && currentTime >= disappearAt &&
          !element.hasAttribute(PLAYABLE_MOTION_HOLDING_ATTRIBUTE);
        // A permanent choice must not freeze the clock for other choices in this step.
        if (
          checkInputWait && !pendingControlTiming &&
          (currentTime < appearAt || (disappearAt !== undefined && !expired)) &&
          !element.closest("[data-playable-step-hidden]") &&
          (element.matches(controlSelector) || element.querySelector(controlSelector))
        ) {
          pendingControlTiming = true;
        }
        const hidden = draft?.element === element && draft.window
          ? element.hasAttribute("data-playable-draft-hidden")
          : currentTime < appearAt ||
          expired ||
          (disappearAt !== undefined && disappearAt <= appearAt);
        const wasVisible = !element.hasAttribute("data-playable-timing-hidden");
        element.toggleAttribute("data-playable-timing-hidden", hidden);
        if (
          element.getAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind) === "swipe-button" &&
          ((!wasVisible && !hidden) ||
            (wasVisible && expired && playingThrough && !element.closest("[data-playable-step-hidden]")))
        )
          element.dispatchEvent(
            new this.#document.defaultView!.Event(PLAYABLE_MOTION_WINDOW_EVENT),
          );
      }
      if (stage && checkInputWait) {
        const controls = stage.querySelectorAll(controlSelector);
        const available = !pendingControlTiming && Array.from(controls).some(
          (control) => !control.closest(INACTIVE_CONTROL),
        );
        if (available && !isWaiting) {
          this.#pendingInputWait.delete(surface);
          stage.setAttribute("data-putenggame-awaiting-input", "");
          this.#pauseSurface(surface, root);
          return;
        } else if (!available && isWaiting) {
          this.#pendingInputWait.add(surface);
          this.#resumeSurface(surface, root, stage);
          return;
        }
      }
    }
    if (this.#picking?.previewTiming || this.#motionDraft?.window) this.#picking?.refresh();
    if (this.#timingTimer !== undefined)
      this.#document.defaultView!.clearTimeout(this.#timingTimer);
    this.#timingTimer = Number.isFinite(nextUpdateAt)
      ? this.#document.defaultView!.setTimeout(
          () => {
            this.#timingTimer = undefined;
            this.#updateTimedVisibility(nextVideo);
          },
          Math.max(nextVideo ? 16 : 0, nextUpdateAt - now),
        )
      : undefined;
  }

  #emitMediaState(video: HTMLVideoElement | undefined, advancingVideo?: HTMLVideoElement): void {
    this.#updateTimedVisibility(advancingVideo);
    if (!video) {
      this.#mediaListener?.({ currentTime: 0, duration: 0, paused: true });
      return;
    }
    const backdrop = video.closest<HTMLElement>('[data-media="backdrop"]');
    this.#mediaListener?.({
      currentTime: Number.isFinite(video.currentTime) ? video.currentTime : 0,
      duration: Number.isFinite(video.duration) ? video.duration : 0,
      paused: video.paused,
      ...(this.#isRestoredChoice(video) ? { awaitingChoice: true } : {}),
      ...(backdrop?.dataset.asset ? { backdropAssetId: backdrop.dataset.asset } : {}),
    }, video);
  }
}

function buttonImageDataUrl(
  button: HTMLButtonElement,
  selector?: string,
): string | undefined {
  const image = selector
    ? button.querySelector<HTMLImageElement>(selector)
    : button.querySelector<HTMLImageElement>(
        "[data-putenggame-button-asset-image] img",
      ) ??
      [...button.querySelectorAll<HTMLImageElement>("img")].find(
        (candidate) =>
          !candidate.closest("[data-putenggame-button-pressed-image], [data-putenggame-industrial-prompt]"),
      );
  if (!image?.complete || !image.naturalWidth || !image.naturalHeight) return;
  try {
    const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = button.ownerDocument.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    return dataUrl.length <= 524288 ? dataUrl : undefined;
  } catch {
    return;
  }
}

export function assertPlayableSandboxDocument(document: Document): void {
  const view = document.defaultView;
  if (!view || view === view.top || view.origin !== "null") {
    throw new Error(
      'Playable surfaces require an opaque-origin iframe with sandbox="allow-scripts".',
    );
  }
}

export function installPlayableSandboxCsp(document: Document): void {
  const existing = document.head.querySelector<HTMLMetaElement>(
    'meta[data-playable-sandbox-csp="true"]',
  );
  if (existing) {
    if (existing.content !== PLAYABLE_SANDBOX_CSP)
      throw new Error(
        "Playable sandbox CSP does not match the Runtime policy.",
      );
    return;
  }

  const meta = document.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  meta.content = PLAYABLE_SANDBOX_CSP;
  meta.dataset.playableSandboxCsp = "true";
  document.head.prepend(meta);
}

export async function loadPlayableModule(javascript: string): Promise<unknown> {
  const url = URL.createObjectURL(
    new Blob([javascript], { type: "text/javascript" }),
  );
  try {
    return await import(/* @vite-ignore */ url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function createSandboxScaffold(document: Document): {
  projectRoot: HTMLElement;
  nodeLayer: HTMLElement;
} {
  document.documentElement.style.width = "100%";
  document.documentElement.style.height = "100%";
  document.body.replaceChildren();
  document.body.style.width = "100%";
  document.body.style.height = "100%";
  document.body.style.margin = "0";
  document.body.style.overflow = "hidden";

  const projectRoot = document.createElement("main");
  projectRoot.dataset.playableSandbox = "true";
  projectRoot.style.position = "relative";
  projectRoot.style.width = "100%";
  projectRoot.style.height = "100%";
  projectRoot.style.overflow = "hidden";

  const nodeLayer = document.createElement("div");
  nodeLayer.dataset.playableNodeLayer = "true";
  setLayerStyle(nodeLayer, 0);

  projectRoot.append(nodeLayer);
  document.body.append(projectRoot);
  return { projectRoot, nodeLayer };
}

interface TextEditing {
  element: HTMLElement;
  editor: HTMLElement;
  placeholders: Comment[];
  originalNodes: Text[];
  leadingText: string;
  trailingText: string;
  pick: PlayablePickResult;
  before: string;
  sourceBefore?: string;
  inPlace: boolean;
  creation?: Omit<PlayableTextCreate, "text">;
  onBlur: () => void;
}

interface Dragging {
  element: HTMLElement;
  /** The element before the drag started. */
  pick: PlayablePickResult;
  part?: "button-label";
  box: PlayablePickResult["box"];
  pointerId: number;
  start: { x: number; y: number };
  /** How far the pointer has moved, in the frame's CSS pixels. */
  delta: { x: number; y: number };
  /** The surface's size, which cqw and cqh are hundredths of. */
  size: { width: number; height: number };
  /** The offset the element had, in cqw and cqh. */
  base: PlayableTranslate;
  /** The inline values the drag replaces, restored when it is cancelled. */
  original: { translate: string; transition: string };
  inPlace: boolean;
}

type TransformHandleKind = "nw" | "ne" | "sw" | "se" | "n" | "e" | "s" | "w" | "rotate";

interface SelectedElement {
  element: HTMLElement;
  pick: PlayablePickResult;
  part?: "button-label";
}

interface MarqueeDrag {
  pointerId: number;
  start: { x: number; y: number };
  current: { x: number; y: number };
  additive: boolean;
  targetPath: readonly EventTarget[];
}

interface Transforming {
  kind: TransformHandleKind;
  element: HTMLElement;
  pick: PlayablePickResult;
  pointerId: number;
  start: { x: number; y: number };
  box: PlayablePickResult["box"];
  center: { x: number; y: number };
  base: PlayableTransform;
  baseScaleX: number;
  baseScaleY: number;
  transform: PlayableTransform;
  original: {
    scale: string;
    rotate: string;
    transformOrigin: string;
    transformOriginPriority: string;
    transition: string;
  };
  inPlace: boolean;
}

function createTransformHandles(document: Document): HTMLDivElement[] {
  return (["nw", "ne", "sw", "se", "n", "e", "s", "w", "rotate"] as const).map((kind) => {
    const handle = document.createElement("div");
    handle.dataset.playableTransformHandle = kind;
    handle.setAttribute("aria-hidden", "true");
    const visibleHandle = document.createElement("span");
    Object.assign(visibleHandle.style, {
      display: "block",
      width: kind === "rotate" ? "18px" : "12px",
      height: kind === "rotate" ? "18px" : "12px",
      boxSizing: "border-box",
      border: "1px solid #4f8cff",
      borderRadius: "50%",
      background: "#fff",
      pointerEvents: "none",
    });
    handle.append(visibleHandle);
    Object.assign(handle.style, {
      position: "absolute",
      zIndex: "3",
      display: "grid",
      placeItems: "center",
      width: "28px",
      height: "28px",
      boxSizing: "border-box",
      border: "0",
      borderRadius: "50%",
      background: "transparent",
      pointerEvents: "auto",
      touchAction: "none",
      ...(kind === "nw"
        ? { left: "-14px", top: "-14px", cursor: "nwse-resize" }
        : {}),
      ...(kind === "ne"
        ? { right: "-14px", top: "-14px", cursor: "nesw-resize" }
        : {}),
      ...(kind === "sw"
        ? { left: "-14px", bottom: "-14px", cursor: "nesw-resize" }
        : {}),
      ...(kind === "se"
        ? { right: "-14px", bottom: "-14px", cursor: "nwse-resize" }
        : {}),
      ...(kind === "n" ? { left: "50%", top: "-14px", transform: "translateX(-50%)", cursor: "ns-resize" } : {}),
      ...(kind === "s" ? { left: "50%", bottom: "-14px", transform: "translateX(-50%)", cursor: "ns-resize" } : {}),
      ...(kind === "w" ? { left: "-14px", top: "50%", transform: "translateY(-50%)", cursor: "ew-resize" } : {}),
      ...(kind === "e" ? { right: "-14px", top: "50%", transform: "translateY(-50%)", cursor: "ew-resize" } : {}),
      ...(kind === "rotate"
        ? {
            left: "50%",
            top: "-34px",
            transform: "translateX(-50%)",
            cursor: "grab",
          }
        : {}),
    });
    return handle;
  });
}

function transformHandle(
  path: readonly EventTarget[],
): { kind: TransformHandleKind; element: HTMLElement } | undefined {
  const element = path.find(
    (target): target is HTMLElement =>
      target instanceof HTMLElement &&
      typeof target.dataset.playableTransformHandle === "string",
  );
  const kind = element?.dataset.playableTransformHandle;
  return kind && isTransformHandleKind(kind) ? { kind, element } : undefined;
}

function isTransformHandleKind(value: string): value is TransformHandleKind {
  return (
    value === "nw" ||
    value === "ne" ||
    value === "sw" ||
    value === "se" ||
    value === "n" || value === "e" || value === "s" || value === "w" ||
    value === "rotate"
  );
}

function selectedBox(element: Element): PlayablePickResult["box"] {
  const rect = element.getBoundingClientRect();
  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.width;
  let bottom = rect.y + rect.height;
  if (
    element instanceof HTMLElement &&
    (element.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset) ||
      element.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.pressedAsset))
  ) {
    const localWidth = element.clientWidth || rect.width;
    const localHeight = element.clientHeight || rect.height;
    const scaleX = localWidth ? rect.width / localWidth : 1;
    const scaleY = localHeight ? rect.height / localHeight : 1;
    const images = element.querySelectorAll<HTMLImageElement>(
      "[data-putenggame-button-asset-image] img, [data-putenggame-button-pressed-image] img",
    );
    let hasContainedAsset = false;
    for (const image of images) {
      if (!image.naturalWidth || !image.naturalHeight) continue;
      const objectFit =
        element.ownerDocument.defaultView?.getComputedStyle(image).objectFit ??
        image.style.objectFit;
      if (objectFit !== "contain" && objectFit !== "scale-down") continue;
      const contentWidth = image.clientWidth || localWidth;
      const contentHeight = image.clientHeight || localHeight;
      const fitScale = Math.min(
        contentWidth / image.naturalWidth,
        contentHeight / image.naturalHeight,
        ...(objectFit === "scale-down" ? [1] : []),
      );
      const width = image.naturalWidth * fitScale * scaleX;
      const height = image.naturalHeight * fitScale * scaleY;
      const imageRect = image.getBoundingClientRect();
      const centerX = imageRect.x + imageRect.width / 2;
      const centerY = imageRect.y + imageRect.height / 2;
      const imageLeft = centerX - width / 2;
      const imageTop = centerY - height / 2;
      const imageRight = centerX + width / 2;
      const imageBottom = centerY + height / 2;
      if (!hasContainedAsset) {
        left = imageLeft;
        top = imageTop;
        right = imageRight;
        bottom = imageBottom;
        hasContainedAsset = true;
      } else {
        left = Math.min(left, imageLeft);
        top = Math.min(top, imageTop);
        right = Math.max(right, imageRight);
        bottom = Math.max(bottom, imageBottom);
      }
    }
  }
  return {
    x: Math.round(left * 100) / 100,
    y: Math.round(top * 100) / 100,
    width: Math.round((right - left) * 100) / 100,
    height: Math.round((bottom - top) * 100) / 100,
  };
}

function parseTransformOrigin(
  value: string,
  width: number,
  height: number,
): { x: number; y: number } {
  const [xToken = "50%", yToken = "50%"] = value.trim().split(/\s+/);
  const parse = (token: string, length: number, axis: "x" | "y") => {
    if (token.endsWith("%")) return Number.parseFloat(token);
    if (token.endsWith("px"))
      return length ? (Number.parseFloat(token) / length) * 100 : 50;
    if (token === "center") return 50;
    if (token === "left" || token === "top") return 0;
    if (token === "right" || token === "bottom") return 100;
    if (!Number.isFinite(Number(token))) return axis === "x" ? 50 : 50;
    return length ? (Number(token) / length) * 100 : 50;
  };
  return {
    x: parse(xToken, width, "x"),
    y: parse(yToken, height, "y"),
  };
}

function linearTransformMatrix(
  value: string,
): { a: number; b: number; c: number; d: number } {
  const matrix = /^matrix\(([^)]+)\)$/.exec(value.trim());
  if (matrix) {
    const [a, b, c, d] = matrix[1]!.split(",").map(Number);
    if ([a, b, c, d].every(Number.isFinite)) return { a: a!, b: b!, c: c!, d: d! };
  }
  const matrix3d = /^matrix3d\(([^)]+)\)$/.exec(value.trim());
  if (matrix3d) {
    const values = matrix3d[1]!.split(",").map(Number);
    const [a, b, c, d] = [values[0], values[1], values[4], values[5]];
    if ([a, b, c, d].every(Number.isFinite))
      return { a: a!, b: b!, c: c!, d: d! };
  }
  return { a: 1, b: 0, c: 0, d: 1 };
}

function rectangle(
  start: { x: number; y: number },
  end: { x: number; y: number },
): PlayablePickResult["box"] {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

function intersects(
  first: PlayablePickResult["box"],
  second: PlayablePickResult["box"],
): boolean {
  return (
    first.x < second.x + second.width &&
    first.x + first.width > second.x &&
    first.y < second.y + second.height &&
    first.y + first.height > second.y
  );
}

function selectableSourceTargets(root: HTMLElement): HTMLElement[] {
  const elements: HTMLElement[] = [];
  const labels: HTMLElement[] = [];
  const visit = (container: Document | ShadowRoot | HTMLElement) => {
    for (const element of Array.from(
      container.querySelectorAll<HTMLElement>("*"),
    )) {
      if (element.hasAttribute(PLAYABLE_SOURCE_ATTRIBUTE))
        elements.push(element);
      if (element.hasAttribute("data-putenggame-button-label"))
        labels.push(element);
      if (element.shadowRoot) visit(element.shadowRoot);
    }
  };
  visit(root);
  const sourceElements = new Set(elements);
  const targets = new Set<HTMLElement>();
  for (const element of elements) {
    if (isBackdropElement(element)) continue;

    if (element.hasAttribute("data-putenggame-selectable")) {
      targets.add(element);
      continue;
    }

    const interaction = nearestSourceAncestor(
      element,
      sourceElements,
      isFrameInteraction,
    );
    if (interaction) {
      targets.add(interaction);
      continue;
    }

    if (
      isFrameMedia(element) ||
      isFrameText(element) ||
      !hasSourceChild(element, sourceElements)
    )
      targets.add(element);
  }
  labels.forEach((label) => targets.add(label));
  return [...targets];
}

function wrapButtonLabelsForPicking(root: HTMLElement): HTMLSpanElement[] {
  const buttons: HTMLElement[] = [];
  const visit = (container: Document | ShadowRoot | HTMLElement) => {
    for (const element of Array.from(
      container.querySelectorAll<HTMLElement>("*"),
    )) {
      if (
        element.hasAttribute(PLAYABLE_SOURCE_ATTRIBUTE) &&
        (element.tagName.toLowerCase() === "button" ||
          element.getAttribute("role") === "button") &&
        !element.querySelector("[data-putenggame-button-label]")
      )
        buttons.push(element);
      if (element.shadowRoot) visit(element.shadowRoot);
    }
  };
  visit(root);
  return buttons.flatMap((button) => {
    const walker = button.ownerDocument.createTreeWalker(button, 4, {
      acceptNode: (node) =>
        node.textContent?.trim() &&
        !["SCRIPT", "STYLE"].includes(
          node.parentElement?.tagName.toUpperCase() ?? "",
        ) &&
        !node.parentElement?.closest("svg")
          ? 1
          : 2,
    });
    const textNodes: Text[] = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
    return textNodes.map((node) => {
      const label = button.ownerDocument.createElement("span");
      label.dataset.putenggameButtonLabel = "";
      Object.assign(label.style, {
        display: "inline-block",
        transformOrigin: "center",
        verticalAlign: "inherit",
      });
      node.replaceWith(label);
      label.append(node);
      return label;
    });
  });
}

function nearestSourceAncestor(
  element: HTMLElement,
  sourceElements: Set<HTMLElement>,
  predicate: (element: HTMLElement) => boolean,
): HTMLElement | undefined {
  let current: HTMLElement | null = element;
  while (current) {
    if (sourceElements.has(current) && predicate(current)) return current;
    current = current.parentElement;
  }
  return undefined;
}

function isBackdropElement(element: HTMLElement): boolean {
  let current: HTMLElement | null = element;
  while (current) {
    if (current.getAttribute("data-media") === "backdrop") return true;
    current = current.parentElement;
  }
  return false;
}

function isFrameInteraction(element: HTMLElement): boolean {
  const tag = element.tagName.toLowerCase();
  return (
    ["button", "a", "input", "select", "textarea"].includes(tag) ||
    element.getAttribute("role") === "button" ||
    element.hasAttribute("data-qte") ||
    [
      "data-signal",
      "data-press",
      "data-restart",
      "data-continue",
      "data-back",
    ].some((name) => element.hasAttribute(name))
  );
}

function isFrameMedia(element: HTMLElement): boolean {
  return (
    ["img", "video", "picture", "canvas", "svg"].includes(
      element.tagName.toLowerCase(),
    ) || element.hasAttribute("data-media")
  );
}

function isFrameText(element: HTMLElement): boolean {
  return Array.from(element.childNodes).some(
    (child) => child.nodeType === 3 && Boolean(child.textContent?.trim()),
  );
}

function hasSourceChild(
  element: HTMLElement,
  sourceElements: Set<HTMLElement>,
): boolean {
  return Array.from(element.children).some((child) =>
    sourceElements.has(child as HTMLElement),
  );
}

function elementForPick(
  projectRoot: HTMLElement,
  pick: PlayablePickResult,
): HTMLElement | undefined {
  const surface = Array.from(
    projectRoot.querySelectorAll<HTMLElement>("[data-playable-surface]"),
  ).find((candidate) => candidate.dataset.playableSurface === pick.nodeId);
  if (!surface?.shadowRoot) return;
  try {
    const element = surface.shadowRoot.querySelector<HTMLElement>(pick.cssPath);
    return element && element.tagName.toLowerCase() === pick.tag
      ? element
      : undefined;
  } catch {
    return;
  }
}

function updatePlayableButtonText(element: HTMLElement, text: string, preview = false): (() => void) | undefined {
  const textNodes: Text[] = [];
  const visit = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3 && child.textContent?.trim())
        textNodes.push(child as Text);
      else if (child.nodeType === 1) {
        const childElement = child as HTMLElement;
        if (childElement.matches(
          '[aria-hidden="true"], [hidden], [data-putenggame-motion-ui], [data-putenggame-ripple-hint], svg, script, style',
        )) continue;
        visit(child);
      }
    }
  };
  visit(element);
  if (preview) {
    const originals = textNodes.map(node => node.data);
    if (!textNodes.length) {
      const node = element.ownerDocument.createTextNode(text);
      element.append(node);
      return () => node.remove();
    }
    textNodes.forEach((node, index) => { node.data = index ? "" : text; });
    return () => textNodes.forEach((node, index) => { node.data = originals[index]!; });
  }
  if (textNodes[0]) textNodes[0].textContent = text;
  else if (text) element.append(text);
  for (const textNode of textNodes.slice(1)) textNode.remove();
}

function pickForElement(element: HTMLElement): PlayablePickResult | undefined {
  const pick = describePlayablePick(elementPath(element));
  let buttonText: string | undefined;
  let buttonSourceText: string | undefined;
  if (element.tagName.toLowerCase() === "button") {
    const visible: string[] = [];
    const original: string[] = [];
    const walk = (node: Node) => {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === 3) {
          visible.push(child.textContent ?? "");
          original.push(playableOriginalText(child as Text));
        } else if (child.nodeType === 1 &&
          !(child as Element).matches(
            '[aria-hidden="true"], [hidden], [data-putenggame-motion-ui], [data-putenggame-ripple-hint], svg, script, style',
          )) walk(child);
      }
    };
    walk(element);
    buttonText = visible.join("").replace(/\r\n?/g, "\n").trim();
    buttonSourceText = original.join("").replace(/\r\n?/g, "\n").trim();
  }
  const computed = element.ownerDocument.defaultView?.getComputedStyle(element);
  const fontSize = element.style.getPropertyValue(PLAYABLE_TEXT_SIZE).trim();
  const textColor = element.style.getPropertyValue(PLAYABLE_TEXT_COLOR).trim();
  const textStroke = element.style.getPropertyValue(PLAYABLE_TEXT_STROKE).trim();
  const textStrokeColor = element.style
    .getPropertyValue(PLAYABLE_TEXT_STROKE_COLOR)
    .trim();
  const fontFamily = computed?.fontFamily
    .split(",")[0]
    ?.trim()
    .replace(/^['"]|['"]$/g, "");
  const [scaleX, scaleY] = parseScaleAxes(
    element.style.scale || computed?.scale || "1",
  );
  const assetScales = element.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset)
    ? playableButtonAssetScales(element)
    : { x: 100, y: 100 };
  const transformScale =
    (scaleX / (assetScales.x / 100) +
      scaleY / (assetScales.y / 100)) /
    2;
  const origin =
    element.hasAttribute("data-putenggame-button-preset")
      ? { x: 50, y: 50 }
      : parseTransformOrigin(
          computed?.transformOrigin ?? "50% 50%",
          element.offsetWidth,
          element.offsetHeight,
        );
  return pick
    ? {
        ...pick,
        ...(buttonText !== undefined
          ? { text: buttonText, sourceText: buttonSourceText }
          : {}),
        box: selectedBox(element),
        transformScale,
        transformScaleX: scaleX / (assetScales.x / 100),
        transformScaleY: scaleY / (assetScales.y / 100),
        transformRotation: parsePlayableRotation(
          element.style.rotate || computed?.rotate || "none",
        ),
        transformOriginX: origin.x,
        transformOriginY: origin.y,
        ...(fontFamily ? { fontFamily } : {}),
        ...(textColor ? { textColor } : {}),
        ...(textStroke ? { textStroke } : {}),
        ...(textStrokeColor ? { textStrokeColor } : {}),
        ...readTextEffects(element),
        ...(buttonText !== undefined || isFrameText(element) || element.matches('[role="button"]')
          ? { fontSize: fontSize.endsWith("px") ? fontSize : "" }
          : {}),
      }
    : undefined;
}

function interactionForElement(
  element: HTMLElement,
): PlayableInteractionSelection | undefined {
  if (element.hasAttribute("data-putenggame-selectable")) return undefined;
  const appearance = describePlayableAppearanceTarget(elementPath(element));
  if (!appearance) return undefined;
  const target = appearance.element as HTMLElement;
  const computed = getComputedStyle(target);
  const rawDelay =
    target.style.getPropertyValue("--putenggame-appear-at") ||
    computed.getPropertyValue("--putenggame-appear-at") ||
    target.style.getPropertyValue("--delay") ||
    computed.getPropertyValue("--delay") ||
    computed.animationDelay;
  const rawEnd =
    target.style.getPropertyValue("--putenggame-disappear-at") ||
    computed.getPropertyValue("--putenggame-disappear-at");
  return {
    pick: appearance.pick,
    delaySeconds: parseDelaySeconds(rawDelay),
    ...(parseOptionalTimingSeconds(rawEnd) === undefined
      ? {}
      : { endSeconds: parseOptionalTimingSeconds(rawEnd) }),
    inPlace: Boolean(appearance.pick.source),
  };
}

function elementPath(element: HTMLElement): EventTarget[] {
  const path: EventTarget[] = [element];
  let current: Element | null = element;
  while (current) {
    if (current.parentElement) {
      current = current.parentElement;
      path.push(current);
      continue;
    }
    const shadowRoot = current.getRootNode();
    if (!(shadowRoot instanceof ShadowRoot)) break;
    current = shadowRoot.host;
    path.push(current);
  }
  return path;
}

/** Pointer travel, in CSS pixels, before a press becomes a move instead of a click. */
const MOVE_THRESHOLD = 3;

/**
 * The element a drag at the start of `path` moves, with its pick. Inline
 * boxes ignore `translate`, so a press on one moves the box that holds it.
 * A surface's own root and its background stay put.
 */
function movableTarget(
  path: readonly EventTarget[],
  selectable: ReadonlySet<HTMLElement>,
  x: number,
  y: number,
):
  | {
      element: HTMLElement;
      pick: PlayablePickResult;
      part?: "button-label";
    }
  | undefined {
  const label = buttonLabelInPath(path);
  const button = label?.closest<HTMLElement>('button, [role="button"]');
  if (button && selectable.has(button)) {
    const pick = pickForElement(button);
    if (pick?.buttonAssetId)
      return { element: label!, pick, part: "button-label" };
  }
  const element = selectableElementAtPoint(path, selectable, x, y);
  if (!element) return undefined;
  const pick = pickForElement(element);
  if (!pick || pick.mediaSlot === "backdrop") return undefined;
  return { element, pick };
}

function buttonLabelInPath(
  path: readonly EventTarget[],
): HTMLElement | undefined {
  return path.find(
    (target): target is HTMLElement =>
      target instanceof HTMLElement &&
      target.hasAttribute("data-putenggame-button-label"),
  );
}

function buttonLabelPick(label: HTMLElement): PlayablePickResult | undefined {
  const button = label.closest<HTMLElement>('button, [role="button"]');
  const pick = button ? pickForElement(button) : undefined;
  const walker = label.ownerDocument.createTreeWalker(
    label,
    label.ownerDocument.defaultView?.NodeFilter.SHOW_TEXT ?? 4,
  );
  const sourceText: string[] = [];
  while (walker.nextNode())
    sourceText.push(playableOriginalText(walker.currentNode as Text));
  const labelIndex = button
    ? Array.from(
        button.querySelectorAll<HTMLElement>(
          "[data-putenggame-button-label]",
        ),
      ).indexOf(label)
    : -1;
  return pick
    ? {
        ...pick,
        part: "button-label",
        ...(labelIndex >= 0 ? { partId: String(labelIndex) } : {}),
        text: (label.textContent ?? "").replace(/\s+/g, " ").trim(),
        sourceText: sourceText.join("").replace(/\s+/g, " ").trim(),
        box: selectedBox(label),
      }
    : undefined;
}

function selectableElementAtPoint(
  path: readonly EventTarget[],
  selectable: ReadonlySet<HTMLElement>,
  x: number,
  y: number,
): HTMLElement | undefined {
  const explicitlySelectable = [...selectable]
    .filter((element) => {
      if (!element.hasAttribute("data-putenggame-selectable")) return false;
      const box = element.getBoundingClientRect();
      const horizontalPadding = Math.max(0, (14 - box.width) / 2);
      const verticalPadding = Math.max(0, (14 - box.height) / 2);
      return (
        x >= box.left - horizontalPadding &&
        x <= box.right + horizontalPadding &&
        y >= box.top - verticalPadding &&
        y <= box.bottom + verticalPadding
      );
    })
    .sort((first, second) => {
      const firstBox = first.getBoundingClientRect();
      const secondBox = second.getBoundingClientRect();
      return (
        firstBox.width * firstBox.height - secondBox.width * secondBox.height
      );
    })[0];
  if (explicitlySelectable) return explicitlySelectable;

  const direct = path.find(
    (target): target is HTMLElement =>
      target instanceof HTMLElement && selectable.has(target),
  );
  if (direct) return direct;

  return [...selectable]
    .filter((element) => {
      const box = element.getBoundingClientRect();
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    })
    .sort((first, second) => {
      const firstBox = first.getBoundingClientRect();
      const secondBox = second.getBoundingClientRect();
      return (
        firstBox.width * firstBox.height - secondBox.width * secondBox.height
      );
    })[0];
}

/**
 * An animation on the element sets `translate` in place of the element's
 * own, so an offset written to its style would not show. Animations that add
 * to it, like the Project Style's `.rise`, are fine, and transitions end.
 */
function overridesTranslate(element: Element): boolean {
  return element.getAnimations().some((animation) => {
    const effect = animation.effect;
    if (
      "transitionProperty" in animation ||
      !(effect instanceof KeyframeEffect) ||
      effect.composite !== "replace"
    )
      return false;
    return effect.getKeyframes().some((frame) => "translate" in frame);
  });
}

function overridesTransform(element: Element): boolean {
  return element.getAnimations().some((animation) => {
    if (animation.id === PLAYABLE_EDITOR_FEEDBACK_ANIMATION_ID) return false;
    const effect = animation.effect;
    if (
      "transitionProperty" in animation ||
      !(effect instanceof KeyframeEffect) ||
      effect.composite !== "replace"
    )
      return false;
    return effect
      .getKeyframes()
      .some(
        (frame) =>
          "transform" in frame || "scale" in frame || "rotate" in frame,
      );
  });
}

function authoredButtonScale(element: HTMLElement): string {
  if (!element.querySelector("[data-putenggame-button-asset-image]"))
    return element.style.scale;
  const { x, y } = playableButtonAssetScales(element);
  const [scaleX, scaleY] = parseScaleAxes(element.style.scale);
  const baseX = scaleX / (x / 100);
  const baseY = scaleY / (y / 100);
  return Math.abs(baseX - 1) < 0.0001 && Math.abs(baseY - 1) < 0.0001
    ? ""
    : `${baseX} ${baseY}`;
}

function parseScaleAxes(value: string): [number, number] {
  if (!value.trim() || value.trim() === "none") return [1, 1];
  const [x, y = x] = value.trim().split(/\s+/).map(Number);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : [1, 1];
}

/**
 * Elements whose text can be typed over: they hold text of their own and are
 * not form fields. A container whose text all sits in child elements is not
 * one; typing over it would replace the whole layout.
 */
function isTextTarget(target: unknown): boolean {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName.toLowerCase();
  if (
    [
      "input",
      "textarea",
      "select",
      "img",
      "video",
      "audio",
      "canvas",
      "svg",
      "iframe",
    ].includes(tag)
  )
    return false;
  return Array.from(target.childNodes).some(
    (child) => child.nodeType === 3 && Boolean(child.textContent?.trim()),
  );
}

/**
 * The element came from surface HTML and holds only text, so its source can
 * be rewritten directly.
 */
function holdsSourceText(element: Element): boolean {
  let current: Element | null = element;
  while (current && !current.hasAttribute(PLAYABLE_SOURCE_ATTRIBUTE))
    current = current.parentElement;
  return (
    element.hasAttribute(PLAYABLE_SOURCE_ATTRIBUTE) ||
    (element.hasAttribute("data-putenggame-button-label") && current !== null)
  );
}

function waitForBackdrop(root: ShadowRoot): Promise<void> | undefined {
  const media = root.querySelector<HTMLVideoElement | HTMLImageElement>(
    '.backdrop[data-media="backdrop"][data-asset] > :is(video, img)',
  );
  const view = root.ownerDocument.defaultView!;
  if (!media) return;
  const video = media instanceof view.HTMLVideoElement;
  if (video ? media.readyState >= 2 || media.error : media.complete) return;
  const event = video ? "loadeddata" : "load";
  return new Promise((resolve) => {
    const done = () => {
      view.clearTimeout(timer);
      media.removeEventListener(event, done);
      media.removeEventListener("error", done);
      resolve();
    };
    // A broken or unsupported asset must never lock navigation.
    const timer = view.setTimeout(done, 3000);
    media.addEventListener(event, done);
    media.addEventListener("error", done);
  });
}

function videoAtEnd(video: HTMLVideoElement): boolean {
  return video.ended || (Number.isFinite(video.duration) && video.duration > 0 && video.currentTime >= video.duration);
}

export function parseDelaySeconds(value: string): number {
  const match = /(-?(?:\d+\.?\d*|\.\d+))\s*(ms|s)?/i.exec(value.trim());
  if (!match) return 0;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) return 0;
  return Math.max(
    0,
    Math.round(
      (match[2]?.toLowerCase() === "ms" ? amount / 1000 : amount) * 10,
    ) / 10,
  );
}

export function parseOptionalTimingSeconds(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const seconds = parseDelaySeconds(value);
  return seconds <= 3600 ? normalizePlayableEndSeconds(seconds) : undefined;
}

const BLOCKED_PICK_EVENTS = [
  "pointerenter",
  "pointerleave",
  "mousedown",
  "mouseup",
  "dblclick",
  "auxclick",
  "touchstart",
  "touchmove",
  "touchend",
  "wheel",
  "keyup",
  "keypress",
];

function setLayerStyle(layer: HTMLElement, zIndex: number): void {
  layer.style.position = "absolute";
  layer.style.inset = "0";
  layer.style.zIndex = String(zIndex);
}

function globalFontStyleText(family: string | undefined): string {
  return family
    ? `:host, :host *:not(:where(button[style*="font-family:"], button[style*="font-family:"] *)) {
  font-family: ${cssFontFamilyName(family)} !important;
}
:host *::before, :host *::after { font-family: inherit !important; }`
    : "";
}

function isPlayableSurfaceModule(
  value: unknown,
): value is PlayableSurfaceModule {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "mount") === "function"
  );
}
