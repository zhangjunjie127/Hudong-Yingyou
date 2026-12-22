// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const useWorkspaceAssetUrl = vi.fn(
  (
    _projectId: string | undefined,
    filePath: string,
    _revision: number,
    libraryAssetId?: string,
  ) => ({
    url: libraryAssetId ? `library:${libraryAssetId}` : filePath || undefined,
  }),
);
vi.doMock(path.resolve("src/renderer/use-workspace-asset-url.ts"), () => ({
  useWorkspaceAssetUrl,
}));

const { getPlayableNodeButtonPreviews, PlayableNodeButtonPreviews } =
  await import("../src/renderer/playable-node-button-preview.js");
const { insertPlayableButtonPreset, PLAYABLE_BUTTON_PRESET_STYLE } =
  await import("../src/shared/playable-motion.js");
const { SYSTEM_BUTTON_ART } =
  await import("../src/shared/system-button-art.generated.js");
const { ANCIENT_BUTTON_ART } =
  await import("../src/shared/ancient-button-art.generated.js");
const { INDUSTRIAL_BUTTON_ART } =
  await import("../src/shared/industrial-button-art.generated.js");

it.each(["scifi", "cartoon", "realistic"])(
  "shows system artwork for retired %s choices under nodes",
  (theme) => {
    const previews = getPlayableNodeButtonPreviews(
      `<button data-signal="choice" data-putenggame-button-theme="${theme}">Choose</button>`,
      {},
    );
    expect(previews[0]?.style.backgroundImage).toContain(SYSTEM_BUTTON_ART.click.default);
  },
);

it("shows modern glass artwork and prompt overlay under the node", async () => {
  const { MODERN_BUTTON_ART } = await import("../src/shared/modern-button-art.generated.js");
  const previews = getPlayableNodeButtonPreviews(
    `<button data-signal="choice" data-putenggame-button-theme="modern" data-putenggame-button-variant="option">Choose</button>
     <button data-signal="tap" data-putenggame-button-theme="modern" data-putenggame-button-variant="prompt">Tap</button>`,
    {},
  );
  expect(previews[0]?.style.backgroundImage).toContain(MODERN_BUTTON_ART.optionDefault);
  expect(previews[1]?.style.backgroundImage).toContain(MODERN_BUTTON_ART.promptIndicator);
  expect(previews[1]?.promptFrame).toBe(MODERN_BUTTON_ART.promptFrame);
  expect(previews[0]?.style.backdropFilter).toBeUndefined();
});

it("shows ancient artwork with readable dark text under the node", () => {
  const previews = getPlayableNodeButtonPreviews(
    '<button data-signal="choice" data-putenggame-button-theme="ancient" style="color:white">Choose</button>',
    {},
  );
  expect(previews[0]?.style.backgroundImage).toContain(ANCIENT_BUTTON_ART.default);
  expect(previews[0]?.style.backgroundSize).toBe("contain");
  expect(previews[0]?.style.backgroundPosition).toBe("center");
  expect(previews[0]?.style.backgroundRepeat).toBe("no-repeat");
  expect(previews[0]?.theme).toBe("ancient");
  expect(previews[0]?.style.color).toBe("#4b3828");
});

it("shows industrial choice art and the flashing prompt layer under the node", () => {
  const previews = getPlayableNodeButtonPreviews(
    `<main>
      <button data-signal="choice" data-putenggame-button-theme="industrial"
        data-putenggame-button-variant="option">Choose</button>
      <button data-signal="prompt" data-putenggame-button-theme="industrial"
        data-putenggame-button-variant="prompt">Continue</button>
    </main>`,
    {},
  );
  expect(previews[0]?.style.backgroundImage).toContain(
    INDUSTRIAL_BUTTON_ART.optionDefault,
  );
  const prompt = previews[1]!;
  expect(prompt.style.backgroundImage?.includes(INDUSTRIAL_BUTTON_ART.promptIndicator)).toBe(true);
  expect(prompt.style.backgroundImage?.includes(INDUSTRIAL_BUTTON_ART.sharedDefault)).toBe(false);
  expect(prompt.promptFrame === INDUSTRIAL_BUTTON_ART.promptFrame).toBe(true);
  expect(prompt).not.toHaveProperty("promptIndicator");
});

