// Run with NODE_PATH pointing to a Playwright installation and the dev server running.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const browser = await chromium.launch({ headless: true, channel: "msedge" });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  await page.goto(process.env.PLAYABLE_DEV_URL || "http://127.0.0.1:43120/", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    const motion = await import("/src/shared/playable-motion.ts");
    document.body.innerHTML = "";
    const root = document.createElement("main");
    Object.assign(root.style, {
      display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: "24px",
      background: "#232629", color: "#fff", padding: "36px",
      fontFamily: "sans-serif", minHeight: "100vh", boxSizing: "border-box",
    });
    const host = document.createElement("div");
    document.body.append(host);
    const surface = host.attachShadow({ mode: "open" });
    surface.append(root);
    const names = ["countdown", "hold-charge", "swipe", "click", "ripple",
      "new-game", "continue", "story-map", "back"];
    const context = {
      root: surface,
      assets: { url: () => "" },
      navigation: { connected: () => false, emit: async () => {}, fail: async () => {} },
      lifecycle: { signal: new AbortController().signal },
    };
    for (const [index, name] of names.entries()) {
      const config = {
        kind: name === "countdown" ? "countdown"
          : name === "hold-charge" ? "hold-charge"
            : name === "swipe" ? "swipe-button" : "button-feedback",
        mode: "visual", duration: 10, buttonTheme: "system",
        feedback: name === "ripple" ? "ripple-hint" : "none",
      };
      const action = ["new-game", "continue", "story-map", "back"].includes(name)
        ? name : undefined;
      const result = motion.insertPlayableButtonPreset(
        "<div></div>", "scene.html", `putenggame-button-${index}`,
        undefined, name, config, undefined, undefined, name, undefined, action,
      );
      const section = document.createElement("section");
      section.innerHTML = `<p>${name}</p>${result.html}`;
      root.append(section);
      const button = section.querySelector("button");
      Object.assign(button.style, {
        position: "relative", left: "auto", top: "auto", transform: "none",
        width: "100%", height: "auto", minWidth: "0", padding: "16px",
        fontSize: "20px",
      });
      motion.mountPlayableMotionElement(button, context);
    }
    const button = root.querySelector("button");
    return {
      count: root.querySelectorAll("button").length,
      hasEmbeddedImage: getComputedStyle(button).backgroundImage.includes("data:image/png;base64,"),
    };
  });
  console.log(JSON.stringify(result));
  await page.screenshot({ path: "output/imagegen/system-button-presets/runtime-preview.png", fullPage: true });
  if (result.count !== 9 || !result.hasEmbeddedImage) process.exitCode = 1;
  const wraps = await page.locator("button").filter({ hasText: /^click$/ }).evaluate(async (button) => {
    const label = button.querySelector("[data-putenggame-button-label]");
    Object.assign(button.style, {
      display: "inline-flex", alignItems: "center", justifyContent: "center",
      width: "512px", height: "136px", fontFamily: "sans-serif", lineHeight: "1.32",
    });
    const measure = async (text, fontSize = "72px") => {
      button.style.fontSize = fontSize;
      label.textContent = text;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const range = document.createRange();
      range.selectNodeContents(label);
      const frame = button.getBoundingClientRect();
      const lines = [...range.getClientRects()].filter(rect => rect.width > 0);
      return {
        lines: lines.length,
        centered: lines.every(rect => Math.abs(rect.left + rect.right - frame.left - frame.right) < 2),
        fits: lines.every(rect => rect.left >= frame.left && rect.right <= frame.right),
        unchanged: frame.width === 512 && frame.height === 136 && getComputedStyle(label).fontSize === fontSize,
      };
    };
    const choice = "【先到车站等朋友回来】";
    return {
      fitted: await measure(choice),
      long: await measure("【先到车站等朋友回来，再一起去看电影】"),
      manual: await measure("先到车站\n等朋友"),
      resized: await measure(choice, "42px"),
    };
  });
  console.log("button label layout:", wraps);
  if (wraps.fitted.lines !== 1 || wraps.long.lines < 2 || wraps.manual.lines !== 2 ||
      wraps.resized.lines !== 1 || Object.values(wraps).some(r => !r.centered || !r.fits || !r.unchanged))
    process.exitCode = 1;
  const previews = await page.evaluate(async () => {
    const motion = await import("/src/shared/playable-motion.ts");
    const preview = await import("/src/renderer/playable-node-button-preview.tsx");
    const html = `<main>${["自己留着，等待时机出手", "驭王剑要献给国家", "A分支", "B分支"].map(
      (label, index) => `<button data-signal="choice-${index}" style="background:${motion.PLAYABLE_BUTTON_PRESET_STYLE.background}">${label}</button>`,
    ).join("")}</main>`;
    const choices = preview.getPlayableNodeButtonPreviews(html, {});
    document.body.innerHTML = "";
    const root = document.createElement("main");
    Object.assign(root.style, {
      display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "30px",
      background: "#252627", padding: "60px", font: "20px sans-serif",
    });
    for (const choice of choices) {
      const button = document.createElement("button");
      Object.assign(button.style, choice.style, {
        height: "58px", color: "white", font: "inherit",
      });
      button.textContent = choice.label;
      root.append(button);
    }
    document.body.append(root);
    return choices.map((choice) => Boolean(choice.style.backgroundImage));
  });
  console.log("legacy choice previews:", previews);
  await page.screenshot({ path: "output/imagegen/system-button-presets/choice-preview.png" });
  if (previews.length !== 4 || previews.some((shown) => !shown)) process.exitCode = 1;
} finally {
  await browser.close();
}
