import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { buildDouyinPrototype } from "../src/daemon/publish/douyin-prototype.js";

describe("experimental Douyin project", () => {
  it("packages only selected scene videos and embeds their explicit branches", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "douyin-prototype-"));
    try {
      const scenes = [
        {
          id: "scene-1",
          videoPath: path.join(root, "scene-1.mp4"),
          choices: [{ label: "continue", target: "scene-2" }],
        },
        {
          id: "scene-2",
          videoPath: path.join(root, "scene-2.mp4"),
          choices: [{ label: "three-way", target: "branch-a" }],
        },
        {
          id: "branch-a",
          videoPath: path.join(root, "branch-a.mp4"),
          choices: [],
        },
      ] as const;
      for (const scene of scenes)
        await writeFile(scene.videoPath, `video for ${scene.id}`);
      await writeFile(path.join(root, "not-selected.mp4"), "keep out");

      const output = path.join(root, "game");
      await buildDouyinPrototype(output, scenes, "scene-1");

      expect(
        (await readdir(path.join(output, "assets"))).sort(),
      ).toEqual(["branch-a.mp4", "scene-1.mp4", "scene-2.mp4"]);
      const entry = await readFile(path.join(output, "game.js"), "utf8");
      expect(entry).toContain("three-way");
      expect(entry).toContain("branch-a");
      expect(entry).not.toContain("not-selected.mp4");

      const videos: Array<{ src: string; destroy: ReturnType<typeof vi.fn> }> =
        [];
      let touch:
        | ((event: {
            changedTouches: Array<{ clientX: number; clientY: number }>;
          }) => void)
        | undefined;
      runInNewContext(entry, {
        tt: {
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
          createOffscreenVideo: () => {
            const video = {
              src: "",
              width: 0,
              height: 0,
              onCanplay: vi.fn(),
              onCandraw: vi.fn(),
              onEnded: vi.fn(),
              onError: vi.fn(),
              play: vi.fn(),
              destroy: vi.fn(),
              paintTo: vi.fn(),
            };
            videos.push(video);
            return video;
          },
          onTouchEnd: (listener: typeof touch) => {
            touch = listener;
          },
          offTouchEnd: vi.fn(),
        },
        requestAnimationFrame: vi.fn(() => 1),
        cancelAnimationFrame: vi.fn(),
        console,
      });
      expect(videos[0]!.src).toBe("assets/scene-1.mp4");
      touch!({ changedTouches: [{ clientX: 200, clientY: 400 }] });
      expect(videos[1]!.src).toBe("assets/scene-2.mp4");
      touch!({ changedTouches: [{ clientX: 200, clientY: 400 }] });
      expect(videos[2]!.src).toBe("assets/branch-a.mp4");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("rejects missing branch targets before creating the project", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "douyin-prototype-"));
    try {
      const input = path.join(root, "scene.mp4");
      const output = path.join(root, "game");
      await writeFile(input, "test video");
      await expect(
        buildDouyinPrototype(
          output,
          [
            {
              id: "scene",
              videoPath: input,
              choices: [{ label: "go", target: "missing" }],
            },
          ],
          "scene",
        ),
      ).rejects.toThrow('Scene "scene" has an invalid choice target.');
      await expect(readdir(root)).resolves.toEqual(["scene.mp4"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("does not overwrite an existing output directory", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "douyin-prototype-"));
    try {
      const input = path.join(root, "scene.mp4");
      const output = path.join(root, "game");
      await writeFile(input, "test video");
      await mkdir(output);
      await writeFile(path.join(output, "keep.txt"), "existing output");
      await expect(buildDouyinPrototype(output, input)).rejects.toThrow();
      await expect(readFile(path.join(output, "keep.txt"), "utf8")).resolves.toBe(
        "existing output",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("removes its new partial output when the generated package exceeds the test limit", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "douyin-prototype-"));
    try {
      const input = path.join(root, "scene.mp4");
      const output = path.join(root, "game");
      await writeFile(input, "");
      await truncate(input, 18 * 1024 * 1024);
      await expect(buildDouyinPrototype(output, input)).rejects.toThrow(
        "generated project exceeds the 18 MiB experimental package limit",
      );
      await expect(readdir(root)).resolves.toEqual(["scene.mp4"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("counts a shared legacy video asset only once toward the package limit", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "douyin-prototype-"));
    try {
      const input = path.join(root, "scene.mp4");
      const output = path.join(root, "game");
      await writeFile(input, "");
      await truncate(input, 7 * 1024 * 1024);
      await buildDouyinPrototype(output, input);
      expect(
        await stat(path.join(output, "assets", "demo.mp4")),
      ).toMatchObject({ size: 7 * 1024 * 1024 });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("creates the required project files and runs the bundled entry with platform callbacks", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "douyin-prototype-"));
    try {
      const input = path.join(root, "source.mp4");
      const output = path.join(root, "game");
      await writeFile(input, "test asset, not a real video");
      await buildDouyinPrototype(output, input);
      expect(
        JSON.parse(await readFile(path.join(output, "game.json"), "utf8"))
          .deviceOrientation,
      ).toBe("portrait");
      expect(
        JSON.parse(
          await readFile(path.join(output, "project.config.json"), "utf8"),
        ).setting.es6,
      ).toBe(true);
      expect(
        await readFile(path.join(output, "assets", "demo.mp4"), "utf8"),
      ).toBe("test asset, not a real video");
      const videos: Array<{
        src: string;
        onCanplay: ReturnType<typeof vi.fn>;
        onCandraw: ReturnType<typeof vi.fn>;
        play: ReturnType<typeof vi.fn>;
        destroy: ReturnType<typeof vi.fn>;
        paintTo: ReturnType<typeof vi.fn>;
      }> = [];
      let touch:
        | ((event: {
            changedTouches: Array<{ clientX: number; clientY: number }>;
          }) => void)
        | undefined;
      let frame: (() => void) | undefined;
      const fillText = vi.fn();
      const canvas = {
        width: 400,
        height: 600,
        getContext: () => ({
          fillStyle: "",
          font: "",
          textAlign: "",
          fillRect: vi.fn(),
          fillText,
        }),
      };
      runInNewContext(await readFile(path.join(output, "game.js"), "utf8"), {
        tt: {
          createCanvas: () => canvas,
          createOffscreenVideo: () => {
            const video = {
              src: "",
              width: 0,
              height: 0,
              onCanplay: vi.fn(),
              onCandraw: vi.fn(),
              onError: vi.fn(),
              play: vi.fn(),
              destroy: vi.fn(),
              paintTo: vi.fn(),
            };
            videos.push(video);
            return video;
          },
          onTouchEnd: (callback: typeof touch) => {
            touch = callback;
          },
          offTouchEnd: vi.fn(),
        },
        requestAnimationFrame: (callback: () => void) => {
          frame = callback;
          return 1;
        },
        cancelAnimationFrame: vi.fn(),
        console,
      });
      expect(videos[0]!.src).toBe("assets/demo.mp4");
      videos[0]!.onCanplay.mock.calls[0]![0](2 / 3);
      videos[0]!.onCandraw.mock.calls[0]![0](2 / 3);
      frame!();
      expect(videos[0]!.paintTo).toHaveBeenCalledWith(
        canvas,
        0,
        0,
        0,
        0,
        400,
        600,
      );
      expect(fillText.mock.calls.map((call) => call[0])).toEqual(["A", "B"]);
      touch!({ changedTouches: [{ clientX: 200, clientY: 450 }] });
      expect(videos[0]!.destroy).toHaveBeenCalledOnce();
      expect(videos).toHaveLength(2);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
