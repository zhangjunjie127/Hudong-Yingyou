import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { access, copyFile, cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Readable } from "node:stream";
import { ZipFile } from "yazl";
import type { ProjectState } from "../shared/contracts.js";
import { PLUGIN_ARCHIVE_ALLOWED_HIDDEN_DIRECTORIES } from "../shared/plugins.js";
import type { AssetLibrary } from "./asset-library.js";
import { buildPlayableProject, nodeGraphSignature, validatePlayableProject } from "./playable-project.js";
import { isCompiledNodeGraph } from "../shared/playable-compiled.js";
import { playableBrowserAssetSource, type NodeGraph } from "../shared/playable-nodes.js";
import type { NodePlayerDefinition } from "../shared/playable-player-protocol.js";
import { isPublishedNodeManifest, PLAYTEST_SCOPE_PREFIX, type PublishedNodeAsset, type PublishedNodeManifest } from "../shared/playable-publish.js";
import { isNodeGraph } from "../shared/playable-graph-validation.js";
import {
  playableExportTarget,
  type PlayableExportTargetId,
} from "../shared/playable-export-platforms.js";
import {
  buildAndroidStoryApp,
  buildAndroidStoryContentUpdate,
  type AndroidStoryArtifact,
} from "./publish/android-story.js";
import { getWorkspaceMedia } from "./workspace.js";
import type {
  DouyinMiniAppOptions,
  StoryDownloadFormat,
  WindowsStoryContainer,
} from "../shared/story-download-formats.js";
import { writeDouyinMiniApp } from "./publish/douyin-mini-app.js";
import {
  copyAndHashExportResource,
  copyExportResource,
  hashFileSha256,
  writeProjectResources,
} from "./publish/story-resources.js";
import { buildPicoStoryApk } from "./publish/pico-apk.js";
import { writeTomatoInteractiveDramaHandoff } from "./publish/tomato-interactive-drama.js";
import {
  WINDOWS_BUNDLE_MAX_ENTRY_BYTES,
  WINDOWS_BUNDLE_MAX_ZIP_BYTES,
  createWindowsBundleStream,
  type VerifiedWindowsLauncher,
} from "./windows-workbench-launcher.js";

export class ArtifactBuildError extends Error {
  constructor(message: string, readonly statusCode = 409, readonly code?: string) {
    super(message);
  }
}

export interface StoryDownloadArchive {
  format: StoryDownloadFormat;
  preview?: true;
  container?: WindowsStoryContainer;
  assetCount?: number;
  open(): { stream: Readable; size: number };
  dispose(): Promise<void>;
}

interface StoryZipEntry {
  name: string;
  file: string;
  size: number;
  mode: number;
}

interface StorySnapshotOptions {
  mediaLoading?: "scene";
  previewUnconnected?: true;
  useBrowserAssets?: true;
}

type MediaDigestResult = { digest: Buffer; size: number };
type MediaDigestLookup = (file: string) => Promise<MediaDigestResult>;

const STALE_EXPORT_MAX_AGE_MS = 30 * 60_000;
const STALE_EXPORT_CLEAN_INTERVAL_MS = 10 * 60_000;
const DIGEST_CACHE_MAX_ENTRIES = 2_000;
const STORY_ASSET_CONCURRENCY = 4;

/** A prepared snapshot only needs to outlive the handoff to the browser's download manager. */
export class StoryDownloads {
  private readonly pending = new Map<string, { projectId: string; archive: StoryDownloadArchive; timer: NodeJS.Timeout }>();

  constructor(private readonly onCleanupError: (error: unknown) => void) {}

  offer(projectId: string, archive: StoryDownloadArchive): string {
    if (this.pending.size >= 4) this.discard(this.pending.keys().next().value!);
    const id = randomUUID();
    const timer = setTimeout(() => this.discard(id), 90_000).unref();
    this.pending.set(id, { projectId, archive, timer });
    return id;
  }

  take(projectId: string, id: string): StoryDownloadArchive | undefined {
    const item = this.pending.get(id);
    if (!item || item.projectId !== projectId) return;
    clearTimeout(item.timer);
    this.pending.delete(id);
    return item.archive;
  }

  private discard(id: string): Promise<void> | undefined {
    const item = this.pending.get(id);
    return item && this.take(item.projectId, id)!.dispose().catch(this.onCleanupError);
  }

  async close(): Promise<void> {
    await Promise.all([...this.pending.keys()].map((id) => this.discard(id)));
  }
}

export class ArtifactBuilder {
  private readonly digestCache = new Map<string, MediaDigestResult>();
  private lastPruneAt = 0;

  constructor(
    private readonly library?: AssetLibrary,
    private readonly playerDirectory?: string,
    private readonly dataDirectory?: string,
  ) {}

  /** Stages export snapshots on the same filesystem as dataDirectory when available so library hardlinks succeed without tmpfs copies. */
  private get exportTempRoot(): string {
    return this.dataDirectory
      ? path.join(this.dataDirectory, "tmp", "exports")
      : tmpdir();
  }

