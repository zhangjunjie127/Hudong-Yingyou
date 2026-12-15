import { describe, expect, it } from "vitest";
import {
  readLanguagePreference,
  resolveLanguage,
  t,
  translateText,
} from "../src/renderer/i18n.js";
import en from "../src/renderer/locales/en.js";
import zhCN from "../src/renderer/locales/zh-CN.js";

type Messages = { [key: string]: string | Messages };

function flatten(messages: Messages, prefix = ""): Map<string, string> {
  return new Map(
    Object.entries(messages).flatMap(([key, value]) =>
      typeof value === "string"
        ? [[`${prefix}${key}`, value] as const]
        : [...flatten(value, `${prefix}${key}.`)],
    ),
  );
}

function placeholders(message: string): string[] {
  return [...message.matchAll(/\{\{\s*(\w+)/g)]
    .map((match) => match[1]!)
    .sort();
}

describe("UI translations", () => {
  const english = flatten(en);
  const chinese = flatten(zhCN);

  it("translates every English message into Simplified Chinese", () => {
    expect([...chinese.keys()].sort()).toEqual([...english.keys()].sort());
    expect([...chinese].filter(([, message]) => !message.trim())).toEqual([]);
  });

  it("keeps the same placeholders in both languages", () => {
    const mismatched = [...english].filter(
      ([key, message]) =>
        placeholders(message).join() !==
        placeholders(chinese.get(key) ?? "").join(),
    );
    expect(mismatched).toEqual([]);
  });

  it("keeps the exact PuTeng Game capitalization in both languages", () => {
    for (const messages of [english, chinese]) {
      let occurrences = 0;
      for (const [key, message] of messages) {
        for (const match of message.matchAll(/puteng game/gi)) {
          expect(match[0], key).toBe("PuTeng Game");
          occurrences++;
        }
      }
      expect(occurrences).toBeGreaterThan(15);
    }
  });
});

describe("language preference", () => {
  it("defaults to Simplified Chinese and supports an explicit English choice", () => {
    localStorage.removeItem("ohmygame:language");
    expect(readLanguagePreference()).toBe("zh-CN");
    localStorage.setItem("ohmygame:language", "en");
    expect(readLanguagePreference()).toBe("en");
    expect(resolveLanguage("en")).toBe("en");
    expect(resolveLanguage("zh-CN")).toBe("zh-CN");
  });
});

describe("t", () => {
  it("lowercases a label reused mid-sentence in English", () => {
    expect(t("assetCanvas.addSlot", { slot: "First frame", lng: "en" })).toBe(
      "Add first frame",
    );
  });

  it("translates playable workbench labels for the selected language", () => {
    expect(translateText("Untitled story", "zh-CN")).toBe("未命名影游");
    expect(translateText("Untitled story", "en")).toBe("Untitled story");
    expect(t("playableWorkbench.completeButtonAdded", { lng: "zh-CN" })).toBe(
      "完整按钮已添加，可按需替换底图或进度图。",
    );
    expect(t("playableWorkbench.completeButtonAdded", { lng: "en" })).toBe(
      "Complete button added; replace the base or progress image as needed",
    );
    expect(t("storySettings.exportRequestFailed", { lng: "en" })).toContain("export request did not complete");
    expect(translateText("Tools", "zh-CN")).toBe("工具");
    expect(translateText("Scene settings", "zh-CN")).toBe("场景设置");
    expect(t("playableWorkbench.affectionSettingsTitle", { lng: "zh-CN" })).toBe(
      "好感度设置",
    );
    expect(t("playableWorkbench.chooseProgressRingImageWithArticle", { lng: "zh-CN" })).toBe(
      "选择进度环图片",
    );
    expect(t("playableWorkbench.chooseSwipeRailImage", { lng: "zh-CN" })).toBe(
      "选择滑轨图片",
    );
    expect(t("playableWorkbench.chooseSwipeThumbImage", { lng: "zh-CN" })).toBe(
      "选择滑块图片",
    );
    expect(t("assets.thumbnailDisplay", { lng: "zh-CN" })).toBe("缩略图显示");
    expect(t("playableWorkbench.noButtonSound", { lng: "zh-CN" })).toBe("无音效");
    expect(t("playableWorkbench.noButtonSound", { lng: "en" })).toBe("No sound");
    expect(translateText("Tools", "en")).toBe("Tools");
  });

  it("translates built-in Scene card labels without translating custom labels", () => {
    expect(translateText("Start", "zh-CN")).toBe("起始");
    expect(translateText("Story map", "zh-CN")).toBe("故事地图");
    expect(translateText("Start", "en")).toBe("Start");
    expect(translateText("Custom route", "zh-CN")).toBe("Custom route");
    expect(t("sceneCard.defaultNodeTitle", { number: "1", lng: "zh-CN" })).toBe("场景1");
    expect(t("sceneCard.defaultNodeTitle", { number: "1", lng: "en" })).toBe("Scene 1");
  });

  it("keeps the Next exit label distinct from the queue's run-next action", () => {
    expect(translateText("Next", "zh-CN")).toBe("下一步");
    expect(translateText("Run next", "zh-CN")).toBe("优先执行");
  });
});
