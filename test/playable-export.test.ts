import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { buffer } from "node:stream/consumers";
import { afterEach, describe, expect, it, vi } from "vitest";
import yauzl from "yauzl";
import { AssetLibrary } from "../src/daemon/asset-library.js";
import { ArtifactBuilder, EditableProjectDownloads, validatePlayableExportDirectory } from "../src/daemon/artifact-builder.js";
import { isPublishedNodeManifest } from "../src/shared/playable-publish.js";
import {
  createNodeGraphFixture,
  writePlayableFixtureWorkspace,
} from "./playable-fixture.js";

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe("Interactive Story export", () => {
  it("validates the strict export manifest contract", () => {
    const manifest = {
      version: 1,
      runtime: "playable-nodes",
      scope: "published:project",
      graphSignature: "a".repeat(64),
      definition: { path: "./playable.json", integrity: `sha256-${"A".repeat(43)}=` },
      assets: {},
    };

    expect(isPublishedNodeManifest(manifest)).toBe(true);
    expect(isPublishedNodeManifest({ ...manifest, extra: true })).toBe(false);
    expect(isPublishedNodeManifest({ ...manifest, definition: { ...manifest.definition, path: "../playable.json" } })).toBe(false);
    expect(isPublishedNodeManifest({ ...manifest, assets: {
      clip: { path: "./assets/media/clip.mp4", integrity: `sha256-${"A".repeat(43)}=`, type: "video", contentType: "image/png", size: 1 },
    } })).toBe(false);
  });

  it("packages the same compiled definition consumed by Playtest", async () => {
    const workspace = await temporary("putenggame-playable-export-workspace-");
    const player = await temporary("putenggame-playable-export-player-");
    const data = await temporary("putenggame-playable-export-data-");
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    await writePlayableFixtureWorkspace(workspace, graph);
    await mkdir(path.join(player, "assets"));
    await Promise.all([
      writeFile(path.join(player, "index.html"), "Exported Player"),
      writeFile(path.join(player, "playable-sandbox.html"), "Playable sandbox"),
      writeFile(path.join(player, "assets", "playable-sandbox.js"), "window.sandbox = true"),
      writeFile(path.join(player, "player.js"), "window.player = true"),
    ]);
    const library = new AssetLibrary(data);
    await library.load();

    const archive = await new ArtifactBuilder(
      library,
      player,
    ).buildInteractiveStory({
      id: "playable-project",
      name: "Ash Club",
      type: "interactive-story",
      updatedAt: new Date(0).toISOString(),
      workspacePath: workspace,
      preview: { status: "stopped" },
    });
    const files = await unzip(archive);
    const manifest = JSON.parse(files.get("manifest.json")!.toString("utf8"));
    const definition = JSON.parse(files.get("playable.json")!.toString("utf8"));

    const assetDigest = createHash("sha256").update("fixture").digest("hex");
    expect(manifest).toMatchObject({
      version: 1,
      runtime: "playable-nodes",
      scope: "published:playable-project",
      graphSignature: definition.graphSignature,
      definition: { path: "./playable.json", integrity: expect.stringMatching(/^sha256-/) },
      assets: {
        background: {
          path: `./assets/media/${assetDigest}.webp`,
          type: "image",
          contentType: "image/webp",
          size: 7,
          integrity: expect.stringMatching(/^sha256-/),
        },
      },
    });
    expect(definition).toMatchObject({
      version: 1,
      graph: { title: "Ash Club" },
      compiled: { version: 1 },
    });
    expect(files.get(`assets/media/${assetDigest}.webp`)?.toString()).toBe(
      "fixture",
    );
    expect(files.get("playable-sandbox.html")?.toString()).toBe(
      "Playable sandbox",
    );
    expect(files.get("assets/playable-sandbox.js")?.toString()).toBe(
      "window.sandbox = true",
    );
    expect(files.get("start-game.bat")?.toString()).toContain(
      "set \"PORT=8000\"",
    );
    expect(files.get("start-game.bat")?.toString()).toContain(
      "-WindowStyle Hidden",
    );
    expect(files.get("start-game.bat")?.toString()).toContain(
      "start-game-server.ps1",
    );
    expect(files.get("start-game.bat")?.toString()).not.toContain("-Root");
    expect(files.get("start-game-server.ps1")?.toString()).toContain(
      "$Root = $PSScriptRoot",
    );
    expect(files.get("start-game-server.ps1")?.toString()).toContain("HttpListener");
    expect(files.get("start-game-server.ps1")?.toString()).toContain("Start-Process $url");
    expect(files.get("start-game-server.ps1")?.toString()).toContain("trap {");
    expect(files.get("start-game-server.ps1")?.toString()).toContain(
      "System.Windows.Forms.MessageBox",
    );
    expect(files.get("start-game-server.ps1")?.toString()).toContain(
      '".mov" = "video/quicktime"',
    );
    expect(files.get("start-game-server.ps1")?.toString()).toContain(
      "Could not open a local web server",
    );
    expect(files.get("start-game.bat")?.toString()).not.toContain(
      "Keep the server window open",
    );
  });

  it("supports large playable ZIP exports", async () => {
    const workspace = await temporary("putenggame-playable-export-workspace-");
    const player = await playerFixture();
    const data = await temporary("putenggame-playable-export-data-");
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    await writePlayableFixtureWorkspace(workspace, graph);
    const originalMedia = randomBytes(26 * 1024 * 1024);
    await writeFile(path.join(player, "assets", "large-media.bin"), originalMedia);
    const library = new AssetLibrary(data);
    await library.load();

    const archive = await new ArtifactBuilder(library, player).buildInteractiveStory(project(workspace));

    expect(archive.length).toBeGreaterThan(25 * 1024 * 1024);
  });

  it("exports an editable project with Library assets made workspace-local", async () => {
    const workspace = await temporary("putenggame-editable-project-");
    const data = await temporary("putenggame-editable-data-");
    const library = new AssetLibrary(data);
    await library.load();
    const asset = await library.add("library image.webp", Buffer.from("library-image"));
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    graph.assets.background!.source = { kind: "library", assetId: asset.id };
    graph.assets.poster = structuredClone(graph.assets.background!);
    await writePlayableFixtureWorkspace(workspace, graph);
    await mkdir(path.join(workspace, ".putenggame", "thumbnails"), { recursive: true });
    await writeFile(path.join(workspace, ".putenggame", "thumbnails", "private.webp"), "cache");

    const snapshot = await new ArtifactBuilder(library).prepareInteractiveStoryProject(project(workspace));
    const files = await (async () => {
      try {
        // Edits and Library removal after the handoff must not change the download.
        await writeFile(path.join(workspace, "graph.json"), "{}");
        await library.delete(asset.id);
        const { stream, size } = snapshot.open();
        const bytes = await buffer(stream);
        expect(bytes.length).toBe(size);
        return await unzip(bytes);
      } finally {
        await snapshot.dispose();
      }
    })();
    const exportedGraph = JSON.parse(files.get("graph.json")!.toString("utf8"));
    const exportedAssetPath = exportedGraph.assets.background.source.path;

    expect(exportedGraph.assets.background.source.kind).toBe("workspace");
    expect(exportedGraph.assets.poster.source.path).toBe(exportedAssetPath);
    expect([...files.keys()].filter((file) => file.startsWith("assets/library/"))).toHaveLength(1);
    expect(files.get(exportedAssetPath)?.toString()).toBe("library-image");
    expect(files.has(".putenggame/thumbnails/private.webp")).toBe(false);
    expect(files.get("EXPORT_README.md")?.toString()).toContain("assets/library/");
  });

  it("releases unclaimed download snapshots on expiry and shutdown, but leaves a claimed snapshot to the sender", async () => {
    vi.useFakeTimers();
    try {
      const downloads = new EditableProjectDownloads((error) => { throw error; });
      const snapshot = () => ({ dispose: vi.fn(async () => {}), open: vi.fn() });
      const expired = snapshot(), claimed = snapshot(), pending = snapshot();
      const id = downloads.offer("one", expired);
      const other = downloads.offer("two", claimed);
      expect(downloads.take("one", other)).toBeUndefined();
      expect(downloads.take("two", other)).toBe(claimed);
      await vi.runAllTimersAsync();
      expect(expired.dispose).toHaveBeenCalledOnce();
      expect(downloads.take("one", id)).toBeUndefined();
      downloads.offer("one", pending);
      await downloads.close();
      expect(pending.dispose).toHaveBeenCalledOnce();
      expect(claimed.dispose).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    "wechat-mini-game",
    "douyin-mini-game",
    "bilibili-interactive-video",
  ] as const)("does not export an incomplete %s handoff as a platform package", async (target) => {
    const data = await temporary("putenggame-platform-unavailable-data-");
    const library = new AssetLibrary(data);
    await library.load();

    await expect(
      new ArtifactBuilder(library).buildInteractiveStoryPlatformHandoff(
        project("unused-workspace"),
        target,
      ),
    ).rejects.toThrow("not implemented yet");
  });

  it("exports itch.io as a browser-playable HTML5 package", async () => {
    const workspace = await temporary("putenggame-itch-export-");
    const player = await playerFixture();
    const data = await temporary("putenggame-itch-export-data-");
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    await writePlayableFixtureWorkspace(workspace, graph);
    const library = new AssetLibrary(data);
    await library.load();

    const files = await unzip(
      await new ArtifactBuilder(library, player).buildInteractiveStoryPlatformWeb(
        project(workspace),
        "itch",
      ),
    );

    expect(files.has("index.html")).toBe(true);
    expect(files.has("start-game.bat")).toBe(true);
    expect(files.get("PLATFORM_EXPORT.md")?.toString()).toContain("itch.io HTML5 project");
  });

  it("exports a PICO WebXR PWA bundle with install metadata and instructions", async () => {
    const workspace = await temporary("putenggame-pico-web-workspace-");
    const player = await playerFixture();
    const data = await temporary("putenggame-pico-web-data-");
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    await writePlayableFixtureWorkspace(workspace, graph);
    await writeFile(
      path.join(player, "index.html"),
      "<!doctype html><html><head><title>Interactive Story</title></head><body><div id=\"root\"></div></body></html>",
    );
    const library = new AssetLibrary(data);
    await library.load();

    const files = await unzip(
      await new ArtifactBuilder(library, player).buildInteractiveStoryPicoWebApp(project(workspace)),
    );
    const manifest = JSON.parse(files.get("manifest.webmanifest")!.toString("utf8"));

    expect(manifest).toMatchObject({
      name: "Ash Club",
      display: "standalone",
      orientation: "landscape",
      icons: [{ src: "./pico-app-icon.svg", sizes: "any" }],
    });
    expect(files.get("index.html")?.toString()).toContain("./manifest.webmanifest");
    expect(files.get("index.html")?.toString()).toContain("serviceWorker.register");
    expect(files.get("service-worker.js")?.toString()).toContain("addEventListener(\"fetch\"");
    expect(files.get("service-worker.js")?.toString()).toContain("/assets/media/");
    expect(files.get("PICO-INSTALL.md")?.toString()).toContain("not an Android APK");
    expect(files.get("playable.json")).toBeDefined();
  });

  it("deduplicates identical Asset content while retaining stable IDs", async () => {
    const workspace = await temporary("putenggame-playable-export-workspace-");
    const player = await playerFixture();
    const data = await temporary("putenggame-playable-export-data-");
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    graph.assets.poster = structuredClone(graph.assets.background!);
    graph.nodes[0]!.assets.push("poster");
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    await writePlayableFixtureWorkspace(workspace, graph);
    const library = new AssetLibrary(data);
    await library.load();

    const files = await unzip(await new ArtifactBuilder(library, player).buildInteractiveStory(project(workspace)));
    const manifest = JSON.parse(files.get("manifest.json")!.toString("utf8"));
    const mediaFiles = [...files.keys()].filter((file) => file.startsWith("assets/media/"));

    expect(manifest.assets.background.path).toBe(manifest.assets.poster.path);
    expect(mediaFiles).toHaveLength(1);
  });

  it("rejects missing Library content as an export validation error", async () => {
    const workspace = await temporary("putenggame-playable-export-workspace-");
    const player = await playerFixture();
    const data = await temporary("putenggame-playable-export-data-");
    await writePlayableFixtureWorkspace(workspace);
    const library = new AssetLibrary(data);
    await library.load();

    await expect(new ArtifactBuilder(library, player).buildInteractiveStory(project(workspace)))
      .rejects.toMatchObject({ message: "Library asset not found", statusCode: 409 });
  });

  it("rejects an Asset whose file type does not match its graph declaration", async () => {
    const workspace = await temporary("putenggame-playable-export-workspace-");
    const player = await playerFixture();
    const data = await temporary("putenggame-playable-export-data-");
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    graph.assets.background!.type = "video";
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    await writePlayableFixtureWorkspace(workspace, graph);
    const library = new AssetLibrary(data);
    await library.load();

    await expect(new ArtifactBuilder(library, player).buildInteractiveStory(project(workspace)))
      .rejects.toThrow('Asset "background" is not a compatible video asset.');
  });

  it("detects a modified Asset before writing an export directory", async () => {
    const workspace = await temporary("putenggame-playable-export-workspace-");
    const player = await playerFixture();
    const data = await temporary("putenggame-playable-export-data-");
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    await writePlayableFixtureWorkspace(workspace, graph);
    const library = new AssetLibrary(data);
    await library.load();
    const files = await unzip(await new ArtifactBuilder(library, player).buildInteractiveStory(project(workspace)));
    const output = await temporary("putenggame-playable-export-output-");
    for (const [relative, contents] of files) {
      await mkdir(path.dirname(path.join(output, relative)), { recursive: true });
      await writeFile(path.join(output, relative), contents);
    }
    const manifest = JSON.parse(files.get("manifest.json")!.toString("utf8"));
    await writeFile(path.join(output, manifest.assets.background.path), "modified");

    await expect(validatePlayableExportDirectory(output))
      .rejects.toThrow('Exported asset "background" does not match its declared size.');
  });

  it("rejects a definition whose compiled surfaces do not match its graph", async () => {
    const workspace = await temporary("putenggame-playable-export-workspace-");
    const player = await playerFixture();
    const data = await temporary("putenggame-playable-export-data-");
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    await writePlayableFixtureWorkspace(workspace, graph);
    const library = new AssetLibrary(data);
    await library.load();
    const files = await unzip(await new ArtifactBuilder(library, player).buildInteractiveStory(project(workspace)));
    const output = await temporary("putenggame-playable-export-output-");
    for (const [relative, contents] of files) {
      await mkdir(path.dirname(path.join(output, relative)), { recursive: true });
      await writeFile(path.join(output, relative), contents);
    }

    const definition = JSON.parse(files.get("playable.json")!.toString("utf8"));
    delete definition.compiled.nodes.menu;
    definition.graphSignature = createHash("sha256")
      .update(JSON.stringify({ graph: definition.graph, compiled: definition.compiled }))
      .digest("hex");
    const definitionBytes = Buffer.from(`${JSON.stringify(definition)}\n`);
    const manifest = JSON.parse(files.get("manifest.json")!.toString("utf8"));
    manifest.graphSignature = definition.graphSignature;
    manifest.definition.integrity = `sha256-${createHash("sha256").update(definitionBytes).digest("base64")}`;
    await Promise.all([
      writeFile(path.join(output, "playable.json"), definitionBytes),
      writeFile(path.join(output, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`),
    ]);

    await expect(validatePlayableExportDirectory(output))
      .rejects.toThrow("Exported Node definition does not match its manifest.");
  });

  it("rejects an incomplete exported Player build", async () => {
    const workspace = await temporary("putenggame-playable-export-workspace-");
    const player = await temporary("putenggame-playable-export-player-");
    const data = await temporary("putenggame-playable-export-data-");
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    await writePlayableFixtureWorkspace(workspace, graph);
    await writeFile(path.join(player, "index.html"), "Incomplete Player");
    const library = new AssetLibrary(data);
    await library.load();

    await expect(new ArtifactBuilder(library, player).buildInteractiveStory({
      id: "playable-project",
      name: "Ash Club",
      type: "interactive-story",
      updatedAt: new Date(0).toISOString(),
      workspacePath: workspace,
      preview: { status: "stopped" },
    })).rejects.toThrow(
      "Exported Player build is incomplete. Missing: playable-sandbox.html, assets/playable-sandbox.js.",
    );
  });
});

async function playerFixture(): Promise<string> {
  const player = await temporary("putenggame-playable-export-player-");
  await mkdir(path.join(player, "assets"));
  await Promise.all([
    writeFile(path.join(player, "index.html"), "Exported Player"),
    writeFile(path.join(player, "playable-sandbox.html"), "Playable sandbox"),
    writeFile(path.join(player, "assets", "playable-sandbox.js"), "window.sandbox = true"),
  ]);
  return player;
}

function project(workspacePath: string) {
  return {
    id: "playable-project",
    name: "Ash Club",
    type: "interactive-story" as const,
    updatedAt: new Date(0).toISOString(),
    workspacePath,
    preview: { status: "stopped" as const },
  };
}

async function temporary(prefix: string): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), prefix));
  temporaryRoots.push(root);
  return root;
}

function unzip(buffer: Buffer): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (openError, zip) => {
      if (openError || !zip) {
        reject(openError ?? new Error("ZIP could not be opened."));
        return;
      }
      const files = new Map<string, Buffer>();
      zip.once("error", reject);
      zip.once("end", () => resolve(files));
      zip.on("entry", (entry) => {
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) {
            reject(
              streamError ??
                new Error(`ZIP entry "${entry.fileName}" could not be read.`),
            );
            return;
          }
          const chunks: Buffer[] = [];
          stream.on("data", (chunk: Buffer) => chunks.push(chunk));
          stream.once("error", reject);
          stream.once("end", () => {
            files.set(entry.fileName, Buffer.concat(chunks));
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}
