// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import type { PlayableNodeContext } from "../src/shared/playable-nodes.js";
import { DocumentPlayableSurfaceHost } from "../src/shared/playable-sandbox.js";
import {
  PLAYABLE_MOTION_ATTRIBUTES,
  type PlayableMotionConfig,
} from "../src/shared/playable-motion.js";
import { PLAYABLE_SOURCE_ATTRIBUTE } from "../src/shared/playable-source-locations.js";
import { playablePreset } from "../src/daemon/playable-presets.js";

let host: DocumentPlayableSurfaceHost | undefined;

afterEach(() => {
  host?.destroy();
  host = undefined;
  document.body.replaceChildren();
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

it("runs the Main menu button preset actions without template click handlers", async () => {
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
      html: source.html,
      css: source.css,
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
        hasSave: () => true,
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

  root.querySelector<HTMLButtonElement>("[data-continue]")!.click();
  await vi.waitFor(() => expect(actions).toEqual(["reset", "start", "continue"]));

  root.querySelector<HTMLButtonElement>('[data-signal="story-map"]')!.click();
  await vi.waitFor(() =>
    expect(actions).toEqual(["reset", "start", "continue", "story-map"]),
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