  private async ensureExportTempRoot(): Promise<string> {
    const root = this.exportTempRoot;
    if (this.dataDirectory) {
      await mkdir(root, { recursive: true });
      const now = Date.now();
      if (now - this.lastPruneAt >= STALE_EXPORT_CLEAN_INTERVAL_MS) {
        this.lastPruneAt = now;
        void pruneStaleExportDirectories(root, now - STALE_EXPORT_MAX_AGE_MS).catch(() => {});
      }
    }
    return root;
  }

  private async makeTempDirectory(prefix: string): Promise<string> {
    return mkdtemp(path.join(await this.ensureExportTempRoot(), prefix));
  }

  private async prepareStorySnapshot(
    project: ProjectState,
    options: StorySnapshotOptions = {},
  ): Promise<string> {
    const tempRoot = await this.ensureExportTempRoot();
    return prepareInteractiveStory(
      project,
      this.library,
      this.playerDirectory,
      options,
      tempRoot,
      this.cachedFileDigest,
    );
  }

  private readonly cachedFileDigest: MediaDigestLookup = async (file) => {
    const info = await stat(file);
    const key = `${info.dev}:${info.ino}:${info.size}:${Math.trunc(info.mtimeMs)}`;
    const existing = this.digestCache.get(key);
    if (existing) return existing;
    const computed = await hashFileSha256(file);
    if (this.digestCache.size >= DIGEST_CACHE_MAX_ENTRIES) {
      const oldest = this.digestCache.keys().next().value;
      if (oldest) this.digestCache.delete(oldest);
    }
    this.digestCache.set(key, computed);
    return computed;
  };

  async buildInteractiveStory(project: ProjectState): Promise<Buffer> {
    if (project.type !== "interactive-story") throw new ArtifactBuildError("Build requires an Interactive Story project");
    let temporary: string | undefined;
    try {
      temporary = await this.prepareStorySnapshot(project);
      await addPlayableWindowsLauncher(temporary);
      return await createZip(temporary);
    } finally {
      if (temporary) await rm(temporary, { recursive: true, force: true });
    }
  }