it("uses the same system artwork in the main menu preview and player for new and saved templates", async () => {
  const { playablePreset } = await import("../src/daemon/playable-presets.js");
  const { mountPlayableMotionElement } = await import("../src/shared/playable-motion.js");
  const html = playablePreset("main-menu")!.source("Story").html;
  const legacy = html.replaceAll(' data-putenggame-button-theme="system"', "")
    .replaceAll(" data-putenggame-system-art", "");
  expect(legacy).not.toBe(html);
  for (const source of [html, legacy]) {
    const previews = getPlayableNodeButtonPreviews(source, {});
    const root = document.createElement("div");
    root.innerHTML = source;
    const buttons = root.querySelectorAll("button");
    expect(previews).toHaveLength(3);
    for (const [index, action] of ["new-game", "continue", "story-map"].entries()) {
      const button = buttons[index]!;
      const art = SYSTEM_BUTTON_ART[action]!;
      expect(previews[index]?.style.backgroundImage?.includes(art.default)).toBe(true);
      expect(previews[index]?.theme).toBe("system");
      const cleanup = mountPlayableMotionElement(button, {} as never);
      expect(button.style.backgroundImage.includes(art.default)).toBe(true);
      button.dispatchEvent(new Event("pointerdown"));
      expect(button.style.backgroundImage.includes(art.pressed)).toBe(true);
      cleanup();
    }
  }
});

it("does not replace custom menu images, colors or non-preset actions with system frames", () => {
  const previews = getPlayableNodeButtonPreviews(`
    <button data-putenggame-button-preset data-putenggame-button-action="continue" style="background-image:url(custom.png)">Resume</button>
    <button data-putenggame-button-preset data-putenggame-button-action="new-game" style="background-color:red">Play</button>
    <button data-putenggame-button-action="story-map">Map</button>
  `, {});
  expect(previews[0]?.style.backgroundImage).toContain("custom.png");
  expect(previews[1]?.style.backgroundImage).toBeUndefined();
  expect(previews[2]?.style.backgroundImage).toBeUndefined();
});

it("shows the new system image beneath a newly inserted choice", () => {
  const result = insertPlayableButtonPreset(
    "<main></main>", "scene.html", "putenggame-button-choice", "choice",
    "Choice", {
      kind: "button-feedback", mode: "visual", duration: 0.1,
      buttonTheme: "system", feedback: "hover-press",
    },
  );
  const previews = getPlayableNodeButtonPreviews(result!.html, {});
  expect(previews[0]?.style.backgroundImage).toContain(SYSTEM_BUTTON_ART.click.default);
  expect(previews[0]?.style.backgroundSize).toBe("contain");
  expect(previews[0]?.style.backgroundPosition).toBe("center");
  expect(previews[0]?.style.backgroundRepeat).toBe("no-repeat");
  expect(previews[0]?.style.background).toBeUndefined();
});

it("keeps the configured opaque backing color under system artwork previews", () => {
  const previews = getPlayableNodeButtonPreviews(
    `<button data-signal="continue" data-putenggame-button-action="continue"
      data-putenggame-button-theme="system" data-putenggame-system-art
      data-putenggame-system-art-opaque style="color: #92979d; background-color: rgb(24, 42, 61)">
      继续
    </button>`,
    {},
  );

  expect(previews[0]?.style.backgroundImage).toContain(SYSTEM_BUTTON_ART.continue.default);
  expect(previews[0]?.style.backgroundColor).toBe("rgb(24, 42, 61)");
  expect(previews[0]?.style.color).toBe("#92979d");
});

it("shows the Continue artwork in menu order even though it uses a save instead of an exit", () => {
  const previews = getPlayableNodeButtonPreviews(
    `<button data-signal="start" data-putenggame-button-action="new-game" data-putenggame-button-theme="industrial">Start</button>
     <button data-continue data-putenggame-button-action="continue" data-putenggame-button-theme="industrial">Continue <small>No save yet</small></button>
     <button data-signal="story-map" data-putenggame-button-action="story-map" data-putenggame-button-theme="industrial">Story map</button>`,
    {},
  );
  expect(previews.map(({ label }) => label)).toEqual(["Start", "Continue No save yet", "Story map"]);
  for (const preview of previews)
    expect(preview.style.backgroundImage).toContain(INDUSTRIAL_BUTTON_ART.sharedDefault);
});

it("keeps inline custom button background images proportional at a fixed size", () => {
  const previews = getPlayableNodeButtonPreviews(
    `<button data-signal="choice" style="background: url(custom-bg.png) 0 0 / 100% 100% no-repeat">
      Very long choice text that should not stretch the background artwork
    </button>`,
    {},
  );
  expect(previews[0]?.style.backgroundImage).toContain("custom-bg.png");
  expect(previews[0]?.style.backgroundSize).toBe("contain");
  expect(previews[0]?.style.backgroundPosition).toBe("center");
  expect(previews[0]?.style.backgroundRepeat).toBe("no-repeat");
  expect(previews[0]?.style.background).toBeUndefined();
});

