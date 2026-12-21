// @vitest-environment happy-dom
import sharp from "sharp";
import { expect, it, vi } from "vitest";
import {
  PLAYABLE_BUTTON_FEEDBACKS,
  PLAYABLE_BUTTON_PRESET_Z_INDEX,
  PLAYABLE_BUTTON_PRESET_STYLE,
  PLAYABLE_BUTTON_THEMES,
  PLAYABLE_MOTION_ATTRIBUTES,
  PLAYABLE_MOTION_WINDOW_EVENT,
  clearPlayableButtonImages,
  insertPlayableButtonPreset,
  replacePlayableSignalButtonText,
  mountPlayableMotionElement,
  motionAttributes,
  parsePlayableMotionConfig,
  playableContinueWithoutInput,
  playableNoInputMode,
  playableButtonAssetScales,
  playableElementRuntimeScale,
  playableElementTransformScale,
  removePlayableSignalAttributes,
  restoreCopiedButtonFrame,
  stripRemovedButtonEffectAttributesFromHtml,
  playableSystemButtonArt,
  setPlayableElementAttributes,
  setPlayableContinueWithoutInput,
  setPlayableNoInputMode,
  updatePlayableButtonLabelScale,
} from "../src/shared/playable-motion.js";
import { SYSTEM_BUTTON_ART, SYSTEM_BUTTON_PROGRESS } from "../src/shared/system-button-art.generated.js";
import { ANCIENT_BUTTON_ART } from "../src/shared/ancient-button-art.generated.js";
import { INDUSTRIAL_BUTTON_ART } from "../src/shared/industrial-button-art.generated.js";

it.each(["scifi", "cartoon", "realistic"])(
  "treats the retired %s theme as system while keeping interaction and custom artwork",
  (theme) => {
    const result = insertPlayableButtonPreset(
      "<main></main>", "scene.html", `putenggame-button-${theme}`, "next",
      "Continue", {
        kind: "button-feedback", mode: "visual", duration: 0.1,
        buttonTheme: "system", interaction: "click", feedback: "none",
      },
    );
    const root = document.createElement("div");
    root.innerHTML = result!.html;
    const button = root.querySelector("button")!;
    button.removeAttribute("data-putenggame-system-art");
    button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme, theme);
    expect(parsePlayableMotionConfig(button)).toMatchObject({
      buttonTheme: "system",
      interaction: "click",
    });
    const cleanup = mountPlayableMotionElement(button, {} as never);
    expect(button.style.backgroundImage).toContain(SYSTEM_BUTTON_ART.click.default);
    expect(button.textContent).toBe("Continue");
    cleanup();
    button.style.backgroundImage = 'url("custom.png")';
    const cleanupCustom = mountPlayableMotionElement(button, {} as never);
    expect(button.style.backgroundImage).toContain("custom.png");
    cleanupCustom();
  },
);

it("selects distinct modern artwork for all nine presets", async () => {
  const { MODERN_BUTTON_ART: art } = await import("../src/shared/modern-button-art.generated.js");
  const cases = [
    ["countdown", "", "", art.clockDefault],
    ["hold-charge", "", "", art.holdDefault],
    ["progress-ring", "", "", art.ringBase],
    ["progress-bar", "", "", art.barBase],
    ["swipe-button", "", "", art.swipeBase],
    ["button-feedback", "", "", art.clickDefault],
    ["button-feedback", "option", "", art.optionDefault],
    ["button-feedback", "prompt", "", art.promptIndicator],
    ["button-feedback", "", "ripple-hint", art.rippleDefault],
  ] as const;
  expect(new Set(cases.map(row => row[3])).size).toBe(9);
  for (const [kind, variant, feedback, normal] of cases) {
    const button = document.createElement("button");
    button.setAttribute("data-putenggame-button-theme", "modern");
    button.setAttribute("data-putenggame-motion", kind);
    if (variant) button.setAttribute("data-putenggame-button-variant", variant);
    if (feedback) button.setAttribute("data-putenggame-motion-feedback", feedback);
    expect(playableSystemButtonArt(button)?.default).toBe(normal);
    button.setAttribute("data-putenggame-button-asset", "custom");
    expect(playableSystemButtonArt(button)).toBeUndefined();
  }
});

it("uses modern glass PNG states without overriding custom imagery", async () => {
  const { MODERN_BUTTON_ART } = await import("../src/shared/modern-button-art.generated.js");
  const result = insertPlayableButtonPreset(
    "<main></main>", "scene.html", "putenggame-button-modern", "next",
    "Next", {
      kind: "button-feedback", mode: "visual", duration: 0.1,
      buttonTheme: "modern", feedback: "none",
    },
  );
  const root = document.createElement("div");
  root.innerHTML = result!.html;
  const button = root.querySelector("button")!;
  const cleanup = mountPlayableMotionElement(button, {} as never);
  expect(button.style.backgroundImage).toContain(MODERN_BUTTON_ART.clickDefault);
  const light = button.querySelector<HTMLElement>("[data-putenggame-highlight]")!;
  expect(light.style.pointerEvents).toBe("none");
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel }));
  Object.defineProperty(light, "animate", { value: animate });
  button.dispatchEvent(new Event("pointerdown"));
  expect(animate).toHaveBeenCalledTimes(1);
  expect(button.style.backgroundImage).toContain(MODERN_BUTTON_ART.clickPressed);
  button.dispatchEvent(new Event("pointerup"));
  expect(button.style.backgroundImage).toContain(MODERN_BUTTON_ART.clickDefault);
  expect(button.style.backdropFilter).toBe("");
  cleanup();
  expect(cancel).toHaveBeenCalledOnce();
  expect(button.querySelector("[data-putenggame-highlight]")).toBeNull();
  expect(button.style.backdropFilter).toBe("");
  button.style.backgroundImage = 'url("custom.png")';
  const cleanupCustom = mountPlayableMotionElement(button, {} as never);
  expect(button.style.backgroundImage).toContain("custom.png");
  expect(button.querySelector("[data-putenggame-highlight]")).toBeNull();
  expect(button.style.backdropFilter).toBe("");
  cleanupCustom();
});

it("uses the approved ancient art for button states without replacing custom images", async () => {
  const result = insertPlayableButtonPreset(
    "<main></main>", "scene.html", "putenggame-button-ancient", "next",
    "Next", {
      kind: "button-feedback", mode: "visual", duration: 0.1,
      buttonTheme: "ancient", feedback: "none",
    },
  );
  const root = document.createElement("div");
  root.innerHTML = result!.html;
  const button = root.querySelector("button")!;
  const context = { assets: { url: () => "data:image/png;base64,custom" } } as never;
  const cleanup = mountPlayableMotionElement(button, context);
  expect(button.style.backgroundImage).toContain(ANCIENT_BUTTON_ART.default);
  expect(button.style.color).toBe("#4b3828");
  button.dispatchEvent(new Event("pointerenter"));
  expect(button.style.backgroundImage).toContain(ANCIENT_BUTTON_ART.focus);
  button.dispatchEvent(new Event("pointerdown"));
  expect(button.style.backgroundImage).toContain(ANCIENT_BUTTON_ART.pressed);
  button.textContent = "First\nSecond";
  await vi.waitFor(() => expect(button.style.width).toBe("512px"));
  expect(button.style.height).toBe("88px");
  expect(button.style.backgroundSize).toBe("contain");
  expect(button.style.borderImageSlice).not.toContain("fill");
  button.textContent = "Next";
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(button.style.width).toBe("512px");
  expect(button.style.height).toBe("88px");
  cleanup();
  expect(button.style.width).toBe("");
  expect(button.style.height).toBe("");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset, "custom");
  const cleanupCustom = mountPlayableMotionElement(button, context);
  expect(button.querySelector("[data-putenggame-button-asset-image] img")?.getAttribute("src"))
    .toBe("data:image/png;base64,custom");
  expect(button.style.backgroundImage).not.toContain(ANCIENT_BUTTON_ART.default);
  cleanupCustom();
});

it("uses three independent system button states and preserves custom artwork", async () => {
  const config = {
    kind: "button-feedback" as const,
    mode: "visual" as const,
    duration: 0.1,
    buttonTheme: "system" as const,
    feedback: "none" as const,
  };
  const result = insertPlayableButtonPreset(
    "<main></main>", "scene.html", "putenggame-button-new", "next", "Next", config,
  );
  expect(result?.html).toContain("data-putenggame-system-art");
  const root = document.createElement("div");
  root.innerHTML = result!.html;
  const button = root.querySelector("button")!;
  const context = {
    assets: { url: () => "data:image/png;base64,custom" },
  } as never;
  const cleanup = mountPlayableMotionElement(button, context);
  expect(button.style.backgroundImage).toContain(SYSTEM_BUTTON_ART.click.default);
  expect(button.style.backgroundSize).toBe("contain");
  button.textContent = "First\nSecond";
  await vi.waitFor(() => expect(button.style.width).toBe("512px"));
  expect(button.style.height).toBe("136px");
  expect(button.style.borderImageSlice).not.toContain("fill");
  button.dispatchEvent(new Event("pointerenter"));
  expect(button.style.backgroundImage.includes(SYSTEM_BUTTON_ART.click.focus)).toBe(true);
  button.dispatchEvent(new Event("pointerdown"));
  expect(button.style.backgroundImage.includes(SYSTEM_BUTTON_ART.click.pressed)).toBe(true);
  button.dispatchEvent(new Event("pointerup"));
  expect(button.style.backgroundImage.includes(SYSTEM_BUTTON_ART.click.focus)).toBe(true);
  button.textContent = "Next";
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(button.style.backgroundImage.includes(SYSTEM_BUTTON_ART.click.focus)).toBe(true);
  expect(button.style.width).toBe("512px");
  expect(button.style.height).toBe("136px");
  cleanup();
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset, "custom");
  const cleanupCustom = mountPlayableMotionElement(button, context);
  expect(button.style.backgroundImage).not.toContain(SYSTEM_BUTTON_ART.click.default);
  expect(button.querySelector("[data-putenggame-button-asset-image] img")?.getAttribute("src"))
    .toBe("data:image/png;base64,custom");
  cleanupCustom();
});

it("keeps an opaque backing color beneath opted-in system button artwork", () => {
  const button = document.createElement("button");
  button.dataset.putenggameSystemArt = "";
  button.dataset.putenggameSystemArtOpaque = "";
  button.dataset.putenggameButtonAction = "continue";
  button.dataset.putenggameButtonTheme = "system";
  button.style.backgroundColor = "rgb(24, 42, 61)";

  const cleanup = mountPlayableMotionElement(button, {} as never);

  expect(button.style.backgroundImage).toContain(SYSTEM_BUTTON_ART.continue.default);
  expect(button.style.backgroundColor).toBe("rgb(24, 42, 61)");
  cleanup();
});

it("does not show a hover state on system swipe-button presets", () => {
  const button = document.createElement("button");
  button.setAttribute("data-putenggame-system-art", "");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme, "system");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind, "swipe-button");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.mode, "interactive");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.duration, "1");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.interaction, "swipe-left");
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  const defaultImage = button.style.backgroundImage;
  button.dispatchEvent(new Event("pointerenter"));
  expect(button.style.backgroundImage).toBe(defaultImage);

  cleanup();
});

it("shows the industrial option chevrons only while pressed", async () => {
  const button = document.createElement("button");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme, "industrial");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonVariant, "option");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind, "button-feedback");
  const cleanup = mountPlayableMotionElement(button, {} as never);
  try {
    // Inspect the artwork itself: the two PNGs can be mislabeled.
    const hasChevrons = async () => {
      const base64 = button.style.backgroundImage.match(/base64,([\w+/=]+)/)![1]!;
      const pixels = await sharp(Buffer.from(base64, "base64"))
        .extract({ left: 48, top: 48, width: 48, height: 38 })
        .flatten({ background: "black" })
        .greyscale()
        .raw()
        .toBuffer();
      return pixels.some((value) => value > 240);
    };
    expect(await hasChevrons()).toBe(false);
    button.dispatchEvent(new Event("pointerenter"));
    expect(await hasChevrons()).toBe(false);
    button.dispatchEvent(new Event("pointerdown"));
    expect(await hasChevrons()).toBe(true);
    button.dispatchEvent(new Event("pointerup"));
    expect(await hasChevrons()).toBe(false);
  } finally {
    cleanup();
  }
});

it("uses industrial click, option and prompt layers", () => {
  const button = document.createElement("button");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme, "industrial");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind, "button-feedback");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.mode, "visual");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.duration, "0.1");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.feedback, "hover-press");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonVariant, "option");
  expect(playableSystemButtonArt(button)).toEqual({
    default: INDUSTRIAL_BUTTON_ART.optionDefault,
    focus: INDUSTRIAL_BUTTON_ART.optionDefault,
    pressed: INDUSTRIAL_BUTTON_ART.optionPressed,
  });

  button.removeAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonVariant);
  expect(playableSystemButtonArt(button)?.default).toBe(
    INDUSTRIAL_BUTTON_ART.clickDefault,
  );
  expect(playableSystemButtonArt(button)?.pressed).toBe(
    INDUSTRIAL_BUTTON_ART.clickPressed,
  );
  const unmountClick = mountPlayableMotionElement(button, {} as never);
  expect(button.style.backgroundImage).toContain(INDUSTRIAL_BUTTON_ART.clickDefault);
  button.dispatchEvent(new Event("pointerdown"));
  expect(button.style.backgroundImage).toContain(INDUSTRIAL_BUTTON_ART.clickPressed);
  button.dispatchEvent(new Event("pointerup"));
  expect(button.style.backgroundImage).toContain(INDUSTRIAL_BUTTON_ART.clickDefault);
  unmountClick();

  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonVariant, "prompt");
  const prompt = playableSystemButtonArt(button)!;
  expect(prompt.default === INDUSTRIAL_BUTTON_ART.promptIndicator).toBe(true);
  expect(prompt.focus === prompt.default).toBe(true);
  expect(prompt.pressed === INDUSTRIAL_BUTTON_ART.promptPressed).toBe(true);
  expect(prompt.pressed).not.toBe(prompt.default);
  button.setAttribute(
    PLAYABLE_MOTION_ATTRIBUTES.feedback,
    "idle-pulse-hover-press",
  );
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  const promptLayer = button.querySelector<HTMLImageElement>(
    "[data-putenggame-industrial-prompt]",
  );
  expect(button.querySelectorAll("img")).toHaveLength(1);
  expect(promptLayer?.src === INDUSTRIAL_BUTTON_ART.promptFrame).toBe(true);
  expect(button.style.backgroundImage.includes(INDUSTRIAL_BUTTON_ART.promptIndicator)).toBe(true);
  button.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
  expect(button.contains(promptLayer)).toBe(true);
  button.dispatchEvent(new Event("pointerdown"));
  expect(button.style.backgroundImage.includes(INDUSTRIAL_BUTTON_ART.promptPressed)).toBe(true);
  button.dispatchEvent(new Event("pointerup"));
  expect(button.style.backgroundImage.includes(INDUSTRIAL_BUTTON_ART.promptIndicator)).toBe(true);
  expect(
    button.querySelector("[data-putenggame-industrial-prompt]"),
  ).toBeNull();
  cleanup();
});

