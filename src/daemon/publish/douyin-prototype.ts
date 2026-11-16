import { copyFile, mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { DouyinPrototypeScene } from "../../shared/douyin-story-prototype.js";

/**
 * Builds an internal smoke-test project, not an export of a user's story.
 * Code-package video paths have not yet been verified on real devices.
 */
export interface DouyinPrototypeSceneInput {
  id: string;
  videoPath: string;
  choices: ReadonlyArray<{ label: string; target: string }>;
}

const MAX_EXPERIMENTAL_PACKAGE_SIZE = 18 * 1024 * 1024;

export async function buildDouyinPrototype(
  output: string,
  videoPath: string,
): Promise<void>;
export async function buildDouyinPrototype(
  output: string,
  scenes: readonly DouyinPrototypeSceneInput[],
  entry: string,
): Promise<void>;
export async function buildDouyinPrototype(
  output: string,
  scenesOrVideo: string | readonly DouyinPrototypeSceneInput[],
  requestedEntry?: string,
): Promise<void> {
  const legacySingleVideo = typeof scenesOrVideo === "string";
  const sourceScenes: readonly DouyinPrototypeSceneInput[] = legacySingleVideo
    ? [
        {
          id: "start",
          videoPath: scenesOrVideo,
          choices: [
            { label: "A", target: "a" },
            { label: "B", target: "b" },
          ],
        },
        { id: "a", videoPath: scenesOrVideo, choices: [] },
        { id: "b", videoPath: scenesOrVideo, choices: [] },
      ]
    : scenesOrVideo;
  const entry = legacySingleVideo ? "start" : requestedEntry;
  const ids = new Set<string>();
  if (sourceScenes.length === 0) {
    throw new Error("At least one experimental scene is required.");
  }
  for (const scene of sourceScenes) {
    if (!/^[A-Za-z0-9_-]+$/.test(scene.id) || ids.has(scene.id)) {
      throw new Error("Experimental scene IDs must be unique and path-safe.");
    }
    ids.add(scene.id);
  }
  if (!entry || !ids.has(entry)) {
    throw new Error("The experimental entry scene must exist.");
  }
  for (const scene of sourceScenes) {
    if (
      !Array.isArray(scene.choices) ||
      scene.choices.some(
        (choice) =>
          typeof choice.label !== "string" ||
          !choice.label.trim() ||
          !ids.has(choice.target),
      )
    ) {
      throw new Error(`Scene "${scene.id}" has an invalid choice target.`);
    }
  }

  let totalVideoSize = 0;
  for (const scene of legacySingleVideo
    ? sourceScenes.slice(0, 1)
    : sourceScenes) {
    const video = await stat(scene.videoPath);
    if (
      !video.isFile() ||
      path.extname(scene.videoPath).toLowerCase() !== ".mp4"
    ) {
      throw new Error(`Scene "${scene.id}" requires a local MP4 file.`);
    }
    totalVideoSize += video.size;
    if (totalVideoSize > MAX_EXPERIMENTAL_PACKAGE_SIZE) {
      throw new Error(
        "Selected videos exceed the 18 MiB experimental package limit.",
      );
    }
  }
  const runtimeScenes: DouyinPrototypeScene[] = sourceScenes.map((scene) => ({
    id: scene.id,
    video: legacySingleVideo ? "assets/demo.mp4" : `assets/${scene.id}.mp4`,
    choices: scene.choices.map((choice) => ({ ...choice })),
  }));
  const parent = path.dirname(path.resolve(output));
  const target = path.resolve(output);
  if (target === parent) {
    throw new Error("The experimental output must be a new child directory.");
  }
  await mkdir(target);
  try {
    const assets = path.join(target, "assets");
    await mkdir(assets);
    if (legacySingleVideo) {
      await copyFile(sourceScenes[0]!.videoPath, path.join(assets, "demo.mp4"));
    } else {
      await Promise.all(
        sourceScenes.map((scene) =>
          copyFile(scene.videoPath, path.join(assets, `${scene.id}.mp4`)),
        ),
      );
    }
    await writeFile(
      path.join(target, "game.json"),
      JSON.stringify({ deviceOrientation: "portrait" }, null, 2),
    );
    await writeFile(
      path.join(target, "project.config.json"),
      JSON.stringify(
        {
          description: "Internal video and choice smoke test",
          setting: { es6: true },
        },
        null,
        2,
      ),
    );
    await build({
      entryPoints: [
        fileURLToPath(new URL("./douyin-prototype-entry.ts", import.meta.url)),
      ],
      outfile: path.join(target, "game.js"),
      bundle: true,
      format: "iife",
      platform: "neutral",
      target: "es2018",
      define: {
        __DOUYIN_SCENES__: JSON.stringify(runtimeScenes),
        __DOUYIN_ENTRY__: JSON.stringify(entry),
      },
    });
    const packageFiles = [
      path.join(target, "game.js"),
      path.join(target, "game.json"),
      path.join(target, "project.config.json"),
      ...[...new Set(runtimeScenes.map((scene) => scene.video))].map((video) =>
        path.join(target, video),
      ),
    ];
    const packageSize = (
      await Promise.all(packageFiles.map(async (file) => (await stat(file)).size))
    ).reduce((total, size) => total + size, 0);
    if (packageSize > MAX_EXPERIMENTAL_PACKAGE_SIZE) {
      throw new Error(
        "The generated project exceeds the 18 MiB experimental package limit.",
      );
    }
  } catch (error) {
    await rm(target, { recursive: true, force: true });
    throw error;
  }
}
