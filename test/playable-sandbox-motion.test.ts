// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import type { PlayableNodeContext } from "../src/shared/playable-nodes.js";
import { DocumentPlayableSurfaceHost } from "../src/shared/playable-sandbox.js";
import * as sounds from "../src/shared/playable-button-sound.js";
import { createPlayableSettingsService } from "../src/shared/playable-settings.js";
import { MemoryPlayableSaveStore, NodeRuntime } from "../src/shared/playable-runtime.js";
import { createNodeGraphFixture } from "./playable-fixture.js";
import {
  insertPlayableButtonPreset,
  parsePlayableMotionConfig,
  PLAYABLE_MOTION_ATTRIBUTES,
  type PlayableMotionConfig,
} from "../src/shared/playable-motion.js";
import { PLAYABLE_SOURCE_ATTRIBUTE } from "../src/shared/playable-source-locations.js";
import { playablePreset } from "../src/daemon/playable-presets.js";
import { INDUSTRIAL_BUTTON_ART } from "../src/shared/industrial-button-art.generated.js";

let host: DocumentPlayableSurfaceHost | undefined;

afterEach(() => {
  host?.destroy();
  host = undefined;
  document.body.replaceChildren();
});

it("waits only for an available control and plays its saved sound once per press", async () => {
  Object.defineProperty(window, "origin", { configurable: true, value: "null" });
  Object.defineProperty(window, "top", { configurable: true, value: {} });
  const settings = createPlayableSettingsService({ uiSoundVolume: 0.35 });
  const context = {
    assets: { url: () => "" }, state: {} as never, session: {} as never, story: {} as never,
    lifecycle: { signal: new AbortController().signal }, settings,
    navigation: { emit: vi.fn(async () => {}), back: async () => {}, fail: async () => {}, connected: () => true },
  } as Omit<PlayableNodeContext, "root">;
  host = new DocumentPlayableSurfaceHost(document, async () => ({ mount: () => undefined }));
  const surface = { id: "plain", html: '<main data-putenggame-no-input-mode="wait"><video></video></main>', css: "", javascript: "", inputs: [] };
  const plain = await host.mountNode(surface, context);
  const plainRoot = document.querySelector('[data-playable-surface="plain"]')!.shadowRoot!;
  expect(plainRoot.querySelector("[data-putenggame-awaiting-input]")).toBeNull();
  await plain.destroy();

  const config: PlayableMotionConfig = {
    kind: "button-feedback", mode: "visual", duration: 0.1, feedback: "hover-press", buttonSound: "pop",
  };
  const id = "putenggame-button-pop";
  const preset = insertPlayableButtonPreset(
    '<main><button data-signal="other">Other</button></main>', "nodes/sound/index.html", id, "go", "Go", config,
  )!;
  const scene = await host.mountNode({ ...surface, id: "sound", html: preset.html }, context);
  const root = document.querySelector('[data-playable-surface="sound"]')!.shadowRoot!;
  const stage = root.querySelector("main")!;
  const button = root.querySelector<HTMLButtonElement>(`#${id}`)!;
  expect(parsePlayableMotionConfig(button)?.buttonSound).toBe("pop");
  expect(stage.hasAttribute("data-putenggame-awaiting-input")).toBe(true);
  const play = vi.spyOn(sounds, "playButtonSound").mockImplementation(() => {});
  const press = (target: Element) => target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  try {
    press(button);
    button.click();
    expect(play).toHaveBeenCalledExactlyOnceWith("pop", 0.35);
    expect(context.navigation.emit).toHaveBeenCalledExactlyOnceWith("go");
    expect(stage.hasAttribute("data-putenggame-awaiting-input")).toBe(false);
    press(root.querySelector('[data-signal="other"]')!);
    button.disabled = true;
    press(button);
    button.disabled = false;
    settings.set("uiSoundEnabled", false);
    press(button);
    settings.patch({ uiSoundEnabled: true, uiSoundVolume: 0 });
    press(button);
    expect(play).toHaveBeenCalledOnce();
    settings.set("uiSoundVolume", 0.5);
    const target = { kind: "create" as const, id, nodeId: "sound", source: preset.source };
    host.updateMotion({ sequence: 1, target, config: { ...config, buttonSound: "confirm" } });
    button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, repeat: true }));
    expect(play).toHaveBeenCalledTimes(2);
    expect(play).toHaveBeenLastCalledWith("confirm", 0.5);
    host.updateMotion({ sequence: 2, target, config: { ...config, buttonSound: undefined } });
    expect(button.hasAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonSound)).toBe(false);
    press(button);
    await scene.destroy();
    expect(play).toHaveBeenCalledTimes(2);
  } finally {
    play.mockRestore();
  }
});

it("keeps the old scene until the next backdrop is ready without exposing the placeholder", async () => {
  Object.defineProperty(window, "origin", { configurable: true, value: "null" });
  Object.defineProperty(window, "top", { configurable: true, value: {} });
  const video = document.createElement("video");
  Object.defineProperty(video, "readyState", { value: 0, configurable: true });
  const context = {
    assets: { url: () => "" }, state: {} as never, session: {} as never, story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: { emit: async () => {}, back: async () => {}, fail: async () => {}, connected: () => true },
  } as Omit<PlayableNodeContext, "root">;
  host = new DocumentPlayableSurfaceHost(document, async () => ({
    mount: ({ root }: PlayableNodeContext) => { root.querySelector("[data-asset]")?.append(video); },
  }));
  const surface = {
    id: "previous",
    html: '<main class="has-backdrop"><div class="backdrop is-night" data-media="backdrop"></div></main>',
    css: ".backdrop.is-night { background-image: linear-gradient(red, blue); }",
    javascript: "", inputs: [],
  };
  const previous = await host.mountNode(surface, context);
  const placeholder = document.querySelector('[data-playable-surface="previous"]')!.shadowRoot!.querySelector(".backdrop")!;
  expect(getComputedStyle(placeholder).backgroundImage).toContain("gradient");
  let committed = false;
  const next = host.mountNode({
    ...surface, id: "next",
    html: surface.html.replace('data-media="backdrop"', 'data-media="backdrop" data-asset="clip" data-type="video"'),
  }, context).then(() => { committed = true; });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const backdrop = document.querySelector('[data-playable-surface="next"]')!.shadowRoot!.querySelector(".backdrop")!;
  expect(getComputedStyle(backdrop).backgroundImage).not.toContain("gradient");
  expect(committed).toBe(false);
  video.dispatchEvent(new Event("loadeddata"));
  await next;
  expect(committed).toBe(true);
  await previous.destroy();
  expect(video.isConnected).toBe(true);
});

it("does not strand a new scene's buttons when the backdrop image fails to load", async () => {
  Object.defineProperty(window, "origin", { configurable: true, value: "null" });
  Object.defineProperty(window, "top", { configurable: true, value: {} });
  const context = {
    assets: { url: () => "" }, state: {} as never, session: {} as never, story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: { emit: vi.fn(async () => {}), back: async () => {}, fail: async () => {}, connected: () => true },
  } as Omit<PlayableNodeContext, "root">;
  const image = document.createElement("img");
  Object.defineProperty(image, "complete", { value: false });
  host = new DocumentPlayableSurfaceHost(document, async () => ({
    mount: ({ root }: PlayableNodeContext) => { root.querySelector("[data-asset]")?.append(image); },
  }));
  const surface = { id: "previous", html: "<main></main>", css: "", javascript: "", inputs: [] };
  const previous = await host.mountNode(surface, context);
  const next = host.mountNode({
    ...surface, id: "next",
    html: `<main><div class="backdrop" data-media="backdrop" data-asset="photo" data-type="image"></div>
      <button data-signal="next" data-putenggame-button-preset>Next</button></main>`,
  }, context);
  await new Promise((resolve) => setTimeout(resolve, 0));
  image.dispatchEvent(new Event("error"));
  await next;
  await previous.destroy();
  const root = document.querySelector('[data-playable-surface="next"]')!.shadowRoot!;
  root.querySelector("button")!.click();
  expect(context.navigation.emit).toHaveBeenCalledExactlyOnceWith("next");
}, 1500);