it("keeps the shared industrial artwork on non-click presets", () => {
  const art = INDUSTRIAL_BUTTON_ART;
  expect(art.sharedDefault).not.toBe(art.clickDefault);
  expect(art.sharedPressed).not.toBe(art.clickPressed);
  for (const [attribute, value] of [
    [PLAYABLE_MOTION_ATTRIBUTES.kind, "hold-charge"],
    [PLAYABLE_MOTION_ATTRIBUTES.buttonAction, "continue"],
    [PLAYABLE_MOTION_ATTRIBUTES.interaction, "multi-click"],
    [PLAYABLE_MOTION_ATTRIBUTES.feedback, "ripple-hint"],
    [PLAYABLE_MOTION_ATTRIBUTES.feedback, "idle-pulse-hover-press"],
  ] as const) {
    const button = document.createElement("button");
    button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme, "industrial");
    button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind, "button-feedback");
    button.setAttribute(attribute, value);
    expect(playableSystemButtonArt(button)).toEqual({
      default: art.sharedDefault,
      focus: art.sharedDefault,
      pressed: art.sharedPressed,
    });
  }
});

it.each([
  ["button-feedback", undefined, 327, 124],
  ["button-feedback", "option", 766, 134],
  ["button-feedback", "prompt", 274, 275],
  ["swipe-button", undefined, 1017, 58],
] as const)("keeps the industrial %s %s frame independent of its text", async (kind, variant, width, height) => {
  const button = document.createElement("button");
  button.setAttribute("data-putenggame-button-preset", "");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme, "industrial");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind, kind);
  if (variant) button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonVariant, variant);
  button.style.scale = "0.7";
  button.textContent = "Next";
  const cleanup = mountPlayableMotionElement(button, {} as never);
  await vi.waitFor(() => expect(button.style.width).toBe(`${width}px`));
  expect(button.style.height).toBe(`${height}px`);
  button.textContent = "A longer text\nwith explicit line breaks";
  button.dispatchEvent(new Event("pointerdown"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(button.style.width).toBe(`${width}px`);
  expect(button.style.height).toBe(`${height}px`);
  expect(button.style.scale).toBe("0.7");
  const copy = button.cloneNode(true) as HTMLElement;
  restoreCopiedButtonFrame(button, copy);
  expect(copy.style.width).toBe("");
  expect(copy.style.height).toBe("");
  expect(copy.style.scale).toBe("0.7");
  cleanup();
});

it("keeps system progress artwork independent of the button base", () => {
  expect(SYSTEM_BUTTON_PROGRESS.track).toMatch(/^data:image\/png;base64,/);
  expect(SYSTEM_BUTTON_PROGRESS.fill).toMatch(/^data:image\/png;base64,/);
  expect(SYSTEM_BUTTON_PROGRESS.track).not.toBe(SYSTEM_BUTTON_PROGRESS.fill);
});

it("keeps authored dimensions and allows button text to remain visible", () => {
  const button = document.createElement("button");
  button.setAttribute("data-putenggame-button-preset", "");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind, "button-feedback");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.mode, "visual");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.duration, "1");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonShape, "rectangle");
  button.style.width = "220px";
  button.style.height = "65px";
  button.style.minWidth = "14cqw";
  const cleanup = mountPlayableMotionElement(button, {} as never);
  button.textContent = "这是一段远长于原来按钮内容的文字";
  expect(button.style.width).toBe("220px");
  expect(button.style.height).toBe("65px");
  expect(button.style.minWidth).toBe("0");
  expect(button.style.overflow).toBe("visible");
  expect(button.style.whiteSpace).toBe("pre");
  expect(button.style.overflowWrap).toBe("normal");
  cleanup();
});

it("renders the new system art on legacy default choices without changing custom colors", () => {
  const button = document.createElement("button");
  button.dataset.signal = "choice";
  button.style.background = PLAYABLE_BUTTON_PRESET_STYLE.background;
  const cleanup = mountPlayableMotionElement(button, {} as never);
  expect(button.style.backgroundImage).toContain(SYSTEM_BUTTON_ART.click.default);
  cleanup();
  expect(button.style.background).toBeTruthy();
  button.style.background = "rgb(12, 34, 56)";
  const cleanupCustom = mountPlayableMotionElement(button, {} as never);
  expect(button.style.backgroundImage).not.toContain(SYSTEM_BUTTON_ART.click.default);
  cleanupCustom();
});

it.each(PLAYABLE_BUTTON_THEMES)(
  "persists the %s button appearance theme without changing its interaction",
  (buttonTheme) => {
    const button = document.createElement("button");
    for (const [name, value] of Object.entries({
      [PLAYABLE_MOTION_ATTRIBUTES.kind]: "hold-charge",
      [PLAYABLE_MOTION_ATTRIBUTES.mode]: "interactive",
      [PLAYABLE_MOTION_ATTRIBUTES.duration]: "5",
      [PLAYABLE_MOTION_ATTRIBUTES.interaction]: "hold",
      [PLAYABLE_MOTION_ATTRIBUTES.buttonTheme]: buttonTheme,
    }))
      button.setAttribute(name, value);

    expect(parsePlayableMotionConfig(button)).toEqual(
      expect.objectContaining({
        kind: "hold-charge",
        interaction: "hold",
        buttonTheme,
      }),
    );
    expect(
      motionAttributes({
        kind: "hold-charge",
        mode: "interactive",
        duration: 5,
        interaction: "hold",
        buttonTheme,
      }),
    ).toContain(`${PLAYABLE_MOTION_ATTRIBUTES.buttonTheme}="${buttonTheme}"`);
  },
);

it("reads the applied theme of a menu template before it has custom motion", () => {
  const resume = document.createElement("button");
  resume.setAttribute("data-putenggame-button-preset", "");
  resume.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction, "continue");
  resume.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonTheme, "industrial");
  expect(parsePlayableMotionConfig(resume)).toMatchObject({
    kind: "button-feedback",
    mode: "visual",
    buttonTheme: "industrial",
  });
});

it("rejects unknown button appearance themes", () => {
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    [PLAYABLE_MOTION_ATTRIBUTES.kind]: "button-feedback",
    [PLAYABLE_MOTION_ATTRIBUTES.mode]: "visual",
    [PLAYABLE_MOTION_ATTRIBUTES.duration]: "0.1",
    [PLAYABLE_MOTION_ATTRIBUTES.feedback]: "hover-press",
    [PLAYABLE_MOTION_ATTRIBUTES.buttonTheme]: "unknown",
  }))
    button.setAttribute(name, value);

  expect(parsePlayableMotionConfig(button)).toBeUndefined();
});

it("applies themed button colors while preserving a custom background image", () => {
  const button = document.createElement("button");
  button.style.backgroundImage = 'url("custom-button.png")';
  for (const [name, value] of Object.entries({
    [PLAYABLE_MOTION_ATTRIBUTES.kind]: "button-feedback",
    [PLAYABLE_MOTION_ATTRIBUTES.mode]: "visual",
    [PLAYABLE_MOTION_ATTRIBUTES.duration]: "0.1",
    [PLAYABLE_MOTION_ATTRIBUTES.feedback]: "hover-press",
    [PLAYABLE_MOTION_ATTRIBUTES.buttonTheme]: "ancient",
  }))
    button.setAttribute(name, value);
  const context = {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  };

  const cleanup = mountPlayableMotionElement(button, context);
  expect(button.style.backgroundImage).toContain("custom-button.png");
  expect(button.style.borderColor).toContain("194, 151, 73");
  cleanup();
  expect(button.style.borderColor).toBe("");
});

it("clears only the selected button's two custom image references", () => {
  const source = `<main>
<button id="chosen" title='keep data-putenggame-button-asset="not-an-attribute"' data-putenggame-button-asset="normal" data-putenggame-button-pressed-asset='pressed' data-putenggame-motion-press-effect="legacy" style="scale:2;translate:3px 4px">Text</button>
<button id="other" data-putenggame-button-asset="normal" data-putenggame-button-pressed-asset="pressed">Other</button></main>`;
  const result = clearPlayableButtonImages(source, { line: 2, column: 1 });
  expect(result).toBe(source
    .replace(' data-putenggame-button-asset="normal"', "")
    .replace(" data-putenggame-button-pressed-asset='pressed'", ""));
  expect(result).toContain('data-putenggame-motion-press-effect="legacy"');
  expect(result).toContain('data-putenggame-button-asset="normal"');
  expect(clearPlayableButtonImages(source, { line: 1, column: 1 })).toBeUndefined();
  expect(clearPlayableButtonImages('<button data-putenggame-button-asset=normal/>', { line: 1, column: 1 }))
    .toBe('<button/>');
  expect(clearPlayableButtonImages('<button data-putenggame-button-pressed-asset="only">Text</button>', { line: 1, column: 1 }))
    .toBe('<button>Text</button>');
  expect(clearPlayableButtonImages('<button>Text</button>', { line: 1, column: 1 }))
    .toBe('<button>Text</button>');
});

it("removes only matching signal attributes from HTML tags", () => {
  const html =
    '<main><button data-signal="answer-correct" data-putenggame-motion-timeout=\'answer-incorrect\'>A</button><button data-signal="other">B</button><script>const html = \'<button data-signal="answer-correct">\';</script><!-- <button data-signal="answer-correct"> -->';
  expect(
    removePlayableSignalAttributes(
      html,
      new Set(["answer-correct", "answer-incorrect"]),
    ),
  ).toBe(
    '<main><button>A</button><button data-signal="other">B</button><script>const html = \'<button data-signal="answer-correct">\';</script><!-- <button data-signal="answer-correct"> -->',
  );
});

it("updates only attributes on the source element and preserves its other markup", () => {
  const source =
    '<main>\n  <button data-signal="continue" style="color: red">Next</button>\n</main>';
  const updated = setPlayableElementAttributes(
    source,
    { line: 2, column: 3 },
    "button",
    {
      "data-putenggame-motion": "progress-ring",
      "data-putenggame-motion-signal": 'success "now"',
    },
  );

  expect(updated).toContain(
    '<button data-signal="continue" style="color: red" data-putenggame-motion="progress-ring" data-putenggame-motion-signal="success &quot;now&quot;">',
  );
  expect(
    setPlayableElementAttributes(source, { line: 2, column: 3 }, "div", {
      "data-putenggame-motion": "countdown",
    }),
  ).toBeUndefined();
});

it("removes legacy button particle effects when an element is edited", () => {
  const source =
    '<main><button data-putenggame-motion="button-feedback" data-putenggame-motion-press-effect="green-particle-burst" data-putenggame-motion-effect-color="#00ff00" data-putenggame-motion-effect-anchor-x="25" data-putenggame-motion-effect-anchor-y="75" data-putenggame-motion-effect-offset-x="4" data-putenggame-motion-effect-offset-y="-6">Continue</button></main>';

  const updated = setPlayableElementAttributes(
    source,
    { line: 1, column: 7 },
    "button",
    { "data-putenggame-motion-feedback": "hover-press" },
  );

  expect(updated).toContain('data-putenggame-motion-feedback="hover-press"');
  expect(updated).not.toMatch(/data-putenggame-motion-(?:press-effect|effect-)/);
});

it("strips retired effect attributes from scene HTML without rewriting scripts or comments", () => {
  const source =
    '<main><button data-putenggame-motion-press-effect="green-particle-burst">Go</button><script>const sample = \'<button data-putenggame-motion-effect-color="#fff">\';</script><!-- <button data-putenggame-motion-effect-color="#000"> --></main>';

  expect(stripRemovedButtonEffectAttributesFromHtml(source)).toBe(
    '<main><button>Go</button><script>const sample = \'<button data-putenggame-motion-effect-color="#fff">\';</script><!-- <button data-putenggame-motion-effect-color="#000"> --></main>',
  );
});

it("strips legacy button particle effects when an old node is mounted", () => {
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "button-feedback",
    "data-putenggame-motion-mode": "visual",
    "data-putenggame-motion-duration": "0.1",
    "data-putenggame-motion-feedback": "hover-press",
    "data-putenggame-motion-press-effect": "green-particle-burst",
    "data-putenggame-motion-effect-color": "#00ff00",
  }))
    button.setAttribute(name, value);
  const context = {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  };

  const cleanup = mountPlayableMotionElement(button, context);
  expect(
    button.hasAttribute("data-putenggame-motion-press-effect"),
  ).toBe(false);
  expect(
    button.hasAttribute("data-putenggame-motion-effect-color"),
  ).toBe(false);
  expect(parsePlayableMotionConfig(button)).toEqual(
    expect.objectContaining({
      kind: "button-feedback",
      feedback: "hover-press",
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      button: 0,
      isPrimary: true,
    }),
  );
  expect(document.body.querySelector("[data-putenggame-particle-burst]")).toBeNull();
  cleanup();
});

it("keeps the existing button signal handler when an interactive motion is attached", () => {
  const button = document.createElement("button");
  button.setAttribute("data-signal", "success");
  button.setAttribute("data-putenggame-motion", "countdown");
  button.setAttribute("data-putenggame-motion-mode", "interactive");
  button.setAttribute("data-putenggame-motion-duration", "5");
  button.setAttribute("data-putenggame-motion-signal", "success");
  const root = document.createElement("div").attachShadow({ mode: "open" });
  root.append(button);
  const existingClick = vi.fn();
  button.addEventListener("click", existingClick);
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root,
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit,
      fail: emit,
      back: async () => {},
      connected: () => true,
    },
  });

  button.dispatchEvent(
    new MouseEvent("click", { bubbles: true, cancelable: true }),
  );

  expect(existingClick).toHaveBeenCalledOnce();
  expect(emit).not.toHaveBeenCalled();
  cleanup();
});

it("scales button feedback after its centering transform and restores authored styles", () => {
  const button = document.createElement("button");
  button.style.transform = "translate(-50%, -50%)";
  button.style.transformOrigin = "left top";
  button.setAttribute("data-putenggame-motion", "button-feedback");
  button.setAttribute("data-putenggame-motion-mode", "visual");
  button.setAttribute("data-putenggame-motion-duration", "5");
  button.setAttribute("data-putenggame-motion-feedback", "hover-press");
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  expect(button.style.transformOrigin).toBe("left top");
  expect(button.querySelector("[data-putenggame-motion-ui]")).toBeNull();
  button.dispatchEvent(
    new PointerEvent("pointerenter", {
      bubbles: true,
      pointerType: "mouse",
    }),
  );
  expect(button.style.transform).toBe("translate(-50%, -50%) scale(1.08)");
  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  expect(button.style.transform).toBe("translate(-50%, -50%) scale(0.92)");

  cleanup();
  expect(button.style.transformOrigin).toBe("left top");
  expect(button.style.transform).toBe("translate(-50%, -50%)");
});

it("centers idle click feedback without changing authored button geometry", () => {
  const button = document.createElement("button");
  button.style.transform = "translate(-50%, -50%)";
  button.style.left = "37%";
  button.style.top = "62%";
  button.style.width = "84px";
  button.style.height = "52px";
  button.style.setProperty(
    "transform-origin",
    "126.94% 126.95%",
    "important",
  );
  button.setAttribute("data-putenggame-motion", "button-feedback");
  button.setAttribute("data-putenggame-motion-mode", "visual");
  button.setAttribute("data-putenggame-motion-duration", "0.1");
  button.setAttribute(
    "data-putenggame-motion-feedback",
    "idle-pulse-hover-press",
  );
  Object.defineProperty(button, "animate", {
    configurable: true,
    value: vi.fn(() => ({
      playState: "running",
      cancel: vi.fn(),
      finished: Promise.resolve(),
    })),
  });

  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  expect(button.style.getPropertyValue("transform-origin")).toBe(
    "126.94% 126.95%",
  );
  expect(button.style.getPropertyPriority("transform-origin")).toBe(
    "important",
  );
  expect(button.style.left).toBe("37%");
  expect(button.style.top).toBe("62%");
  expect(button.style.width).toBe("84px");
  expect(button.style.height).toBe("52px");

  cleanup();
  expect(button.style.getPropertyValue("transform-origin")).toBe(
    "126.94% 126.95%",
  );
  expect(button.style.getPropertyPriority("transform-origin")).toBe(
    "important",
  );
});

