import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  PLAYABLE_STORY_SOURCE_MAX_BYTES,
  type PlayableStoryCharacter,
  type PlayableStoryCreationMaterialsReview,
} from "../shared/playable-story-generation.js";

const MAX_BIBLE_BYTES = 1_000_000;

export interface SavedPlayableStorySource {
  id: string;
  novel: string;
  novelPath: string;
  originalNovelPath?: string;
}

export async function savePlayableStorySourceNovel(
  workspacePath: string,
  novel: string,
  originalNovel?: string,
): Promise<SavedPlayableStorySource> {
  if (!novel.trim() || Buffer.byteLength(novel, "utf8") > PLAYABLE_STORY_SOURCE_MAX_BYTES) {
    throw new Error("The source novel is empty or exceeds the 1 MB local-save limit.");
  }
  if (
    originalNovel !== undefined &&
    (!originalNovel.trim() ||
      Buffer.byteLength(originalNovel, "utf8") > PLAYABLE_STORY_SOURCE_MAX_BYTES)
  ) {
    throw new Error("The imported original novel is empty or exceeds the 1 MB local-save limit.");
  }
  const root = await realpath(workspacePath);
  const id = randomUUID();
  const directory = path.join(root, "editor", "creations", id);
  await ensureSafeDirectory(root, path.dirname(directory));
  await mkdir(directory);
  const file = path.join(directory, "source-novel.md");
  await writeAtomic(file, novel);
  const originalFile = originalNovel === undefined
    ? undefined
    : path.join(directory, "source-original.txt");
  if (originalFile && originalNovel) await writeAtomic(originalFile, originalNovel);
  return {
    id,
    novel,
    novelPath: path.relative(root, file).replaceAll(path.sep, "/"),
    ...(originalFile
      ? { originalNovelPath: path.relative(root, originalFile).replaceAll(path.sep, "/") }
      : {}),
  };
}

export async function replaceSavedPlayableStorySourceNovel(
  workspacePath: string,
  creationId: string,
  novel: string,
): Promise<void> {
  if (!novel.trim() || Buffer.byteLength(novel, "utf8") > PLAYABLE_STORY_SOURCE_MAX_BYTES) {
    throw new Error("The structured source novel is empty or exceeds the 1 MB local-save limit.");
  }
  if (!/^[0-9a-f-]{36}$/iu.test(creationId)) {
    throw new Error("The story creation identifier is invalid.");
  }
  const root = await realpath(workspacePath);
  const directory = path.join(root, "editor", "creations", creationId);
  await ensureSafeDirectory(root, directory);
  const file = path.join(directory, "source-novel.md");
  await ensureSafeFile(root, file);
  await replaceAtomic(file, novel);
}

export async function savePlayableStoryBible(
  workspacePath: string,
  creationId: string,
  value: {
    sourceFileName: string;
    outline: string;
    characters: PlayableStoryCharacter[];
  },
): Promise<string> {
  if (!/^[0-9a-f-]{36}$/iu.test(creationId)) {
    throw new Error("The story creation identifier is invalid.");
  }
  const content = `${JSON.stringify(value, null, 2)}\n`;
  if (Buffer.byteLength(content, "utf8") > MAX_BIBLE_BYTES) {
    throw new Error("The generated story bible exceeds the 1 MB local-save limit.");
  }
  const root = await realpath(workspacePath);
  const directory = path.join(root, "editor", "creations", creationId);
  await ensureSafeDirectory(root, path.join(root, "editor", "creations"));
  await ensureSafeDirectory(root, directory);
  const file = path.join(directory, "story-bible.json");
  await writeAtomic(file, content);
  return path.relative(root, file).replaceAll(path.sep, "/");
}

export async function readSavedPlayableStoryNovel(
  workspacePath: string,
  creationId: string,
): Promise<string> {
  if (!/^[0-9a-f-]{36}$/iu.test(creationId)) {
    throw new Error("The story creation identifier is invalid.");
  }
  const root = await realpath(workspacePath);
  const directory = path.join(root, "editor", "creations", creationId);
  await ensureSafeDirectory(root, directory);
  const file = path.join(directory, "source-novel.md");
  await ensureSafeFile(root, file);
  return readFile(file, "utf8");
}