it("follows the connected swipe failure exit even in a continue-without-input scene", async () => {
  Object.defineProperty(window, "origin", { configurable: true, value: "null" });
  Object.defineProperty(window, "top", { configurable: true, value: {} });
  const fail = vi.fn(async () => {});
  host = new DocumentPlayableSurfaceHost(document, async () => ({ mount: () => undefined }));
  const html = `<main data-putenggame-no-input-mode="continue" data-putenggame-continue-without-input="true">
    <button data-signal="go" data-putenggame-button-preset data-putenggame-button-theme="industrial"
      data-putenggame-motion="swipe-button" data-putenggame-motion-mode="interactive"
      data-putenggame-motion-duration="1" data-putenggame-motion-interaction="swipe-left"
      data-putenggame-motion-swipe-behavior="two-way" data-putenggame-motion-timeout="wrong">Swipe</button>
  </main>`;
  await host.mountNode({ id: "swipe-exit", html, css: "", javascript: "", inputs: [] }, {
    assets: { url: () => "" }, state: {} as never, session: {} as never, story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: { emit: async () => {}, back: async () => {}, fail, connected: () => true },
  } as Omit<PlayableNodeContext, "root">);
  const button = document.querySelector('[data-playable-surface="swipe-exit"]')!.shadowRoot!.querySelector("button")!;
  button.dispatchEvent(new PointerEvent("pointerdown", { clientX: 10, bubbles: true }));
  button.dispatchEvent(new PointerEvent("pointerup", { clientX: 15, bubbles: true }));
  expect(fail).toHaveBeenCalledExactlyOnceWith("wrong");
});

it("lets authored video clicks reach the scene without opening fullscreen media", async () => {
  Object.defineProperty(window, "origin", {
    configurable: true,
    value: "null",
  });
  Object.defineProperty(window, "top", {
    configurable: true,
    value: {},
  });
  const emit = vi.fn(async () => {});
  host = new DocumentPlayableSurfaceHost(document, async () => ({
    mount: (context: PlayableNodeContext) => {
      context.root.addEventListener("click", () => {
        void context.navigation.emit("next");
      });
    },
  }));
  await host.mountNode(
    {
      id: "video-scene",
      html: `<main><div id="scene-content">Scene stays visible</div><video id="story-video" data-putenggame-asset="story-video" autoplay muted loop playsinline style="position:absolute;left:35cqw;top:30cqh;width:30cqw;max-height:60cqh;object-fit:contain"></video></main>`,
      css: "",
      javascript: "",
      inputs: [],
    },
    {
      assets: { url: () => "blob:story-video" },
      state: {
        get: () => ({}),
        set: async () => {},
        patch: async () => {},
        subscribe: () => () => {},
      },
      session: {
        hasSave: () => false,
        reset: async () => {},
        continue: async () => {},
        save: async () => {},
        restart: async () => {},
      },
      story: { map: () => ({ nodes: [], edges: [] }) },
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit,
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    } as Omit<PlayableNodeContext, "root">,
  );

  const root = document.querySelector<HTMLElement>(
    '[data-playable-surface="video-scene"]',
  )!.shadowRoot!;
  const video = root.querySelector<HTMLVideoElement>("#story-video")!;
  const originalParent = video.parentElement;
  const originalStyle = video.getAttribute("style");

  video.click();
  expect(emit).toHaveBeenCalledWith("next");
  expect(
    document.querySelector("[data-playable-picture-in-picture-fullscreen]"),
  ).toBeNull();
  expect(
    document.querySelector("[data-playable-picture-in-picture-close]"),
  ).toBeNull();
  expect(video.parentElement).toBe(originalParent);
  expect(video.controls).toBe(false);
  expect(video.loop).toBe(true);
  expect(video.getAttribute("style")).toBe(originalStyle);
  expect(root.querySelector("#scene-content")?.textContent).toBe(
    "Scene stays visible",
  );
});

it("reveals generated choices after a local operation without navigating or rebuilding the scene", async () => {
  Object.defineProperty(window, "origin", { configurable: true, value: "null" });
  Object.defineProperty(window, "top", { configurable: true, value: {} });
  const emit = vi.fn(async () => {});
  host = new DocumentPlayableSurfaceHost(document, async () => ({ mount: () => undefined }));
  const html = '<main><video></video>' + ["choose", "inspect"].map((signal) =>
    `<button data-putenggame-story-tree-generated="true" data-putenggame-button-preset data-signal="${signal}">${signal}</button>`).join("") + "</main>";
  await host.mountNode({ id: "inspect", html, css: "", javascript: "", inputs: [] }, {
    assets: { url: () => "" },
    state: { get: () => ({}), set: async () => {}, patch: async () => {}, subscribe: () => () => {} },
    session: { hasSave: () => false, reset: async () => {}, continue: async () => {}, save: async () => {}, restart: async () => {} },
    story: { map: () => ({ nodes: [], edges: [] }) }, lifecycle: { signal: new AbortController().signal },
    navigation: { emit, back: async () => {}, fail: async () => {}, connected: (s) => s === "choose", inScene: (s) => s === "inspect" },
  } as Omit<PlayableNodeContext, "root">);
  const root = document.querySelector<HTMLElement>('[data-playable-surface="inspect"]')!.shadowRoot!;
  const video = root.querySelector("video");
  const local = root.querySelector<HTMLButtonElement>('[data-signal="inspect"]')!;
  const choice = root.querySelector<HTMLButtonElement>('[data-signal="choose"]')!;
  expect(choice.hasAttribute("data-playable-step-hidden")).toBe(true);
  local.click();
  expect(emit).not.toHaveBeenCalled();
  expect(root.querySelector("video")).toBe(video);
  expect(local.hasAttribute("data-playable-step-hidden")).toBe(true);
  expect(choice.hasAttribute("data-playable-step-hidden")).toBe(false);
  choice.click();
  expect(emit).toHaveBeenCalledWith("choose");
});