it.each(["rectangle", "circle"] as const)(
  "keeps the %s click-button preset free of idle animation",
  (buttonShape) => {
    const button = document.createElement("button");
    button.style.transform = "translate(-50%, -50%)";
    button.setAttribute("data-putenggame-motion", "button-feedback");
    button.setAttribute("data-putenggame-motion-mode", "visual");
    button.setAttribute("data-putenggame-motion-duration", "0.1");
    button.setAttribute("data-putenggame-motion-feedback", "hover-press");
    button.setAttribute("data-putenggame-button-shape", buttonShape);
    const animate = vi.fn();
    Object.defineProperty(button, "animate", {
      configurable: true,
      value: animate,
    });
    const route = vi.fn();
    button.addEventListener("click", route);
    const cleanup = mountPlayableMotionElement(button, {
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: () => "" },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit: async () => {},
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    });

    expect(animate).not.toHaveBeenCalled();
    expect(button.style.transformOrigin).toBe("");

    button.dispatchEvent(
      new PointerEvent("pointerenter", { bubbles: true, pointerType: "mouse" }),
    );
    expect(button.style.transform).toBe("translate(-50%, -50%) scale(1.08)");
    button.click();
    expect(route).toHaveBeenCalledOnce();

    cleanup();
    expect(button.style.transformOrigin).toBe("");
  },
);

it.each(["rectangle", "circle"] as const)(
  "keeps the %s hint click-button press feedback after its first click",
  async (buttonShape) => {
    const button = document.createElement("button");
    button.style.transform = "translate(-50%, -50%)";
    button.setAttribute("data-putenggame-motion", "button-feedback");
    button.setAttribute("data-putenggame-motion-mode", "visual");
    button.setAttribute("data-putenggame-motion-duration", "0.1");
    button.setAttribute(
      "data-putenggame-motion-feedback",
      "idle-pulse-hover-press",
    );
    button.setAttribute("data-putenggame-button-shape", buttonShape);
    button.style.boxShadow = "0 0 2px rgb(0 0 0 / 20%)";
    let playState: Animation["playState"] = "running";
    const animation = {
      get playState() {
        return playState;
      },
      cancel: vi.fn(() => {
        playState = "idle";
      }),
      pause: vi.fn(() => {
        if (playState === "idle")
          throw new Error("Cannot pause a cancelled animation");
      }),
      play: vi.fn(() => {
        playState = "running";
      }),
      finished: Promise.resolve(),
    } as unknown as Animation;
    const animate = vi.fn(
      (_frames: Keyframe[], _options: KeyframeAnimationOptions) => animation,
    );
    Object.defineProperty(button, "animate", {
      configurable: true,
      value: animate,
    });
    const route = vi.fn();
    button.addEventListener("click", route);
    const cleanup = mountPlayableMotionElement(button, {
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: () => "" },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit: async () => {},
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    });

    expect(parsePlayableMotionConfig(button)?.feedback).toBe(
      "idle-pulse-hover-press",
    );
    expect(animate).toHaveBeenCalledOnce();
    expect(animate.mock.calls[0]?.[0]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          transform: "translate(-50%, -50%) scale(1.06)",
        }),
      ]),
    );
    expect(
      animate.mock.calls[0]?.[0].some((frame) => "boxShadow" in frame),
    ).toBe(false);
    expect(button.style.boxShadow).toBe("0 0 2px rgb(0 0 0 / 20%)");
    button.click();
    expect(animation.cancel).toHaveBeenCalledOnce();
    expect(route).toHaveBeenCalledOnce();
    button.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }),
    );
    expect(button.style.transform).toBe(
      "translate(-50%, -50%) scale(0.92)",
    );
    window.dispatchEvent(
      new PointerEvent("pointerup", { pointerType: "mouse" }),
    );
    await Promise.resolve();
    expect(button.style.transform).toBe("translate(-50%, -50%)");

    cleanup();
  },
);

it("keeps countdown progress without numeric text and gives the button press feedback", () => {
  const button = document.createElement("button");
  button.textContent = "倒计时";
  button.style.transform = "translate(-50%, -50%)";
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "countdown",
    "data-putenggame-motion-mode": "visual",
    "data-putenggame-motion-duration": "5",
    "data-putenggame-motion-feedback": "hover-press",
  }))
    button.setAttribute(name, value);
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  expect(button.textContent).toBe("倒计时");
  expect(button.querySelector("[data-putenggame-motion-label]")).toBeNull();
  expect(button.querySelector("[data-putenggame-motion-fill]")).not.toBeNull();
  expect(
    button.querySelector("[data-putenggame-motion-fill]")?.parentElement
      ?.style.height,
  ).toBe("8%");

  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  expect(button.style.transform).toBe("translate(-50%, -50%) scale(0.92)");
  window.dispatchEvent(new PointerEvent("pointerup"));
  expect(button.style.transform).toBe("translate(-50%, -50%)");

  cleanup();
});

it("renders a circular countdown as a shrinking ring instead of a horizontal bar", () => {
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window.performance, "now").mockReturnValue(100);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "countdown",
    "data-putenggame-motion-mode": "visual",
    "data-putenggame-motion-duration": "4",
    "data-putenggame-button-shape": "circle",
  }))
    button.setAttribute(name, value);
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  const ring = button.querySelector("svg circle:last-child")!;
  expect(ring).not.toBeNull();
  expect(button.querySelector("[data-putenggame-motion-fill]")).toBeNull();
  expect(ring.getAttribute("stroke-dashoffset")).toBe("0");

  frames.shift()!(2100);
  expect(ring.getAttribute("stroke-dashoffset")).toBe(
    String((2 * Math.PI * 44) / 2),
  );

  cleanup();
  vi.restoreAllMocks();
});

it("adds a circular bounce that pauses on hover and press", () => {
  const button = document.createElement("button");
  Object.assign(button.style, {
    transform: "translate(-50%,-50%)",
    width: "120px",
    height: "40px",
    padding: "4px",
    borderRadius: "8px",
  });
  button.setAttribute("data-putenggame-motion", "button-feedback");
  button.setAttribute("data-putenggame-motion-mode", "visual");
  button.setAttribute("data-putenggame-motion-duration", "0.1");
  button.setAttribute(
    "data-putenggame-motion-feedback",
    "bounce-hover-press",
  );
  const animation = {
    pause: vi.fn(),
    play: vi.fn(),
    cancel: vi.fn(),
  };
  Object.defineProperty(button, "animate", {
    configurable: true,
    value: vi.fn(() => animation),
  });
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  expect(button.style.width).toBe("5em");
  expect(button.style.height).toBe("5em");
  expect(button.style.borderRadius).toBe("50%");
  expect(button.style.aspectRatio).toBe("1 / 1");
  expect(button.animate).toHaveBeenCalledWith(
    [
      { transform: "scale(1)" },
      { transform: "scale(1.08)" },
      { transform: "scale(1)" },
    ],
    expect.objectContaining({ iterations: Infinity, composite: "add" }),
  );
  expect(button.style.transformOrigin).toBe("");
  button.dispatchEvent(
    new PointerEvent("pointerenter", {
      bubbles: true,
      pointerType: "mouse",
    }),
  );
  expect(animation.pause).toHaveBeenCalledOnce();
  button.dispatchEvent(
    new PointerEvent("pointerleave", {
      bubbles: true,
      pointerType: "mouse",
    }),
  );
  expect(animation.play).toHaveBeenCalledOnce();
  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  expect(animation.pause).toHaveBeenCalledTimes(2);
  window.dispatchEvent(new PointerEvent("pointerup"));
  expect(animation.play).toHaveBeenCalledTimes(2);

  cleanup();
  expect(animation.cancel).toHaveBeenCalledOnce();
  expect(button.style.width).toBe("120px");
  expect(button.style.height).toBe("40px");
  expect(button.style.borderRadius).toBe("8px");
});

it("plays the hold-charge scale hint without an idle outer glow", async () => {
  const button = document.createElement("button");
  button.style.transform = "translate(-50%, -50%)";
  button.style.boxShadow = "none";
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "hold-charge",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "3",
    "data-putenggame-motion-interaction": "hold",
  }))
    button.setAttribute(name, value);
  document.body.append(button);

  const animations: Array<{ cancel: ReturnType<typeof vi.fn>; playState: string }> = [];
  const animate = vi.fn((_keyframes: Keyframe[], _options: KeyframeAnimationOptions) => {
    const animation = {
      playState: "running",
      finished: Promise.resolve(),
      cancel: vi.fn(() => {
        animation.playState = "idle";
      }),
    };
    animations.push(animation);
    return animation as unknown as Animation;
  });
  Object.defineProperty(button, "animate", { configurable: true, value: animate });
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  const keyframes = animate.mock.calls[0]![0] as Keyframe[];
  expect(keyframes[1]).toMatchObject({
    transform: "translate(-50%, -50%) scale(1.06)",
  });
  expect(keyframes.some((frame) => "boxShadow" in frame)).toBe(false);
  expect(animate.mock.calls[0]![1]).toEqual(
    expect.objectContaining({ iterations: Infinity }),
  );

  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  expect(animations[0]!.cancel).toHaveBeenCalledOnce();
  expect(button.style.transform).toBe("translate(-50%, -50%)");
  expect(button.style.boxShadow).toBe("none");
  button.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  await Promise.resolve();
  expect(animate).toHaveBeenCalledTimes(2);
  expect(button.style.transform).toBe("translate(-50%, -50%)");

  cleanup();
  button.remove();
});

it("fits replacement images without changing the button frame's border geometry", () => {
  const button = document.createElement("button");
  button.textContent = "Continue";
  button.style.width = "180px";
  button.style.height = "48px";
  button.style.backgroundImage = 'url("original.png")';
  button.style.backgroundColor = "rgb(255, 0, 0)";
  button.style.border = "1px solid white";
  button.style.position = "absolute";
  button.style.isolation = "auto";
  button.setAttribute("data-putenggame-button-asset", "replacement");
  button.setAttribute("data-putenggame-button-asset-scale-x", "150");
  button.setAttribute("data-putenggame-button-asset-scale-y", "80");
  button.setAttribute("data-putenggame-button-label-translate", "4cqw -2cqh");

  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: (id: string) => `/assets/${id}.png` },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  const image = button.querySelector<HTMLImageElement>(
    "[data-putenggame-button-asset-image] img",
  )!;
  expect(image.src).toContain("/assets/replacement.png");
  expect(image.style.objectFit).toBe("contain");
  Object.defineProperty(image, "naturalWidth", { value: 540 });
  Object.defineProperty(image, "naturalHeight", { value: 144 });
  image.dispatchEvent(new Event("load"));
  expect(image.style.transform).toBe("");
  expect(button.style.scale).toBe("1.5 0.8");
  expect(button.style.backgroundImage).toBe("none");
  expect(button.style.backgroundColor).toBe("transparent");
  expect(button.style.border).toBe("1px solid transparent");
  expect(button.style.borderWidth).toBe("1px");
  expect(button.style.borderStyle).toBe("solid");
  expect(button.style.isolation).toBe("isolate");
  expect(button.style.width).toBe("180px");
  expect(button.style.height).toBe("48px");
  const label = button.querySelector<HTMLElement>(
    "[data-putenggame-button-label]",
  )!;
  expect(label.textContent).toBe("Continue");
  expect(label.style.scale).toBe(`${100 / 150} ${100 / 80}`);
  expect(label.style.translate).toBe("4cqw -2cqh");
  button.setAttribute("data-putenggame-button-asset-scale-x", "200");
  button.style.scale = "2 0.8";
  updatePlayableButtonLabelScale(button);
  expect(label.style.scale).toBe(`${100 / 200} ${100 / 80}`);
  expect(button.style.scale).toBe("2 0.8");
  const click = vi.fn();
  button.addEventListener("click", click);
  label.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(click).toHaveBeenCalledOnce();

  cleanup();
  expect(
    button.querySelector("[data-putenggame-button-asset-image]"),
  ).toBeNull();
  expect(button.querySelector("[data-putenggame-button-label]")).toBeNull();
  expect(button.textContent).toBe("Continue");
  expect(button.style.backgroundImage).toContain("original.png");
  expect(button.style.backgroundColor).toBe("rgb(255, 0, 0)");
  expect(button.style.border).toBe("1px solid white");
  expect(button.style.isolation).toBe("auto");
  expect(button.style.scale).toBe("");
  expect(button.style.position).toBe("absolute");
});

it("swaps the normal button image for the pressed image while held", () => {
  const button = document.createElement("button");
  button.textContent = "开始";
  button.style.transition = "transform 180ms ease";
  button.style.left = "42%";
  button.style.top = "35%";
  button.style.width = "180px";
  button.style.height = "48px";
  button.style.border = "1px solid white";
  button.setAttribute("data-putenggame-button-asset", "normal");
  button.setAttribute("data-putenggame-button-pressed-asset", "pressed");
  button.setAttribute("data-putenggame-button-asset-scale-x", "150");
  button.setAttribute("data-putenggame-button-asset-scale-y", "150");
  const click = vi.fn();
  button.addEventListener("click", click);
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: (id: string) => `/assets/${id}.png` },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  const pressed = button.querySelector<HTMLElement>(
    "[data-putenggame-button-pressed-image]",
  )!;
  const normal = button.querySelector<HTMLElement>(
    "[data-putenggame-button-asset-image]",
  )!;
  const normalImage = normal.querySelector<HTMLImageElement>("img")!;
  const pressedImage = pressed.querySelector<HTMLImageElement>("img")!;
  expect(pressed.style.visibility).toBe("hidden");
  expect(normal.style.visibility).toBe("visible");
  expect(normalImage.style.objectFit).toBe("contain");
  expect(pressedImage.style.objectFit).toBe("contain");
  expect(button.style.scale).toBe("1.5 1.5");
  expect(button.style).toMatchObject({
    left: "42%",
    top: "35%",
    width: "180px",
    height: "48px",
    borderWidth: "1px",
    borderStyle: "solid",
  });
  button.dispatchEvent(
    new PointerEvent("pointerenter", {
      bubbles: true,
      pointerType: "mouse",
    }),
  );
  expect(pressed.style.visibility).toBe("hidden");
  expect(normal.style.visibility).toBe("visible");
  expect(button.style.scale).toBe("1.5 1.5");
  button.dispatchEvent(new PointerEvent("pointerdown", { button: 2, bubbles: true }));
  expect(pressed.style.visibility).toBe("hidden");
  button.dispatchEvent(
    new PointerEvent("pointerleave", {
      bubbles: true,
      pointerType: "mouse",
    }),
  );
  expect(pressed.style.visibility).toBe("hidden");
  expect(normal.style.visibility).toBe("visible");
  button.dispatchEvent(
    new PointerEvent("pointerenter", {
      bubbles: true,
      pointerType: "mouse",
    }),
  );
  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  button.dispatchEvent(
    new PointerEvent("pointerleave", {
      bubbles: true,
      pointerType: "mouse",
    }),
  );
  expect(pressed.style.visibility).toBe("visible");
  expect(button.style.scale).toBe("1.62 1.62");
  window.dispatchEvent(new PointerEvent("pointerup"));
  expect(pressed.style.visibility).toBe("hidden");
  expect(normal.style.visibility).toBe("visible");
  expect(button.style.scale).toBe("1.5 1.5");
  expect(button.style.transition).toContain("transform 180ms ease");
  expect(button.style.transition).toContain("scale 120ms ease");
  button.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  expect(pressed.style.visibility).toBe("hidden");
  button.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
  expect(pressed.style.visibility).toBe("visible");
  expect(normal.style.visibility).toBe("hidden");
  expect(button.style.scale).toBe("1.62 1.62");
  button.dispatchEvent(
    new KeyboardEvent("keyup", { key: "Enter", bubbles: true }),
  );
  expect(pressed.style.visibility).toBe("hidden");
  expect(normal.style.visibility).toBe("visible");
  expect(button.style.scale).toBe("1.5 1.5");
  button.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
  expect(pressed.style.visibility).toBe("visible");
  button.dispatchEvent(new KeyboardEvent("keyup", { key: " ", bubbles: true }));
  expect(pressed.style.visibility).toBe("hidden");
  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  expect(pressed.style.visibility).toBe("visible");
  expect(normal.style.visibility).toBe("hidden");
  window.dispatchEvent(new PointerEvent("pointerup"));
  expect(pressed.style.visibility).toBe("hidden");
  expect(normal.style.visibility).toBe("visible");
  button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(click).toHaveBeenCalledOnce();
  expect(button.textContent).toBe("开始");
  cleanup();

  button.setAttribute("data-putenggame-button-asset", "replacement");
  button.setAttribute("data-putenggame-button-pressed-asset", "pressed-replacement");
  const replacementCleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: (id: string) => `/assets/${id}.png` },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  expect(
    button.querySelector<HTMLImageElement>(
      "[data-putenggame-button-asset-image] img",
    )?.src,
  ).toContain("/assets/replacement.png");
  expect(
    button.querySelector<HTMLImageElement>(
      "[data-putenggame-button-pressed-image] img",
    )?.src,
  ).toContain("/assets/pressed-replacement.png");
  expect(button.style).toMatchObject({
    left: "42%",
    top: "35%",
    width: "180px",
    height: "48px",
    scale: "1.5 1.5",
    borderWidth: "1px",
    borderStyle: "solid",
  });
  replacementCleanup();
});

