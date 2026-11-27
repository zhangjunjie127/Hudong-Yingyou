import type { LibrarySourceFolderCategory, LibrarySourceFolders, LibraryUploadMediaType } from "../shared/contracts.js";
import { librarySourceFolderMatchesMediaType } from "../shared/library-source-folders.js";
import { browserLibraryMigrationPaths, reconcileBrowserLibraryFolder, uploadLibraryAsset } from "./api.js";
import { workspaceStorageKey } from "./local-tenant-session.js";

interface BrowserDirectoryHandle {
  name: string;
  values(): AsyncIterable<BrowserDirectoryHandle | BrowserFileHandle>;
  getFile?(): Promise<File>;
  queryPermission(options: { mode: "read" }): Promise<PermissionState>;
}

interface BrowserFileHandle extends BrowserDirectoryHandle {
  getFile(): Promise<File>;
}

interface StoredFolder {
  category: LibrarySourceFolderCategory;
  handle: BrowserDirectoryHandle;
  folderId?: string;
  syncedFiles?: Record<string, { size: number; lastModified: number }>;
}

export function browserLibrarySyncAction(
  file: Pick<File, "size" | "lastModified">,
  previous?: { size: number; lastModified: number },
): "unchanged" | "upload" {
  if (
    previous?.size === file.size &&
    previous.lastModified === file.lastModified
  ) return "unchanged";
  return "upload";
}

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options: { mode: "read" }) => Promise<BrowserDirectoryHandle>;
}

const DATABASE = "putenggame-library-folders";
const STORE = "folders";
let scanning: Promise<void> | undefined;
let folderOperations = Promise.resolve();

function withFolderLock(operation: () => Promise<void>): Promise<void> {
  const run = async () => {
    if (globalThis.navigator?.locks) await navigator.locks.request(workspaceStorageKey(DATABASE), operation);
    else await operation();
  };
  const next = folderOperations.then(run);
  folderOperations = next.then(() => {}, () => {});
  return next;
}

const MEDIA_TYPES: Record<string, LibraryUploadMediaType> = {
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".glb": "model/gltf-binary",
};

export async function chooseBrowserLibraryFolder(
  category: LibrarySourceFolderCategory,
): Promise<string | undefined> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!picker) throw new Error("Persistent folder access is not supported by this browser");
  const handle = await picker.call(window, { mode: "read" });
  await withFolderLock(async () => {
    const previous = (await readFolders()).find((folder) => folder.category === category);
    await writeFolder({ category, handle, folderId: previous?.folderId ?? crypto.randomUUID() });
  });
  return handle.name;
}

export async function clearBrowserLibraryFolder(
  category: LibrarySourceFolderCategory,
): Promise<void> {
  await withFolderLock(async () => {
    const folder = (await readFolders()).find((item) => item.category === category);
    if (folder?.folderId) await reconcileBrowserLibraryFolder(category, [], folder.folderId);
    const db = await openDatabase();
    await transaction(db, "readwrite", (store) => store.delete(category));
  });
}

export async function browserLibraryFolderNames(): Promise<LibrarySourceFolders> {
  if (typeof indexedDB === "undefined") return {};
  const names: LibrarySourceFolders = {};
  for (const folder of await readFolders()) names[folder.category] = folder.handle.name;
  return names;
}

export async function syncRememberedBrowserLibraryFolders(
): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  scanning ??= withFolderLock(syncGrantedFolders).finally(() => { scanning = undefined; });
  return scanning;
}

async function syncGrantedFolders(): Promise<void> {
  for (const folder of await readFolders()) {
    let permission: PermissionState;
    try {
      permission = await folder.handle.queryPermission({ mode: "read" });
    } catch {
      // Keep the saved handle available so the user can select the folder again.
      continue;
    }
    if (permission === "granted") await syncFolder(folder);
  }
}

async function syncFolder(folder: StoredFolder): Promise<void> {
  const { category, handle } = folder;
  if (!folder.folderId) {
    // An older cache had a category-wide identity. Never remove another
    // browser's legacy imports when establishing this browser's own source.
    const known = new Set(await browserLibraryMigrationPaths(category));
    // Preserve an explicit Library deletion: unchanged local files that
    // already disappeared from the registry stay skipped until reselected.
    const skipped = Object.fromEntries(Object.entries(folder.syncedFiles ?? {}).filter(([key]) => !known.has(key)));
    folder = { ...folder, folderId: crypto.randomUUID(), syncedFiles: skipped };
    await writeFolder(folder);
  }
  const prefix = `browser-folder-v2:${category}:${folder.folderId}:`;
  const syncedFiles = { ...folder.syncedFiles };
  const seenFiles = new Set<string>();
  await visit(handle, "", async (file, relativePath) => {
    const extension = extensionOf(file.name);
    const mediaType = MEDIA_TYPES[extension];
    const mediaKind = mediaType?.split("/")[0];
    const assetMediaType =
      mediaKind === "image" || mediaKind === "video" || mediaKind === "audio"
        ? mediaKind
        : mediaKind === "model"
          ? "model"
          : undefined;
    if (
      !mediaType ||
      !assetMediaType ||
      !librarySourceFolderMatchesMediaType(category, assetMediaType)
    ) return;
    seenFiles.add(relativePath);
    const previous = syncedFiles[relativePath];
    const action = browserLibrarySyncAction(file, previous);
    if (action === "unchanged") return;
    await uploadLibraryAsset(file, mediaType, undefined, undefined, {
      category,
      modifiedAt: new Date(file.lastModified).toISOString(),
      sourceKey: prefix + relativePath,
    });
    syncedFiles[relativePath] = {
      size: file.size,
      lastModified: file.lastModified,
    };
    await writeFolder({ ...folder, syncedFiles });
  });
  await reconcileBrowserLibraryFolder(
    category,
    [...seenFiles].map((relativePath) => prefix + relativePath),
    folder.folderId,
  );
  await writeFolder({
    ...folder,
    syncedFiles: Object.fromEntries(
      Object.entries(syncedFiles).filter(([relativePath]) =>
        seenFiles.has(relativePath),
      ),
    ),
  });
}

async function visit(
  directory: BrowserDirectoryHandle,
  parentPath: string,
  onFile: (file: File, relativePath: string) => Promise<void>,
): Promise<void> {
  for await (const entry of directory.values()) {
    const relativePath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
    if (typeof entry.getFile === "function") {
      const file = await entry.getFile();
      await onFile(file, relativePath);
    } else {
      await visit(entry, relativePath, onFile);
    }
  }
}

async function writeFolder(folder: StoredFolder): Promise<void> {
  const db = await openDatabase();
  await transaction(db, "readwrite", (store) => store.put(folder));
}

async function readFolders(): Promise<StoredFolder[]> {
  const db = await openDatabase();
  return transaction(db, "readonly", (store) => store.getAll());
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(workspaceStorageKey(DATABASE), 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "category" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open browser folder storage"));
  });
}

function transaction<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = operation(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    request.onerror = () => reject(request.error ?? new Error("Browser folder storage failed"));
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error("Browser folder storage failed")); };
  });
}

function extensionOf(name: string): string {
  return name.slice(name.lastIndexOf(".")).toLowerCase();
}
