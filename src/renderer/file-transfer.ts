import { t } from "./i18n.js";

export interface TransferredFile { file: File; relativePath?: string }

export function hasTransferredFiles(transfer: DataTransfer): boolean {
  return transfer.types.includes("Files") || [...transfer.items].some((item) => item.kind === "file");
}

export function clipboardFiles(transfer: DataTransfer): File[] {
  if (transfer.files.length) return [...transfer.files];
  return [...transfer.items].flatMap((item) => { const file = item.kind === "file" ? item.getAsFile() : null; return file ? [file] : []; });
}

export async function transferredFiles(transfer: DataTransfer): Promise<TransferredFile[]> {
  // Capture entries before the browser clears the event's data store.
  const items = [...transfer.items].filter((item) => item.kind === "file");
  const sources = items.map((item) => ({ entry: item.webkitGetAsEntry?.(), file: item.getAsFile() }));
  if (!sources.some((source) => source.entry)) return clipboardFiles(transfer).map((file) => ({ file }));
  return (await Promise.all(sources.map(({ entry, file }) => entry ? filesFromEntry(entry) : Promise.resolve(file ? [{ file }] : [])))).flat();
}

function filesFromEntry(entry: FileSystemEntry, prefix = ""): Promise<TransferredFile[]> {
  if (entry.isFile) return new Promise((resolve, reject) => {
    (entry as FileSystemFileEntry).file((file) => resolve([{ file, relativePath: `${prefix}${file.name}` }]), () => reject(new Error(t("attachments.readFailed", { name: `${prefix}${entry.name}` }))));
  });
  if (!entry.isDirectory) return Promise.resolve([]);
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  return new Promise<FileSystemEntry[]>((resolve, reject) => {
    const entries: FileSystemEntry[] = [];
    const next = () => reader.readEntries((batch) => { if (!batch.length) resolve(entries); else { entries.push(...batch); next(); } }, reject);
    next();
  }).then(async (entries) => (await Promise.all(entries.map((child) => filesFromEntry(child, `${prefix}${entry.name}/`)))).flat());
}

