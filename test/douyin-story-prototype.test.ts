import { describe, expect, it, vi } from "vitest";
import {
  startDouyinStoryPrototype,
  type DouyinPrototypePlatform,
} from "../src/shared/douyin-story-prototype.js";

describe("experimental Douyin story runtime", () => {
  it.each([
    { label: "A", y: 410, video: "a.mp4" },
    { label: "B", y: 450, video: "b.mp4" },
  ])(
    "renders choices over video, switches branch $label, and releases resources",
    ({ y, video: targetVideo }) => {
      const fillText = vi.fn();
      const paintTo = vi.fn();
      const videos: Array<{
        src: string;
        width: number;
        height: number;
        play: ReturnType<typeof vi.fn>;
        destroy: ReturnType<typeof vi.fn>;
        paintTo: typeof paintTo;
        onError: ReturnType<typeof vi.fn>;
        onCanplay: ReturnType<typeof vi.fn>;
        onCandraw: ReturnType<typeof vi.fn>;
      }> = [];
      let touch:
        | ((event: {
            changedTouches: Array<{ clientX: number; clientY: number }>;
          }) => void)
        | undefined;
      let render: (() => void) | undefined;
      const platform: DouyinPrototypePlatform = {
        createCanvas: () => ({
          width: 400,
          height: 600,
          getContext: () => ({
            fillStyle: "",
            font: "",
            textAlign: "",
            fillRect: vi.fn(),
            fillText,
          }),
        }),
        createOffscreenVideo: () => {
          const video = {
            src: "",
            width: 0,
            height: 0,
            play: vi.fn(),
            destroy: vi.fn(),
            paintTo,
            onError: vi.fn(),
            onCanplay: vi.fn(),
            onCandraw: vi.fn(),
          };
          videos.push(video);
          return video;
        },
        onTouchEnd: (listener) => {
          touch = listener;
        },
        offTouchEnd: (listener) => {
          if (touch === listener) touch = undefined;
        },
        requestFrame: (callback) => {
          render = callback;
          return 1;
        },
        cancelFrame: vi.fn(),
      };
      const dispose = startDouyinStoryPrototype(
        platform,
        [
          {
            id: "start",
            video: "intro.mp4",
            choices: [
              { label: "A", target: "a" },
              { label: "B", target: "b" },
            ],
          },
          { id: "a", video: "a.mp4", choices: [] },
          { id: "b", video: "b.mp4", choices: [] },
        ],
        "start",
        vi.fn(),
      );
      render!();
      expect(paintTo).not.toHaveBeenCalled();
      videos[0]!.onCanplay.mock.calls[0]![0](2 / 3);
      expect(videos[0]!.play).toHaveBeenCalledOnce();
      videos[0]!.onCandraw.mock.calls[0]![0](2 / 3);
      render!();
      expect(paintTo).toHaveBeenCalledWith(
        expect.anything(),
        0,
        0,
        0,
        0,
        400,
        600,
      );
      expect(fillText.mock.calls.map((call) => call[0])).toEqual([
        "A",
        "B",
        "A",
        "B",
      ]);
      touch!({ changedTouches: [{ clientX: 20, clientY: y }] });
      touch!({ changedTouches: [{ clientX: 200, clientY: 435 }] });
      expect(videos).toHaveLength(1);
      touch!({ changedTouches: [{ clientX: 200, clientY: y }] });
      expect(videos[0]!.destroy).toHaveBeenCalledOnce();
      expect(videos[1]!.src).toBe(targetVideo);
      expect(videos[1]!.play).not.toHaveBeenCalled();
      videos[0]!.onCanplay.mock.calls[0]![0](2 / 3);
      expect(videos[0]!.play).toHaveBeenCalledOnce();
      videos[1]!.onCanplay.mock.calls[0]![0](2 / 3);
      expect(videos[1]!.play).toHaveBeenCalledOnce();
      dispose();
      expect(videos[1]!.destroy).toHaveBeenCalledOnce();
      expect(touch).toBeUndefined();
      expect(platform.cancelFrame).toHaveBeenCalled();
    },
  );

  it("rejects broken destinations before starting playback", () => {
    expect(() =>
      startDouyinStoryPrototype(
        {} as DouyinPrototypePlatform,
        [
          {
            id: "start",
            video: "intro.mp4",
            choices: [{ label: "A", target: "missing" }],
          },
        ],
        "start",
        vi.fn(),
      ),
    ).toThrow("Invalid prototype");
  });

  it("keeps choices usable and reports a video drawing failure only once", () => {
    const error = new Error("video drawing failed");
    const onError = vi.fn();
    const fillText = vi.fn();
    const paintTo = vi.fn(() => {
      throw error;
    });
    let canDraw: ((scale: number) => void) | undefined;
    let render: (() => void) | undefined;
    const platform: DouyinPrototypePlatform = {
      createCanvas: () => ({
        width: 400,
        height: 600,
        getContext: () => ({
          fillStyle: "",
          font: "",
          textAlign: "",
          fillRect: vi.fn(),
          fillText,
        }),
      }),
      createOffscreenVideo: () => ({
        src: "",
        width: 0,
        height: 0,
        play: vi.fn(),
        destroy: vi.fn(),
        paintTo,
        onError: vi.fn(),
        onCanplay: vi.fn(),
        onCandraw: (listener) => {
          canDraw = listener;
        },
      }),
      onTouchEnd: vi.fn(),
      offTouchEnd: vi.fn(),
      requestFrame: (callback) => {
        render = callback;
        return 1;
      },
      cancelFrame: vi.fn(),
    };
    const dispose = startDouyinStoryPrototype(
      platform,
      [
        {
          id: "start",
          video: "intro.mp4",
          choices: [{ label: "A", target: "start" }],
        },
      ],
      "start",
      onError,
    );
    canDraw!(2 / 3);
    render!();
    expect(onError).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith(error);
    expect(fillText).toHaveBeenCalledWith("A", 200, expect.any(Number));
    canDraw!(2 / 3);
    render!();
    expect(paintTo).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
    dispose();
  });

  it.each([
    { scale: 9 / 16, drawScale: 9 / 16, width: 338, height: 600, x: 31, y: 0 },
    { scale: 16 / 9, drawScale: 0, width: 400, height: 225, x: 0, y: 187.5 },
    { scale: 2 / 3, drawScale: 2 / 3, width: 400, height: 600, x: 0, y: 0 },
  ])(
    "preserves video aspect ratio $scale within the canvas",
    ({ scale, drawScale, width, height, x, y }) => {
      const paintTo = vi.fn();
      const video = {
        src: "",
        width: 0,
        height: 0,
        play: vi.fn(),
        destroy: vi.fn(),
        paintTo,
        onError: vi.fn(),
        onCanplay: vi.fn(),
        onCandraw: vi.fn(),
      };
      let render: (() => void) | undefined;
      const platform: DouyinPrototypePlatform = {
        createCanvas: () => ({
          width: 400,
          height: 600,
          getContext: () => ({
            fillStyle: "",
            font: "",
            textAlign: "",
            fillRect: vi.fn(),
            fillText: vi.fn(),
          }),
        }),
        createOffscreenVideo: () => video,
        onTouchEnd: vi.fn(),
        offTouchEnd: vi.fn(),
        requestFrame: (callback) => {
          render = callback;
          return 1;
        },
        cancelFrame: vi.fn(),
      };
      const dispose = startDouyinStoryPrototype(
        platform,
        [{ id: "start", video: "intro.mp4", choices: [] }],
        "start",
        vi.fn(),
      );
      video.onCanplay.mock.calls[0]![0](scale);
      video.onCandraw.mock.calls[0]![0](drawScale);
      render!();
      expect(video.width).toBe(width);
      expect(video.height).toBe(height);
      expect(paintTo).toHaveBeenCalledWith(
        expect.anything(),
        x,
        y,
        0,
        0,
        width,
        height,
      );
      dispose();
    },
  );

  it("does not stretch video when its aspect ratio is unavailable and recovers when it arrives", () => {
    const onError = vi.fn();
    const paintTo = vi.fn();
    const video = {
      src: "",
      width: 0,
      height: 0,
      play: vi.fn(),
      destroy: vi.fn(),
      paintTo,
      onError: vi.fn(),
      onCanplay: vi.fn(),
      onCandraw: vi.fn(),
    };
    let render: (() => void) | undefined;
    const platform: DouyinPrototypePlatform = {
      createCanvas: () => ({
        width: 400,
        height: 600,
        getContext: () => ({
          fillStyle: "",
          font: "",
          textAlign: "",
          fillRect: vi.fn(),
          fillText: vi.fn(),
        }),
      }),
      createOffscreenVideo: () => video,
      onTouchEnd: vi.fn(),
      offTouchEnd: vi.fn(),
      requestFrame: (callback) => {
        render = callback;
        return 1;
      },
      cancelFrame: vi.fn(),
    };
    const dispose = startDouyinStoryPrototype(
      platform,
      [{ id: "start", video: "intro.mp4", choices: [] }],
      "start",
      onError,
    );
    expect(video.width).toBe(400);
    expect(video.height).toBe(600);
    video.onCandraw.mock.calls[0]![0](0);
    video.onCandraw.mock.calls[0]![0](NaN);
    render!();
    expect(paintTo).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();

    video.onCanplay.mock.calls[0]![0](9 / 16);
    render!();
    expect(paintTo).toHaveBeenCalledWith(
      expect.anything(),
      31,
      0,
      0,
      0,
      338,
      600,
    );
    dispose();
  });

  it("keeps the last frame after the video ends and resumes rendering for a branch", () => {
    const videos: Array<{
      src: string;
      width: number;
      height: number;
      play: ReturnType<typeof vi.fn>;
      destroy: ReturnType<typeof vi.fn>;
      paintTo: ReturnType<typeof vi.fn>;
      onError: ReturnType<typeof vi.fn>;
      onCanplay: ReturnType<typeof vi.fn>;
      onCandraw: ReturnType<typeof vi.fn>;
      onEnded: ReturnType<typeof vi.fn>;
    }> = [];
    const fillRect = vi.fn();
    let render: (() => void) | undefined;
    let touch:
      | ((event: {
          changedTouches: Array<{ clientX: number; clientY: number }>;
        }) => void)
      | undefined;
    const requestFrame = vi.fn((callback: () => void) => {
      render = callback;
      return 1;
    });
    const cancelFrame = vi.fn();
    const platform: DouyinPrototypePlatform = {
      createCanvas: () => ({
        width: 400,
        height: 600,
        getContext: () => ({
          fillStyle: "",
          font: "",
          textAlign: "",
          fillRect,
          fillText: vi.fn(),
        }),
      }),
      createOffscreenVideo: () => {
        const video = {
          src: "",
          width: 0,
          height: 0,
          play: vi.fn(),
          destroy: vi.fn(),
          paintTo: vi.fn(),
          onError: vi.fn(),
          onCanplay: vi.fn(),
          onCandraw: vi.fn(),
          onEnded: vi.fn(),
        };
        videos.push(video);
        return video;
      },
      onTouchEnd: (listener) => {
        touch = listener;
      },
      offTouchEnd: vi.fn(),
      requestFrame,
      cancelFrame,
    };
    const dispose = startDouyinStoryPrototype(
      platform,
      [
        {
          id: "start",
          video: "intro.mp4",
          choices: [{ label: "A", target: "a" }],
        },
        { id: "a", video: "a.mp4", choices: [] },
      ],
      "start",
      vi.fn(),
    );
    videos[0]!.onCanplay.mock.calls[0]![0](2 / 3);
    videos[0]!.onCandraw.mock.calls[0]![0](2 / 3);
    render!();
    const callsBeforeEnd = fillRect.mock.calls.length;
    const framesBeforeEnd = requestFrame.mock.calls.length;
    videos[0]!.onEnded.mock.calls[0]![0]();
    render!();
    expect(cancelFrame).toHaveBeenCalledWith(1);
    expect(fillRect).toHaveBeenCalledTimes(callsBeforeEnd);
    expect(requestFrame).toHaveBeenCalledTimes(framesBeforeEnd);

    touch!({ changedTouches: [{ clientX: 200, clientY: 410 }] });
    expect(requestFrame).toHaveBeenCalledTimes(framesBeforeEnd + 1);
    videos[1]!.onCanplay.mock.calls[0]![0](2 / 3);
    videos[1]!.onCandraw.mock.calls[0]![0](2 / 3);
    render!();
    expect(videos[1]!.paintTo).toHaveBeenCalledOnce();
    dispose();
  });
});
