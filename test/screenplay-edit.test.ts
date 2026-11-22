import { describe, expect, it } from "vitest";
import { previewScreenplayEdit } from "../src/renderer/screenplay-edit.js";
import {
  parseScreenplayText,
  playableStoryTreeSections,
} from "../src/shared/playable-story-tree.js";

describe("screenplay edit preview", () => {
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