it("anchors industrial option labels after the chevrons in both button states", async () => {
  Object.defineProperty(window, "origin", { configurable: true, value: "null" });
  Object.defineProperty(window, "top", { configurable: true, value: {} });
  host = new DocumentPlayableSurfaceHost(document, async () => ({ mount: () => undefined }));
  const preset = `data-putenggame-button-preset data-putenggame-button-theme="industrial"
    data-putenggame-motion="button-feedback" data-putenggame-system-art`;
  const option = `${preset} data-putenggame-button-variant="option"`;
  const html = `<main>
    <button ${option} data-signal="short">Stay</button>
    <button ${option} data-signal="long">Leave and talk to the engineer</button>
    <button ${preset} data-signal="click">Next</button>
    <button ${option} data-signal="custom" data-putenggame-button-asset="replacement">Other</button>
  </main>`;
  await host.mountNode({ id: "options", html, css: "", javascript: "", inputs: [] }, {
    assets: { url: () => "blob:replacement" },
    state: { get: () => ({}), set: async () => {}, patch: async () => {}, subscribe: () => () => {} },
    session: { hasSave: () => false, reset: async () => {}, continue: async () => {}, save: async () => {}, restart: async () => {} },
    story: { map: () => ({ nodes: [], edges: [] }) }, lifecycle: { signal: new AbortController().signal },
    navigation: { emit: async () => {}, back: async () => {}, fail: async () => {}, connected: () => true },
  } as Omit<PlayableNodeContext, "root">);
  const root = document.querySelector('[data-playable-surface="options"]')!.shadowRoot!;
  for (const button of root.querySelectorAll("button")) {
    const label = button.querySelector<HTMLElement>("[data-putenggame-button-label]")!;
    if (button.dataset.signal === "click" || button.dataset.signal === "custom") {
      expect(getComputedStyle(label).marginLeft).not.toBe("15.5%");
      expect(getComputedStyle(label).transformOrigin).toBe("center");
      continue;
    }
    for (const event of ["pointerdown", "pointerup"]) {
      button.dispatchEvent(new PointerEvent(event));
      const style = getComputedStyle(label);
      expect(style.marginLeft).toBe("15.5%");
      expect(style.position).toBe("relative");
      expect(style.top).toContain("-1.5%");
      expect(style.marginRight).toBe("auto");
      expect(style.maxWidth).toBe("78.5%");
      expect(style.textAlign).toBe("left");
      expect(style.transformOrigin).toBe("left center");
      expect(getComputedStyle(button).alignItems).toBe("center");
    }
  }
});

it.each([true, false])("keeps menu art opaque and gates Continue with hasSave=%s", async (hasSave) => {
  Object.defineProperty(window, "origin", {
    configurable: true,
    value: "null",
  });
  Object.defineProperty(window, "top", {
    configurable: true,
    value: {},
  });
  host = new DocumentPlayableSurfaceHost(document, async () => ({
    mount: () => undefined,
  }));
  const actions: string[] = [];
  const source = playablePreset("main-menu")!.source("Story");

  await host.mountNode(
    {
      id: "menu",
      html: source.html.replaceAll(
        "data-putenggame-button-preset",
        'data-putenggame-button-preset data-putenggame-button-theme="industrial"',
      ),
      css: '.action[aria-disabled="true"] { opacity: 0.35; } .menu .action { letter-spacing: 0.2em; }',
      javascript: source.javascript,
      inputs: [],
    },
    {
      assets: { url: () => "" },
      state: {
        get: () => ({}),
        set: async () => {},
        patch: async () => {},
        subscribe: () => () => {},
      },
      session: {
        hasSave: () => hasSave,
        reset: async () => { actions.push("reset"); },
        continue: async () => { actions.push("continue"); },
        save: async () => {},
        restart: async () => {},
      },
      story: { map: () => ({ nodes: [], edges: [] }) },
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit: async (signal: string) => { actions.push(signal); },
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    } as Omit<PlayableNodeContext, "root">,
  );

  const surface = document.querySelector<HTMLElement>(
    '[data-playable-surface="menu"]',
  )!;
  const root = surface.shadowRoot!;
  root.querySelector<HTMLButtonElement>('[data-signal="start"]')!.click();
  await vi.waitFor(() => expect(actions).toEqual(["reset", "start"]));

  const resume = root.querySelector<HTMLButtonElement>("[data-continue]")!;
  const start = root.querySelector<HTMLButtonElement>('[data-signal="start"]')!;
  expect(resume.getAttribute("aria-disabled")).toBe(hasSave ? null : "true");
  expect(resume.style.backgroundImage).toBeTruthy();
  expect(resume.style.backgroundImage).toBe(start.style.backgroundImage);
  const label = start.querySelector<HTMLElement>("[data-putenggame-button-label]")!;
  expect(getComputedStyle(start).letterSpacing).toBe("0px");
  expect(getComputedStyle(label).position).toBe("relative");
  expect(getComputedStyle(label).left).toBe("1.3%");
  expect(getComputedStyle(resume.querySelector("small")!).left).toBe(getComputedStyle(label).left);
  if (hasSave) {
    expect(getComputedStyle(resume).color).toBe(getComputedStyle(start).color);
  } else {
    expect(getComputedStyle(resume).opacity).toBe("1");
    expect(getComputedStyle(resume).color).not.toBe(getComputedStyle(start).color);
  }
  const normal = resume.style.backgroundImage;
  resume.dispatchEvent(new PointerEvent("pointerdown"));
  expect(resume.style.backgroundImage !== normal).toBe(hasSave);
  expect(resume.dataset.playableIndustrialFrame).toBe(hasSave ? "pressed" : "default");
  resume.dispatchEvent(new PointerEvent("pointerup"));
  expect(resume.style.backgroundImage === normal).toBe(true);
  expect(resume.dataset.playableIndustrialFrame).toBe("default");
  resume.click();
  const expected = hasSave ? ["reset", "start", "continue"] : ["reset", "start"];
  await vi.waitFor(() => expect(actions).toEqual(expected));

  root.querySelector<HTMLButtonElement>('[data-signal="story-map"]')!.click();
  await vi.waitFor(() =>
    expect(actions).toEqual([...expected, "story-map"]),
  );
});

it("strips legacy button particle effects without replacing the live surface", async () => {
  Object.defineProperty(window, "origin", {
    configurable: true,
    value: "null",
  });
  Object.defineProperty(window, "top", {
    configurable: true,
    value: {},
  });
  host = new DocumentPlayableSurfaceHost(document, async () => ({
    mount: () => undefined,
  }));

  const source = "nodes/start/index.html:1:1";
  await host.mountNode(
    {
      id: "start",
      html: `<main><button id="choice" ${PLAYABLE_SOURCE_ATTRIBUTE}="${source}" ${PLAYABLE_MOTION_ATTRIBUTES.kind}="button-feedback" ${PLAYABLE_MOTION_ATTRIBUTES.mode}="visual" ${PLAYABLE_MOTION_ATTRIBUTES.duration}="0.1" ${PLAYABLE_MOTION_ATTRIBUTES.feedback}="hover-press" data-putenggame-motion-press-effect="green-particle-burst" data-putenggame-motion-effect-color="#00ff00">Continue</button></main>`,
      css: "",
      javascript: "",
      inputs: [],
    },
    {
      assets: { url: () => "" },
      state: {
        get: () => ({}),
        set: async () => {},
        patch: async () => {},
        subscribe: () => () => {},
      },
      session: {
        hasSave: () => false,
        reset: async () => {},
        continue: async () => {},
        save: async () => {},
        restart: async () => {},
      },
      story: { map: () => ({ nodes: [], edges: [] }) },
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit: async () => {},
        fail: async () => {},
        back: async () => {},
        connected: () => false,
      },
    } as Omit<PlayableNodeContext, "root">,
  );

  const surface = document.querySelector<HTMLElement>(
    '[data-playable-surface="start"]',
  )!;
  const button = surface.shadowRoot!.querySelector<HTMLButtonElement>(
    "#choice",
  )!;
  const config: PlayableMotionConfig = {
    kind: "button-feedback",
    mode: "visual",
    duration: 0.1,
    feedback: "hover-press",
  };
  host.updateMotion({
    sequence: 1,
    target: {
      kind: "element",
      pick: {
        nodeId: "start",
        source,
        cssPath: "#choice",
        tag: "button",
        text: "Continue",
        box: { x: 0, y: 0, width: 100, height: 40 },
      },
    },
    config,
  });

  expect(document.querySelector('[data-playable-surface="start"]')).toBe(
    surface,
  );
  expect(surface.shadowRoot!.querySelector("#choice")).toBe(button);
  expect(button.hasAttribute("data-putenggame-motion-press-effect")).toBe(false);
  expect(button.hasAttribute("data-putenggame-motion-effect-color")).toBe(false);
});