  async prepareStoryDownload(
    project: ProjectState,
    format: StoryDownloadFormat,
    miniApp: DouyinMiniAppOptions = {},
    windowsBundle?: { launcher: VerifiedWindowsLauncher; container: WindowsStoryContainer },
  ): Promise<StoryDownloadArchive> {
    if (project.type !== "interactive-story") throw new ArtifactBuildError("Build requires an Interactive Story project");
    if (!this.library) throw new ArtifactBuildError("The Asset Library is not available.");
    if (windowsBundle && format !== "douyin-mini-app") {
      throw new ArtifactBuildError("A Windows container requires Douyin mini program export.");
    }
    const directory = format === "web-playtest"
      ? await this.prepareStorySnapshot(project, { mediaLoading: "scene", previewUnconnected: true, useBrowserAssets: true })
      : await this.makeTempDirectory("puteng-game-project-export-");
    try {
      let assetCount = 0;
      if (format === "web-playtest") {
        await addPlayableWindowsLauncher(directory);
        await writeFile(
          path.join(directory, "README.txt"),
          "\uFEFFWindows 网页试玩：完整解压 ZIP，双击 start-game.bat，浏览器会自动打开。无需安装编辑器。\r\n" +
          "请保留整个文件夹，不要直接双击 index.html。本包用于试玩，尚未连线的出口不会跳转。\r\n\r\n" +
          "Windows: Extract the entire ZIP and double-click start-game.bat to play in your browser. No editor is required.\r\n" +
          "Keep the folder intact. Do not open index.html directly. Unconnected exits in this playtest have no destination.\r\n",
        );
      } else if (format === "editable") {
        await writeEditableInteractiveStoryProject(directory, project, this.library);
      } else if (format === "tomato-handoff") {
        await writeTomatoInteractiveDramaHandoff(directory, project, this.library);
      } else if (format === "douyin-mini-app") {
        await writeDouyinMiniApp(directory, project.name, miniApp);
        const player = await this.prepareDouyinPlayer(project, miniApp.previewUnconnected);
        try {
          await rename(player, path.join(directory, "web"));
        } catch (cause) {
          await rm(player, { recursive: true, force: true });
          throw cause;
        }
      } else if (!await writeProjectResources(directory, project.workspacePath, this.library, format)) {
        throw new ArtifactBuildError("No matching resources in this project.", 409, "export_no_resources");
      }
      const entries: StoryZipEntry[] = [];
      let rawBytes = 0;
      for (const name of await filesIn(directory)) {
        const file = path.join(directory, name);
        const { size, mode } = await stat(file);
        if (windowsBundle && size > WINDOWS_BUNDLE_MAX_ENTRY_BYTES) {
          throw new ArtifactBuildError("A file in this story exceeds the Windows workbench limit (512 MiB).", 409);
        }
        entries.push({ name, file, size, mode });
        rawBytes += size;
      }
      assetCount = entries.length;
      if (windowsBundle) {
        if (!entries.length || rawBytes <= 0) {
          throw new ArtifactBuildError("The story ZIP is empty.", 409);
        }
        if (rawBytes > WINDOWS_BUNDLE_MAX_ZIP_BYTES) {
          throw new ArtifactBuildError("The workbench supports story ZIPs up to 4 GiB.", 409);
        }
      }
      return {
        format,
        assetCount,
        ...(format === "douyin-mini-app" && miniApp.previewUnconnected ? { preview: true } : {}),
        ...(windowsBundle ? { container: windowsBundle.container } : {}),
        open: () => {
          const { stream, size } = streamStoryZip(entries);
          if (!windowsBundle) return { stream, size };
          if (size <= 0 || size > WINDOWS_BUNDLE_MAX_ZIP_BYTES) {
            stream.destroy();
            throw new ArtifactBuildError("The workbench supports story ZIPs up to 4 GiB.", 409);
          }
          return {
            stream: createWindowsBundleStream(windowsBundle.launcher.path, stream, size, windowsBundle.container),
            size: windowsBundle.launcher.size + size + 16,
          };
        },
        dispose: () => rm(directory, { recursive: true, force: true, maxRetries: 4 }),
      };
    } catch (cause) {
      await rm(directory, { recursive: true, force: true });
      if (cause instanceof ArtifactBuildError) throw cause;
      throw new ArtifactBuildError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  /** The exact web/ directory shipped in a Douyin export. Its caller owns the snapshot. */
  prepareDouyinPlayer(project: ProjectState, previewUnconnected?: true): Promise<string> {
    return this.prepareStorySnapshot(project, { mediaLoading: "scene", previewUnconnected });
  }

  async buildInteractiveStoryPlatformWeb(
    project: ProjectState,
    targetId: PlayableExportTargetId,
  ): Promise<Buffer> {
    if (project.type !== "interactive-story") throw new ArtifactBuildError("Build requires an Interactive Story project");
    const target = playableExportTarget(targetId);
    if (!target || !target.implemented || target.delivery !== "playable") {
      throw new ArtifactBuildError("This platform does not use the web player package.");
    }
    let temporary: string | undefined;
    try {
      temporary = await this.prepareStorySnapshot(project);
      await addPlayableWindowsLauncher(temporary);
      const title = target.id === "itch" ? "itch.io HTML5 project" : "Web browser";
      await writeFile(
        path.join(temporary, "PLATFORM_EXPORT.md"),
        `# ${title} package\n\n` +
          "This ZIP contains the playable web build. It is ready to test in a browser. " +
          (target.id === "itch"
            ? "It can be uploaded to itch.io as an HTML5 game when it meets the platform's file-count, path, and size limits. Test it with the platform's embed settings first.\n"
            : "Host the extracted files on a web server, or use start-game.bat on Windows.\n"),
      );
      return await createZip(temporary);
    } finally {
      if (temporary) await rm(temporary, { recursive: true, force: true });
    }
  }

  async buildInteractiveStoryPlatformHandoff(
    project: ProjectState,
    targetId: PlayableExportTargetId,
  ): Promise<Buffer> {
    if (project.type !== "interactive-story") throw new ArtifactBuildError("Build requires an Interactive Story project");
    const target = playableExportTarget(targetId);
    throw new ArtifactBuildError(
      `Platform adaptation and build for "${target?.id ?? targetId}" are not implemented yet.`,
    );
  }

  async buildInteractiveStoryPicoWebApp(project: ProjectState): Promise<Buffer> {
    if (project.type !== "interactive-story") throw new ArtifactBuildError("Build requires an Interactive Story project");
    let temporary: string | undefined;
    try {
      temporary = await this.prepareStorySnapshot(project);
      await addPicoWebAppFiles(temporary, project.name);
      return await createZip(temporary);
    } finally {
      if (temporary) await rm(temporary, { recursive: true, force: true });
    }
  }

  async buildInteractiveStoryPicoApk(project: ProjectState): Promise<Buffer> {
    if (project.type !== "interactive-story") throw new ArtifactBuildError("Build requires an Interactive Story project");
    let temporary: string | undefined;
    try {
      temporary = await this.prepareStorySnapshot(project);
      await addPicoWebAppFiles(temporary, project.name);
      return await buildPicoStoryApk(temporary, project.name, project.id);
    } catch (cause) {
      if (cause instanceof ArtifactBuildError) throw cause;
      throw new ArtifactBuildError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (temporary) await rm(temporary, { recursive: true, force: true });
    }
  }

  async buildInteractiveStoryAndroid(
    project: ProjectState,
    artifact: AndroidStoryArtifact,
  ): Promise<Buffer> {
    if (project.type !== "interactive-story") throw new ArtifactBuildError("Build requires an Interactive Story project");
    if (!this.dataDirectory) throw new ArtifactBuildError("Android signing storage is unavailable.");
    let temporary: string | undefined;
    try {
      temporary = await this.prepareStorySnapshot(project);
      return await buildAndroidStoryApp(
        temporary,
        project.name,
        project.id,
        this.dataDirectory,
        artifact,
      );
    } catch (cause) {
      if (cause instanceof ArtifactBuildError) throw cause;
      throw new ArtifactBuildError(cause instanceof Error ? cause.message : String(cause), 500);
    } finally {
      if (temporary) await rm(temporary, { recursive: true, force: true });
    }
  }

  async buildInteractiveStoryAndroidContentUpdate(project: ProjectState): Promise<Buffer> {
    if (project.type !== "interactive-story") throw new ArtifactBuildError("Build requires an Interactive Story project");
    if (!this.dataDirectory) throw new ArtifactBuildError("Android signing storage is unavailable.");
    let temporary: string | undefined;
    try {
      temporary = await this.prepareStorySnapshot(project);
      return await buildAndroidStoryContentUpdate(
        temporary,
        project.id,
        this.dataDirectory,
      );
    } catch (cause) {
      if (cause instanceof ArtifactBuildError) throw cause;
      throw new ArtifactBuildError(cause instanceof Error ? cause.message : String(cause), 500);
    } finally {
      if (temporary) await rm(temporary, { recursive: true, force: true });
    }
  }

  /**
   * A built Player directory that runs the project's current draft, for agent
   * playtests. The draft need not pass export validation, and its save is kept
   * apart from the exported game's. The caller removes the directory.
   */
  async preparePlayableDraft(project: ProjectState): Promise<string> {
    if (project.type !== "interactive-story") throw new ArtifactBuildError("Playable drafts require an Interactive Story project");
    if (!this.library || !this.playerDirectory) throw new ArtifactBuildError("Exported Player is not built. Run bun run build:player first.");
    await assertNodePlayerBuilt(this.playerDirectory);
    let definition: NodePlayerDefinition | undefined;
    try {
      definition = await buildPlayableProject(project.workspacePath, "draft");
    } catch (cause) {
      throw new ArtifactBuildError(`The project does not build: ${cause instanceof Error ? cause.message : String(cause)}. Run playable_check for every issue.`);
    }
    if (!definition) throw new ArtifactBuildError("This project has no graph.json.");
    const tempRoot = await this.ensureExportTempRoot();
    return preparePlayableProject(project, definition, this.library, this.playerDirectory, `${PLAYTEST_SCOPE_PREFIX}${project.id}`, undefined, tempRoot, this.cachedFileDigest);
  }

}

/** Stored entries let yazl report the exact ZIP size before reading any media. */
function streamStoryZip(entries: StoryZipEntry[]) {
  const zip = new ZipFile();
  const stream = zip.outputStream as Readable;
  let activeFile: ReturnType<typeof createReadStream> | undefined;
  zip.on("error", (error: Error) => stream.destroy(error));
  stream.once("close", () => activeFile?.destroy());
  try {
    for (const { name, file, size, mode } of entries) {
      zip.addReadStreamLazy(name, { size, mode, compress: false, mtime: new Date(1980, 0, 2), forceDosTimestamp: true }, (ready) => {
        if (stream.destroyed) return;
        activeFile = createReadStream(file);
        activeFile.on("error", (error: Error) => stream.destroy(error));
        ready(null, activeFile);
      });
    }
    let length = -1;
    // With known sizes and compression disabled this callback runs inside end().
    zip.end(undefined, (size = -1) => { length = size; });
    if (length < 0) throw new Error("Could not determine the download size.");
    return { stream, size: length };
  } catch (cause) {
    stream.destroy();
    throw cause;
  }
}

async function writeEditableInteractiveStoryProject(
  output: string,
  project: ProjectState,
  library: AssetLibrary,
): Promise<void> {
  for (const file of await filesIn(project.workspacePath)) {
    const destination = path.join(output, ...file.split("/"));
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(path.join(project.workspacePath, ...file.split("/")), destination, constants.COPYFILE_FICLONE);
  }
  const graphPath = path.join(output, "graph.json");
  const graph = JSON.parse(await readFile(graphPath, "utf8")) as NodeGraph;
  const pinned = new Map<string, string>();
  for (const [assetId, definition] of Object.entries(graph.assets ?? {})) {
    delete definition.browserPreviewAssetId;
    if (definition.source.kind !== "library") continue;
    const { asset, absolutePath } = await library.content(definition.source.assetId);
    const previous = pinned.get(asset.id);
    if (previous) {
      definition.source = { kind: "workspace", path: previous };
      continue;
    }
    const extension = path.extname(asset.name).toLowerCase();
    const stem = `assets/library/${sha256Hex(Buffer.from(assetId)).slice(0, 24)}`;
    let relative = stem + extension;
    for (let i = 1; await exists(path.join(output, relative)); i++) relative = `${stem}-${i}${extension}`;
    const destination = path.join(output, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await copyExportResource(absolutePath, destination, true);
    pinned.set(asset.id, relative);
    definition.source = { kind: "workspace", path: relative };
  }
  await writeFile(graphPath, `${JSON.stringify(graph, null, 2)}\n`);
  await writeFile(
    path.join(output, "EXPORT_README.md"),
    "# Editable Interactive Story Project\n\n" +
      "Extract this archive, then choose the extracted folder when creating a new Interactive Story project in PuTeng Game.\n" +
      "Library media used by the project has been copied into `assets/library/`.\n",
  );
}

async function addPicoWebAppFiles(directory: string, name: string): Promise<void> {
  const manifest = {
    id: "./",
    name,
    short_name: name.slice(0, 24),
    description: `${name} - immersive interactive story`,
    start_url: "./",
    scope: "./",
    display: "standalone",
    orientation: "landscape",
    background_color: "#090b10",
    theme_color: "#090b10",
    icons: [{
      src: "./pico-app-icon.svg",
      sizes: "any",
      type: "image/svg+xml",
      purpose: "any maskable",
    }],
  };
  const iconTitle = escapeXml(name.slice(0, 1).toUpperCase() || "P");
  const indexPath = path.join(directory, "index.html");
  const index = await readFile(indexPath, "utf8");
  const manifestLink = '    <link rel="manifest" href="./manifest.webmanifest" />\n';
  const workerRegistration =
    '    <script>if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js"));</script>\n';
  const withManifest = index.replace("</head>", `${manifestLink}  </head>`);
  if (withManifest === index) throw new ArtifactBuildError("Exported Player index.html has no closing head tag.");
  const withWorker = withManifest.replace("</body>", `${workerRegistration}  </body>`);
  if (withWorker === withManifest) throw new ArtifactBuildError("Exported Player index.html has no closing body tag.");
  await writeFile(indexPath, withWorker);
  await writeFile(path.join(directory, "manifest.webmanifest"), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(
    path.join(directory, "pico-app-icon.svg"),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#121923"/><path d="M128 118h112c91 0 144 47 144 126S331 370 240 370h-32v54h-80V118zm80 72v108h34c39 0 61-18 61-54s-22-54-61-54h-34z" fill="#f2f5f8"/><text x="256" y="475" fill="#71d3c1" font-family="Arial,sans-serif" font-size="30" font-weight="700" text-anchor="middle">${iconTitle}</text></svg>\n`,
  );
  await writeFile(
    path.join(directory, "service-worker.js"),
    'const CACHE = "puteng-pico-shell-v1";\n' +
      'self.addEventListener("install", (event) => event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(["./", "./index.html", "./manifest.webmanifest", "./pico-app-icon.svg"]))));\n' +
      'self.addEventListener("activate", (event) => event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))));\n' +
      'self.addEventListener("fetch", (event) => { const url = new URL(event.request.url); if (event.request.method !== "GET" || url.origin !== self.location.origin || event.request.destination === "video" || url.pathname.includes("/assets/media/")) return; event.respondWith(fetch(event.request).then((response) => { if (response.ok && !event.request.headers.has("range")) { const copy = response.clone(); void caches.open(CACHE).then((cache) => cache.put(event.request, copy)); } return response; }).catch(async () => (await caches.match(event.request)) ?? Response.error())); });\n',
  );
  await writeFile(
    path.join(directory, "PICO-INSTALL.md"),
    `# ${name}\n\n` +
      "1. Upload the entire extracted folder to an HTTPS website. Do not open index.html as a local file.\n" +
      "2. On PICO 4 Ultra, open the HTTPS address in PICO Browser. Use Install or Add to Home Screen if offered; otherwise launch it directly in the browser.\n" +
      "3. Launch it and choose Enter VR in the game when ready.\n\n" +
      "This is a WebXR/PWA website bundle, not an Android APK. Standalone installation depends on the PICO OS and browser version. WebXR also requires a secure HTTPS origin. Video files are loaded on demand and are not pre-cached for offline use.\n",
  );
}

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (character) => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    "'": "&apos;",
    '"': "&quot;",
  })[character]!);
}

