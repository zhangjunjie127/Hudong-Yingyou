export const textEffectDefaults = {
  textGlow: "#7dd3fc 80 10",
  textShadow: "#000000 65 180 4 6",
  textGradient: "#ffffff #fbbf24 180",
};
export type TextEffect = keyof typeof textEffectDefaults;
export const effectVariables = {
  textGlow: "--putenggame-text-glow",
  textShadow: "--putenggame-text-shadow",
  textGradient: "--putenggame-text-gradient",
} as const;
export type TextEffectVariable = (typeof effectVariables)[TextEffect];
export const effectFields = {
  textGlow: ["glowColor", "glowStrength", "glowRadius"],
  textShadow: ["shadowColor", "shadowOpacity", "shadowAngle", "shadowDistance", "shadowBlur"],
  textGradient: ["gradientStart", "gradientEnd", "gradientAngle"],
} as const;
export const effectLimits = {
  glowStrength: 100, glowRadius: 48, shadowOpacity: 100, shadowAngle: 360,
  shadowDistance: 48, shadowBlur: 48, gradientAngle: 360,
};

// Store polar coordinates, not rounded offsets, so a zero-distance shadow retains its direction.
export function validTextEffect(key: TextEffect, value: string) {
  const parts = value.split(" ");
  return parts.length === effectFields[key].length && effectFields[key].every((field, i) => {
    const part = parts[i]!;
    return field in effectLimits
      ? /^\d{1,3}$/.test(part) && Number(part) <= effectLimits[field as keyof typeof effectLimits]
      : /^#[\da-f]{6}$/i.test(part);
  });
}

export function readTextEffects(element: HTMLElement) {
  const result: Partial<Record<TextEffect, string>> = {};
  for (const key of Object.keys(effectVariables) as TextEffect[]) {
    const value = element.style.getPropertyValue(effectVariables[key]).trim();
    if (validTextEffect(key, value)) result[key] = value;
  }
  return result;
}

const gradientObservers = new WeakMap<HTMLElement, MutationObserver>();

export function renderTextEffects(element: HTMLElement) {
  const { textGlow, textShadow, textGradient } = readTextEffects(element);
  const shadows: string[] = [];
  const alpha = (percent: string) => Math.round(Number(percent) * 255 / 100).toString(16).padStart(2, "0");
  if (textGlow) {
    const [color, strength, radius] = textGlow.split(" ");
    shadows.push(`0 0 ${radius}px ${color}${alpha(strength!)}`);
  }
  if (textShadow) {
    const [color, opacity, angle, distance, blur] = textShadow.split(" ");
    const radians = Number(angle) * Math.PI / 180;
    const x = Math.sin(radians) * Number(distance);
    const y = -Math.cos(radians) * Number(distance);
    shadows.push(`${x.toFixed(2)}px ${y.toFixed(2)}px ${blur}px ${color}${alpha(opacity!)}`);
  }
  if (shadows.length) element.style.setProperty("--pt-shadows", shadows.join(", "));
  else element.style.removeProperty("--pt-shadows");

  gradientObservers.get(element)?.disconnect();
  gradientObservers.delete(element);
  const clear = (target: HTMLElement) => {
    delete target.dataset.ptFill;
    delete target.dataset.ptRelative;
  };
  clear(element);
  element.querySelectorAll<HTMLElement>("[data-pt-fill]").forEach(clear);
  // Keep the button's image on its original layer, including legacy buttons with bare text.
  const button = element.matches('button, [role="button"]');
  if (button && textGradient) {
    for (const node of Array.from(element.childNodes)) {
      if (node.nodeType !== 3 || !node.textContent?.trim()) continue;
      const span = element.ownerDocument.createElement("span");
      span.dataset.ptText = "";
      node.replaceWith(span);
      span.append(node);
    }
  } else if (button) {
    element.querySelectorAll(":scope > [data-pt-text]").forEach(span => span.replaceWith(...span.childNodes));
  }
  if (textGradient) {
    const [start, end, angle] = textGradient.split(" ");
    element.style.setProperty("--pt-gradient", `linear-gradient(${angle}deg, ${start}, ${end})`);
    const syncFill = () => {
      const labels = button
        ? element.querySelectorAll<HTMLElement>("[data-putenggame-button-label], [data-pt-text], small")
        : [element];
      for (const label of labels) {
        label.dataset.ptFill = label.textContent ?? "";
        const position = label.ownerDocument.defaultView?.getComputedStyle(label).position;
        if (!position || position === "static") label.dataset.ptRelative = "";
      }
    };
    syncFill();
    const Observer = element.ownerDocument.defaultView?.MutationObserver;
    if (Observer) {
      const observer = new Observer(syncFill);
      observer.observe(element, { childList: true, characterData: true, subtree: true });
      gradientObservers.set(element, observer);
    }
  } else {
    element.style.removeProperty("--pt-gradient");
  }
}
