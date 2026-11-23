import { describe, expect, it } from "vitest";
import {
  appendPlayableStoryTree,
  fingerprint,
  isPlayableStoryTree,
  parseScreenplayText,
  playableStoryTreeSections,
  reconcilePlayableStoryTree,
} from "../src/shared/playable-story-tree.js";
import { previewScreenplayEdit } from "../src/renderer/screenplay-edit.js";

function screenplay(text: string, fileName: string) {
  const tree = parseScreenplayText(text.split("\n"), fileName).tree;
  tree.source = {
    fileName,
    fingerprint: fingerprint(text),
    screenplayText: text,
  };
  return tree;
}

describe("append screenplay files", () => {
  it("offers every opening branch without replacing existing exits", () => {
    const first = "第1集\n1-1 站台\n到了。";
    const next = "第2集\n2-1A 分支 选项一：【甲】\n左。\n2-1B 分支 选项二：【乙】\n右。";
    const old = screenplay(first, "a.txt");
    const result = appendPlayableStoryTree(old, screenplay(next, "b.txt"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const from = playableStoryTreeSections(old)[0]!.id;
    const exits = result.tree.links.filter((link) => link.fromSectionId === from);
    expect(exits.map((link) => link.toSectionId)).toEqual(
      screenplay(first + "\n" + next, "full.txt").links.filter((link) => link.fromSectionId === from).map((link) => link.toSectionId),
    );
    expect(exits).toHaveLength(2);
    expect(exits.every((link) => link.status === "suggested")).toBe(true);
    old.links.push({ id: "manual", fromSectionId: from, toSectionId: from, label: "重来", status: "confirmed" });
    const protectedResult = appendPlayableStoryTree(old, screenplay(next, "b.txt"));
    expect(protectedResult.ok && protectedResult.tree.links.filter((link) => link.fromSectionId === from)).toEqual(old.links);
  });

  it("keeps an appended cross-episode route pending when only dialogue changes", () => {
    const result = appendPlayableStoryTree(screenplay("第1集\n1-1 站台\n来了。", "a.txt"),
      screenplay("第2集\n2-1 老街\n下雨。", "b.txt"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const preview = previewScreenplayEdit(result.tree, result.tree.source!.screenplayText!.replace("下雨。", "雨停。"));
    expect(preview.ok && preview.tree.links).toEqual(result.tree.links);
    expect(preview.ok && preview.diff.changedLinks).toEqual([]);
  });

  it("normalizes chapter numbers on append and rejects an earlier missing episode or chapter", () => {
    const old = screenplay("第十二篇章，归来\n第1集\n1-1 站台\n一。\n第3集\n3-1 老街\n三。", "a.txt");
    const append = (value: string) => appendPlayableStoryTree(old, screenplay(value, "b.txt"));
    expect(append("第12篇章，归来\n第1集\n1-1 车站\n重复")).toEqual({ ok: false, error: "episode-conflict" });
    expect(append("第2集\n2-1 车站\n二。")).toEqual({ ok: false, error: "episode-order-conflict" });
    expect(append("第十一篇章，前缘\n第2集\n2-1 车站\n二。")).toEqual({ ok: false, error: "chapter-order-conflict" });
    const good = append("第12篇章，归来\n第4集\n4-1 车站\n四。");
    expect(good.ok && good.tree.chapters).toHaveLength(1);
    if (good.ok) expect(previewScreenplayEdit(good.tree, good.tree.source!.screenplayText!)).toMatchObject({ ok: true, tree: { chapters: [expect.anything()] } });
  });

  it("demonstrates why treating the second episode as a full update marks the first as removed", () => {
    const previous = screenplay(
      "第1篇章，重逢\n第1集：初见\n1-1 会议室\n原文一。",
      "first.txt",
    );
    const incoming = screenplay(
      "第2集：旧信\n2-1 旧书店\n原文二。",
      "second.docx",
    );
    const result = reconcilePlayableStoryTree(previous, incoming);
    expect(
      playableStoryTreeSections(result.tree).find(
        (section) => section.title === "会议室",
      )?.sourceRemoved,
    ).toBe(true);
    expect(
      playableStoryTreeSections(result.tree).find(
        (section) => section.title === "旧书店",
      )?.sourceRemoved,
    ).toBeUndefined();
  });

  it("appends the next episode into a manually added empty episode without losing edits", () => {
    const firstText =
      "第1篇章，重逢\n第1集：初见\n1-1 会议室\n林晚：好久不见。\n1-2 老街\n周嘉禾送来旧信。";
    const secondText = "第2集：旧信\n2-1 旧书店\n林晚发现毕业照。";
    const previous = screenplay(firstText, "first.txt");
    const firstScene = playableStoryTreeSections(previous)[0]!;
    firstScene.canvasNodeId = "scene-on-canvas";
    firstScene.objective = "人工编辑的目标";
    previous.chapters[0]!.episodes.push({
      id: "manual-episode-2",
      number: 2,
      title: "第2集",
      sections: [],
    });
    const original = structuredClone(previous);

    const result = appendPlayableStoryTree(
      previous,
      screenplay(secondText, "second.docx"),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.tree.chapters).toHaveLength(1);
    expect(
      result.tree.chapters[0]!.episodes.map((episode) => episode.title),
    ).toEqual(["初见", "旧信"]);
    expect(result.tree.chapters[0]!.episodes[1]!.id).toBe("manual-episode-2");
    expect(
      playableStoryTreeSections(result.tree).map((section) => section.title),
    ).toEqual(["会议室", "老街", "旧书店"]);
    expect(playableStoryTreeSections(result.tree)[0]).toEqual(firstScene);
    expect(
      playableStoryTreeSections(result.tree).every(
        (section) => !section.sourceRemoved,
      ),
    ).toBe(true);
    expect(result.tree.links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fromSectionId: "ep-01-scene-02",
          toSectionId: "ep-02-scene-01",
        }),
      ]),
    );
    expect(result.tree.source?.screenplayText).toContain(firstText);
    expect(result.tree.source?.screenplayText).toContain(secondText);
    expect(isPlayableStoryTree(result.tree)).toBe(true);
    expect(previous).toEqual(original);
    const preview = previewScreenplayEdit(
      result.tree,
      result.tree.source!.screenplayText!,
    );
    expect(preview.ok).toBe(true);
    if (preview.ok) {
      expect(preview.diff.removed).toEqual([]);
      expect(preview.diff.changed).toEqual([]);
    }
  });

  it("refuses to append an already populated episode without changing the current tree", () => {
    const previous = screenplay("第1集\n1-1 木屋\n原文", "first.txt");
    const original = structuredClone(previous);
    const result = appendPlayableStoryTree(
      previous,
      screenplay("第1集\n1-1 医院\n新文本", "second.txt"),
    );
    expect(result).toEqual({ ok: false, error: "episode-conflict" });
    expect(previous).toEqual(original);
  });

  it("fills an untouched empty scene in the added episode and retains its identity", () => {
    const previous = screenplay("第1集\n1-1 会议室\n原文", "first.txt");
    previous.chapters[0]!.episodes.push({
      id: "manual-episode-2",
      number: 2,
      title: "第2集",
      sections: [
        {
          id: "manual-placeholder",
          episodeNumber: 2,
          sceneNumber: 1,
          title: "新场景",
          kind: "scene",
          objective: "",
          prerequisite: "",
          beats: [],
          scriptText: "",
          sourceManaged: false,
          sourceSnapshot: {
            heading: "新场景",
            title: "新场景",
            body: "",
            beats: [],
          },
        },
      ],
    });
    const result = appendPlayableStoryTree(
      previous,
      screenplay("第2集：旧信\n2-1 旧书店\n毕业照", "second.docx"),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const episodes = result.tree.chapters[0]!.episodes;
    expect(episodes).toHaveLength(2);
    expect(episodes[1]!.sections).toHaveLength(1);
    expect(episodes[1]!.sections[0]).toMatchObject({
      id: "manual-placeholder",
      title: "旧书店",
      scriptText: "毕业照",
    });
    expect(result.diff.removed).toEqual([]);
  });

  it("does not append an earlier chapter after a later one in the stored source", () => {
    const previous = screenplay(
      "第1篇章，重逢\n第1集：初见\n1-1 会议室\n原文一。\n第2篇章，回忆\n第3集：回忆\n3-1 校园\n原文三。",
      "first.txt",
    );
    previous.chapters[0]!.episodes.push({
      id: "empty-second",
      number: 2,
      title: "第2集",
      sections: [],
    });
    const result = appendPlayableStoryTree(
      previous,
      screenplay("第2集：旧信\n2-1 旧书店\n毕业照。", "second.txt"),
    );
    expect(result).toEqual({ ok: false, error: "chapter-order-conflict" });
  });

  it("preserves an existing ending and its manually connected route", () => {
    const previous = screenplay(
      "第1集\n1-1 结局\n完。\n1-2 后记\n后记。",
      "first.txt",
    );
    previous.links[0]!.label = "人工连线";
    const oldLinks = structuredClone(previous.links);
    const result = appendPlayableStoryTree(
      previous,
      screenplay("第2集\n2-1 新场景\n开始。", "second.txt"),
    );
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(result.tree.links).toEqual(expect.arrayContaining(oldLinks));
  });

  it("keeps repeated chapter headings and both source texts when reopening the full screenplay", () => {
    const first =
      "第1篇章，重逢\n第1集：初见\n1-1 会议室\n原文一。\n第2集：旧信\n2-1 旧书店\n原文二。\n";
    const second = "第1篇章：重逢\n第3集：回忆\n3-1 校园\n原文三。\n";
    const result = appendPlayableStoryTree(
      screenplay(first, "first.txt"),
      screenplay(second, "second.txt"),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.tree.source!.screenplayText).toContain(first);
    expect(result.tree.source!.screenplayText).toContain(second);
    const preview = previewScreenplayEdit(
      result.tree,
      result.tree.source!.screenplayText!,
    );
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.tree.chapters).toHaveLength(1);
    expect(preview.tree.chapters[0]!.episodes).toHaveLength(3);
    expect(preview.diff.removed).toEqual([]);
    expect(preview.diff.changed).toEqual([]);
  });
});
