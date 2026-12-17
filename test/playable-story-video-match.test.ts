import { describe, expect, it } from "vitest";
import { rankPlayableStoryVideos } from "../src/shared/playable-story-video-match.js";

describe("playable story video matching", () => {
  const context = {
    chapterTitle: "序章",
    episodeTitle: "第一集",
    episodeNumber: 1,
    sceneTitle: "初遇",
  };

  it("prioritizes exact episode, scene and suffix over titles without reusing other cuts", () => {
    const scene = { ...context, sceneNumber: 4, sceneSuffix: "A" };
    for (const name of ["02-04A_初遇.mp4", "01-04B_初遇.mp4", "01-04_初遇.mp4"]) {
      expect(rankPlayableStoryVideos(scene, [{ id: "other", name }]).recommendedAssetId).toBeUndefined();
    }
    expect(rankPlayableStoryVideos(scene, [
      { id: "by-title", name: "初遇.mp4" }, { id: "by-code", name: "01-04a.mp4" },
    ]).recommendedAssetId).toBe("by-code");
  });

  it("ranks videos by scene, episode, and chapter names", () => {
    const result = rankPlayableStoryVideos(context, [
      { id: "wrong-episode", name: "第2集_初遇.mp4" },
      { id: "exact", name: "序章_第1集_初遇.mp4" },
      { id: "episode-only", name: "序章_第1集_场景视频.mp4" },
    ]);

    expect(result.candidates.map(({ asset }) => asset.id)).toEqual([
      "exact",
      "wrong-episode",
      "episode-only",
    ]);
    expect(result.recommendedAssetId).toBe("exact");
  });

  it("does not recommend an ambiguous same-title match", () => {
    const result = rankPlayableStoryVideos(context, [
      { id: "one", name: "初遇_背景.mp4" },
      { id: "two", name: "初遇_镜头.mp4" },
    ]);

    expect(result.recommendedAssetId).toBeUndefined();
  });

  it("recommends one stable copy of an identical video but keeps different cuts ambiguous", () => {
    const a = { id: "a", name: "初遇.mp4", videoContentSha256: "a".repeat(64) };
    const b = { ...a, id: "b" };
    for (const assets of [[a, b], [b, a]]) {
      const match = rankPlayableStoryVideos(context, assets);
      expect(match.recommendedAssetId).toBe(a.id);
      expect(match.candidates).toHaveLength(1);
    }
    expect(rankPlayableStoryVideos(context, [a, { ...b, videoContentSha256: "b".repeat(64) }]).recommendedAssetId).toBeUndefined();
    expect(rankPlayableStoryVideos(context, [a, { ...b, videoContentSha256: undefined }]).recommendedAssetId).toBeUndefined();
  });

  it("uses an automatic scene suffix to distinguish video slices", () => {
    const result = rankPlayableStoryVideos(
      { ...context, sceneTitle: "木屋_1" },
      [
        { id: "slice-1", name: "序章_第1集_木屋_1.mp4" },
        { id: "slice-2", name: "序章_第1集_木屋_2.mp4" },
        { id: "slice-10", name: "序章_第1集_木屋_10.mp4" },
      ],
    );

    expect(
      Object.fromEntries(
        result.candidates.map(({ asset, score }) => [asset.id, score]),
      ),
    ).toEqual({ "slice-1": 110, "slice-10": 20, "slice-2": 20 });
    expect(result.recommendedAssetId).toBe("slice-1");
  });

  it("uses explicit episode markers without matching a longer episode number", () => {
    const result = rankPlayableStoryVideos(context, [
      { id: "ten", name: "第10集_其他场景.mp4" },
      { id: "one", name: "第1集_其他场景.mp4" },
    ]);

    expect(result.candidates[0]?.asset.id).toBe("one");
    expect(result.candidates[0]?.score).toBe(15);
    expect(result.candidates[1]?.score).toBe(0);
  });

  it("matches exact Chinese episode titles from filenames", () => {
    const result = rankPlayableStoryVideos(context, [
      { id: "first", name: "第一集_场景视频.mp4" },
    ]);

    expect(result.candidates[0]?.score).toBe(15);
  });

  it.each(["第11集", "第2集", "第二集", "EP02", "episode 02", "02集"])(
    "never automatically selects a same-scene video explicitly marked %s for episode 1",
    (episode) => {
      const result = rankPlayableStoryVideos(context, [
        { id: "other-episode", name: `${episode}_初遇.mp4` },
      ]);
      expect(result.candidates[0]?.score).toBe(90);
      expect(result.recommendedAssetId).toBeUndefined();
    },
  );

  it.each(["EP01", "episode 01", "第01集", "１集"])(
    "recognizes the complete episode marker %s",
    (episode) => {
      const result = rankPlayableStoryVideos(context, [
        { id: "matching", name: `${episode}_初遇.mp4` },
      ]);
      expect(result.candidates[0]?.score).toBe(105);
      expect(result.recommendedAssetId).toBe("matching");
    },
  );
});