it("shows the back preset after the backdrop video ends and returns to the prior scene", async () => {
  Object.defineProperty(window, "origin", {
    configurable: true,
    value: "null",
  });
  Object.defineProperty(window, "top", {
    configurable: true,
    value: {},
  });
  host = new DocumentPlayableSurfaceHost(document, async () => ({
    mount: () => undefined,
  }));
  const back = vi.fn(async () => {});

  await host.mountNode(
    {
      id: "ending",
      html: `<main><div data-media="backdrop"></div><button id="back" data-putenggame-button-preset ${PLAYABLE_MOTION_ATTRIBUTES.buttonAction}="back" ${PLAYABLE_MOTION_ATTRIBUTES.showAfterVideoEnd}>返回</button></main>`,
      css: "",
      javascript: "",
      inputs: [],
    },
    {
      assets: { url: () => "" },
      state: {
        get: () => ({}),
        set: async () => {},
        patch: async () => {},
        subscribe: () => () => {},
      },
      session: {
        hasSave: () => false,
        reset: async () => {},
        continue: async () => {},
        save: async () => {},
        restart: async () => {},
      },
      story: { map: () => ({ nodes: [], edges: [] }) },
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit: async () => {},
        fail: async () => {},
        back,
        connected: () => false,
      },
    } as Omit<PlayableNodeContext, "root">,
  );

  const surface = document.querySelector<HTMLElement>(
    '[data-playable-surface="ending"]',
  )!;
  const button = surface.shadowRoot!.querySelector<HTMLButtonElement>("#back")!;
  expect(button.hasAttribute("data-playable-timing-hidden")).toBe(true);

  const backdrop = surface.shadowRoot!.querySelector<HTMLElement>(
    '[data-media="backdrop"]',
  )!;
  const video = document.createElement("video");
  backdrop.append(video);
  await new Promise((resolve) => setTimeout(resolve, 0));

  let currentTime = 0;
  Object.defineProperty(video, "duration", { configurable: true, value: 10 });
  Object.defineProperty(video, "currentTime", {
    configurable: true,
    get: () => currentTime,
  });

  video.dispatchEvent(new Event("timeupdate"));
  expect(button.hasAttribute("data-playable-timing-hidden")).toBe(true);
  expect(back).not.toHaveBeenCalled();

  currentTime = 10;
  video.dispatchEvent(new Event("timeupdate"));
  expect(button.hasAttribute("data-playable-timing-hidden")).toBe(false);
  button.click();
  await Promise.resolve();
  expect(back).toHaveBeenCalledOnce();
});