it("shows hover feedback from XR pointer movement without treating touch as hover", () => {
  const button = document.createElement("button");
  button.setAttribute("data-putenggame-button-asset", "normal");
  button.setAttribute("data-putenggame-button-pressed-asset", "pressed");
  button.setAttribute("data-putenggame-motion", "button-feedback");
  button.setAttribute("data-putenggame-motion-mode", "visual");
  button.setAttribute("data-putenggame-motion-duration", "5");
  button.setAttribute("data-putenggame-motion-feedback", "hover-press");
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: (id: string) => `/assets/${id}.png` },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  const pressed = button.querySelector<HTMLElement>(
    "[data-putenggame-button-pressed-image]",
  )!;

  const xrMove = new PointerEvent("pointermove", {
    bubbles: true,
    pointerType: "xr",
    clientX: 20,
    clientY: 20,
  });
  expect(xrMove.pointerType).toBe("xr");
  expect(xrMove.bubbles).toBe(true);
  button.dispatchEvent(xrMove);

  expect(pressed.style.visibility).toBe("hidden");
  expect(button.style.transform).toContain("scale(1.08)");
  button.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "xr", button: 0, bubbles: true }));
  expect(pressed.style.visibility).toBe("visible");
  window.dispatchEvent(new PointerEvent("pointerup", { pointerType: "xr" }));
  expect(pressed.style.visibility).toBe("hidden");

  button.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "xr" }));
  button.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      pointerType: "touch",
      clientX: 20,
      clientY: 20,
    }),
  );

  expect(pressed.style.visibility).toBe("hidden");
  expect(button.style.transform).toBe("");

  cleanup();
});

it("hides and restores the original background when only a pressed asset is set", () => {
  const button = document.createElement("button");
  button.style.backgroundImage = 'url("default.png")';
  button.setAttribute("data-putenggame-button-pressed-asset", "pressed");
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: (id: string) => `/assets/${id}.png` },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  expect(button.style.backgroundImage).toBe("none");
  window.dispatchEvent(new PointerEvent("pointerup"));
  expect(button.style.backgroundImage).toContain("default.png");
  cleanup();
});

it("saves button label movement on its own attribute, not on the button", () => {
  const source =
    '<main>\n  <button style="color: red">Continue</button>\n</main>';
  const updated = setPlayableElementAttributes(
    source,
    { line: 2, column: 3 },
    "button",
    { "data-putenggame-button-label-translate": "4cqw -2cqh" },
  );

  expect(updated).toContain(
    '<button style="color: red" data-putenggame-button-label-translate="4cqw -2cqh">',
  );
  expect(updated).not.toContain("translate:");
});

it("uses the previous single scale value for scenes without axis-specific scales", () => {
  const button = document.createElement("button");
  button.setAttribute("data-putenggame-button-asset-scale", "175");
  expect(playableButtonAssetScales(button)).toEqual({ x: 175, y: 175 });

  button.setAttribute("data-putenggame-button-asset-scale-x", "240");
  expect(playableButtonAssetScales(button)).toEqual({ x: 240, y: 175 });
});

it("composes button frame scaling with the background-asset scaling", () => {
  const button = document.createElement("button");
  button.style.scale = "1.5";
  button.setAttribute("data-putenggame-button-asset", "normal");
  button.setAttribute("data-putenggame-button-asset-scale-x", "150");
  button.setAttribute("data-putenggame-button-asset-scale-y", "80");
  expect(playableElementTransformScale(button, "2.25 1.2")).toBe(1.5);
  expect(playableElementRuntimeScale(button, 1.5)).toBe("2.25 1.2");

  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: (id: string) => `/assets/${id}.png` },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  expect(button.style.scale).toBe("2.25 1.2");
  cleanup();
  expect(button.style.scale).toBe("1.5");
});

it("routes a completed hold to success and an untouched charge to timeout", () => {
  const callbacks: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    callbacks.push(callback);
    return callbacks.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const createContext = (emit: ReturnType<typeof vi.fn>) =>
    ({
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: () => "" },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: { emit, fail: emit, back: async () => {}, connected: () => true },
    }) as never;
  const success = vi.fn(async () => {});
  const held = document.createElement("button");
  held.setAttribute("data-putenggame-motion", "hold-charge");
  held.setAttribute("data-putenggame-motion-mode", "interactive");
  held.setAttribute("data-putenggame-motion-duration", "1");
  held.setAttribute("data-putenggame-motion-timeout-duration", "5");
  held.setAttribute("data-putenggame-motion-signal", "success");
  const heldCleanup = mountPlayableMotionElement(held, createContext(success));
  held.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  callbacks.pop()!(window.performance.now() + 1100);
  expect(success).toHaveBeenCalledWith("success");
  heldCleanup();

  const timeout = vi.fn(async () => {});
  const untouched = document.createElement("div");
  untouched.setAttribute("data-putenggame-motion", "hold-charge");
  untouched.setAttribute("data-putenggame-motion-mode", "interactive");
  untouched.setAttribute("data-putenggame-motion-duration", "1");
  untouched.setAttribute("data-putenggame-motion-timeout-duration", "3");
  untouched.setAttribute("data-putenggame-motion-timeout", "timeout");
  const timeoutCleanup = mountPlayableMotionElement(
    untouched,
    createContext(timeout),
  );
  callbacks.pop()!(window.performance.now() + 3000);
  expect(timeout).toHaveBeenCalledWith("timeout");
  timeoutCleanup();
  vi.restoreAllMocks();
});

it("reports interactive motion timeouts through the failure navigation path", () => {
  const callbacks: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    callbacks.push(callback);
    return callbacks.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const emit = vi.fn(async () => {});
  const fail = vi.fn(async () => {});
  const root = document.createElement("div").attachShadow({ mode: "open" });
  root.innerHTML =
    '<main data-putenggame-continue-without-input="true"></main>';
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "countdown",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "1",
    "data-putenggame-motion-timeout": "fail",
  }))
    button.setAttribute(name, value);
  const cleanup = mountPlayableMotionElement(
    button,
    {
      root,
      assets: { url: () => "" },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: { emit, fail, back: async () => {}, connected: () => true },
    } as never,
  );

  callbacks.shift()!(window.performance.now() + 1100);
  expect(emit).not.toHaveBeenCalled();
  expect(fail).toHaveBeenCalledWith("fail");
  cleanup();
  vi.restoreAllMocks();
});

it("freezes an interactive motion timeout for the full scene waiting interval", () => {
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const root = document.createElement("div").attachShadow({ mode: "open" });
  root.innerHTML =
    '<main data-putenggame-awaiting-input><button data-putenggame-motion="countdown" data-putenggame-motion-mode="interactive" data-putenggame-motion-duration="1" data-putenggame-motion-timeout="timeout"></button></main>';
  const button = root.querySelector("button")!;
  const fail = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root,
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail,
      back: async () => {},
      connected: () => true,
    },
  });
  const startedAt = window.performance.now();
  frames.shift()!(startedAt + 5000);
  expect(fail).not.toHaveBeenCalled();

  const resumedAt = startedAt + 8000;
  root.querySelector("main")!.dispatchEvent(
    new CustomEvent("putenggame:motion-resume", {
      bubbles: true,
      detail: resumedAt,
    }),
  );
  root.querySelector("main")!.removeAttribute(
    "data-putenggame-awaiting-input",
  );
  frames.shift()!(resumedAt + 1001);
  expect(fail).toHaveBeenCalledWith("timeout");
  cleanup();
  vi.restoreAllMocks();
});

it("renders a supplied ring image with a timed circular reveal and rotation", () => {
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "progress-ring",
    "data-putenggame-motion-mode": "visual",
    "data-putenggame-motion-duration": "4",
    "data-putenggame-motion-ring-asset": "ring-image",
    "data-putenggame-motion-ring-asset-scale": "150",
    "data-putenggame-motion-ring-fill": "reveal",
    "data-putenggame-motion-ring-rotation": "counterclockwise",
  }))
    button.setAttribute(name, value);
  const cleanup = mountPlayableMotionElement(
    button,
    {
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: (id: string) => `/assets/${id}.png` },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit: async () => {},
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    },
  );
  const ring = button.querySelector<HTMLImageElement>(
    "[data-putenggame-motion-ring]",
  )!;
  expect(ring.src).toContain("/assets/ring-image.png");
  expect(ring.style.transform).toContain("scale(1.5)");
  frames.shift()!(window.performance.now() + 2000);
  expect(ring.style.maskImage).toMatch(/180(?:\.\d+)?deg/);
  expect(ring.style.transform).toMatch(/rotate\(180(?:\.\d+)?deg\)/);
  expect(ring.style.transform).toContain("scale(1.5)");
  expect(ring.style.maskImage).toMatch(/from -180(?:\.\d+)?deg/);
  cleanup();
  vi.restoreAllMocks();
});

it("does not add the built-in white ring around a custom button base image", () => {
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-button-asset": "base-image",
    "data-putenggame-motion": "progress-ring",
    "data-putenggame-motion-mode": "visual",
    "data-putenggame-motion-duration": "4",
  }))
    button.setAttribute(name, value);
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: (id: string) => `/assets/${id}.png` },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  expect(
    button.querySelector("[data-putenggame-button-asset-image] img"),
  ).not.toBeNull();
  expect(button.querySelector("[data-putenggame-motion-ring]")).toBeNull();
  expect(button.querySelector("svg")).toBeNull();
  cleanup();
});

it("makes ring-countdown button bases circular and restores their authored size", () => {
  const button = document.createElement("button");
  button.style.width = "180px";
  button.style.height = "48px";
  button.style.minWidth = "120px";
  button.style.padding = "8px";
  button.style.borderRadius = "6px";
  button.setAttribute("data-putenggame-motion", "progress-ring");
  button.setAttribute("data-putenggame-motion-mode", "visual");
  button.setAttribute("data-putenggame-motion-duration", "5");
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  expect(button.style.width).toBe("5em");
  expect(button.style.height).toBe("5em");
  expect(button.style.minWidth).toBe("0");
  expect(button.style.padding).toBe("0px");
  expect(button.style.borderRadius).toBe("50%");
  expect(button.style.aspectRatio).toBe("1 / 1");
  cleanup();
  expect(button.style.width).toBe("180px");
  expect(button.style.height).toBe("48px");
  expect(button.style.minWidth).toBe("120px");
  expect(button.style.padding).toBe("8px");
  expect(button.style.borderRadius).toBe("6px");
});

it("drains countdown bars left to right and fills charge bars left to right", () => {
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window.performance, "now").mockReturnValue(100);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const createContext = () =>
    ({
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: () => "" },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit: async () => {},
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    }) as never;
  const countdown = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "progress-bar",
    "data-putenggame-motion-mode": "visual",
    "data-putenggame-motion-duration": "4",
  }))
    countdown.setAttribute(name, value);
  const countdownCleanup = mountPlayableMotionElement(
    countdown,
    createContext(),
  );
  const countdownFill = countdown.querySelector<HTMLElement>(
    "[data-putenggame-motion-fill]",
  )!;
  expect(countdownFill.style.transformOrigin).toBe("right center");
  expect(countdownFill.style.transform).toBe("scaleX(1)");
  frames.shift()!(4100);
  expect(countdownFill.style.transform).toBe("scaleX(0)");
  countdownCleanup();

  const charge = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "hold-charge",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "4",
    "data-putenggame-motion-timeout-duration": "8",
    "data-putenggame-motion-feedback": "bounce-hover-press",
  }))
    charge.setAttribute(name, value);
  const chargeCleanup = mountPlayableMotionElement(charge, createContext());
  const chargeFill = charge.querySelector<HTMLElement>(
    "[data-putenggame-motion-fill]",
  )!;
  expect(chargeFill.style.transformOrigin).toBe("left center");
  expect(chargeFill.style.transform).toBe("scaleX(0)");
  charge.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  frames.pop()!(2100);
  expect(chargeFill.style.transform).toBe("scaleX(0.5)");
  frames.pop()!(4100);
  expect(chargeFill.style.transform).toBe("scaleX(1)");
  chargeCleanup();
  vi.restoreAllMocks();
});

it("keeps the custom base intact under a circular hold-charge ring", () => {
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window.performance, "now").mockReturnValue(100);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const button = document.createElement("button");
  button.style.transform = "translate(-50%, -50%)";
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "hold-charge",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "4",
    "data-putenggame-motion-timeout-duration": "8",
    "data-putenggame-motion-interaction": "hold",
    "data-putenggame-button-shape": "circle",
    "data-putenggame-button-asset": "base",
    "data-putenggame-motion-feedback": "bounce-hover-press",
  }))
    button.setAttribute(name, value);
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: (id: string) => `/assets/${id}.png` },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  const ring = button.querySelector<SVGCircleElement>("svg circle:last-child")!;
  expect(ring).not.toBeNull();
  expect(ring.style.visibility).toBe("hidden");
  expect(button.querySelector("[data-putenggame-motion-fill]")).toBeNull();
  const base = button.querySelector<HTMLImageElement>("[data-putenggame-button-asset-image] img")!;
  Object.defineProperty(base, "naturalWidth", { value: 300 });
  Object.defineProperty(base, "naturalHeight", { value: 140 });
  base.dispatchEvent(new Event("load"));
  expect(button.style.width).toBe("300px");
  expect(button.style.height).toBe("140px");
  expect(button.style.borderRadius).toBe("0px");

  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  frames.pop()!(2100);
  expect(
    Number(ring.getAttribute("stroke-dasharray")?.split(" ")[0]),
  ).toBeCloseTo((2 * Math.PI * 44) / 2);
  expect(ring.style.visibility).toBe("visible");
  expect(button.style.transform).toBe("translate(-50%, -50%)");
  expect(button.style.width).toBe("300px");
  expect(button.style.height).toBe("140px");

  button.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  expect(ring.style.visibility).toBe("hidden");
  cleanup();
  vi.restoreAllMocks();
});

