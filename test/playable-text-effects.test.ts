// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { effectVariables, readTextEffects, renderTextEffects } from "../src/shared/playable-text-effects.js";

it("isolates the gradient fill from the existing industrial label, shadow and glow", async () => {
  const button = document.createElement("button");
  button.innerHTML = '<span data-putenggame-button-label style="transform:scale(.8)">选择</span>';
  const label = button.firstElementChild as HTMLElement;
  button.style.setProperty(effectVariables.textShadow, "#000000 100 226 6 0");
  button.style.setProperty(effectVariables.textGlow, "#7dd3fc 80 10");
  renderTextEffects(button);
  const shadows = button.style.getPropertyValue("--pt-shadows");
  button.style.setProperty(effectVariables.textGradient, "#ffffff #fbbf24 180");
  renderTextEffects(button);
  expect(label.dataset.ptFill).toBe("选择");
  expect(button.style.getPropertyValue("--pt-shadows")).toBe(shadows);
  label.textContent = "继续";
  await new Promise(resolve => setTimeout(resolve, 10));
  expect(label.dataset.ptFill).toBe("继续");
  button.style.removeProperty(effectVariables.textGradient);
  renderTextEffects(button);
  expect(label.dataset.ptFill).toBeUndefined();
  expect(button.firstElementChild).toBe(label);
  expect(button.style.getPropertyValue("--pt-shadows")).toBe(shadows);
});

it("keeps the original button artwork and text when gradient is reloaded or removed", () => {
  const button = document.createElement("button");
  button.style.backgroundImage = "url(button.png)";
  button.textContent = "Continue";
  button.style.setProperty(effectVariables.textGradient, "#ffffff #ff0000 90");
  const loaded = button.cloneNode(true) as HTMLButtonElement;
  renderTextEffects(loaded);
  renderTextEffects(loaded);
  expect(loaded.querySelectorAll("[data-pt-text]")).toHaveLength(1);
  expect(readTextEffects(loaded).textGradient).toBe("#ffffff #ff0000 90");
  expect(loaded.style.backgroundImage).toBe(button.style.backgroundImage);
  loaded.style.removeProperty(effectVariables.textGradient);
  renderTextEffects(loaded);
  expect(loaded.innerHTML).toBe("Continue");
  expect(loaded.style.backgroundImage).toBe(button.style.backgroundImage);
});
