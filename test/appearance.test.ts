// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyAppearance, readAppearance } from "../src/renderer/appearance.js";

const key = "ohmygame:appearance";

afterEach(() => {
  applyAppearance("dark");
  localStorage.removeItem(key);
  vi.unstubAllGlobals();
});

describe("workbench appearance", () => {
  it("defaults new installations and invalid preferences to dark", () => {
    localStorage.removeItem(key);
    expect(readAppearance()).toBe("dark");
    localStorage.setItem(key, "invalid");
    expect(readAppearance()).toBe("dark");
  });

  it.each(["light", "dark", "system"] as const)(
    "preserves an explicit %s preference",
    (appearance) => {
      localStorage.setItem(key, appearance);
      expect(readAppearance()).toBe(appearance);
    },
  );

  it("still follows and stops following the system when requested", () => {
    let onChange: (() => void) | undefined;
    const media = {
      matches: false,
      addEventListener: vi.fn((_event: string, callback: () => void) => {
        onChange = callback;
      }),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => media),
    );
    applyAppearance("system");
    expect(document.documentElement.dataset.appearance).toBe("light");
    media.matches = true;
    onChange?.();
    expect(document.documentElement.dataset.appearance).toBe("dark");
    applyAppearance("light");
    expect(media.removeEventListener).toHaveBeenCalledWith("change", onChange);
    expect(document.documentElement.dataset.appearance).toBe("light");
  });
});