it("unlocks downstream choices when a timed in-scene interaction times out without a failure exit, and resumes wait mode for manual interaction presets", async () => {
  Object.defineProperty(window, "origin", { configurable: true, value: "null" });
  Object.defineProperty(window, "top", { configurable: true, value: {} });
  let now = 0;
  vi.spyOn(window.performance, "now").mockImplementation(() => now);
  const rafQueue: Array<(t: number) => void> = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    rafQueue.push(cb);
    return rafQueue.length;
  });

  const emit = vi.fn(async () => {});
  const fail = vi.fn(async () => {});
  host = new DocumentPlayableSurfaceHost(document, async () => ({ mount: () => undefined }));

  const timed = insertPlayableButtonPreset(
    '<main data-putenggame-no-input-mode="wait"></main>',
    "nodes/timed/index.html",
    "putenggame-button-lock",
    "unlock",
    "2秒内双击开锁",
    {
      kind: "countdown",
      mode: "interactive",
      duration: 2,
      timeoutDuration: 2,
      interaction: "double-click",
      signal: "unlock",
    },
  )!.html.replace("<button ", '<button data-putenggame-story-tree-generated="true" ');
  const html = timed.replace(
    "</main>",
    '<button data-putenggame-story-tree-generated="true" data-putenggame-button-preset data-signal="choose">Choose</button></main>',
  );
  await host.mountNode(
    { id: "timed", html, css: "", javascript: "", inputs: [] },
    {
      assets: { url: () => "" },
      state: { get: () => ({}), set: async () => {}, patch: async () => {}, subscribe: () => () => {} },
      session: { hasSave: () => false, reset: async () => {}, continue: async () => {}, save: async () => {}, restart: async () => {} },
      story: { map: () => ({ nodes: [], edges: [] }) },
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit,
        back: async () => {},
        fail,
        connected: (signal) => signal === "choose",
        inScene: (signal) => signal === "unlock",
      },
    } as Omit<PlayableNodeContext, "root">,
  );
  const timedRoot = document.querySelector<HTMLElement>('[data-playable-surface="timed"]')!.shadowRoot!;
  const choice = timedRoot.querySelector<HTMLButtonElement>('[data-signal="choose"]')!;
  expect(choice.hasAttribute("data-playable-step-hidden")).toBe(true);

  now = 2500;
  for (const cb of rafQueue.splice(0, rafQueue.length)) cb(now);
  await Promise.resolve();
  expect(choice.hasAttribute("data-playable-step-hidden")).toBe(false);
  expect(fail).not.toHaveBeenCalled();

  const manualHtml = insertPlayableButtonPreset(
    '<main data-putenggame-no-input-mode="wait"></main>',
    "nodes/manual/index.html",
    "putenggame-button-tap",
    "tap",
    "Tap",
  )!.html;
  await host.mountNode(
    { id: "manual", html: manualHtml, css: "", javascript: "", inputs: [] },
    {
      assets: { url: () => "" },
      state: { get: () => ({}), set: async () => {}, patch: async () => {}, subscribe: () => () => {} },
      session: { hasSave: () => false, reset: async () => {}, continue: async () => {}, save: async () => {}, restart: async () => {} },
      story: { map: () => ({ nodes: [], edges: [] }) },
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit,
        back: async () => {},
        fail,
        connected: () => false,
        inScene: (signal) => signal === "tap",
      },
    } as Omit<PlayableNodeContext, "root">,
  );
  const manualRoot = document.querySelector<HTMLElement>('[data-playable-surface="manual"]')!.shadowRoot!;
  const stage = manualRoot.querySelector("main")!;
  expect(stage.hasAttribute("data-putenggame-awaiting-input")).toBe(true);
  manualRoot.querySelector<HTMLButtonElement>("button")!.click();
  await Promise.resolve();
  expect(stage.hasAttribute("data-putenggame-awaiting-input")).toBe(false);
  expect(emit).not.toHaveBeenCalled();

  // P1 #3: timed in-scene control WITH a connected failure exit in wait mode pauses its timeout until player acts.
  const timedWithFail = insertPlayableButtonPreset(
    '<main data-putenggame-no-input-mode="wait"></main>',
    "nodes/timed-fail/index.html",
    "putenggame-button-lock-fail",
    "unlock",
    "2秒内双击开锁",
    {
      kind: "countdown",
      mode: "interactive",
      duration: 2,
      timeoutDuration: 2,
      interaction: "double-click",
      signal: "unlock",
      timeoutSignal: "unlock-failure",
    },
  )!.html.replace("<button ", '<button data-putenggame-story-tree-generated="true" ');
  await host.mountNode(
    {
      id: "timed-fail",
      html: timedWithFail.replace(
        "</main>",
        '<button data-putenggame-story-tree-generated="true" data-putenggame-button-preset data-signal="choose">Choose</button></main>',
      ),
      css: "",
      javascript: "",
      inputs: [],
    },
    {
      assets: { url: () => "" },
      state: { get: () => ({}), set: async () => {}, patch: async () => {}, subscribe: () => () => {} },
      session: { hasSave: () => false, reset: async () => {}, continue: async () => {}, save: async () => {}, restart: async () => {} },
      story: { map: () => ({ nodes: [], edges: [] }) },
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit,
        back: async () => {},
        fail,
        connected: (signal) => signal === "choose" || signal === "unlock-failure",
        inScene: (signal) => signal === "unlock",
      },
    } as Omit<PlayableNodeContext, "root">,
  );
  const waitFailRoot = document.querySelector<HTMLElement>('[data-playable-surface="timed-fail"]')!.shadowRoot!;
  const waitFailChoice = waitFailRoot.querySelector<HTMLButtonElement>('[data-signal="choose"]')!;
  now = 5000;
  for (const cb of rafQueue.splice(0, rafQueue.length)) cb(now);
  await Promise.resolve();
  expect(fail).not.toHaveBeenCalled();
  expect(waitFailChoice.hasAttribute("data-playable-step-hidden")).toBe(true);
  waitFailRoot.querySelector<HTMLButtonElement>('[data-signal="unlock"]')!.dispatchEvent(
    new MouseEvent("dblclick", { bubbles: true, cancelable: true }),
  );
  await Promise.resolve();
  expect(waitFailChoice.hasAttribute("data-playable-step-hidden")).toBe(false);
  expect(waitFailRoot.querySelector("main")!.hasAttribute("data-putenggame-awaiting-input")).toBe(false);

  // P1 #2: wait-mode timed in-scene hold control (1s duration, 2s timeout) works after 10s wait and fails if timed out after hold start.
  const holdInSceneHtml = insertPlayableButtonPreset(
    '<main data-putenggame-no-input-mode="wait"></main>',
    "nodes/hold-wait/index.html",
    "putenggame-button-hold-wait",
    "unlock",
    "长按蓄力",
    {
      kind: "hold-charge",
      mode: "interactive",
      duration: 1,
      timeoutDuration: 2,
      interaction: "hold",
      signal: "unlock",
      timeoutSignal: "unlock-failure",
    },
  )!.html.replace("<button ", '<button data-putenggame-story-tree-generated="true" ');
  await host.mountNode(
    {
      id: "hold-wait",
      html: holdInSceneHtml.replace(
        "</main>",
        '<button data-putenggame-story-tree-generated="true" data-putenggame-button-preset data-signal="choose">Choose</button></main>',
      ),
      css: "",
      javascript: "",
      inputs: [],
    },
    {
      assets: { url: () => "" },
      state: { get: () => ({}), set: async () => {}, patch: async () => {}, subscribe: () => () => {} },
      session: { hasSave: () => false, reset: async () => {}, continue: async () => {}, save: async () => {}, restart: async () => {} },
      story: { map: () => ({ nodes: [], edges: [] }) },
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit,
        back: async () => {},
        fail,
        connected: (signal) => signal === "choose" || signal === "unlock-failure",
        inScene: (signal) => signal === "unlock",
      },
    } as Omit<PlayableNodeContext, "root">,
  );
  const holdRoot = document.querySelector<HTMLElement>('[data-playable-surface="hold-wait"]')!.shadowRoot!;
  const holdBtn = holdRoot.querySelector<HTMLButtonElement>('[data-signal="unlock"]')!;
  const holdChoice = holdRoot.querySelector<HTMLButtonElement>('[data-signal="choose"]')!;
  now = 10_000;
  for (const cb of rafQueue.splice(0, rafQueue.length)) cb(now);
  expect(fail).not.toHaveBeenCalled();
  expect(holdChoice.hasAttribute("data-playable-step-hidden")).toBe(true);

  holdBtn.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true, composed: true }));
  now = 11_100;
  for (const cb of rafQueue.splice(0, rafQueue.length)) cb(now);
  await Promise.resolve();
  expect(fail).not.toHaveBeenCalled();
  expect(holdChoice.hasAttribute("data-playable-step-hidden")).toBe(false);

  // If the player releases early after starting the hold and lets timeout expire, fail() fires cleanly.
  const holdFailHtml = holdInSceneHtml;
  now = 0;
  rafQueue.length = 0;
  fail.mockClear();
  await host.mountNode(
    {
      id: "hold-wait-fail",
      html: holdFailHtml,
      css: "",
      javascript: "",
      inputs: [],
    },
    {
      assets: { url: () => "" },
      state: { get: () => ({}), set: async () => {}, patch: async () => {}, subscribe: () => () => {} },
      session: { hasSave: () => false, reset: async () => {}, continue: async () => {}, save: async () => {}, restart: async () => {} },
      story: { map: () => ({ nodes: [], edges: [] }) },
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit,
        back: async () => {},
        fail,
        connected: (signal) => signal === "unlock-failure",
        inScene: (signal) => signal === "unlock",
      },
    } as Omit<PlayableNodeContext, "root">,
  );
  const holdFailBtn = document
    .querySelector<HTMLElement>('[data-playable-surface="hold-wait-fail"]')!
    .shadowRoot!.querySelector<HTMLButtonElement>('[data-signal="unlock"]')!;
  now = 10_000;
  for (const cb of rafQueue.splice(0, rafQueue.length)) cb(now);
  expect(fail).not.toHaveBeenCalled();
  holdFailBtn.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true, composed: true }));
  now = 10_200;
  for (const cb of rafQueue.splice(0, rafQueue.length)) cb(now);
  holdFailBtn.dispatchEvent(new Event("pointerup", { bubbles: true, cancelable: true, composed: true }));
  now = 12_500;
  for (const cb of rafQueue.splice(0, rafQueue.length)) cb(now);
  await Promise.resolve();
  expect(fail).toHaveBeenCalledWith("unlock-failure");
});