async function prepareInteractiveStory(
  project: ProjectState,
  library?: AssetLibrary,
  playerDirectory?: string,
  options: StorySnapshotOptions = {},
  tempRoot = tmpdir(),
  cachedDigest?: MediaDigestLookup,
): Promise<string> {
  if (!library || !playerDirectory) throw new ArtifactBuildError("The exported Player is not available.");
  await assertNodePlayerBuilt(playerDirectory);
  const validation = await validatePlayableProject(project.workspacePath, "export", { previewUnconnected: options.previewUnconnected })
    .catch((cause: unknown) => { throw new ArtifactBuildError(cause instanceof Error ? cause.message : String(cause)); });
  if (validation.missing) throw new ArtifactBuildError("This project has no graph.json.");
  if (!validation.ok || !validation.definition) {
    const first = validation.issues[0]!;
    const onlyMissingRoutes = options.mediaLoading === "scene" && validation.issues.every((issue) => issue.code === "unconnected-signal");
    throw new ArtifactBuildError(`${first.path}: ${first.message}`, 409, onlyMissingRoutes ? "export_unconnected_exits" : undefined);
  }
  return preparePlayableProject(project, validation.definition, library, playerDirectory, undefined, options, tempRoot, cachedDigest);
}

async function addPlayableWindowsLauncher(directory: string): Promise<void> {
  await Promise.all([
    writeFile(
      path.join(directory, "start-game.bat"),
      "@echo off\r\n" +
        "setlocal\r\n" +
        "set \"PORT=8000\"\r\n" +
        "start \"\" /min powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"%~dp0start-game-server.ps1\" -Port %PORT%\r\n",
    ),
    writeFile(
      path.join(directory, "start-game-server.ps1"),
      String.raw`param(
  [string]$Root = $PSScriptRoot,
  [int]$Port = 8000
)

trap {
  $details = $_.Exception.ToString()
  try {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show(
      ("The game could not start." + [System.Environment]::NewLine + [System.Environment]::NewLine + $details),
      "PuTeng Game startup error"
    ) | Out-Null
  } catch {
    Write-Error $details
    Read-Host "Press Enter to close"
  }
  exit 1
}

$ErrorActionPreference = "Stop"
$rootPath = [System.IO.Path]::GetFullPath($Root)
$rootPrefix = $rootPath.TrimEnd([char[]]@("\", "/")) + [System.IO.Path]::DirectorySeparatorChar
$listener = $null

for ($candidate = $Port; $candidate -lt ($Port + 100); $candidate++) {
  $tryListener = New-Object System.Net.HttpListener
  $tryListener.Prefixes.Add("http://127.0.0.1:$candidate/")
  try {
    $tryListener.Start()
    $listener = $tryListener
    $Port = $candidate
    break
  } catch {
    $tryListener.Close()
  }
}

if ($null -eq $listener) {
  throw "Could not open a local web server on ports $Port through $($Port + 99)."
}

$url = "http://127.0.0.1:$Port/"
Start-Process $url
$contentTypes = @{
  ".css" = "text/css; charset=utf-8"
  ".html" = "text/html; charset=utf-8"
  ".js" = "text/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".m4a" = "audio/mp4"
  ".mp3" = "audio/mpeg"
  ".mp4" = "video/mp4"
  ".mov" = "video/quicktime"
  ".ogg" = "audio/ogg"
  ".png" = "image/png"
  ".svg" = "image/svg+xml"
  ".webm" = "video/webm"
  ".webp" = "image/webp"
  ".woff" = "font/woff"
  ".woff2" = "font/woff2"
}

while ($listener.IsListening) {
  $context = $listener.GetContext()
  $response = $context.Response
  try {
    $relative = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath.TrimStart("/")).Replace("/", [System.IO.Path]::DirectorySeparatorChar)
    if ([string]::IsNullOrEmpty($relative)) { $relative = "index.html" }
    $filePath = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($rootPath, $relative))
    if (-not $filePath.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
      $response.StatusCode = 403
    } elseif (Test-Path -LiteralPath $filePath -PathType Container) {
      $filePath = Join-Path $filePath "index.html"
    }

    if ($response.StatusCode -ne 403 -and (Test-Path -LiteralPath $filePath -PathType Leaf)) {
      $response.StatusCode = 200
      $extension = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
      $response.ContentType = $contentTypes[$extension]
      if (-not $response.ContentType) { $response.ContentType = "application/octet-stream" }
      $response.Headers["Cache-Control"] = "no-cache"
      $stream = [System.IO.File]::OpenRead($filePath)
      $response.ContentLength64 = $stream.Length
      if ($context.Request.HttpMethod -ne "HEAD") {
        $stream.CopyTo($response.OutputStream)
      }
      $stream.Dispose()
    } elseif ($response.StatusCode -ne 403) {
      $response.StatusCode = 404
    }
  } catch {
    $response.StatusCode = 500
  } finally {
    $response.Close()
  }
}
`,
    ),
  ]);
}

