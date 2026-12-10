// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { applyAppearance, readAppearance } from "../src/renderer/appearance.js";

const key = "ohmygame:appearance";

afterEach(() => {
  applyAppearance("dark");
  localStorage.removeItem(key);
});

describe("workbench appearance", () => {
  it("defaults new installations and invalid preferences to dark", () => {
    localStorage.removeItem(key);
    expect(readAppearance()).toBe("dark");
    localStorage.setItem(key, "invalid");
    expect(readAppearance()).toBe("dark");
  });

  it.each(["light", "dark"] as const)(
    "preserves an explicit %s preference",
    (appearance) => {
      localStorage.setItem(key, appearance);
      expect(readAppearance()).toBe(appearance);
    },
  );

  it("migrates the removed system preference to dark", () => {
    localStorage.setItem(key, "system");
    expect(readAppearance()).toBe("dark");
    expect(localStorage.getItem(key)).toBe("dark");
  });
});