it("allows clicking an in-scene Choice preset option without locking remaining exit options", async () => {
  Object.defineProperty(window, "origin", { configurable: true, value: "null" });
  Object.defineProperty(window, "top", { configurable: true, value: {} });
  const choicePreset = playablePreset("choice")!.source("Choice Scene");
  const emit = vi.fn(async () => {});
  const body = choicePreset.javascript
    .replace(/^import .*$/m, "")
    .replace("export function mount(context)", "function mount(context)") + "\nreturn { mount };";
  const loader = new Function("showBackdrop", body) as (
    showBackdrop: () => { cleanup: () => void },
  ) => { mount: (ctx: PlayableNodeContext) => () => void };
  const choiceHost = new DocumentPlayableSurfaceHost(document, async () =>
    loader(() => ({ cleanup: () => {} })),
  );
  host = choiceHost;
  await choiceHost.mountNode(
    { id: "choice-in-scene", html: choicePreset.html, css: choicePreset.css, javascript: choicePreset.javascript, inputs: [] },
    {
      assets: { url: () => "" },
      state: { get: () => ({}), set: async () => {}, patch: async () => {}, subscribe: () => () => {} },
      session: { hasSave: () => false, reset: async () => {}, continue: async () => {}, save: async () => {}, restart: async () => {} },
      story: { map: () => ({ nodes: [], edges: [] }) },
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit,
        back: async () => {},
        fail: async () => {},
        connected: (signal) => signal === "option-b",
        inScene: (signal) => signal === "option-a",
      },
    } as Omit<PlayableNodeContext, "root">,
  );
  const root = document.querySelector<HTMLElement>('[data-playable-surface="choice-in-scene"]')!.shadowRoot!;
  root.querySelector<HTMLButtonElement>('[data-signal="option-a"]')!.click();
  await Promise.resolve();
  expect(emit).not.toHaveBeenCalled();
  expect(root.querySelector(".choices")!.classList.contains("is-made")).toBe(false);

  root.querySelector<HTMLButtonElement>('[data-signal="option-b"]')!.click();
  await Promise.resolve();
  expect(emit).toHaveBeenCalledWith("option-b");
  expect(root.querySelector(".choices")!.classList.contains("is-made")).toBe(true);

  // Legacy already-saved Choice script (adds .is-made unconditionally) must also remain unlocked for option-b.
  const legacyLoader = new Function(
    "showBackdrop",
    `function mount(context) {
      const choices = context.root.querySelector(".choices");
      const options = [...context.root.querySelectorAll("[data-signal]")];
      const choose = (option) => {
        if (choices.classList.contains("is-made")) return;
        choices.classList.add("is-made");
        option.classList.add("is-picked");
        void context.navigation.emit(option.dataset.signal);
      };
      for (const option of options) option.addEventListener("click", (e) => choose(e.currentTarget));
      return () => {};
    }\nreturn { mount };`,
  ) as (showBackdrop: () => { cleanup: () => void }) => { mount: (ctx: PlayableNodeContext) => () => void };
  const legacyEmit = vi.fn(async () => {});
  const legacyHost = new DocumentPlayableSurfaceHost(document, async () =>
    legacyLoader(() => ({ cleanup: () => {} })),
  );
  host = legacyHost;
  await legacyHost.mountNode(
    { id: "choice-legacy", html: choicePreset.html, css: choicePreset.css, javascript: "", inputs: [] },
    {
      assets: { url: () => "" },
      state: { get: () => ({}), set: async () => {}, patch: async () => {}, subscribe: () => () => {} },
      session: { hasSave: () => false, reset: async () => {}, continue: async () => {}, save: async () => {}, restart: async () => {} },
      story: { map: () => ({ nodes: [], edges: [] }) },
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit: legacyEmit,
        back: async () => {},
        fail: async () => {},
        connected: (signal) => signal === "option-b",
        inScene: (signal) => signal === "option-a",
      },
    } as Omit<PlayableNodeContext, "root">,
  );
  const legacyRoot = document.querySelector<HTMLElement>('[data-playable-surface="choice-legacy"]')!.shadowRoot!;
  legacyRoot.querySelector<HTMLButtonElement>('[data-signal="option-a"]')!.click();
  await Promise.resolve();
  expect(legacyEmit).not.toHaveBeenCalled();
  expect(legacyRoot.querySelector(".choices")!.classList.contains("is-made")).toBe(false);
  legacyRoot.querySelector<HTMLButtonElement>('[data-signal="option-b"]')!.click();
  await Promise.resolve();
  expect(legacyEmit).toHaveBeenCalledWith("option-b");
  expect(legacyRoot.querySelector(".choices")!.classList.contains("is-made")).toBe(true);
});

it("replaces an existing button with one pulsing frame, even while waiting for input", async () => {
  Object.defineProperty(window, "origin", { configurable: true, value: "null" });
  Object.defineProperty(window, "top", { configurable: true, value: {} });
  const emit = vi.fn(async () => {});
  host = new DocumentPlayableSurfaceHost(document, async () => ({ mount: () => undefined }));
  const target = { kind: "create" as const, id: "choice", nodeId: "scene", source: "nodes/scene/index.html:1:7" };
  const html = `<main data-putenggame-no-input-mode="continue"><button id="choice" data-signal="next" data-putenggame-button-preset
    data-putenggame-button-theme="industrial" data-putenggame-button-variant="option"
    data-putenggame-motion="button-feedback" data-putenggame-system-art>Continue</button></main>`;
  await host.mountNode({ id: "scene", html, css: "", javascript: "", inputs: [] }, {
    assets: { url: () => "" }, state: {} as never, session: {} as never, story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: { emit, back: async () => {}, fail: async () => {}, connected: () => true },
  } as Omit<PlayableNodeContext, "root">);
  const root = document.querySelector('[data-playable-surface="scene"]')!.shadowRoot!;
  const button = root.querySelector("button")!;
  const config: PlayableMotionConfig = {
    kind: "button-feedback", mode: "visual", duration: 0.1, buttonTheme: "industrial",
    buttonVariant: "prompt", feedback: "idle-pulse-hover-press",
  };
  const apply = () => host!.updateMotion({ sequence: 1, target, config, applyButtonPreset: true });
  apply();
  apply();
  const frame = button.querySelector("[data-putenggame-industrial-prompt]")!;
  expect(button.querySelectorAll("img")).toHaveLength(1);
  expect(button.style.backgroundImage.includes(INDUSTRIAL_BUTTON_ART.promptIndicator)).toBe(true);
  expect(button.textContent).toBe("Continue");
  const pulse = { playState: "running", effect: { target: frame }, pause: vi.fn(), play: vi.fn() };
  const other = { ...pulse, effect: { target: button }, pause: vi.fn() };
  Object.defineProperty(root, "getAnimations", { value: () => [pulse, other], configurable: true });
  host.controlMedia({ command: "no-input-mode", nodeId: "scene", mode: "wait" });
  expect(pulse.pause).not.toHaveBeenCalled();
  expect(other.pause).toHaveBeenCalledOnce();
  button.click();
  expect(button.contains(frame)).toBe(false);
  expect(emit).toHaveBeenCalledWith("next");
  apply();
  host.updateMotion({ sequence: 2, target, config: { ...config, buttonVariant: "option", feedback: "hover-press" } });
  expect(button.querySelector("[data-putenggame-industrial-prompt]")).toBeNull();
  expect(button.style.backgroundImage.includes(INDUSTRIAL_BUTTON_ART.optionDefault)).toBe(true);
});