export async function readSavedPlayableStoryMaterials(
  workspacePath: string,
  creationId: string,
): Promise<PlayableStoryCreationMaterialsReview> {
  const sourceNovel = await readSavedPlayableStoryNovel(workspacePath, creationId);
  const root = await realpath(workspacePath);
  const biblePath = path.join(
    root,
    "editor",
    "creations",
    creationId,
    "story-bible.json",
  );
  await ensureSafeFile(root, biblePath);
  const content = await readFile(biblePath, "utf8");
  if (Buffer.byteLength(content, "utf8") > MAX_BIBLE_BYTES) {
    throw new Error("The saved story bible exceeds the 1 MB read limit.");
  }
  const value: unknown = JSON.parse(content);
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    typeof (value as Record<string, unknown>).sourceFileName !== "string" ||
    typeof (value as Record<string, unknown>).outline !== "string" ||
    !Array.isArray((value as Record<string, unknown>).characters) ||
    !(value as { characters: unknown[] }).characters.every(
      (character) =>
        character &&
        typeof character === "object" &&
        !Array.isArray(character) &&
        typeof (character as Record<string, unknown>).name === "string" &&
        typeof (character as Record<string, unknown>).role === "string" &&
        typeof (character as Record<string, unknown>).description === "string",
    )
  ) {
    throw new Error("The saved story bible is invalid.");
  }
  const storyBible = value as {
    sourceFileName: string;
    outline: string;
    characters: PlayableStoryCharacter[];
  };
  const creationDirectory = path.posix.join("editor", "creations", creationId);
  const originalNovel = path.join(root, "editor", "creations", creationId, "source-original.txt");
  let originalNovelPath: string | undefined;
  try {
    await ensureSafeFile(root, originalNovel);
    originalNovelPath = path.posix.join(creationDirectory, "source-original.txt");
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
  }
  return {
    materials: {
      sourceNovel,
      sourceFileName: storyBible.sourceFileName,
      outline: storyBible.outline,
      characters: storyBible.characters,
      branchPointCount: [...sourceNovel.matchAll(/【分支点：/gu)].length,
      branchCount: [...sourceNovel.matchAll(/【分支[一二三四](?:·AI补写)?：/gu)].length,
    },
    savedFiles: {
      novel: path.posix.join(creationDirectory, "source-novel.md"),
      storyBible: path.posix.join(creationDirectory, "story-bible.json"),
      ...(originalNovelPath ? { originalNovel: originalNovelPath } : {}),
    },
  };
}

async function ensureSafeDirectory(root: string, directory: string): Promise<void> {
  const relative = path.relative(root, directory);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    if (relative) throw new Error("The story material path is outside the project.");
  }
  let current = root;
  for (const part of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try {
      const entry = await lstat(current);
      if (entry.isSymbolicLink() || !entry.isDirectory()) {
        throw new Error("The story material path cannot contain symbolic links or non-directory entries.");
      }
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
      await mkdir(current);
    }
  }
}

async function ensureSafeFile(root: string, file: string): Promise<void> {
  const relative = path.relative(root, file);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("The story material path is outside the project.");
  }
  const entry = await lstat(file);
  if (entry.isSymbolicLink() || !entry.isFile()) {
    throw new Error("The story material file must be a regular file.");
  }
}

async function writeAtomic(file: string, contents: string): Promise<void> {
  try {
    await lstat(file);
    throw new Error("The story material file already exists.");
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
  }
  const temporary = `${file}.tmp-${process.pid}-${randomUUID()}`;
  try {
    await writeFile(temporary, contents, { encoding: "utf8", flag: "wx" });
    await rename(temporary, file);
  } catch (cause) {
    await rm(temporary, { force: true }).catch(() => {});
    throw cause;
  }
}

async function replaceAtomic(file: string, contents: string): Promise<void> {
  const temporary = `${file}.tmp-${process.pid}-${randomUUID()}`;
  try {
    await writeFile(temporary, contents, { encoding: "utf8", flag: "wx" });
    await rename(temporary, file);
  } catch (cause) {
    await rm(temporary, { force: true }).catch(() => {});
    throw cause;
  }
}
