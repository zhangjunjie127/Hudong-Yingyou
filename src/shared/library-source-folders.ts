import type {
  LibrarySourceFolderCategory,
  WorkspaceFile,
} from "./contracts.js";

export function librarySourceFolderMatchesMediaType(
  category: LibrarySourceFolderCategory,
  mediaType: NonNullable<WorkspaceFile["mediaType"]>,
): boolean {
  if (category === "image" || category === "ui") return mediaType === "image";
  return category === mediaType;
}