it.each(["replace", "push", "direct", "continue"] as const)(
  "plays a branch to the end and holds the previous timed choices until reselected (%s)",
  async (mode) => {
    Object.defineProperty(window, "origin", { configurable: true, value: "null" });
    Object.defineProperty(window, "top", { configurable: true, value: {} });
    const graph = createNodeGraphFixture();
    graph.edges = graph.edges.filter((edge) => edge.source.nodeId === "menu");
    graph.edges[0]!.mode = mode === "push" ? "push" : "replace";
    const surface = (id: string, buttons: string) => ({
      id, javascript: "", css: "", inputs: [],
      html: `<main data-putenggame-no-input-mode="wait">
        <div data-media="backdrop" data-asset="clip" data-type="video"></div>
        ${buttons}</main>`,
    });
    const menu = surface("menu", ["start", "inspect"].map((signal) =>
      `<button data-signal="${signal}" data-putenggame-button-preset
        style="--putenggame-appear-at:79s;--putenggame-disappear-at:82s">${signal}</button>`,
    ).join(""));
    const lobby = surface("lobby", `<button data-putenggame-button-preset
      style="--putenggame-appear-at:52s;--putenggame-disappear-at:55s"
      data-putenggame-button-action="back" data-putenggame-show-after-video-end>Back</button>`);
    const archive = surface("archive", "");
    let session: PlayableNodeContext["session"];
    host = new DocumentPlayableSurfaceHost(document, async () => ({
      mount: (context: PlayableNodeContext) => {
        session = context.session;
        const video = document.createElement("video");
        let paused = false;
        Object.defineProperties(video, {
          currentTime: { value: 0, writable: true },
          duration: { value: 83 },
          paused: { get: () => paused },
          pause: { value: () => { paused = true; } },
          play: { value: async () => { paused = false; video.dispatchEvent(new Event("play")); } },
        });
        context.root.querySelector("[data-media]")!.append(video);
      },
    }));
    const options = {
      graph, compiled: { version: 1 as const, nodes: { menu, lobby, archive } },
      graphSignature: "timed-choice", surfaceHost: host, assetUrls: {},
      saveStore: new MemoryPlayableSaveStore(),
    };
    let runtime = new NodeRuntime({ ...options, startNodeId: mode === "direct" ? "lobby" : "menu" });
    const scene = (id: string) => document.querySelector(`[data-playable-surface="${id}"]`)!.shadowRoot!;
    const entered = async (id: string) => vi.waitFor(() => {
      expect(runtime.snapshot()).toMatchObject({ currentNodeId: id, status: "running", errors: [] });
    });
    try {
      await runtime.start();
      if (mode !== "direct") host.controlMedia({ command: "seek", time: 80.5 });
      for (let attempt = 0; attempt < 2; attempt++) {
        if (mode !== "direct" || attempt > 0)
          scene("menu").querySelector<HTMLButtonElement>('[data-signal="start"]')!.click();
        await entered("lobby");
        if (mode === "continue" && attempt === 0) {
          await runtime.dispose();
          runtime = new NodeRuntime(options);
          await runtime.start();
          await session!.continue();
          await entered("lobby");
        }
        const video = scene("lobby").querySelector("video")!;
        const back = scene("lobby").querySelector("button")!;
        expect(video.paused).toBe(false);
        expect(back.hasAttribute("data-playable-timing-hidden")).toBe(true);
        host.controlMedia({ command: "seek", time: 54 });
        expect(back.hasAttribute("data-playable-timing-hidden")).toBe(true);
        expect(video.paused).toBe(false);
        video.currentTime = video.duration;
        video.dispatchEvent(new Event("ended"));
        expect(back.hasAttribute("data-playable-timing-hidden")).toBe(false);
        host.controlMedia({ command: "seek", time: 54 });
        expect(back.hasAttribute("data-playable-timing-hidden")).toBe(true);
        host.controlMedia({ command: "seek", time: video.duration });
        expect(back.hasAttribute("data-playable-timing-hidden")).toBe(false);
        back.click();
        await entered("menu");
        const restored = scene("menu").querySelector("video")!;
        expect(restored.currentTime).toBe(mode === "direct" ? 79 : 80.5);
        expect(restored.paused).toBe(true);
        const listener = vi.fn();
        host.setMediaStateListener(listener);
        expect(listener).toHaveBeenLastCalledWith(
          expect.objectContaining({ awaitingChoice: true }),
          restored,
        );
        host.controlMedia({ command: "seek", time: 0 });
        host.controlMedia({ command: "play" });
        expect(restored.currentTime).toBe(mode === "direct" ? 79 : 80.5);
        expect(restored.paused).toBe(true);
        // A rejected autoplay can retry muted after the host has already paused it.
        await restored.play();
        expect(restored.paused).toBe(true);
        host.setPlayerPaused(true);
        host.setPlayerPaused(false);
        expect(restored.paused).toBe(true);
        expect(scene("menu").querySelectorAll("button:not([data-playable-timing-hidden])")).toHaveLength(2);
        expect(runtime.snapshot().backStack).toEqual([]);
      }
      scene("menu").querySelector<HTMLButtonElement>('[data-signal="inspect"]')!.click();
      await entered("archive");
      expect(await options.saveStore.load()).not.toHaveProperty("branchChoice");
    } finally {
      await runtime.dispose();
    }
  },
);

it.each(["wait", "continue"])("expires each timed choice without hiding the open-ended choice (%s)", async (mode) => {
  Object.defineProperty(window, "origin", { configurable: true, value: "null" });
  Object.defineProperty(window, "top", { configurable: true, value: {} });
  const emit = vi.fn(async () => {});
  const video = document.createElement("video");
  let paused = false;
  Object.defineProperties(video, {
    currentTime: { value: 0, writable: true },
    duration: { value: 10 },
    paused: { get: () => paused },
    pause: { value: () => { paused = true; } },
    play: { value: async () => {
      if (video.currentTime >= video.duration) video.currentTime = 0;
      paused = false;
    } },
  });
  host = new DocumentPlayableSurfaceHost(document, async () => ({
    mount: ({ root }: PlayableNodeContext) => { root.querySelector("[data-media]")!.append(video); },
  }));
  const html = `<main data-putenggame-no-input-mode="${mode}">
    <div data-media="backdrop" data-type="video"></div>
    <button data-signal="stay" data-putenggame-button-preset>Stay</button>
    <button data-signal="open" data-putenggame-button-preset style="--putenggame-appear-at:4s;--putenggame-disappear-at:0s">Open</button>
    <button data-signal="first" data-putenggame-button-preset style="--putenggame-appear-at:2s;--putenggame-disappear-at:5s">First</button>
    <button data-signal="second" data-putenggame-button-preset style="--putenggame-appear-at:4s;--putenggame-disappear-at:8s">Second</button>
  </main>`;
  await host.mountNode({ id: "choices", html, css: "", javascript: "", inputs: [] }, {
    assets: { url: () => "" }, state: {} as never, session: {} as never, story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: { emit, back: async () => {}, fail: async () => {}, connected: () => true },
  } as Omit<PlayableNodeContext, "root">);
  const root = document.querySelector('[data-playable-surface="choices"]')!.shadowRoot!;
  const visible = () => Array.from(root.querySelectorAll("button:not([data-playable-timing-hidden])"), b => b.textContent);
  expect(visible()).toEqual(["Stay"]);
  for (const [time, choices] of [
    [2, ["Stay", "First"]],
    [4, ["Stay", "Open", "First", "Second"]],
    [5, ["Stay", "Open", "Second"]],
    [8, ["Stay", "Open"]],
  ] as const) {
    expect(video.paused).toBe(false);
    video.currentTime = time;
    video.dispatchEvent(new Event("timeupdate"));
    expect(visible()).toEqual(choices);
  }
  expect(video.paused).toBe(mode === "wait");
  host.controlMedia({ command: "seek", time: 4 });
  expect(visible()).toEqual(["Stay", "Open", "First", "Second"]);
  expect(video.paused).toBe(false);
  video.currentTime = video.duration;
  video.dispatchEvent(new Event("ended"));
  expect(visible()).toEqual(["Stay", "Open"]);
  expect(emit).not.toHaveBeenCalled();
  const stay = root.querySelector<HTMLButtonElement>('[data-signal="stay"]')!;
  stay.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  expect(video.currentTime).toBe(video.duration);
  stay.click();
  expect(emit).toHaveBeenCalledExactlyOnceWith("stay");
});