it("updates old default choice previews without changing custom choices", () => {
  const previews = getPlayableNodeButtonPreviews(
    `<main>
      <button data-signal="old" style="background:${PLAYABLE_BUTTON_PRESET_STYLE.background}">Old</button>
      <button data-signal="custom" style="background: rgb(12, 34, 56)">Custom</button>
      <button data-signal="image" data-putenggame-button-asset="custom"
        style="background:${PLAYABLE_BUTTON_PRESET_STYLE.background}">Image</button>
    </main>`,
    { custom: { type: "image", source: { kind: "workspace", path: "button.png" } } },
  );
  expect(previews[0]?.style.backgroundImage).toContain(SYSTEM_BUTTON_ART.click.default);
  expect(previews[1]?.style.backgroundImage).toBeUndefined();
  expect(previews[2]?.style.backgroundImage).toBeUndefined();
  expect(previews[2]?.asset).toBeDefined();
});

it("extracts connected choice labels, default styling, and normal-state assets", () => {
  const previews = getPlayableNodeButtonPreviews(
    `<main>
      <button data-signal="open" data-putenggame-button-asset="normal"
        style="border-radius: 12px; color: rgb(255, 255, 255)">
        <span data-putenggame-button-label>Open the door</span>
      </button>
      <button>Not a choice</button>
      <button data-signal="missing">Continue</button>
    </main>`,
    {
      normal: {
        type: "image",
        source: { kind: "workspace", path: "assets/button.png" },
      },
      audio: {
        type: "audio",
        source: { kind: "workspace", path: "assets/click.wav" },
      },
    },
  );

  expect(previews).toHaveLength(2);
  expect(previews[0]).toMatchObject({
    label: "Open the door",
    asset: {
      type: "image",
      source: { kind: "workspace", path: "assets/button.png" },
    },
    style: {
      borderRadius: "0",
      border: "0",
      color: "rgb(255, 255, 255)",
      background: expect.any(String),
    },
  });
  expect(previews[1]).toMatchObject({ label: "Continue" });
  expect(previews[1]?.asset).toBeUndefined();
});

it("uses a replacement normal-state asset on the next preview render", () => {
  const previews = getPlayableNodeButtonPreviews(
    '<button data-signal="open" data-putenggame-button-asset="replacement">Open</button>',
    {
      replacement: {
        type: "image",
        source: { kind: "library", assetId: "replacement" },
      },
    },
  );

  expect(previews[0]?.asset).toEqual({
    type: "image",
    source: { kind: "library", assetId: "replacement" },
  });
});

it("does not keep the original background image behind a replacement asset", () => {
  const previews = getPlayableNodeButtonPreviews(
    `<button data-signal="open" data-putenggame-button-asset="replacement"
      style="background: url(old-button.png) center / cover no-repeat">
      <span data-putenggame-button-label>Open</span>
    </button>`,
    {
      replacement: {
        type: "image",
        source: { kind: "library", assetId: "replacement" },
      },
    },
  );

  expect(previews[0]?.style.background).toBe("transparent");
  expect(previews[0]?.asset?.source).toEqual({
    kind: "library",
    assetId: "replacement",
  });
});

it("updates the displayed image when the button asset changes", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const preview = (assetId: string) => ({
    id: "open-0",
    label: "Open",
    asset: {
      type: "image" as const,
      source: { kind: "library" as const, assetId },
    },
    style: {},
  });

  await act(async () => {
    root.render(
      createElement(PlayableNodeButtonPreviews, {
        previews: [preview("normal")],
      }),
    );
  });
  expect(container.querySelector("img")?.getAttribute("src")).toBe(
    "library:normal",
  );

  await act(async () => {
    root.render(
      createElement(PlayableNodeButtonPreviews, {
        previews: [preview("replacement")],
      }),
    );
  });
  expect(container.querySelector("img")?.getAttribute("src")).toBe(
    "library:replacement",
  );

  await act(async () => root.unmount());
  container.remove();
});

