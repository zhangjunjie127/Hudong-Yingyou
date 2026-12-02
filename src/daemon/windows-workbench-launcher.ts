import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { WindowsStoryContainer } from "../shared/story-download-formats.js";

export const WINDOWS_BUNDLE_MAX_ZIP_BYTES = 4 * 1024 ** 3;
export const WINDOWS_BUNDLE_MAX_ENTRY_BYTES = 512 * 1024 ** 2;
const LAUNCHER_MIN_BYTES = 256;
const LAUNCHER_MAX_BYTES = 64 * 1024 ** 2;

export interface VerifiedWindowsLauncher {
  path: string;
  size: number;
  sha256: string;
}

interface LauncherMeta {
  format?: unknown;
  bytes?: unknown;
  sha256?: unknown;
}

const launcherCache = new Map<
  string,
  { size: number; mtimeMs: number; metaSha256: string; sha256: string }
>();

function launcherCandidateDirs(repositoryRoot: string): string[] {
  return [
    path.join(repositoryRoot, "dist", "tenant-renderer", "downloads"),
    path.join(repositoryRoot, "dist", "renderer", "downloads"),
    path.join(repositoryRoot, ".runtime", "windows-workbench"),
  ];
}

function validPeHeader(header: Buffer, totalBytes: number): boolean {
  if (header.length < 64 || header[0] !== 77 || header[1] !== 90) return false;
  const peOffset = header.readUInt32LE(60);
  if (peOffset + 4 > totalBytes || peOffset + 4 > header.length) return false;
  return (
    header[peOffset] === 80 &&
    header[peOffset + 1] === 69 &&
    header[peOffset + 2] === 0 &&
    header[peOffset + 3] === 0
  );
}

async function verifyLauncherFile(
  exePath: string,
  expectedBytes: number,
  expectedSha256: string,
): Promise<boolean> {
  const hash = createHash("sha256");
  let headerBytes = Buffer.alloc(0);
  let total = 0;
  for await (const chunk of createReadStream(exePath)) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    if (headerBytes.length < 4096) {
      headerBytes = Buffer.concat([headerBytes, buffer]).subarray(0, 4096);
    }
    hash.update(buffer);
    total += buffer.length;
  }
  return (
    total === expectedBytes &&
    validPeHeader(headerBytes, total) &&
    hash.digest("hex") === expectedSha256
  );
}

/** Locates and verifies DouyinWorkbench.exe on disk, caching its hash across exports. */
export async function resolveVerifiedWindowsLauncher(
  repositoryRoot: string,
  candidateDirectories: string[] = launcherCandidateDirs(repositoryRoot),
): Promise<VerifiedWindowsLauncher | undefined> {
  for (const directory of candidateDirectories) {
    const metaPath = path.join(directory, "DouyinWorkbench.json");
    const exePath = path.join(directory, "DouyinWorkbench.exe");
    let meta: LauncherMeta;
    try {
      meta = JSON.parse(await readFile(metaPath, "utf8")) as LauncherMeta;
    } catch {
      continue;
    }
    if (
      meta?.format !== "HDIDE001" ||
      typeof meta.bytes !== "number" ||
      !Number.isSafeInteger(meta.bytes) ||
      meta.bytes < LAUNCHER_MIN_BYTES ||
      meta.bytes > LAUNCHER_MAX_BYTES ||
      typeof meta.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(meta.sha256)
    ) {
      continue;
    }
    let info;
    try {
      info = await stat(exePath);
    } catch {
      continue;
    }
    if (!info.isFile() || info.size !== meta.bytes) continue;
    const mtimeMs = Math.trunc(info.mtimeMs);
    const cached = launcherCache.get(exePath);
    if (
      cached &&
      cached.size === info.size &&
      cached.mtimeMs === mtimeMs &&
      cached.metaSha256 === meta.sha256
    ) {
      return { path: exePath, size: info.size, sha256: cached.sha256 };
    }
    if (await verifyLauncherFile(exePath, meta.bytes, meta.sha256)) {
      launcherCache.set(exePath, {
        size: info.size,
        mtimeMs,
        metaSha256: meta.sha256,
        sha256: meta.sha256,
      });
      return { path: exePath, size: info.size, sha256: meta.sha256 };
    }
  }
  return undefined;
}

/** Streams [DouyinWorkbench.exe] + [ZIP] + [16B container footer] without buffering in memory. */
export function createWindowsBundleStream(
  launcherPath: string,
  zipStream: Readable,
  zipSize: number,
  container: WindowsStoryContainer,
): Readable {
  const tail = Buffer.alloc(16);
  tail.write(
    container === "windows-preview-exe" ? "HDWBPK01" : "HDIDE001",
    0,
    "ascii",
  );
  tail.writeBigUInt64LE(BigInt(zipSize), 8);

  const active = new Set<Readable>();
  async function* chunks(): AsyncGenerator<Buffer> {
    const launcher = createReadStream(launcherPath);
    active.add(launcher);
    try {
      for await (const chunk of launcher) {
        yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      }
    } finally {
      active.delete(launcher);
      launcher.destroy();
    }

    active.add(zipStream);
    try {
      for await (const chunk of zipStream) {
        yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      }
    } finally {
      active.delete(zipStream);
      zipStream.destroy();
    }

    yield tail;
  }

  const out = Readable.from(chunks(), { autoDestroy: true });
  out.once("close", () => {
    for (const stream of active) stream.destroy();
  });
  return out;
}
