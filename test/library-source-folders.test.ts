import { describe, expect, it } from "vitest";
import { librarySourceFolderMatchesMediaType } from "../src/shared/library-source-folders.js";

describe("Library source folder media mapping", () => {
  it("matches each source folder to its media type", () => {
    expect(librarySourceFolderMatchesMediaType("video", "video")).toBe(true);
    expect(librarySourceFolderMatchesMediaType("audio", "audio")).toBe(true);
    expect(librarySourceFolderMatchesMediaType("image", "image")).toBe(true);
    expect(librarySourceFolderMatchesMediaType("ui", "image")).toBe(true);
    expect(librarySourceFolderMatchesMediaType("model", "model")).toBe(true);
  });

  it("does not mix files across folders, while allowing images for UI assets", () => {
    expect(librarySourceFolderMatchesMediaType("video", "image")).toBe(false);
    expect(librarySourceFolderMatchesMediaType("audio", "video")).toBe(false);
    expect(librarySourceFolderMatchesMediaType("ui", "video")).toBe(false);
    expect(librarySourceFolderMatchesMediaType("image", "model")).toBe(false);
    expect(librarySourceFolderMatchesMediaType("model", "audio")).toBe(false);
  });
});
