export type Appearance = "light" | "dark";

const APPEARANCE_STORAGE_KEY = "ohmygame:appearance";

export function readAppearance(): Appearance {
  const stored = localStorage.getItem(APPEARANCE_STORAGE_KEY);
  if (stored === "system") {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, "dark");
    return "dark";
  }
  return stored === "light" || stored === "dark" ? stored : "dark";
}

export function setAppearance(appearance: Appearance): void {
  localStorage.setItem(APPEARANCE_STORAGE_KEY, appearance);
  applyAppearance(appearance);
}

export function applyAppearance(appearance: Appearance): void {
  document.documentElement.dataset.appearance = appearance;
}