it("replaces the circular hold-charge track with its selected progress image", () => {
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window.performance, "now").mockReturnValue(100);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "hold-charge",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "4",
    "data-putenggame-motion-interaction": "hold",
    "data-putenggame-button-shape": "circle",
    "data-putenggame-motion-bar-asset": "progress-image",
    "data-putenggame-motion-bar-asset-scale": "125",
    "data-putenggame-motion-bar-asset-x": "4",
  }))
    button.setAttribute(name, value);
  const cleanup = mountPlayableMotionElement(
    button,
    {
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: (id: string) => `/assets/${id}.png` },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit: async () => {},
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    },
  );

  const image = button.querySelector<SVGImageElement>(
    "svg image[data-putenggame-motion-bar]",
  )!;
  expect(image).not.toBeNull();
  expect(image.getAttribute("href")).toContain("/assets/progress-image.png");
  expect(image.ownerSVGElement?.style.transform).toBe("");
  const progress = button.querySelector<SVGPathElement>(
    "svg mask path[data-putenggame-motion-progress-mask]",
  )!;
  expect(progress).not.toBeNull();
  expect(progress.getAttribute("d")).toBe("");
  expect(progress.style.visibility).toBe("hidden");

  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  frames.pop()!(1100);
  expect(progress.getAttribute("d")).toContain(
    "M 50 50 L 50 -50 A 100 100 0 0 1 150 50 Z",
  );
  frames.pop()!(2100);
  expect(progress.style.visibility).toBe("visible");
  expect(progress.getAttribute("d")).toContain("A 100 100 0 0 1 50 150");
  expect(progress.getAttribute("d")).not.toContain("A 40 40");
  expect(image.getAttribute("width")).toBe("125");
  expect(image.getAttribute("x")).toBe("-9.14");
  expect(image.getAttribute("y")).toBe("-12.5");
  expect(image.getAttribute("preserveAspectRatio")).toBe("xMidYMid meet");

  button.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  expect(progress.style.visibility).toBe("hidden");
  expect(progress.getAttribute("d")).toBe("");

  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  frames.pop()!(4100);
  expect(progress.style.visibility).toBe("visible");
  expect(progress.getAttribute("d")).toContain(
    "A 100 100 0 0 1 50 150 A 100 100 0 0 1 50 -50",
  );
  cleanup();
  vi.restoreAllMocks();
});

it.each([-82, -77])(
  "keeps a circular hold-charge progress image visible with legacy rail offset %i",
  (offsetY) => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window.performance, "now").mockReturnValue(100);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const button = document.createElement("button");
    for (const [name, value] of Object.entries({
      "data-putenggame-motion": "hold-charge",
      "data-putenggame-motion-mode": "interactive",
      "data-putenggame-motion-duration": "5",
      "data-putenggame-button-shape": "circle",
      "data-putenggame-motion-bar-asset": "4",
      "data-putenggame-motion-bar-asset-scale": "103",
      "data-putenggame-motion-bar-asset-x": "-1",
      "data-putenggame-motion-bar-asset-y": String(offsetY),
    }))
      button.setAttribute(name, value);
    const cleanup = mountPlayableMotionElement(button, {
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: (id: string) => `/assets/${id}.png` },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit: async () => {},
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    });

    const image = button.querySelector<SVGImageElement>(
      "svg image[data-putenggame-motion-bar]",
    )!;
    const progress = button.querySelector<SVGPathElement>(
      "svg mask path[data-putenggame-motion-progress-mask]",
    )!;
    expect(image.getAttribute("x")).toBe("-2.34");
    expect(image.getAttribute("y")).toBe(
      String(Number((-1.5 + offsetY * 0.036).toFixed(3))),
    );

    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    frames.pop()!(1350);
    expect(progress.style.visibility).toBe("visible");
    expect(progress.getAttribute("d")).toContain(
      "M 50 50 L 50 -50 A 100 100 0 0 1 150 50",
    );
    cleanup();
    vi.restoreAllMocks();
  },
);

it("keeps a delayed circular charge button usable and repeatable after it appears", () => {
  const frames: FrameRequestCallback[] = [];
  let now = 100;
  vi.spyOn(window.performance, "now").mockImplementation(() => now);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const button = document.createElement("button");
  button.style.scale = "1.8";
  button.setAttribute("data-playable-timing-hidden", "");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "hold-charge",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "4",
    "data-putenggame-motion-timeout-duration": "8",
    "data-putenggame-button-shape": "circle",
    "data-putenggame-motion-bar-asset": "4",
    "data-putenggame-motion-bar-asset-scale": "103",
  }))
    button.setAttribute(name, value);
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: (id: string) => `/assets/${id}.png` },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  const progress = button.querySelector<SVGPathElement>(
    "svg mask path[data-putenggame-motion-progress-mask]",
  )!;
  const image = button.querySelector<SVGImageElement>(
    "svg image[data-putenggame-motion-bar]",
  )!;
  const svg = image.ownerSVGElement!;
  expect(button.style.scale).toBe("1.8");
  expect(svg.style.width).toBe("100%");
  expect(svg.style.height).toBe("100%");

  frames.pop()!(116);
  now = 10_116;
  frames.pop()!(now);
  button.removeAttribute("data-playable-timing-hidden");

  const chargeOnce = () => {
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    now += 2_000;
    frames.pop()!(now);
    expect(progress.style.visibility).toBe("visible");
    expect(progress.getAttribute("d")).toContain("A 100 100 0 0 1");
    button.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    expect(progress.style.visibility).toBe("hidden");
  };
  chargeOnce();
  chargeOnce();

  cleanup();
  vi.restoreAllMocks();
});

it("renders a selected progress image inside the independently animated bar fill", () => {
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window.performance, "now").mockReturnValue(100);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "progress-bar",
    "data-putenggame-motion-mode": "visual",
    "data-putenggame-motion-duration": "4",
    "data-putenggame-motion-bar-asset": "progress-image",
    "data-putenggame-motion-bar-asset-scale": "175",
    "data-putenggame-motion-bar-asset-x": "12",
    "data-putenggame-motion-bar-asset-y": "-8",
  }))
    button.setAttribute(name, value);
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: (id: string) => `/assets/${id}.png` },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  const image = button.querySelector<HTMLImageElement>(
    "[data-putenggame-motion-bar]",
  )!;
  expect(image.src).toContain("/assets/progress-image.png");
  expect(image.style.transform).toBe("translate(12%, -8%) scale(1.75)");
  const fill = image.parentElement!;
  expect(fill.style.transformOrigin).toBe("right center");
  expect(fill.parentElement?.style.background).toBe("transparent");
  frames.shift()!(4100);
  expect(fill.style.transform).toBe("scaleX(0)");
  cleanup();
  vi.restoreAllMocks();
});

it("keeps the progress rail inside the button and orders it above or below its label", () => {
  const mount = (barLayer: "bottom" | "top") => {
    const button = document.createElement("button");
    button.textContent = "Charge";
    for (const [name, value] of Object.entries({
      "data-putenggame-motion": "hold-charge",
      "data-putenggame-motion-mode": "interactive",
      "data-putenggame-motion-duration": "3",
      "data-putenggame-motion-interaction": "hold",
      "data-putenggame-motion-bar-layer": barLayer,
      "data-putenggame-button-asset": "button-image",
    }))
      button.setAttribute(name, value);
    const cleanup = mountPlayableMotionElement(button, {
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: () => "" },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit: async () => {},
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    }, "/assets/button-image.png");
    return { button, cleanup };
  };

  const bottom = mount("bottom");
  const bottomOverlay = bottom.button.querySelector<HTMLElement>(
    "[data-putenggame-motion-ui]",
  )!;
  const label = bottom.button.querySelector<HTMLElement>(
    "[data-putenggame-button-label]",
  )!;
  expect(bottomOverlay.style.zIndex).toBe("-2");
  expect(
    bottom.button.querySelector<HTMLElement>(
      "[data-putenggame-button-asset-image]",
    )?.style.zIndex,
  ).toBe("-1");
  expect(label.style.zIndex).toBe("1");
  expect(parsePlayableMotionConfig(bottom.button)?.barLayer).toBe("bottom");
  bottom.cleanup();
  expect(bottom.button.textContent).toBe("Charge");
  expect(
    bottom.button.querySelector("[data-putenggame-button-label]"),
  ).toBeNull();

  const top = mount("top");
  expect(
    top.button.querySelector<HTMLElement>("[data-putenggame-motion-ui]")
      ?.style.zIndex,
  ).toBe("2");
  top.cleanup();
});

it("uses the same circular progress asset frame for editor previews and playback", async () => {
  const { circularHoldChargeAssetFrame } = await import(
    "../src/shared/playable-motion.js"
  );
  expect(
    circularHoldChargeAssetFrame({
      scale: 125,
      offsetX: 4,
      offsetY: -12,
    }),
  ).toEqual({
    x: -9.14,
    y: -12.932,
    width: 125,
    height: 125,
  });
});

it("recognizes repeated clicks as the configured success action", () => {
  const button = document.createElement("button");
  button.setAttribute("data-putenggame-motion", "countdown");
  button.setAttribute("data-putenggame-motion-mode", "interactive");
  button.setAttribute("data-putenggame-motion-duration", "5");
  button.setAttribute("data-putenggame-motion-interaction", "multi-click");
  button.setAttribute("data-putenggame-motion-required-count", "3");
  button.setAttribute("data-putenggame-motion-signal", "success");
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(
    button,
    {
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: () => "" },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit,
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    },
  );
  button.click();
  button.click();
  expect(emit).not.toHaveBeenCalled();
  button.click();
  expect(emit).toHaveBeenCalledWith("success");
  cleanup();
});

it("triggers a bouncing click button after consecutive player clicks", () => {
  const button = document.createElement("button");
  button.setAttribute("data-signal", "continue");
  button.setAttribute("data-putenggame-motion", "button-feedback");
  button.setAttribute("data-putenggame-motion-mode", "interactive");
  button.setAttribute("data-putenggame-motion-duration", "0.1");
  button.setAttribute(
    "data-putenggame-motion-feedback",
    "bounce-hover-press",
  );
  button.setAttribute("data-putenggame-motion-interaction", "multi-click");
  button.setAttribute("data-putenggame-motion-required-count", "3");
  button.setAttribute("data-putenggame-motion-signal", "continue");
  const route = vi.fn();
  button.addEventListener("click", route);
  Object.defineProperty(button, "animate", {
    configurable: true,
    value: vi.fn(() => ({
      pause: vi.fn(),
      play: vi.fn(),
      cancel: vi.fn(),
    })),
  });
  let now = 0;
  const performanceNow = vi
    .spyOn(window.performance, "now")
    .mockImplementation(() => now);
  const cleanup = mountPlayableMotionElement(
    button,
    {
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: () => "" },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit: async () => {},
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    },
  );

  button.click();
  button.click();
  expect(route).not.toHaveBeenCalled();
  now = 700;
  button.click();
  now = 800;
  button.click();
  expect(route).not.toHaveBeenCalled();
  now = 900;
  button.click();
  expect(route).toHaveBeenCalledOnce();

  cleanup();
  performanceNow.mockRestore();
});

it("accepts a quick click only when the pointer press is under 250 ms", () => {
  const button = document.createElement("button");
  button.setAttribute("data-putenggame-motion", "countdown");
  button.setAttribute("data-putenggame-motion-mode", "interactive");
  button.setAttribute("data-putenggame-motion-duration", "5");
  button.setAttribute("data-putenggame-motion-interaction", "quick-click");
  button.setAttribute("data-putenggame-motion-signal", "success");
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(
    button,
    {
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: () => "" },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit,
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    },
  );
  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  button.click();
  expect(emit).toHaveBeenCalledWith("success");
  cleanup();
});

it("plays hover-grow and press-shrink without changing the authored element scale", () => {
  const button = document.createElement("button");
  button.style.scale = "1.5";
  button.style.transform = "translate(-50%, -50%)";
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "countdown",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "5",
    "data-putenggame-motion-interaction": "click",
    "data-putenggame-motion-feedback": "hover-press",
  }))
    button.setAttribute(name, value);
  const cleanup = mountPlayableMotionElement(
    button,
    {
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: () => "" },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit: async () => {},
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    },
  );
  button.dispatchEvent(
    new PointerEvent("pointerenter", { pointerType: "mouse" }),
  );
  expect(button.style.transform).toBe("translate(-50%, -50%) scale(1.08)");
  expect(button.style.scale).toBe("1.5");
  button.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" }));
  expect(button.style.transform).toBe("translate(-50%, -50%) scale(0.92)");
  expect(button.style.scale).toBe("1.5");
  window.dispatchEvent(new PointerEvent("pointerup"));
  expect(button.style.transform).toBe("translate(-50%, -50%) scale(1.08)");
  button.dispatchEvent(
    new PointerEvent("pointerleave", { pointerType: "mouse" }),
  );
  expect(button.style.transform).toBe("translate(-50%, -50%)");
  expect(button.style.scale).toBe("1.5");
  cleanup();
  expect(button.style.scale).toBe("1.5");
});

it("keeps feedback centered without changing the editor's transform origin", () => {
  const button = document.createElement("button");
  button.style.transform = "translate(-50%, -50%)";
  button.setAttribute("data-putenggame-motion", "button-feedback");
  button.setAttribute("data-putenggame-motion-mode", "visual");
  button.setAttribute("data-putenggame-motion-duration", "5");
  button.setAttribute("data-putenggame-motion-feedback", "hover-press");
  Object.defineProperty(button, "getBoundingClientRect", {
    value: () => {
      const transform = button.style.transform;
      const compensation =
        /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(transform);
      const x = compensation ? Number(compensation[1]) : 0;
      const y = compensation ? Number(compensation[2]) : 0;
      const origin = button.style.getPropertyValue("transform-origin");
      const isScaled = /scale\(1\.08\)|scale\(0\.92\)/.test(transform);
      const shiftX = origin === "80% 40%" && isScaled ? 20 : 0;
      const shiftY = origin === "80% 40%" && isScaled ? 10 : 0;
      return {
        x: 150 + shiftX + x,
        y: 130 + shiftY + y,
        width: 100,
        height: 40,
        left: 150 + shiftX + x,
        top: 130 + shiftY + y,
        right: 250 + shiftX + x,
        bottom: 170 + shiftY + y,
      };
    },
  });
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  button.style.setProperty("transform-origin", "80% 40%", "important");

  button.dispatchEvent(
    new PointerEvent("pointerenter", { pointerType: "mouse" }),
  );

  expect(button.style.getPropertyValue("transform-origin")).toBe("80% 40%");
  expect(button.style.getPropertyPriority("transform-origin")).toBe("important");
  expect(button.style.transform).toMatch(
    /^translate\(-20px,\s*-10px\) translate\(-50%, -50%\) scale\(1\.08\)$/,
  );
  let rect = button.getBoundingClientRect();
  expect(rect.left + rect.width / 2).toBe(200);
  expect(rect.top + rect.height / 2).toBe(150);

  button.dispatchEvent(new PointerEvent("pointerdown"));
  expect(button.style.transform).toContain("translate(-20px, -10px)");
  expect(button.style.transform).toContain("scale(0.92)");
  rect = button.getBoundingClientRect();
  expect(rect.left + rect.width / 2).toBe(200);
  expect(rect.top + rect.height / 2).toBe(150);

  window.dispatchEvent(new PointerEvent("pointerup"));
  expect(button.style.transform).toContain("scale(1.08)");
  expect(button.style.getPropertyValue("transform-origin")).toBe("80% 40%");

  button.dispatchEvent(
    new PointerEvent("pointerleave", { pointerType: "mouse" }),
  );
  expect(button.style.getPropertyValue("transform-origin")).toBe("80% 40%");
  expect(button.style.getPropertyPriority("transform-origin")).toBe("important");
  expect(button.style.transform).toBe("translate(-50%, -50%)");

  cleanup();
});

