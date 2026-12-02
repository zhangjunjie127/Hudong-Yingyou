/** Browser-granted access to the user's chosen export directory. */
export interface ExportDirectory {
  name: string;
  queryPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<{
    createWritable(): Promise<{ write(data: Blob | Uint8Array): Promise<void>; close(): Promise<void>; abort(): Promise<void> }>;
  }>;
}

type ExportPickerWindow = Window & {
  showDirectoryPicker?: (options: { id: string; mode: "readwrite"; startIn: ExportDirectory | "downloads" }) => Promise<ExportDirectory>;
};

const DB = "putenggame-export-folder";
const STORE = "directories";
const KEY = "last-export";

export function supportsExportFolder(): boolean {
  return typeof window !== "undefined" && typeof (window as ExportPickerWindow).showDirectoryPicker === "function";
}

export async function chooseExportFolder(previous?: ExportDirectory): Promise<ExportDirectory> {
  const picker = (window as ExportPickerWindow).showDirectoryPicker;
  if (!picker) throw new Error("Folder selection is not supported by this browser.");
  const handle = await picker.call(window, { id: "interactive-story-export", mode: "readwrite", startIn: previous ?? "downloads" });
  await storeHandle(handle);
  return handle;
}

export async function rememberedExportFolder(): Promise<ExportDirectory | undefined> {
  if (typeof indexedDB === "undefined") return undefined;
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve(request.result as ExportDirectory | undefined);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function clearExportFolder(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}

async function storeHandle(handle: ExportDirectory): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(handle, KEY);
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Uses a fresh filename so an earlier export is never overwritten. */
export async function writeExportToFolder(
  folder: ExportDirectory,
  name: string,
  data: Blob | ReadableStream<Uint8Array>,
  onProgress?: (writtenBytes: number) => void,
): Promise<string> {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  for (let index = 0; index < 10_000; index += 1) {
    const candidate = index ? `${base} (${index})${extension}` : name;
    try {
      await folder.getFileHandle(candidate);
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "NotFoundError") throw error;
      const file = await folder.getFileHandle(candidate, { create: true });
      const writable = await file.createWritable();
      try {
        if (data instanceof Blob) {
          await writable.write(data);
          onProgress?.(data.size);
        } else {
          const reader = data.getReader();
          let written = 0;
          try {
            for (;;) {
              const chunk = await reader.read();
              if (chunk.done) break;
              await writable.write(chunk.value);
              written += chunk.value.byteLength;
              onProgress?.(written);
            }
          } catch (cause) { await reader.cancel(cause).catch(() => {}); throw cause; }
          finally { reader.releaseLock(); }
        }
        await writable.close();
      } catch (cause) { await writable.abort().catch(() => {}); throw cause; }
      return candidate;
    }
  }
  throw new Error("Could not find an unused export filename.");
}
