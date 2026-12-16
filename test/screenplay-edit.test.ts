import { describe, expect, it } from "vitest";
import { previewScreenplayEdit } from "../src/renderer/screenplay-edit.js";
import {
  parseScreenplayText,
  playableStoryTreeSections,
} from "../src/shared/playable-story-tree.js";

describe("screenplay edit preview", () => {
  it("blocks newly repeated choices and operations but keeps existing source duplicates editable", () => {
    const raw = "第1集\n1-1 车站\n选项一：上车\n选项二：上车\n1-2 车厢\n【操作：拉门】";
    const tree = parseScreenplayText(raw.split("\n"), "story.txt").tree;
    expect(previewScreenplayEdit(tree, `${raw}\n车门打开。`).ok).toBe(true);
    expect(previewScreenplayEdit(tree, `${raw}\n【操作：拉门】`)).toMatchObject({ ok: false, error: "duplicate" });
    expect(previewScreenplayEdit(tree, `${raw}\n1-3 出站\n选项一：离开\n选项二：离开`))
      .toMatchObject({ ok: false, error: "duplicate", text: "离开" });
  });

  it("translates numbered scenes in place, including canvas, interactive beats and manually edited routes", () => {
    const source = "第1篇章，故乡\n第1集：故人\n1-1 车站\n选项1：离开\n1-2 出口\n到家。";
    const tree = parseScreenplayText(source.split("\n"), "story.txt").tree;
    tree.source!.screenplayText = source;
    const [first] = playableStoryTreeSections(tree);
    first!.canvasNodeId = "bound";
    first!.beats[0]!.id = first!.sourceSnapshot.beats[0]!.id = "saved-choice";
    tree.links[0]!.label = "自定义";
    const translated = "Chapter 1: Home\nEpisode 1: Reunion\n1-1 Station\nOption 1: Leave\n1-2 Exit\nHome at last.";
    const result = previewScreenplayEdit(tree, translated, "translation");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.diff).toMatchObject({ added: [], removed: [], changedLinks: [] });
    expect(result.tree.links).toEqual(tree.links);
    expect(playableStoryTreeSections(result.tree)[0]).toMatchObject({ id: first!.id, canvasNodeId: "bound", title: "Station",
      beats: [{ id: "saved-choice", kind: "choice", text: "Option 1: Leave" }] });
    expect(result.tree.chapters[0]!.episodes[0]!.title).toBe("Reunion");
    expect(tree.chapters[0]!.episodes[0]!.title).toBe("故人");
    expect(previewScreenplayEdit(tree, translated)).toMatchObject({ ok: true, diff: { removed: expect.arrayContaining([first!.id]) } });
    for (const bad of [translated.replace("1-1", "1-9"), translated.replace("\n1-2 Exit\nHome at last.", "")]) {
      expect(previewScreenplayEdit(tree, bad, "translation")).toEqual({ ok: false, error: "translation-structure" });
    }
  });

  it("can restore the number of a single English slug without guessing across multiple slugs", () => {
    const tree = parseScreenplayText(["第1集", "1-1 木屋", "她推开门。"], "story.txt").tree;
    const result = previewScreenplayEdit(tree, "Episode 1\nINT. CABIN - DAY\nShe opens the door.", "translation");
    expect(result.ok && result.tree.source?.screenplayText).toContain("1-1 INT. CABIN - DAY");
    expect(result.ok && result.diff.removed).toEqual([]);
    expect(previewScreenplayEdit(tree, "INT. CABIN - DAY\nHello.\nEXT. FIELD - NIGHT\nGoodbye.", "translation"))
      .toEqual({ ok: false, error: "translation-structure" });
  });

  it("preserves source text, node identity, and manual scene edits without mutating the tree", () => {
    const tree = parseScreenplayText(
      ["标题", "第1集", "1-1 木屋", "原剧情"],
      "story.txt",
    ).tree;
    const section = playableStoryTreeSections(tree)[0]!;
    section.canvasNodeId = "node-1";
    section.scriptText = "用户手动编辑";
    const original = structuredClone(tree);

    const result = previewScreenplayEdit(
      tree,
      "标题\n第1集\n1-1 木屋\n新剧情",
    );

    expect(tree).toEqual(original);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const updated = playableStoryTreeSections(result.tree)[0]!;
    expect(updated.canvasNodeId).toBe("node-1");
    expect(updated.scriptText).toBe("用户手动编辑");
    expect(updated.sourcePending?.body).toBe("新剧情");
    expect(result.tree.source?.screenplayText).toBe(
      "标题\n第1集\n1-1 木屋\n新剧情",
    );
    expect(result.diff.changed).toContain(updated.id);
  });

  it("rejects text with no recognizable scenes", () => {
    const tree = parseScreenplayText(
      ["第1集", "1-1 木屋", "原剧情"],
      "story.txt",
    ).tree;

    expect(previewScreenplayEdit(tree, "尚未写完的正文")).toEqual({
      ok: false,
      error: "no-scenes",
    });
  });

  it("rejects a merged result over the supported scene limit", () => {
    const lines = [
      "第1集",
      ...Array.from(
        { length: 500 },
        (_, index) => `1-${index + 1} 旧场景${index + 1}\n旧内容${index + 1}`,
      ),
    ];
    const tree = parseScreenplayText(lines, "story.txt").tree;

    expect(
      previewScreenplayEdit(tree, "第2集\n2-1 新场景\n新内容"),
    ).toEqual({ ok: false, error: "scene-limit" });
  });
});