it("keeps node button preview dimensions fixed regardless of label length", async () => {
  const styles = readFileSync(path.resolve("src/renderer/styles.css"), "utf8");
  const start = styles.indexOf(".playable-node-button-previews");
  const end = styles.indexOf(".playable-node-open-button", start);
  const section = styles.slice(start, end);

  const styleElement = document.createElement("style");
  styleElement.textContent = section;
  document.head.append(styleElement);

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const previews = getPlayableNodeButtonPreviews(
    `<main>
      <button data-signal="short" data-putenggame-button-preset data-putenggame-system-art>短</button>
      <button data-signal="long" data-putenggame-button-preset data-putenggame-system-art>刘副厂长（一把按住图纸）：不行老许！这炉钢可是部里点名要的急件，明天下午必须装车！</button>
      <button data-signal="ancient" data-putenggame-button-preset data-putenggame-button-theme="ancient">古风选项很长很长</button>
      <button data-signal="option" data-putenggame-button-theme="industrial" data-putenggame-button-variant="option">Choice</button>
      <button data-signal="click" data-putenggame-button-theme="industrial" data-putenggame-motion="button-feedback">Next</button>
      <button data-signal="custom" data-putenggame-button-theme="industrial" data-putenggame-button-variant="option" data-putenggame-button-asset="other">Other</button>
    </main>`,
    { other: { type: "image", source: { kind: "workspace", path: "other.png" } } },
  );

  await act(async () => {
    root.render(createElement(PlayableNodeButtonPreviews, { previews }));
  });

  const items = Array.from(
    container.querySelectorAll<HTMLElement>(".playable-node-button-preview"),
  );
  expect(items).toHaveLength(6);
  for (const item of items) {
    const computed = getComputedStyle(item);
    expect(computed.height).toBe("36px");
    expect(computed.minHeight).toBe("36px");
    expect(computed.maxHeight).toBe("36px");
    expect(computed.overflow).toBe("hidden");
  }
  expect(items[2]?.classList.contains("is-ancient")).toBe(true);
  const optionLabel = getComputedStyle(items[3]!.querySelector("span")!);
  expect(optionLabel.marginLeft).toBe("15.5%");
  expect(optionLabel.position).toBe("relative");
  expect(optionLabel.top).toContain("-1.5%");
  expect(optionLabel.maxWidth).toBe("78.5%");
  expect(optionLabel.textAlign).toBe("left");
  for (const item of [items[4]!, items[5]!])
    expect(getComputedStyle(item.querySelector("span")!).marginLeft).not.toBe("15.5%");
  expect(items[0]?.style.backgroundSize).toBe("contain");
  expect(items[1]?.style.backgroundSize).toBe("contain");

  await act(async () => root.unmount());
  container.remove();
  styleElement.remove();
});

it("shows system artwork on the script-driven template controls, including generated affection choices", async () => {
  const { playablePreset } = await import("../src/daemon/playable-presets.js");
  for (const [id, frames] of Object.entries({
    choice: ["click", "click"], qte: ["click"], hotspot: ["ripple", "ripple"],
    ending: ["new-game"], "story-map": ["back"], affection: ["click", "click"],
  })) {
    const previews = getPlayableNodeButtonPreviews(playablePreset(id)!.source("Example").html, {});
    expect(previews.map(button => button.theme), id).toEqual(frames.map(() => "system"));
    frames.forEach((frame, index) => {
      expect(previews[index]?.style.backgroundImage?.includes(SYSTEM_BUTTON_ART[frame]!.default), id).toBe(true);
    });
  }
});

it.each(["ancient", "industrial", "modern", "system"])(
  "preserves the selected font when mounting, editing and unmounting a %s button",
  async theme => {
    const { mountPlayableMotionElement } = await import("../src/shared/playable-motion.js");
    const html = `<button data-signal="choice" data-putenggame-button-theme="${theme}"
      data-putenggame-motion="button-feedback" data-putenggame-motion-mode="visual"
      data-putenggame-motion-duration="0.1" data-putenggame-motion-feedback="none"
      style="font-family: Puteng Kai SC, serif">选项</button>`;
    expect(getPlayableNodeButtonPreviews(html, {})[0]?.style.fontFamily).toContain("Puteng Kai SC");
    const root = document.createElement("div");
    root.innerHTML = html;
    const button = root.querySelector("button")!;
    const cleanup = mountPlayableMotionElement(button, {} as never);
    expect(button.style.fontFamily).toContain("Puteng Kai SC");
    button.style.fontFamily = "Puteng Serif SC, serif";
    cleanup();
    expect(button.style.fontFamily).toContain("Puteng Serif SC");
  },
);

it("translates the default menu on canvas without translating custom labels or unrelated buttons", async () => {
  const { playablePreset } = await import("../src/daemon/playable-presets.js");
  const menu = playablePreset("main-menu")!.source("Story").html;
  const labels = (html: string, lng: "zh-CN" | "en") =>
    getPlayableNodeButtonPreviews(html, {}, lng).map(preview => preview.label);
  const expected = ["开始", "继续（暂无存档）", "故事地图"];
  expect(labels(menu, "zh-CN")).toEqual(expected);
  expect(labels(menu.replace(/ data-putenggame-button-action="[^"]+"/g, ""), "zh-CN")).toEqual(expected);
  expect(labels(menu, "en")).toEqual(["Start", "Continue No save yet", "Story map"]);
  const custom = menu.replace(">Start<", ">Act I<").replace(">Continue ", ">读取进度 ")
    .replace(">Story map<", ">章节选择<");
  expect(labels(custom, "zh-CN")).toEqual(["Act I", "读取进度（暂无存档）", "章节选择"]);
  expect(labels('<button data-signal="start">Start</button>', "zh-CN")).toEqual(["Start"]);
});