it("compensates idle pulse position while retaining an authored transform origin", () => {
  const button = document.createElement("button");
  button.style.transform = "translate(-50%, -50%)";
  button.style.setProperty("transform-origin", "80% 40%", "important");
  button.setAttribute("data-putenggame-motion", "button-feedback");
  button.setAttribute("data-putenggame-motion-mode", "visual");
  button.setAttribute("data-putenggame-motion-duration", "0.1");
  button.setAttribute(
    "data-putenggame-motion-feedback",
    "idle-pulse-hover-press",
  );
  Object.defineProperty(button, "getBoundingClientRect", {
    value: () => {
      const transform = button.style.transform;
      const compensation =
        /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(transform);
      const x = compensation ? Number(compensation[1]) : 0;
      const y = compensation ? Number(compensation[2]) : 0;
      const scaled = transform.includes("scale(1.06)");
      const shiftX = scaled ? 20 : 0;
      const shiftY = scaled ? 10 : 0;
      return {
        left: 150 + shiftX + x,
        top: 130 + shiftY + y,
        right: 250 + shiftX + x,
        bottom: 170 + shiftY + y,
        width: 100,
        height: 40,
      } as DOMRect;
    },
  });
  const animate = vi.fn(
    (_frames: Keyframe[], _options: KeyframeAnimationOptions) => ({
      playState: "running",
      cancel: vi.fn(),
      finished: Promise.resolve(),
    }),
  );
  Object.defineProperty(button, "animate", {
    configurable: true,
    value: animate,
  });

  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  expect(button.style.getPropertyValue("transform-origin")).toBe("80% 40%");
  expect(button.style.getPropertyPriority("transform-origin")).toBe("important");
  expect(animate.mock.calls[0]?.[0]).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        transform:
          "translate(-20px, -10px) translate(-50%, -50%) scale(1.06)",
      }),
    ]),
  );
  cleanup();
  expect(button.style.getPropertyValue("transform-origin")).toBe("80% 40%");
});

it("routes only the configured swipe direction to its success exit", () => {
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "progress-ring",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "5",
    "data-putenggame-motion-interaction": "swipe-left",
    "data-putenggame-motion-signal": "success",
  }))
    button.setAttribute(name, value);
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(
    button,
    {
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: () => "" },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit,
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    },
  );
  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      pointerId: 1,
      clientX: 100,
      clientY: 20,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointerup", {
      bubbles: true,
      pointerId: 1,
      clientX: 20,
      clientY: 20,
    }),
  );
  expect(emit).toHaveBeenCalledWith("success");
  cleanup();
});

it("routes each swipe-button direction and ignores a mismatched swipe", () => {
  const directions = [
    ["swipe-left", -80, 0],
    ["swipe-right", 80, 0],
    ["swipe-up", 0, -80],
    ["swipe-down", 0, 80],
  ] as const;
  for (const [expected, dx, dy] of directions) {
    const button = document.createElement("button");
    button.setAttribute("data-putenggame-motion", "swipe-button");
    button.setAttribute("data-putenggame-motion-mode", "interactive");
    button.setAttribute("data-putenggame-motion-duration", "1");
    button.setAttribute("data-putenggame-motion-interaction", expected);
    button.setAttribute("data-putenggame-motion-signal", "success");
    const emit = vi.fn(async () => {});
    const cleanup = mountPlayableMotionElement(button, {
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: () => "" },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit,
        fail: async () => {},
        back: async () => {},
        connected: () => true,
      },
    });
    button.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        pointerId: 1,
        clientX: 100,
        clientY: 100,
      }),
    );
    button.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        pointerId: 1,
        clientX: 100 + dx,
        clientY: 100 + dy,
      }),
    );
    expect(emit, expected).toHaveBeenCalledWith("success");
    cleanup();
  }

  const wrong = document.createElement("button");
  wrong.setAttribute("data-putenggame-motion", "swipe-button");
  wrong.setAttribute("data-putenggame-motion-mode", "interactive");
  wrong.setAttribute("data-putenggame-motion-duration", "1");
  wrong.setAttribute("data-putenggame-motion-interaction", "swipe-left");
  wrong.setAttribute("data-putenggame-motion-signal", "success");
  const emitWrong = vi.fn(async () => {});
  const cleanupWrong = mountPlayableMotionElement(wrong, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: emitWrong,
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  wrong.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      pointerId: 2,
      clientX: 20,
      clientY: 20,
    }),
  );
  wrong.dispatchEvent(
    new PointerEvent("pointerup", {
      bubbles: true,
      pointerId: 2,
      clientX: 100,
      clientY: 20,
    }),
  );
  expect(emitWrong).not.toHaveBeenCalled();
  cleanupWrong();
});

it("routes a wrong-axis rectangular swipe to failure", () => {
  const button = document.createElement("button");
  button.setAttribute("data-putenggame-motion", "swipe-button");
  button.setAttribute("data-putenggame-motion-mode", "interactive");
  button.setAttribute("data-putenggame-motion-duration", "1");
  button.setAttribute("data-putenggame-motion-interaction", "swipe-left");
  button.setAttribute("data-putenggame-motion-signal", "success");
  button.setAttribute("data-putenggame-motion-timeout", "failure");
  const emit = vi.fn(async () => {});
  const fail = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit,
      fail,
      back: async () => {},
      connected: () => true,
    },
  });
  const thumb = button.querySelector<HTMLElement>(
    "[data-putenggame-swipe-thumb]",
  )!;
  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 1,
      clientX: 100,
      clientY: 100,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 1,
      clientX: 140,
      clientY: 100,
    }),
  );
  expect(thumb.style.left).toBe("88%");
  button.dispatchEvent(
    new PointerEvent("pointerup", {
      pointerId: 1,
      clientX: 140,
      clientY: 100,
    }),
  );
  expect(emit).not.toHaveBeenCalled();
  expect(fail).toHaveBeenCalledWith("failure");
  cleanup();
});

it("keeps a rectangular swipe button where it was released and ignores clicks", () => {
  const button = document.createElement("button");
  button.setAttribute("data-putenggame-motion", "swipe-button");
  button.setAttribute("data-putenggame-motion-mode", "interactive");
  button.setAttribute("data-putenggame-motion-duration", "1");
  button.setAttribute("data-putenggame-motion-interaction", "swipe-left");
  button.setAttribute("data-putenggame-motion-signal", "success");
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit,
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  button.dispatchEvent(new PointerEvent("pointerdown", {
    pointerId: 1,
    clientX: 100,
    clientY: 100,
  }));
  button.dispatchEvent(new PointerEvent("pointermove", {
    pointerId: 1,
    clientX: 80,
    clientY: 100,
  }));
  button.dispatchEvent(new PointerEvent("pointerup", {
    pointerId: 1,
    clientX: 80,
    clientY: 100,
  }));
  const thumb = button.querySelector<HTMLElement>("[data-putenggame-swipe-thumb]")!;
  expect(Number.parseFloat(thumb.style.left)).toBeCloseTo(50, 3);
  button.click();
  expect(emit).not.toHaveBeenCalled();
  cleanup();
});

it.each([
  ["two-way", "swipe-left", 6, 0.5, "failure"],
  ["two-way", "swipe-left", 6, -1, "failure"],
  ["two-way", "swipe-left", 6, 1, "success"],
  ["one-way", "swipe-right", 6, 0.75, "failure"],
  ["one-way", "swipe-left", 94, -0.5, "failure"],
  ["one-way", "swipe-left", 94, -1, "success"],
] as const)("aligns the industrial %s %s layers and requires the opposite endpoint (drag %s, %s)", (behavior, direction, start, fraction, outcome) => {
  const root = document.createElement("div").attachShadow({ mode: "open" });
  root.innerHTML = `<button ${motionAttributes({
    kind: "swipe-button", mode: "interactive", duration: 1, buttonTheme: "industrial",
    swipeBehavior: behavior, interaction: direction, signal: "correct", timeoutSignal: "incorrect",
  })}></button>`;
  const element = root.querySelector("button")!;
  const emit = vi.fn(async () => {});
  const fail = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(element, {
    root, assets: { url: () => "" },
    state: {} as never, session: {} as never, story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: { emit, fail, back: async () => {}, connected: () => true },
  });
  try {
    const rail = element.querySelector<HTMLElement>("[data-putenggame-swipe-rail]")!;
    const thumb = element.querySelector<HTMLElement>("[data-putenggame-swipe-thumb]")!;
    expect(rail.style.aspectRatio).toBe("1026 / 71");
    expect(parseFloat(thumb.style.width) / 100).toBeCloseTo(114 / 1026, 5);
    expect(thumb.style.left).toBe(`${start}%`);
    vi.spyOn(rail, "getBoundingClientRect").mockReturnValue({ width: 400 } as DOMRect);
    element.dispatchEvent(new PointerEvent("pointerdown", { clientX: 400, clientY: 50 }));
    element.dispatchEvent(new PointerEvent("pointerup", { clientX: 400 + 352 * fraction, clientY: 50 }));
    expect(thumb.style.left).toBe(`${outcome === "success" ? 100 - start : start}%`);
    if (outcome === "success") {
      expect(emit).toHaveBeenCalledExactlyOnceWith("correct");
      expect(fail).not.toHaveBeenCalled();
    } else {
      expect(fail).toHaveBeenCalledExactlyOnceWith("incorrect");
      expect(emit).not.toHaveBeenCalled();
    }
  } finally {
    cleanup();
  }
});

it.each(["swipe-right", "swipe-left"] as const)(
  "reveals the industrial rail behind the handle and clears it on reset (%s)",
  (interaction) => {
    const root = document.createElement("div").attachShadow({ mode: "open" });
    root.innerHTML = `<button ${motionAttributes({
      kind: "swipe-button", mode: "interactive", duration: 1, buttonTheme: "industrial",
      swipeBehavior: "one-way", interaction, signal: "correct", timeoutSignal: "incorrect",
    })}></button>`;
    const button = root.querySelector("button")!;
    const emit = vi.fn(async () => {});
    const fail = vi.fn(async () => {});
    const cleanup = mountPlayableMotionElement(button, {
      root, assets: { url: () => "" },
      state: {} as never, session: {} as never, story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: { emit, fail, back: async () => {}, connected: () => true },
    });
    try {
      const rail = button.querySelector<HTMLElement>("[data-putenggame-swipe-rail]")!;
      const thumb = rail.querySelector<HTMLElement>("[data-putenggame-swipe-thumb]")!;
      const fill = rail.querySelector<HTMLElement>("[data-putenggame-swipe-fill]")!;
      expect(rail.style.background.includes(INDUSTRIAL_BUTTON_ART.swipeRail)).toBe(false);
      expect(fill.style.background.includes(INDUSTRIAL_BUTTON_ART.swipeRail)).toBe(true);
      vi.spyOn(rail, "getBoundingClientRect").mockReturnValue({ width: 400 } as DOMRect);
      const right = interaction === "swipe-right";
      const drag = (type: string, distance = 0) => button.dispatchEvent(
        new PointerEvent(type, { clientX: 400 + (right ? distance : -distance), clientY: 50 }),
      );
      const check = (position: number, clipped: number) => {
        expect(thumb.style.left).toBe(`${right ? position : 100 - position}%`);
        expect(fill.style.clipPath).toBe(
          right ? `inset(0 ${clipped}% 0 0)` : `inset(0 0 0 ${clipped}%)`,
        );
      };
      check(6, 100);
      drag("pointerdown");
      check(6, 100);
      drag("pointermove", 176);
      check(50, 50);
      drag("pointermove", 88);
      check(28, 72);
      drag("pointercancel");
      check(6, 100);
      expect(fail).not.toHaveBeenCalled();
      drag("pointerdown");
      drag("pointerup", 176);
      check(6, 100);
      expect(fail).toHaveBeenCalledExactlyOnceWith("incorrect");
      button.dispatchEvent(new Event(PLAYABLE_MOTION_WINDOW_EVENT));
      drag("pointerdown");
      drag("pointerup", 352);
      check(94, 0);
      expect(emit).toHaveBeenCalledExactlyOnceWith("correct");
      button.dispatchEvent(new Event(PLAYABLE_MOTION_WINDOW_EVENT));
      check(6, 100);
    } finally {
      cleanup();
    }
  },
);

it("maps swipe movement to the rendered rail instead of a fixed distance", () => {
  const button = document.createElement("button");
  button.setAttribute("data-putenggame-motion", "swipe-button");
  button.setAttribute("data-putenggame-motion-mode", "interactive");
  button.setAttribute("data-putenggame-motion-duration", "1");
  button.setAttribute("data-putenggame-motion-interaction", "swipe-left");
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit,
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  const rail = button.querySelector<HTMLElement>(
    "[data-putenggame-swipe-rail]",
  )!;
  vi.spyOn(rail, "getBoundingClientRect").mockReturnValue({
    width: 200,
  } as DOMRect);
  const thumb = button.querySelector<HTMLElement>(
    "[data-putenggame-swipe-thumb]",
  )!;

  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 1,
      clientX: 100,
      clientY: 100,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 1,
      clientX: 50,
      clientY: 100,
    }),
  );

  expect(Number.parseFloat(thumb.style.left)).toBeCloseTo(63, 3);
  expect(emit).not.toHaveBeenCalled();
  cleanup();
});

it("uses the selected direction for one-way swipe buttons", () => {
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "swipe-button",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "1",
    "data-putenggame-motion-interaction": "swipe-down",
    "data-putenggame-motion-signal": "success",
  }))
    button.setAttribute(name, value);
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit,
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  const rail = button.querySelector<HTMLElement>(
    "[data-putenggame-swipe-rail]",
  )!;
  const thumb = button.querySelector<HTMLElement>(
    "[data-putenggame-swipe-thumb]",
  )!;
  expect(rail.style.inset).toBe("4% 12%");
  expect(thumb.style.left).toBe("50%");
  expect(thumb.style.top).toBe("12%");

  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 1,
      clientX: 100,
      clientY: 100,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 1,
      clientX: 100,
      clientY: 140,
    }),
  );
  expect(thumb.style.top).toBe("88%");
  button.dispatchEvent(
    new PointerEvent("pointerup", {
      pointerId: 1,
      clientX: 100,
      clientY: 140,
    }),
  );
  expect(emit).toHaveBeenCalledWith("success");
  cleanup();
});

it("allows both directions on the selected axis for two-way swipe buttons", () => {
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "swipe-button",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "1",
    "data-putenggame-motion-interaction": "swipe-left",
    "data-putenggame-motion-swipe-behavior": "two-way",
    "data-putenggame-motion-signal": "success",
  }))
    button.setAttribute(name, value);
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit,
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  const thumb = button.querySelector<HTMLElement>(
    "[data-putenggame-swipe-thumb]",
  )!;
  expect(thumb.style.left).toBe("12%");
  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 1,
      clientX: 100,
      clientY: 100,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 1,
      clientX: 140,
      clientY: 100,
    }),
  );
  expect(Number.parseFloat(thumb.style.left)).toBeGreaterThan(12);
  button.dispatchEvent(
    new PointerEvent("pointerup", {
      pointerId: 1,
      clientX: 160,
      clientY: 100,
    }),
  );
  expect(emit).toHaveBeenCalledWith("success");
  cleanup();
});

