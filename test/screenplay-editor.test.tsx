// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "../src/renderer/api.js";
import { ScreenplayEditor } from "../src/renderer/screenplay-editor.js";
import { parseScreenplayText, type PlayableStoryTree } from "../src/shared/playable-story-tree.js";
import { t } from "../src/renderer/i18n.js";

afterEach(() => { localStorage.clear(); vi.unstubAllGlobals(); });

it("highlights explicit choices and operations without changing the editable source", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const text = "第1集\n1-1 木屋\n选项1：开门\n【互动节点 点击钥匙】\n【闪回】\n他敲击桌面。";
  const tree = parseScreenplayText(text.split("\n"), "story.txt").tree;
  tree.source = { fileName: "story.txt", fingerprint: "source", screenplayText: text };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<ScreenplayEditor projectId="highlight" tree={tree} revision="one"
      busy={false} treeDirty={false} onPendingChange={() => {}} onCommit={async () => undefined} />));
    expect(host.querySelector(".screenplay-line-choice")?.textContent).toContain("选项1");
    expect([...host.querySelectorAll(".screenplay-line-operation")].map((el) => el.textContent?.trim()))
      .toEqual(["【互动节点 点击钥匙】"]);
    expect(host.querySelector("textarea")?.value).toBe(text);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("shows a bilingual proofread translation separately until the author adopts it", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const source = "第1集\n1-1 木屋\n她推开门。";
  const translatedText = "Episode 1\n1-1 Cabin\nShe opens the door.";
  const translate = vi.spyOn(api, "translatePlayableScreenplay").mockResolvedValue({
    translatedText,
    reviewNotes: ["Check the character's preferred name spelling."],
  });
  const tree = parseScreenplayText(source.split("\n"), "story.txt").tree;
  tree.source = { fileName: "story.txt", fingerprint: "source", screenplayText: source };
  tree.chapters[0]!.episodes[0]!.sections[0]!.canvasNodeId = "saved-canvas";
  const commit = vi.fn(async (_tree: PlayableStoryTree, _revision: string) => "revision-2");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<ScreenplayEditor projectId="translate" tree={tree}
      revision="revision-1" busy={false} treeDirty={false}
      model={{ provider: "openai", id: "translator" }}
      onPendingChange={() => {}} onCommit={commit} />));

    const direction = host.querySelector<HTMLElement>(
      `[aria-label="${t("storyTree.translationDirection")}"]`,
    );
    expect(direction?.querySelector('[aria-pressed="true"]')?.textContent)
      .toBe(t("storyTree.translationChineseToEnglish"));
    await act(async () => {
      [...host.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent === t("storyTree.translationRun"))
        ?.click();
      await Promise.resolve();
    });

    expect(translate).toHaveBeenCalledWith("translate", {
      direction: "zh-en",
      scriptText: source,
      model: { provider: "openai", id: "translator" },
    });
    expect(host.querySelector(".screenplay-translation-options")).toBeNull();
    expect(host.querySelector(".screenplay-translation-format")).toBeNull();
    expect(host.querySelector("textarea")?.value).toBe(source);
    expect(host.textContent).toContain("Check the character's preferred name spelling.");
    expect(
      host.querySelector<HTMLTextAreaElement>(
        ".screenplay-translation-result textarea",
      )?.value,
    ).toBe(translatedText);
    expect(commit).not.toHaveBeenCalled();

    await act(async () => {
      [...host.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent === t("storyTree.useTranslationDraft"))
        ?.click();
    });
    expect(host.querySelector<HTMLTextAreaElement>(".screenplay-full-editor > .screenplay-editor-text-layer textarea")?.value)
      .toBe(translatedText);
    expect(commit).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem("screenplay-editor-draft:translate")!)).toMatchObject({ translation: true });
    for (const action of ["storyTree.screenplayPreview", "storyTree.screenplayApply"] as const) {
      await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === t(action))?.click());
    }
    expect(commit.mock.calls[0]?.[0].chapters[0]!.episodes[0]!.sections).toMatchObject([
      { title: "Cabin", canvasNodeId: "saved-canvas", id: "ep-01-scene-01" },
    ]);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("previews changes before saving and retains the local draft across remounts", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const source = "标题\n第1集\n1-1 木屋\n原剧情";
  const tree = parseScreenplayText(source.split("\n"), "story.txt").tree;
  tree.source = { fileName: "story.txt", fingerprint: "source", screenplayText: source };
  const commit = vi.fn(async (_tree: PlayableStoryTree, _revision: string) => "revision-2");
  const pending = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  let root = createRoot(host);
  const render = async () => act(async () => root.render(<ScreenplayEditor projectId="test" tree={tree}
    revision="revision-1" busy={false} treeDirty={false} onPendingChange={pending} onCommit={commit} />));
  const click = async (text: string) => act(async () => {
    [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === text)?.click();
  });
  try {
    await render();
    const textarea = host.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "标题\n第1集\n1-1 木屋\n新剧情");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(commit).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    root = createRoot(host);
    await render();
    expect(host.querySelector("textarea")?.value).toContain("新剧情");
    await click(t("storyTree.screenplayPreview"));
    expect(host.querySelector(".story-tree-analysis-preview")?.textContent).toContain("木屋");
    expect(commit).not.toHaveBeenCalled();
    await click(t("storyTree.screenplayApply"));
    expect(commit).toHaveBeenCalledOnce();
    expect(commit.mock.calls[0]?.[0].source?.screenplayText).toContain("新剧情");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("keeps a conflicting draft and blocks its preview", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.setItem("screenplay-editor-draft:test", JSON.stringify({ revision: "old", text: "未提交内容" }));
  const source = "第1集\n1-1 木屋\n原剧情";
  const tree = parseScreenplayText(source.split("\n"), "story.txt").tree;
  tree.source = { fileName: "story.txt", fingerprint: "source", screenplayText: source };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<ScreenplayEditor projectId="test" tree={tree} revision="new"
      busy={false} treeDirty={false} onPendingChange={() => {}} onCommit={async () => undefined} />));
    expect(host.querySelector("textarea")?.value).toBe("未提交内容");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(t("storyTree.screenplayFullDraftStale"));
    expect([...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === t("storyTree.screenplayPreview"))?.disabled).toBe(true);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("resizes and maximizes the screenplay without losing the draft", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const tree = parseScreenplayText(["第1集", "1-1 木屋", "原剧情"], "story.txt").tree;
  const commit = vi.fn(async () => undefined);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<ScreenplayEditor projectId="resize" tree={tree} revision="one"
      busy={false} treeDirty={false} onPendingChange={() => {}} onCommit={commit} />));
    const layer = () => document.querySelector<HTMLElement>(".screenplay-editor-text-layer")!;
    const textarea = () => document.querySelector<HTMLTextAreaElement>(".screenplay-full-editor textarea")!;
    const resize = host.querySelector<HTMLElement>('[role="separator"]')!;
    expect(layer().style.height).toBe("440px");
    await act(async () => {
      resize.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea(), "尚未保存的剧本");
      textarea().dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(layer().style.height).toBe("456px");
    await act(async () => host.querySelector<HTMLButtonElement>(".screenplay-editor-maximize")!.click());
    expect(document.querySelector('[role="dialog"].screenplay-full-editor')).not.toBeNull();
    expect(textarea().value).toBe("尚未保存的剧本");
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(host.querySelector(".screenplay-full-editor")).not.toBeNull();
    expect(layer().style.height).toBe("456px");
    expect(textarea().value).toBe("尚未保存的剧本");
    expect(commit).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