it.each([false, true])("lets a waiting video reach its timed swipe (has deadline: %s)", async (hasDeadline) => {
  Object.defineProperty(window, "origin", { configurable: true, value: "null" });
  Object.defineProperty(window, "top", { configurable: true, value: {} });
  const pause = vi.fn();
  const play = vi.fn(async () => {});
  const fail = vi.fn(async () => {});
  host = new DocumentPlayableSurfaceHost(document, async () => ({
    mount: ({ root }: PlayableNodeContext) => {
      const video = document.createElement("video");
      Object.defineProperties(video, {
        currentTime: { value: 0, writable: true },
        duration: { value: 96 },
        paused: { get: () => pause.mock.calls.length > play.mock.calls.length },
        pause: { value: pause },
        play: { value: play },
      });
      root.querySelector("[data-media]")!.append(video);
    },
  }));
  const html = `<main data-putenggame-no-input-mode="wait">
    <div data-media="backdrop" data-type="video"></div>
    <button data-signal="go" data-putenggame-button-preset data-putenggame-button-theme="industrial"
      style="--putenggame-appear-at: 93s; ${hasDeadline ? "--putenggame-disappear-at: 96s" : ""}"
      data-putenggame-motion="swipe-button" data-putenggame-motion-mode="interactive"
      data-putenggame-motion-duration="1" data-putenggame-motion-interaction="swipe-left"
      data-putenggame-motion-timeout-duration="3" data-putenggame-motion-timeout="wrong">Swipe</button>
    </main>`;
  await host.mountNode({ id: "timed-swipe", html, css: "", javascript: "", inputs: [] }, {
    assets: { url: () => "" },
    state: {} as never, session: {} as never, story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: { emit: async () => {}, back: async () => {}, fail, connected: () => true },
  } as Omit<PlayableNodeContext, "root">);
  const root = document.querySelector('[data-playable-surface="timed-swipe"]')!.shadowRoot!;
  const button = root.querySelector("button")!;
  const stage = root.querySelector("main")!;
  const rail = button.querySelector<HTMLElement>("[data-putenggame-swipe-rail]")!;
  const thumb = button.querySelector<HTMLElement>("[data-putenggame-swipe-thumb]")!;
  expect(pause).not.toHaveBeenCalled();
  expect(rail.style.visibility).not.toBe("visible");
  expect(thumb.style.visibility).not.toBe("visible");
  for (const time of [11, 92.99, 93, 95.99, 96, 94, 11]) {
    host.controlMedia({ command: "seek", time });
    const inWindow = time >= 93 && (!hasDeadline || time < 96);
    expect(button.hasAttribute("data-playable-timing-hidden")).toBe(!inWindow);
    expect(stage.hasAttribute("data-putenggame-awaiting-input")).toBe(!hasDeadline && inWindow);
  }
  expect(fail).not.toHaveBeenCalled();
  host.controlMedia({ command: "seek", time: 93 });
  if (hasDeadline) {
    const video = root.querySelector("video")!;
    const fill = rail.querySelector<HTMLElement>("[data-putenggame-swipe-fill]")!;
    vi.spyOn(rail, "getBoundingClientRect").mockReturnValue({ width: 400 } as DOMRect);
    button.dispatchEvent(new PointerEvent("pointerdown", { clientX: 400 }));
    button.dispatchEvent(new PointerEvent("pointermove", { clientX: 224 }));
    expect(thumb.style.left).toBe("50%");
    expect(fill.style.clipPath).toBe("inset(0 0 0 50%)");
    video.currentTime = 96;
    video.dispatchEvent(new Event("timeupdate"));
    video.dispatchEvent(new Event("ended"));
    expect(fail).toHaveBeenCalledExactlyOnceWith("wrong");
    expect(thumb.style.left).toBe("94%");
    expect(fill.style.clipPath).toBe("inset(0 0 0 100%)");
    expect(button.hasAttribute("data-playable-timing-hidden")).toBe(true);
    host.controlMedia({ command: "seek", time: 93 });
    expect(button.hasAttribute("data-playable-timing-hidden")).toBe(false);
    video.currentTime = 96;
    video.dispatchEvent(new Event("timeupdate"));
    expect(fail).toHaveBeenCalledTimes(2);
    expect(pause).not.toHaveBeenCalled();
    return;
  }
  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  expect(stage.hasAttribute("data-putenggame-awaiting-input")).toBe(false);
  host.controlMedia({ command: "seek", time: 94 });
  expect(stage.hasAttribute("data-putenggame-awaiting-input")).toBe(false);
});

it("keeps swipe layers independent through preview image replacement and removal", async () => {
  host = new DocumentPlayableSurfaceHost(document, async () => ({ mount: () => undefined }));
  await host.mountNode({ id: "swipe", html: "<main></main>", css: "", javascript: "", inputs: [] }, {
    assets: { url: (id: string) => `asset:${id}` },
    state: {} as never, session: {} as never, story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: { emit: async () => {}, back: async () => {}, fail: async () => {}, connected: () => true },
  } as Omit<PlayableNodeContext, "root">);
  const target = { kind: "create" as const, id: "swipe-button", nodeId: "swipe", source: "nodes/swipe/index.html:1:1" };
  const config: PlayableMotionConfig = { kind: "swipe-button", mode: "interactive", duration: 1, interaction: "swipe-right" };
  const image = { contentType: "image/png", bytes: new Uint8Array([1]).buffer };
  const update = (extra: Partial<PlayableMotionConfig>, transfers: { swipeAsset?: typeof image; swipeThumbAsset?: typeof image } = {}) =>
    host!.updateMotion({ sequence: 1, target, config: { ...config, ...extra }, ...transfers });
  const button = () => document.querySelector<HTMLElement>('[data-playable-surface="swipe"]')!.shadowRoot!.getElementById("swipe-button")!;
  const rail = () => button().querySelector<HTMLElement>("[data-putenggame-swipe-rail]")!;
  const fill = () => rail().querySelector<HTMLElement>("[data-putenggame-swipe-fill]")!;
  const thumb = () => button().querySelector<HTMLElement>("[data-putenggame-swipe-thumb]")!;
  update({});
  expect(rail().style.borderRadius).toBe("999px");
  expect(thumb().style.borderRadius).toBe("50%");
  expect(thumb().style.left).toBe("12%");
  update({ swipeAssetId: "rail-a" }, { swipeAsset: image });
  const firstRail = rail().style.background;
  expect(firstRail).toContain("blob:");
  expect(thumb().style.borderRadius).toBe("50%");
  update({ swipeAssetId: "rail-b", swipeThumbAssetId: "thumb-a" }, { swipeAsset: image, swipeThumbAsset: image });
  expect(rail().style.background).toContain("blob:");
  expect(rail().style.background).not.toBe(firstRail);
  const firstThumb = thumb().style.background;
  expect(firstThumb).toContain("blob:");
  update({ swipeThumbAssetId: "thumb-a" });
  expect(rail().style.borderRadius).toBe("999px");
  expect(thumb().style.background).toBe(firstThumb);
  update({});
  expect(thumb().style.borderRadius).toBe("50%");
  expect(thumb().style.background).not.toContain("blob:");
  update({ swipeAssetId: "rail-a", swipeThumbAssetId: "thumb-b" });
  expect(rail().style.background).toContain("asset:rail-a");
  expect(thumb().style.background).toContain("asset:thumb-b");
  update({ buttonTheme: "industrial", swipeAssetId: "rail-a", swipeThumbAssetId: "thumb-b" });
  expect(fill().style.background).toContain("asset:rail-a");
  expect(fill().style.clipPath).toBe("inset(0 100% 0 0)");
  expect(thumb().style.background).toContain("asset:thumb-b");
  update({ buttonTheme: "industrial", swipeThumbAssetId: "thumb-b" });
  expect(fill().style.background.includes(INDUSTRIAL_BUTTON_ART.swipeRail)).toBe(true);
  expect(thumb().style.background).toContain("asset:thumb-b");
  update({ buttonTheme: "industrial" });
  expect(thumb().style.background.includes(INDUSTRIAL_BUTTON_ART.swipeThumb)).toBe(true);
});