it("starts a generated horizontal swipe at the left and lets the player slide it right", () => {
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "swipe-button",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "1",
    "data-putenggame-motion-interaction": "swipe-any",
    "data-putenggame-motion-signal": "success",
    "data-putenggame-story-tree-generated": "true",
  })) button.setAttribute(name, value);
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit,
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  const thumb = button.querySelector<HTMLElement>("[data-putenggame-swipe-thumb]")!;
  expect(thumb.style.left).toBe("12%");
  button.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 3, clientX: 100, clientY: 100 }));
  button.dispatchEvent(new PointerEvent("pointermove", { pointerId: 3, clientX: 140, clientY: 100 }));
  expect(Number.parseFloat(thumb.style.left)).toBeGreaterThan(12);
  button.dispatchEvent(new PointerEvent("pointerup", { pointerId: 3, clientX: 160, clientY: 100 }));
  expect(emit).toHaveBeenCalledWith("success");
  cleanup();
});

it("moves a floating swipe button along its hidden directional track", () => {
  const button = document.createElement("button");
  button.style.left = "50%";
  button.style.top = "50%";
  button.style.transform = "translate(-50%, -50%)";
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "swipe-button",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "1",
    "data-putenggame-motion-interaction": "swipe-up",
    "data-putenggame-motion-swipe-style": "floating",
    "data-putenggame-motion-swipe-behavior": "one-way",
    "data-putenggame-motion-signal": "success",
  }))
    button.setAttribute(name, value);
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit,
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 2,
      clientX: 100,
      clientY: 100,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 2,
      clientX: 100,
      clientY: 60,
    }),
  );
  expect(button.style.top).toBe("calc(50% - 40px)");
  expect(button.style.left).toBe("50%");

  button.dispatchEvent(
    new PointerEvent("pointerup", {
      pointerId: 2,
      clientX: 100,
      clientY: 60,
    }),
  );
  expect(emit).toHaveBeenCalledWith("success");
  cleanup();
  expect(button.style.top).toBe("50%");
  expect(button.style.left).toBe("50%");
});

it("uses the correct exit only at the swipe endpoint and fails incomplete swipes", () => {
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "swipe-button",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "1",
    "data-putenggame-motion-interaction": "swipe-left",
    "data-putenggame-motion-swipe-behavior": "two-way",
    "data-putenggame-motion-signal": "correct",
    "data-putenggame-motion-timeout": "incorrect",
  }))
    button.setAttribute(name, value);
  const emit = vi.fn(async () => {});
  const fail = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: { emit, fail, back: async () => {}, connected: () => true },
  });
  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      pointerId: 1,
      clientX: 100,
      clientY: 100,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointerup", {
      bubbles: true,
      pointerId: 1,
      clientX: 160,
      clientY: 100,
    }),
  );
  expect(emit).toHaveBeenCalledWith("correct");
  expect(fail).not.toHaveBeenCalled();
  cleanup();

  const incomplete = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "swipe-button",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "1",
    "data-putenggame-motion-interaction": "swipe-left",
    "data-putenggame-motion-swipe-behavior": "two-way",
    "data-putenggame-motion-signal": "correct",
    "data-putenggame-motion-timeout": "incorrect",
  }))
    incomplete.setAttribute(name, value);
  const incompleteFail = vi.fn(async () => {});
  const incompleteCleanup = mountPlayableMotionElement(incomplete, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: vi.fn(async () => {}),
      fail: incompleteFail,
      back: async () => {},
      connected: () => true,
    },
  });
  incomplete.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      pointerId: 2,
      clientX: 100,
      clientY: 100,
    }),
  );
  incomplete.dispatchEvent(
    new PointerEvent("pointerup", {
      bubbles: true,
      pointerId: 2,
      clientX: 110,
      clientY: 100,
    }),
  );
  expect(incompleteFail).toHaveBeenCalledWith("incorrect");
  incompleteCleanup();
});

it("moves a floating two-way swipe button on its selected axis", () => {
  const button = document.createElement("button");
  button.style.left = "50%";
  button.style.top = "50%";
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "swipe-button",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "1",
    "data-putenggame-motion-interaction": "swipe-left",
    "data-putenggame-motion-swipe-style": "floating",
    "data-putenggame-motion-swipe-behavior": "two-way",
    "data-putenggame-motion-signal": "success",
  }))
    button.setAttribute(name, value);
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit,
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 1,
      clientX: 100,
      clientY: 100,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 1,
      clientX: 100,
      clientY: 60,
    }),
  );
  expect(button.style.left).toBe("50%");
  expect(button.style.top).toBe("50%");
  button.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1 }));

  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 2,
      clientX: 100,
      clientY: 100,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 2,
      clientX: 140,
      clientY: 100,
    }),
  );
  expect(button.style.left).toBe("calc(50% + 40px)");
  expect(button.style.top).toBe("50%");
  button.dispatchEvent(
    new PointerEvent("pointerup", {
      pointerId: 2,
      clientX: 140,
      clientY: 100,
    }),
  );
  expect(emit).toHaveBeenCalledWith("success");
  cleanup();
});

it("limits a floating swipe to the displayed arrow length", () => {
  const surface = document.createElement("div");
  const root = surface.attachShadow({ mode: "open" });
  const button = document.createElement("button");
  root.append(button);
  button.style.left = "50%";
  button.style.top = "50%";
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "swipe-button",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "1",
    "data-putenggame-motion-interaction": "swipe-up",
    "data-putenggame-motion-swipe-style": "floating",
    "data-putenggame-motion-signal": "success",
  }))
    button.setAttribute(name, value);
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root,
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit,
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  vi.spyOn(surface, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    right: 300,
    bottom: 200,
    width: 300,
    height: 200,
  } as DOMRect);
  vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
    left: 110,
    top: 60,
    right: 190,
    bottom: 140,
    width: 80,
    height: 80,
  } as DOMRect);
  Object.defineProperty(button, "offsetWidth", { configurable: true, value: 80 });
  Object.defineProperty(button, "offsetHeight", { configurable: true, value: 80 });

  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 1,
      clientX: 150,
      clientY: 100,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 1,
      clientX: 150,
      clientY: 5,
    }),
  );
  expect(button.style.top).toBe("calc(50% - 95px)");
  expect(emit).not.toHaveBeenCalled();
  button.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 1,
      clientX: 150,
      clientY: -20,
    }),
  );
  expect(button.style.top).toBe("calc(50% - 96px)");
  button.dispatchEvent(
    new PointerEvent("pointerup", {
      pointerId: 1,
      clientX: 150,
      clientY: 0,
    }),
  );
  expect(emit).toHaveBeenCalledWith("success");
  cleanup();
});

it("disables a floating swipe button after its first successful swipe", () => {
  const button = document.createElement("button");
  button.style.left = "50%";
  button.style.top = "50%";
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "swipe-button",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "10",
    "data-putenggame-motion-interaction": "swipe-up",
    "data-putenggame-motion-swipe-style": "floating",
    "data-putenggame-motion-signal": "success",
  }))
    button.setAttribute(name, value);
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit,
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  const swipe = (pointerId: number) => {
    button.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId,
        clientX: 100,
        clientY: 100,
      }),
    );
    button.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId,
        clientX: 100,
        clientY: 60,
      }),
    );
    button.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId,
        clientX: 100,
        clientY: 60,
      }),
    );
  };

  swipe(1);
  expect(emit).toHaveBeenCalledTimes(1);
  expect(button.style.top).toBe("calc(50% - 40px)");
  swipe(2);
  expect(emit).toHaveBeenCalledTimes(1);
  expect(button.style.top).toBe("calc(50% - 40px)");
  cleanup();
});

it("pulses floating swipe buttons while idle and stops the hint after success", async () => {
  const button = document.createElement("button");
  button.style.left = "50%";
  button.style.top = "50%";
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "swipe-button",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "10",
    "data-putenggame-motion-interaction": "swipe-up",
    "data-putenggame-motion-swipe-style": "floating",
    "data-putenggame-motion-signal": "success",
  }))
    button.setAttribute(name, value);
  document.body.append(button);
  const animations: Array<{ cancel: ReturnType<typeof vi.fn>; playState: string }> = [];
  const animate = vi.fn((_frames: Keyframe[], _options: KeyframeAnimationOptions) => {
    const animation = {
      playState: "running",
      finished: Promise.resolve(),
      cancel: vi.fn(() => {
        animation.playState = "idle";
      }),
    };
    animations.push(animation);
    return animation as unknown as Animation;
  });
  Object.defineProperty(button, "animate", { configurable: true, value: animate });
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit,
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  expect(animate).toHaveBeenCalledOnce();
  expect(animate.mock.calls[0]![0][1]).toEqual(
    expect.objectContaining({
      transform: "scale(1.06)",
      boxShadow: "0 0 0.45em 0.16em currentColor",
    }),
  );

  const swipe = (pointerId: number, distance: number) => {
    button.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId,
        clientX: 100,
        clientY: 100,
      }),
    );
    button.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId,
        clientX: 100,
        clientY: 100 - distance,
      }),
    );
    button.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId,
        clientX: 100,
        clientY: 100 - distance,
      }),
    );
    button.dispatchEvent(
      new PointerEvent("pointerleave", {
        pointerId,
        pointerType: "mouse",
      }),
    );
  };

  swipe(1, 40);
  await Promise.resolve();
  expect(emit).toHaveBeenCalledOnce();
  expect(animations[0]!.cancel).toHaveBeenCalledOnce();
  expect(animate).toHaveBeenCalledOnce();

  cleanup();
  button.remove();
  vi.restoreAllMocks();
});

it("hides a floating swipe button after success when the preset requests it", () => {
  const button = document.createElement("button");
  button.style.left = "50%";
  button.style.top = "50%";
  button.style.visibility = "visible";
  for (const [name, value] of Object.entries({
    "data-putenggame-motion": "swipe-button",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "10",
    "data-putenggame-motion-interaction": "swipe-up",
    "data-putenggame-motion-swipe-style": "floating",
    "data-putenggame-motion-disappear-after-swipe": "true",
    "data-putenggame-motion-signal": "success",
  }))
    button.setAttribute(name, value);
  expect(parsePlayableMotionConfig(button)?.disappearAfterSwipe).toBe(true);
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 1,
      clientX: 100,
      clientY: 100,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 1,
      clientX: 100,
      clientY: 60,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointerup", {
      pointerId: 1,
      clientX: 100,
      clientY: 60,
    }),
  );

  expect(button.style.visibility).toBe("hidden");
  cleanup();
  expect(button.style.visibility).toBe("visible");
});

it("hides swipe decorations for floating buttons but keeps the base image", () => {
  const button = document.createElement("button");
  button.style.background = "red";
  button.style.border = "2px solid red";
  for (const [name, value] of Object.entries({
    "data-putenggame-button-asset": "base-image",
    "data-putenggame-motion": "swipe-button",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "1",
    "data-putenggame-motion-interaction": "swipe-up",
    "data-putenggame-motion-signal": "success",
    "data-putenggame-motion-swipe-style": "floating",
    "data-putenggame-motion-swipe-asset": "direction-image",
    "data-putenggame-motion-swipe-thumb-asset": "thumb-image",
  }))
    button.setAttribute(name, value);
  const emit = vi.fn(async () => {});
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: (id) => `/assets/${id}.png` },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit,
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });

  expect(
    button.querySelector<HTMLElement>("[data-putenggame-button-asset-image]")
      ?.style.visibility,
  ).not.toBe("hidden");
  expect(button.querySelector("[data-putenggame-swipe-cue]")).toBeNull();
  expect(
    button.querySelector<HTMLElement>("[data-putenggame-swipe-rail]")
      ?.style.visibility,
  ).toBe("hidden");
  expect(
    button.querySelector<HTMLElement>("[data-putenggame-swipe-thumb]")
      ?.style.visibility,
  ).toBe("hidden");
  expect(
    button.querySelector<HTMLElement>("[data-putenggame-swipe-rail]")
      ?.style.background,
  ).toContain("/assets/direction-image.png");
  expect(
    button.querySelector<HTMLElement>("[data-putenggame-swipe-thumb]")
      ?.style.background,
  ).toContain("/assets/thumb-image.png");
  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      pointerId: 4,
      clientX: 20,
      clientY: 100,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      pointerId: 4,
      clientX: 20,
      clientY: 20,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointerup", {
      bubbles: true,
      pointerId: 4,
      clientX: 20,
      clientY: 20,
    }),
  );
  expect(emit).toHaveBeenCalledWith("success");
  cleanup();
  expect(button.style.background).toBe("red");
  expect(button.style.border).toBe("2px solid red");
});

it("omits swipe hint animations while keeping the thumb draggable", () => {
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const animateDescriptor = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "animate",
  );
  const animate = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "animate", {
    configurable: true,
    value: animate,
  });
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    "data-putenggame-button-asset": "base-image",
    "data-putenggame-motion": "swipe-button",
    "data-putenggame-motion-mode": "interactive",
    "data-putenggame-motion-duration": "1",
    "data-putenggame-motion-interaction": "swipe-left",
    "data-putenggame-motion-swipe-style": "base",
  }))
    button.setAttribute(name, value);
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: (id) => `/assets/${id}.png` },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  });
  const thumb = button.querySelector<HTMLElement>(
    "[data-putenggame-swipe-thumb]",
  )!;
  expect(
    button.querySelector("[data-putenggame-button-asset-image] img"),
  ).not.toBeNull();
  expect(button.querySelector("[data-putenggame-swipe-cue]")).toBeNull();
  expect(
    button.querySelector<HTMLElement>("[data-putenggame-swipe-rail]")
      ?.style.visibility,
  ).toBe("inherit");
  expect(animate).not.toHaveBeenCalled();
  button.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      pointerId: 3,
      pointerType: "mouse",
      clientX: 20,
      clientY: 20,
    }),
  );
  button.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      pointerId: 3,
      pointerType: "mouse",
      clientX: 0,
      clientY: 20,
    }),
  );
  expect(Number.parseFloat(thumb.style.left)).toBeLessThan(88);
  button.dispatchEvent(
    new PointerEvent("pointerup", {
      bubbles: true,
      pointerId: 3,
      pointerType: "mouse",
      clientX: 0,
      clientY: 20,
    }),
  );
  cleanup();
  expect(animate).not.toHaveBeenCalled();
  if (animateDescriptor)
    Object.defineProperty(
      HTMLElement.prototype,
      "animate",
      animateDescriptor,
    );
  else Reflect.deleteProperty(HTMLElement.prototype, "animate");
  vi.restoreAllMocks();
});

it("rejects invalid required-click counts instead of treating a missing value as zero", () => {
  const button = document.createElement("button");
  button.setAttribute("data-putenggame-motion", "countdown");
  button.setAttribute("data-putenggame-motion-mode", "interactive");
  button.setAttribute("data-putenggame-motion-duration", "5");
  button.setAttribute("data-putenggame-motion-required-count", "0");
  expect(parsePlayableMotionConfig(button)).toBeUndefined();
  button.removeAttribute("data-putenggame-motion-required-count");
  expect(parsePlayableMotionConfig(button)?.requiredCount).toBeUndefined();
});