async function pruneStaleExportDirectories(root: string, cutoffMs: number): Promise<void> {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (!entry.name.startsWith("puteng-game-project-export-") && !entry.name.startsWith("ohmygame-playable-build-")) continue;
    const full = path.join(root, entry.name);
    const info = await stat(full).catch(() => undefined);
    if (info && info.mtimeMs < cutoffMs) {
      await rm(full, { recursive: true, force: true }).catch(() => {});
    }
  }
}

async function mapWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const count = Math.min(limit, items.length);
  await Promise.all(
    Array.from({ length: count }, async () => {
      for (;;) {
        const index = cursor++;
        if (index >= items.length) return;
        await worker(items[index]!, index);
      }
    }),
  );
}

async function preparePlayableProject(
  project: Pick<ProjectState, "id" | "workspacePath">,
  definition: NodePlayerDefinition,
  library: AssetLibrary,
  playerDirectory: string,
  scope = `published:${project.id}`,
  { mediaLoading, useBrowserAssets }: StorySnapshotOptions = {},
  tempRoot = tmpdir(),
  cachedDigest?: MediaDigestLookup,
): Promise<string> {
  if (Object.values(definition.graph.assets).some(asset => asset.browserPreviewAssetId)) {
    const graph = structuredClone(definition.graph);
    for (const asset of Object.values(graph.assets)) {
      if (useBrowserAssets) asset.source = playableBrowserAssetSource(asset);
      delete asset.browserPreviewAssetId;
    }
    definition = { ...definition, graph, graphSignature: nodeGraphSignature(graph) };
  }
  const output = await mkdtemp(path.join(tempRoot, "ohmygame-playable-build-"));
  try {
    await cp(playerDirectory, output, { recursive: true });
    await mkdir(path.join(output, "assets", "media"), { recursive: true });
    const entries = Object.entries(definition.graph.assets).sort(([left], [right]) => left.localeCompare(right));
    const assets: Record<string, PublishedNodeAsset> = {};
    const writtenAssets = new Set<string>();
    const sources = new Map<string, Promise<PublishedNodeAsset>>();
    const preverified = new Map<string, PublishedNodeAsset>();

    await mapWithConcurrency(entries, STORY_ASSET_CONCURRENCY, async ([id, assetDefinition], index) => {
      let absolutePath: string;
      let mediaType: string;
      let contentType: string;
      let extension: string;
      const source = assetDefinition.source;
      const fromLibrary = source.kind === "library";
      if (source.kind === "library") {
        const result = await library.content(source.assetId);
        absolutePath = result.absolutePath;
        mediaType = result.asset.mediaType;
        contentType = result.asset.contentType;
        extension = path.extname(result.asset.name).toLowerCase();
      } else {
        const result = await getWorkspaceMedia(project.workspacePath, source.path);
        absolutePath = result.absolutePath;
        mediaType = result.mediaType;
        contentType = result.contentType;
        extension = path.extname(result.relativePath).toLowerCase();
      }
      if (mediaType !== assetDefinition.type) {
        throw new ArtifactBuildError(`Asset "${id}" is not a compatible ${assetDefinition.type} asset.`);
      }
      const sourceKey = `${absolutePath}\0${extension}`;
      let task = sources.get(sourceKey);
      if (!task) {
        task = (async () => {
          const pending = path.join(output, "assets", "media", `.pending-${index}`);
          const { digest, size } = await copyAndHashExportResource(
            absolutePath,
            pending,
            fromLibrary,
            fromLibrary ? cachedDigest : undefined,
          );
          const relative = `assets/media/${digest.toString("hex")}${extension}`;
          // Reserve target synchronously after await so concurrent identical blobs do not race on rename.
          if (!writtenAssets.has(relative)) {
            writtenAssets.add(relative);
            await rename(pending, path.join(output, ...relative.split("/")));
          } else {
            await rm(pending, { force: true });
          }
          return {
            path: `./${relative}`,
            type: assetDefinition.type,
            contentType,
            size,
            integrity: `sha256-${digest.toString("base64")}`,
          };
        })();
        sources.set(sourceKey, task);
      }
      const published = await task;
      assets[id] = published;
      preverified.set(id, published);
    });

    const orderedAssets: Record<string, PublishedNodeAsset> = {};
    for (const [id] of entries) {
      orderedAssets[id] = assets[id]!;
    }
    const definitionBytes = Buffer.from(`${JSON.stringify(definition)}\n`);
    await writeFile(path.join(output, "playable.json"), definitionBytes);
    const manifest: PublishedNodeManifest = {
      version: 1,
      runtime: "playable-nodes",
      ...(mediaLoading ? { mediaLoading } : {}),
      scope,
      graphSignature: definition.graphSignature,
      definition: {
        path: "./playable.json",
        integrity: sha256Integrity(definitionBytes),
      },
      assets: orderedAssets,
    };
    await writeFile(path.join(output, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    await validateExportDirectory(output, preverified);
    return output;
  } catch (cause) {
    await rm(output, { recursive: true, force: true });
    if (cause instanceof ArtifactBuildError) throw cause;
    throw new ArtifactBuildError(cause instanceof Error ? cause.message : String(cause));
  }
}

export async function validatePlayableExportDirectory(directory: string): Promise<void> {
  return validateExportDirectory(directory);
}

async function validateExportDirectory(
  directory: string,
  preverified?: ReadonlyMap<string, PublishedNodeAsset>,
): Promise<void> {
  const manifestValue = await readJsonFile(path.join(directory, "manifest.json"), "Exported manifest");
  if (!isPublishedNodeManifest(manifestValue)) {
    throw new ArtifactBuildError("Exported Player manifest is invalid.");
  }
  const manifest = manifestValue;
  const definitionBytes = await readExportedFile(directory, manifest.definition.path, "Exported Node definition");
  assertIntegrity("Exported Node definition", definitionBytes, manifest.definition.integrity);
  let definition: NodePlayerDefinition;
  try {
    definition = JSON.parse(definitionBytes.toString("utf8")) as NodePlayerDefinition;
  } catch {
    throw new ArtifactBuildError("Exported Node definition is not valid JSON.");
  }
  if (definition.version !== 1 || !isNodeGraph(definition.graph) ||
    !isCompiledNodeGraph(definition.compiled, definition.graph) ||
    definition.graphSignature !== nodeGraphSignature(definition.graph) || definition.graphSignature !== manifest.graphSignature) {
    throw new ArtifactBuildError("Exported Node definition does not match its manifest.");
  }
  const graphAssets = Object.entries(definition.graph?.assets ?? {}).sort(([left], [right]) => left.localeCompare(right));
  const manifestAssets = Object.entries(manifest.assets).sort(([left], [right]) => left.localeCompare(right));
  if (graphAssets.length !== manifestAssets.length || graphAssets.some(([id], index) => id !== manifestAssets[index]?.[0])) {
    throw new ArtifactBuildError("Exported asset manifest does not match the Node Graph.");
  }
  for (const [id, asset] of manifestAssets) {
    const declared = definition.graph.assets[id]!;
    if (asset.type !== declared.type) {
      throw new ArtifactBuildError(`Exported asset "${id}" does not match its declared type.`);
    }
    const label = `Exported asset "${id}"`;
    const file = exportedFilePath(directory, asset.path, label);
    const verified = preverified?.get(id);
    if (
      verified &&
      verified.path === asset.path &&
      verified.size === asset.size &&
      verified.integrity === asset.integrity
    ) {
      continue;
    }
    const { digest, size } = await hashFileSha256(file).catch(() => { throw new ArtifactBuildError(`${label} is missing.`); });
    if (size !== asset.size) {
      throw new ArtifactBuildError(`Exported asset "${id}" does not match its declared size.`);
    }
    if (`sha256-${digest.toString("base64")}` !== asset.integrity) throw new ArtifactBuildError(`${label} failed integrity validation.`);
    if (path.basename(asset.path, path.extname(asset.path)) !== digest.toString("hex")) {
      throw new ArtifactBuildError(`Exported asset "${id}" does not use its content-addressed path.`);
    }
  }
}

async function readJsonFile(file: string, label: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as unknown;
  } catch (cause) {
    if (cause instanceof SyntaxError) throw new ArtifactBuildError(`${label} is not valid JSON.`);
    throw new ArtifactBuildError(`${label} is missing.`);
  }
}

function exportedFilePath(directory: string, exportedPath: string, label: string): string {
  const relative = exportedPath.replace(/^\.\//, "");
  const absolute = path.resolve(directory, ...relative.split("/"));
  const relation = path.relative(path.resolve(directory), absolute);
  if (!relative || !relation || relation === ".." || relation.startsWith(`..${path.sep}`) || path.isAbsolute(relation)) {
    throw new ArtifactBuildError(`${label} has an unsafe path.`);
  }
  return absolute;
}

async function readExportedFile(directory: string, exportedPath: string, label: string): Promise<Buffer> {
  const absolute = exportedFilePath(directory, exportedPath, label);
  try {
    return await readFile(absolute);
  } catch {
    throw new ArtifactBuildError(`${label} is missing.`);
  }
}

function assertIntegrity(label: string, bytes: Buffer, expected: string): void {
  if (sha256Integrity(bytes) !== expected) throw new ArtifactBuildError(`${label} failed integrity validation.`);
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function sha256Integrity(bytes: Uint8Array): string {
  return `sha256-${createHash("sha256").update(bytes).digest("base64")}`;
}

async function assertNodePlayerBuilt(playerDirectory: string): Promise<void> {
  const required = [
    "index.html",
    "playable-sandbox.html",
    "assets/playable-sandbox.js",
  ];
  const missing = (
    await Promise.all(required.map(async (file) =>
      await exists(path.join(playerDirectory, ...file.split("/"))) ? undefined : file,
    ))
  ).filter((file): file is string => file !== undefined);
  if (missing.length) {
    throw new ArtifactBuildError(
      `Exported Player build is incomplete. Missing: ${missing.join(", ")}. Run bun run build:player first.`,
    );
  }
}

const PLUGIN_ARCHIVE_MAX_BYTES = 25 * 1024 * 1024;

export async function createPluginArchive(source: string, maxBytes = PLUGIN_ARCHIVE_MAX_BYTES, preserveExecutable = false): Promise<Buffer> {
  return createZip(source, true, maxBytes, preserveExecutable);
}

async function createZip(source: string, plugin = false, maxBytes?: number, preserveExecutable = false): Promise<Buffer> {
  const zip = new ZipFile();
  const files = await filesIn(source, "", plugin);
  const zipOptions = {
    mtime: new Date(1980, 0, 2),
    forceDosTimestamp: true,
    // Deflate output differs between zlib builds, so Plugin entries are stored
    // to keep the archive's checksum the same on every runtime.
    ...(plugin ? { mode: 0o100644, compress: false } : {}),
  } as const;
  for (const file of files) {
    const filename = path.join(source, ...file.split("/"));
    const executable = preserveExecutable && ((await stat(filename)).mode & 0o111) !== 0;
    zip.addFile(filename, file, executable ? { ...zipOptions, mode: 0o100755 } : zipOptions);
  }
  const chunks: Buffer[] = [];
  const output = zip.outputStream as Readable;
  const completed = new Promise<Buffer>((resolve, reject) => {
    let bytes = 0;
    output.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (maxBytes !== undefined && bytes > maxBytes) {
        output.destroy(new ArtifactBuildError(`Archive exceeds ${maxBytes / (1024 * 1024)} MB`, 413));
        return;
      }
      chunks.push(chunk);
    });
    output.once("error", reject);
    // yazl reports a file it cannot stat or read on the ZipFile, possibly once per file, and then never ends the output.
    zip.on("error", reject);
    output.once("end", () => resolve(Buffer.concat(chunks)));
  });
  zip.end();
  return completed;
}

async function filesIn(root: string, relative = "", plugin = false): Promise<string[]> {
  const files: string[] = [];
  const directory = path.join(root, relative);
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (ignored(entry.name, relative, plugin) || entry.isSymbolicLink()) continue;
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...await filesIn(root, child, plugin));
    else if (entry.isFile()) files.push(child);
  }
  return files;
}

function ignored(name: string, relative: string, plugin: boolean): boolean {
  if (name === "node_modules" || name === ".git" || name === ".data" || (!plugin && name === "AGENTS.md")) return true;
  if (!name.startsWith(".")) return false;
  return !(plugin && !relative && PLUGIN_ARCHIVE_ALLOWED_HIDDEN_DIRECTORIES.includes(name));
}

async function exists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function terminate(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32" && child.pid) {
    const killer = spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
      stdio: "ignore",
      windowsHide: true,
    });
    await new Promise<void>((resolve, reject) => {
      killer.once("error", reject);
      killer.once("exit", () => resolve());
    });
    return;
  }
  try {
    if (child.pid) process.kill(-child.pid, "SIGTERM");
    else child.kill("SIGTERM");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}
