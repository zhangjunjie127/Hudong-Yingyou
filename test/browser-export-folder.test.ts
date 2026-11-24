// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { chooseExportFolder, clearExportFolder, rememberedExportFolder, writeExportToFolder, type ExportDirectory } from "../src/renderer/browser-export-folder.js";

describe("export folder", () => {
  it("remembers the selected folder and reopens the picker there", async () => {
    const previous = { name: "previous" } as ExportDirectory;
    const selected = { name: "new" } as ExportDirectory;
    const picker = vi.fn(async () => selected);
    const values = new Map<string, unknown>();
    const db = { close() {}, createObjectStore() {}, transaction() {
      const tx: { oncomplete?: () => void; objectStore: () => object } = { objectStore: () => ({
        put(value: unknown, key: string) { values.set(key, value); queueMicrotask(() => tx.oncomplete?.()); },
        delete(key: string) { values.delete(key); queueMicrotask(() => tx.oncomplete?.()); },
        get(key: string) { const request: { result: unknown; onsuccess?: () => void } = { result: values.get(key) }; queueMicrotask(() => request.onsuccess?.()); return request; },
      }) };
      return tx;
    } };
    vi.stubGlobal("indexedDB", { open() {
      const request: { result: typeof db; onsuccess?: () => void; onupgradeneeded?: () => void } = { result: db };
      queueMicrotask(() => { request.onupgradeneeded?.(); request.onsuccess?.(); });
      return request;
    } });
    Object.defineProperty(window, "showDirectoryPicker", { configurable: true, value: picker });
    try {
      await clearExportFolder();
      await chooseExportFolder(previous);
      expect(picker).toHaveBeenCalledWith({ id: "interactive-story-export", mode: "readwrite", startIn: previous });
      expect((await rememberedExportFolder())?.name).toBe("new");
      await clearExportFolder();
      expect(await rememberedExportFolder()).toBeUndefined();
    } finally { delete (window as Window & { showDirectoryPicker?: unknown }).showDirectoryPicker; vi.unstubAllGlobals(); }
  });

  it("does not replace an existing export and writes the requested bytes", async () => {
    const blob = new Blob(["test"]);
    const write = vi.fn(async () => {}), close = vi.fn(async () => {}), abort = vi.fn(async () => {});
    const getFileHandle = vi.fn(async (name: string, options?: { create?: boolean }) => {
      if (!options?.create && name === "story.zip") return { createWritable: vi.fn() };
      if (!options?.create) throw new DOMException("missing", "NotFoundError");
      return { createWritable: async () => ({ write, close, abort }) };
    });
    const folder = { name: "exports", getFileHandle } as unknown as ExportDirectory;
    await expect(writeExportToFolder(folder, "story.zip", blob)).resolves.toBe("story (1).zip");
    expect(write).toHaveBeenCalledWith(blob);
    expect(close).toHaveBeenCalledOnce();
    expect(abort).not.toHaveBeenCalled();
  });

  it("writes a streaming download in chunks and closes the file", async () => {
    const write = vi.fn(async (_chunk: Uint8Array) => {}), close = vi.fn(async () => {}), abort = vi.fn(async () => {});
    const folder = { getFileHandle: async (_name: string, options?: { create?: boolean }) => {
      if (!options?.create) throw new DOMException("missing", "NotFoundError");
      return { createWritable: async () => ({ write, close, abort }) };
    } } as unknown as ExportDirectory;
    const chunks = [new Uint8Array([1, 2]), new Uint8Array([3, 4])];
    const stream = new ReadableStream<Uint8Array>({ start(controller) { chunks.forEach((chunk) => controller.enqueue(chunk)); controller.close(); } });
    await expect(writeExportToFolder(folder, "story.zip", stream)).resolves.toBe("story.zip");
    expect(write.mock.calls.map(([chunk]) => chunk)).toEqual(chunks);
    expect(close).toHaveBeenCalledOnce();
    expect(abort).not.toHaveBeenCalled();
  });

  it("aborts a failed write and preserves the error", async () => {
    const abort = vi.fn(async () => {});
    const folder = { getFileHandle: async (_name: string, options?: { create?: boolean }) => {
      if (!options?.create) throw new DOMException("missing", "NotFoundError");
      return { createWritable: async () => ({ write: async () => { throw new Error("disk full"); }, close: async () => {}, abort }) };
    } } as unknown as ExportDirectory;
    await expect(writeExportToFolder(folder, "story.zip", new Blob())).rejects.toThrow("disk full");
    expect(abort).toHaveBeenCalledOnce();
  });
});