it("stores the node no-input option on the scene root and preserves other markup", () => {
  const html = '<main class="stage"><button>Go</button></main>';
  const enabled = setPlayableContinueWithoutInput(html, true)!;
  expect(playableContinueWithoutInput(enabled)).toBe(true);
  expect(enabled).toContain('<main class="stage" data-putenggame-continue-without-input="true">');
  expect(setPlayableContinueWithoutInput(enabled, false)).toBe(html);
  expect(playableContinueWithoutInput(html)).toBe(false);
});

it("keeps legacy no-input behavior and stores the explicit wait mode", () => {
  const legacy = '<main class="stage"><button>Go</button></main>';
  expect(playableNoInputMode(legacy)).toBeUndefined();
  const continued = setPlayableNoInputMode(legacy, "continue")!;
  expect(playableNoInputMode(continued)).toBe("continue");
  const waiting = setPlayableNoInputMode(legacy, "wait")!;
  expect(playableNoInputMode(waiting)).toBe("wait");
  expect(waiting).toContain('data-putenggame-no-input-mode="wait"');
  expect(setPlayableNoInputMode(waiting, undefined)).toBe(legacy);
});

it("inserts a source-backed button preset with an independently connectable signal", () => {
  const inserted = insertPlayableButtonPreset(
    '<main class="stage">\n</main>',
    "nodes/start/index.html",
    "putenggame-button-new",
    "button-1",
    "新按钮",
    {
      kind: "progress-ring",
      mode: "visual",
      duration: 5,
      buttonShape: "circle",
      signal: "button-1",
      ringAssetId: "ring-image",
      ringAssetScale: 135,
      barAssetId: "progress-image",
      barLayer: "bottom",
      ringFill: "deplete",
      ringRotation: "clockwise",
    },
    "base-image",
    "pressed-image",
    "继续",
    "Microsoft YaHei",
  );

  expect(inserted?.html).toContain(
    'id="putenggame-button-new" type="button" aria-label="继续" data-signal="button-1" data-putenggame-button-preset',
  );
  expect(inserted?.source).toBe("nodes/start/index.html:2:1");
  expect(inserted?.html).toContain('data-putenggame-motion="progress-ring"');
  expect(inserted?.html).toContain(
    'data-putenggame-button-shape="rectangle"',
  );
  expect(inserted?.html).toContain(
    "min-width:14cqw;min-height:2.8125cqw;box-sizing:border-box;white-space:pre;overflow:visible;padding:0.5625cqw 2cqw;border-radius:6px",
  );
  expect(inserted?.html).toContain(
    'data-putenggame-motion-signal="button-1"',
  );
  expect(inserted?.html).toContain(
    'data-putenggame-button-asset="base-image"',
  );
  expect(inserted?.html).toContain(
    'data-putenggame-motion-ring-asset-scale="135"',
  );
  expect(inserted?.html).toContain(
    'data-putenggame-button-pressed-asset="pressed-image"',
  );
  expect(inserted?.html).toContain(
    'font-family:Microsoft YaHei;cursor:pointer">继续</button>',
  );
  expect(inserted?.html).toContain(
    'data-putenggame-motion-bar-asset="progress-image"',
  );
  expect(inserted?.html).toContain(
    'data-putenggame-motion-bar-layer="bottom"',
  );
  expect(
    insertPlayableButtonPreset(
      "<main></main>",
      "nodes/start/index.html",
      "putenggame-button-invalid",
      "not a signal",
      "Button",
    ),
  ).toBeUndefined();
});

it("allows button IDs that are prefixes of other existing button IDs", () => {
  const html =
    '<main><button id="putenggame-button-route-2">Existing</button></main>';
  const inserted = insertPlayableButtonPreset(
    html,
    "nodes/choice/index.html",
    "putenggame-button-route",
    "route",
    "New route",
  );

  expect(inserted?.html).toContain('id="putenggame-button-route"');
  expect(
    insertPlayableButtonPreset(
      inserted!.html,
      "nodes/choice/index.html",
      "putenggame-button-route",
      "route",
      "Duplicate",
    ),
  ).toBeUndefined();
});

it("inserts a video-end return button with both image states and its label", () => {
  const inserted = insertPlayableButtonPreset(
    "<main></main>",
    "nodes/ending/index.html",
    "putenggame-button-back",
    undefined,
    "返回",
    {
      kind: "button-feedback",
      mode: "visual",
      duration: 0.1,
      feedback: "hover-press",
    },
    "back-normal",
    "back-pressed",
    "重新选择",
    undefined,
    "back",
  );

  expect(inserted?.html).toContain(
    'data-putenggame-button-action="back" data-putenggame-show-after-video-end',
  );
  expect(inserted?.html).toContain(
    'data-putenggame-button-asset="back-normal"',
  );
  expect(inserted?.html).toContain(
    'data-putenggame-button-pressed-asset="back-pressed"',
  );
  expect(inserted?.html).toContain('aria-label="重新选择"');
  expect(inserted?.html).toContain(">重新选择</button>");
  expect(inserted?.html).toContain(
    "width:14cqw;height:auto;min-width:0;min-height:0;padding:0;border-radius:0;aspect-ratio:auto",
  );
});

it("preserves explicit button line breaks in saved markup", () => {
  const html = '<main><button data-signal="next">Old</button></main>';
  expect(replacePlayableSignalButtonText(html, "node.html", "next", "First line\nSecond line"))
    .toContain(">First line\nSecond line</button>");
});

it("keeps a replacement at its intrinsic size across multiline text edits and remounts", async () => {
  const button = document.createElement("button");
  button.textContent = "First";
  button.setAttribute("data-putenggame-button-preset", "");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset, "normal");
  const cleanup = mountPlayableMotionElement(button, {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "/normal.png" },
    state: {} as never, session: {} as never, story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: { emit: async () => {}, fail: async () => {}, back: async () => {}, connected: () => false },
  });
  const image = button.querySelector<HTMLImageElement>("img")!;
  Object.defineProperty(image, "naturalWidth", { value: 600 });
  Object.defineProperty(image, "naturalHeight", { value: 100 });
  image.dispatchEvent(new Event("load"));
  expect(button.style.aspectRatio).toBe("600 / 100");
  button.querySelector<HTMLElement>("[data-putenggame-button-label]")!.textContent = "First\nSecond";
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(button.style.width).toBe("600px");
  expect(button.style.height).toBe("100px");
  expect(button.style.aspectRatio).toBe("600 / 100");
  cleanup();
  const cleanupNext = mountPlayableMotionElement(button, {} as never, "/replacement.png");
  const next = button.querySelector<HTMLImageElement>("img")!;
  Object.defineProperty(next, "naturalWidth", { value: 76 });
  Object.defineProperty(next, "naturalHeight", { value: 92 });
  next.dispatchEvent(new Event("load"));
  image.dispatchEvent(new Event("load"));
  expect(button.style.width).toBe("76px");
  expect(button.style.height).toBe("92px");
  cleanupNext();
});

it("matches the return-button frame to its normal-state image ratio", () => {
  const button = document.createElement("button");
  button.style.width = "14cqw";
  button.style.height = "auto";
  const originalWidth = button.style.width;
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.buttonAction, "back");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.asset, "return-normal");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.kind, "button-feedback");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.mode, "visual");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.duration, "0.1");
  button.setAttribute(PLAYABLE_MOTION_ATTRIBUTES.feedback, "hover-press");
  const cleanup = mountPlayableMotionElement(
    button,
    {
      root: document.createElement("div").attachShadow({ mode: "open" }),
      assets: { url: () => "/return.png" },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit: async () => {},
        fail: async () => {},
        back: async () => {},
        connected: () => false,
      },
    },
    "/return.png",
  );
  const image = button.querySelector<HTMLImageElement>(
    "[data-putenggame-button-asset-image] img",
  )!;
  Object.defineProperty(image, "naturalWidth", {
    configurable: true,
    value: 240,
  });
  Object.defineProperty(image, "naturalHeight", {
    configurable: true,
    value: 80,
  });
  image.dispatchEvent(new Event("load"));

  expect(button.style.aspectRatio).toBe("240 / 80");
  expect(button.style.width).toBe("240px");
  expect(button.style.height).toBe("80px");
  cleanup();
  expect(button.style.width).toBe(originalWidth);
  expect(button.style.height).toBe("auto");
});

it("inserts the bouncing click preset as a rectangular control", () => {
  const inserted = insertPlayableButtonPreset(
    "<main></main>",
    "nodes/start/index.html",
    "putenggame-button-bounce",
    "button-bounce",
    "点击",
    {
      kind: "button-feedback",
      mode: "interactive",
      duration: 0.1,
      feedback: "bounce-hover-press",
      interaction: "multi-click",
      requiredCount: 4,
      signal: "button-bounce",
    },
  );

  expect(inserted?.html).toContain(
    "min-width:14cqw;min-height:2.8125cqw;box-sizing:border-box;white-space:pre;overflow:visible;padding:0.5625cqw 2cqw;border-radius:6px",
  );
  expect(inserted?.html).toContain(
    'data-putenggame-motion-feedback="bounce-hover-press"',
  );
  expect(inserted?.html).toContain(
    'data-putenggame-motion-interaction="multi-click"',
  );
  expect(inserted?.html).toContain(
    'data-putenggame-motion-required-count="4"',
  );
  expect(inserted?.html).toContain(
    'data-putenggame-motion-signal="button-bounce"',
  );
});

it("adds a textless ripple-hint button that leaves its click handling alone", () => {
  const button = document.createElement("button");
  button.setAttribute("data-signal", "open-door");
  button.setAttribute("data-putenggame-motion", "button-feedback");
  button.setAttribute("data-putenggame-motion-mode", "visual");
  button.setAttribute("data-putenggame-motion-duration", "0.1");
  button.setAttribute("data-putenggame-motion-feedback", "ripple-hint");
  const existingClick = vi.fn();
  const emit = vi.fn(async () => {});
  button.addEventListener("click", existingClick);
  const root = document.createElement("div").attachShadow({ mode: "open" });
  root.append(button);
  const originalAnimate = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "animate",
  );
  const animations: Array<{ cancel: ReturnType<typeof vi.fn> }> = [];
  const animate = vi.fn(
    (_keyframes: Keyframe[], _options: KeyframeAnimationOptions) => {
      const animation = { cancel: vi.fn() };
      animations.push(animation);
      return animation as unknown as Animation;
    },
  );
  Object.defineProperty(HTMLElement.prototype, "animate", {
    configurable: true,
    value: animate,
  });

  try {
    const cleanup = mountPlayableMotionElement(button, {
      root,
      assets: { url: () => "" },
      state: {} as never,
      session: {} as never,
      story: {} as never,
      lifecycle: { signal: new AbortController().signal },
      navigation: {
        emit,
        fail: emit,
        back: async () => {},
        connected: () => true,
      },
    });

    expect(button.querySelectorAll("[data-putenggame-ripple-hint]")).toHaveLength(2);
    expect(animate).toHaveBeenCalledTimes(2);
    expect(animate.mock.calls[0]?.[1]).toMatchObject({
      duration: 1800,
      iterations: Infinity,
      delay: 0,
    });
    expect(animate.mock.calls[1]?.[1]).toMatchObject({
      duration: 1800,
      iterations: Infinity,
      delay: 900,
    });
    button.click();
    expect(existingClick).toHaveBeenCalledOnce();
    expect(emit).not.toHaveBeenCalled();

    cleanup();
    expect(button.querySelector("[data-putenggame-ripple-hint]")).toBeNull();
    expect(
      animations.every((animation) => animation.cancel.mock.calls.length === 1),
    ).toBe(true);
  } finally {
    if (originalAnimate)
      Object.defineProperty(HTMLElement.prototype, "animate", originalAnimate);
    else delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
  }
});

it("inserts the ripple-hint preset without visible button text", () => {
  const inserted = insertPlayableButtonPreset(
    "<main></main>",
    "nodes/start/index.html",
    "putenggame-button-hint",
    "button-hint",
    "扩散提示",
    {
      kind: "button-feedback",
      mode: "visual",
      duration: 0.1,
      buttonShape: "circle",
      feedback: "ripple-hint",
    },
    undefined,
    undefined,
    "",
  );

  expect(inserted?.html).toContain('aria-label="扩散提示"');
  expect(inserted?.html).toContain('data-putenggame-motion-feedback="ripple-hint"');
  expect(inserted?.html).toContain(
    "width:2.2cqw;height:1.2375cqw;min-width:0;min-height:0;padding:0;border-radius:3px",
  );
  expect(inserted?.html).toMatch(/<\/button>/);
  expect(inserted?.html).not.toContain(">扩散提示</button>");
});

it.each(
  PLAYABLE_BUTTON_FEEDBACKS.filter((feedback) =>
    [
      "idle-float",
      "idle-glow",
      "hover-lift",
      "success-check",
      "error-shake",
      "selected-toggle",
    ].includes(feedback),
  ),
)("mounts the %s button motion", (feedback) => {
  const originalAnimate = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "animate",
  );
  Object.defineProperty(HTMLElement.prototype, "animate", {
    configurable: true,
    value: vi.fn(() => ({
      cancel: vi.fn(),
      pause: vi.fn(),
      play: vi.fn(),
    }) as unknown as Animation),
  });
  const button = document.createElement("button");
  for (const [name, value] of Object.entries({
    [PLAYABLE_MOTION_ATTRIBUTES.kind]: "button-feedback",
    [PLAYABLE_MOTION_ATTRIBUTES.mode]: "visual",
    [PLAYABLE_MOTION_ATTRIBUTES.duration]: "0.1",
    [PLAYABLE_MOTION_ATTRIBUTES.feedback]: feedback,
  }))
    button.setAttribute(name, value);
  const context = {
    root: document.createElement("div").attachShadow({ mode: "open" }),
    assets: { url: () => "" },
    state: {} as never,
    session: {} as never,
    story: {} as never,
    lifecycle: { signal: new AbortController().signal },
    navigation: {
      emit: async () => {},
      fail: async () => {},
      back: async () => {},
      connected: () => true,
    },
  };

  let cleanup = () => {};
  try {
    cleanup = mountPlayableMotionElement(button, context);
    expect(parsePlayableMotionConfig(button)?.feedback).toBe(feedback);
    if (feedback === "idle-float" || feedback === "idle-glow")
      expect(HTMLElement.prototype.animate).toHaveBeenCalled();
    if (feedback === "hover-lift") {
      button.dispatchEvent(
        new PointerEvent("pointerenter", {
          bubbles: true,
          pointerType: "mouse",
        }),
      );
      expect(button.style.getPropertyValue("translate")).toBe("0 -4px");
      button.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }),
      );
      expect(button.style.getPropertyValue("scale")).toBe("0.96");
    }
    if (feedback === "success-check" || feedback === "error-shake") {
      button.click();
      expect(
        document.body.querySelector(
          `[data-putenggame-button-feedback="${feedback}"]`,
        ),
      ).not.toBeNull();
    }
    if (feedback === "selected-toggle") {
      button.click();
      expect(button.getAttribute("aria-pressed")).toBe("true");
      button.click();
      expect(button.getAttribute("aria-pressed")).toBe("false");
    }
    cleanup();
    expect(
      document.body.querySelector("[data-putenggame-button-feedback]"),
    ).toBeNull();
  } finally {
    cleanup();
    if (originalAnimate)
      Object.defineProperty(HTMLElement.prototype, "animate", originalAnimate);
    else Reflect.deleteProperty(HTMLElement.prototype, "animate");
  }
});

