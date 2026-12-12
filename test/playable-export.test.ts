import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { buffer } from "node:stream/consumers";
import { afterEach, describe, expect, it, vi } from "vitest";
import yauzl from "yauzl";
import { AssetLibrary } from "../src/daemon/asset-library.js";
import { ArtifactBuilder, StoryDownloads, validatePlayableExportDirectory } from "../src/daemon/artifact-builder.js";
import { resolveVerifiedWindowsLauncher } from "../src/daemon/windows-workbench-launcher.js";
import { readPlayableStoryTree, writePlayableStoryTree } from "../src/daemon/playable-story-tree-store.js";
import { isPublishedNodeManifest } from "../src/shared/playable-publish.js";
import { parseScreenplayText, playableStoryTreeSections } from "../src/shared/playable-story-tree.js";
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

  it("streams a standalone web playtest with browser media, a launcher and the original branches", async () => {
    const workspace = await temporary("web-playtest-workspace-");
    const library = new AssetLibrary(await temporary("web-playtest-library-"));
    await library.load();
    const original = await library.add("original.mp4", Buffer.from("master"));
    const preview = await library.add("browser.mp4", Buffer.from("browser video"));
    await library.add("unrelated.mp4", Buffer.from("unrelated"));
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    graph.assets.movie = {
      type: "video",
      source: { kind: "library", assetId: original.id },
      browserPreviewAssetId: preview.id,
    };
    graph.nodes.find((node) => node.id === "lobby")!.assets = ["movie"];
    graph.nodes[0]!.signals.push({ id: "unfinished", label: "Unfinished" });
    await writePlayableFixtureWorkspace(workspace, graph);
    await writeFile(path.join(workspace, "notes.txt"), "private notes");
    const builder = new ArtifactBuilder(library, await playerFixture());
    const archive = await builder.prepareStoryDownload(project(workspace), "web-playtest");
    try {
      const { stream, size } = archive.open();
      const bytes = await buffer(stream);
      expect(bytes.length).toBe(size);
      const files = await unzip(bytes);
      expect(files.get("index.html")?.toString()).toBe("Exported Player");
      expect(files.has("playable-sandbox.html")).toBe(true);
      expect(files.has("assets/playable-sandbox.js")).toBe(true);
      expect(files.get("README.txt")?.toString()).toContain("start-game.bat");
      expect(files.get("start-game.bat")?.toString()).toContain("start-game-server.ps1");
      expect(files.get("start-game-server.ps1")?.toString()).toContain("http://127.0.0.1:");
      const manifest = JSON.parse(files.get("manifest.json")!.toString());
      const definition = JSON.parse(files.get("playable.json")!.toString());
      expect(manifest).toMatchObject({ mediaLoading: "scene", scope: "published:playable-project" });
      expect(definition.graph.edges).toEqual(graph.edges);
      expect(definition.graph.nodes[0].signals).toEqual(graph.nodes[0]!.signals);
      expect(definition.graph.assets.movie.browserPreviewAssetId).toBeUndefined();
      expect(files.get(manifest.assets.movie.path.slice(2))?.toString()).toBe("browser video");
      expect(files.get(manifest.assets.background.path.slice(2))?.toString()).toBe("fixture");
      expect([...files.keys()].filter((file) => file.endsWith(".mp4"))).toHaveLength(1);
      expect([...files.keys()].some((file) => /^(graph\.json|notes\.txt|nodes\/|miniapp\/|\.data\/)/.test(file))).toBe(false);
    } finally { await archive.dispose(); }
    expect(JSON.parse(await readFile(path.join(workspace, "graph.json"), "utf8"))).toEqual(graph);
    await expect(builder.prepareDouyinPlayer(project(workspace))).rejects.toMatchObject({ code: "export_unconnected_exits" });
    await rm(path.join(workspace, graph.nodes[0]!.source.html));
    await expect(builder.prepareStoryDownload(project(workspace), "web-playtest")).rejects.toThrow(/not found|missing|exist/i);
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

  it("packages video masters, not browser-only Library renditions", async () => {
    const workspace = await temporary("putenggame-video-master-");
    const data = await temporary("putenggame-video-library-");
    const library = new AssetLibrary(data);
    await library.load();
    const original = await library.add("master.mp4", Buffer.from("master video bytes"));
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    for (const node of graph.nodes) node.assets = node.assets.filter(id => id !== "theme");
    graph.assets.movie = { type: "video", source: { kind: "library", assetId: original.id }, browserPreviewAssetId: "browser-only-copy" };
    await writePlayableFixtureWorkspace(workspace, graph);
    const builder = new ArtifactBuilder(library, await playerFixture());
    const built = await unzip(await builder.buildInteractiveStory(project(workspace)));
    expect(built.get("playable.json")!.toString()).not.toContain("browser-only-copy");
    expect([...built.values()].some(bytes => bytes.equals(Buffer.from("master video bytes")))).toBe(true);
    const snapshot = await builder.prepareStoryDownload(project(workspace), "editable");
    try {
      const files = await unzip(await buffer(snapshot.open().stream));
      const movie = JSON.parse(files.get("graph.json")!.toString()).assets.movie;
      expect(movie.browserPreviewAssetId).toBeUndefined();
      expect(files.get(movie.source.path)?.toString()).toBe("master video bytes");
    } finally { await snapshot.dispose(); }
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

    const snapshot = await new ArtifactBuilder(library).prepareStoryDownload(project(workspace), "editable");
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

  it("exports project videos, UI artwork or all media without unrelated Library files or editor caches", async () => {
    const workspace = await temporary("story-assets-");
    const library = new AssetLibrary(await temporary("story-library-"));
    await library.load();
    const icon = await library.add("Start.png", Buffer.from("tagged"), { category: "ui" });
    const movie = await library.add("Opening.mp4", Buffer.from("library video"));
    await library.add("unrelated.mp4", Buffer.from("private"));
    const graph = createNodeGraphFixture();
    graph.assets.theme!.source = { kind: "workspace", path: "assets/theme.mp3" };
    graph.assets.button = { type: "image", source: { kind: "workspace", path: "assets/start.png" } };
    graph.assets.icon = { type: "image", source: { kind: "library", assetId: icon.id } };
    graph.assets.movie = { type: "video", source: { kind: "library", assetId: movie.id } };
    graph.assets.alias = structuredClone(graph.assets.movie);
    graph.assets.thumb = { type: "image", source: { kind: "workspace", path: "assets/thumb.png" } };
    await writePlayableFixtureWorkspace(workspace, graph);
    await mkdir(path.join(workspace, ".putenggame"), { recursive: true });
    await writeFile(path.join(workspace, ".putenggame", "cache.mp4"), "private");
    await writeFile(path.join(workspace, "assets", "opening.mp4"), "workspace video");
    await writeFile(path.join(workspace, "assets", "start.png"), "button texture");
    await writeFile(path.join(workspace, "assets", "thumb.png"), "thumb texture");
    await writeFile(path.join(workspace, "assets", "theme.mp3"), "music");
    await writeFile(path.join(workspace, "nodes/menu/index.html"), '<!-- <button data-putenggame-button-asset="background"> --><button title=" data-putenggame-button-asset=background" data-putenggame-button-pressed-asset="button" data-putenggame-motion-swipe-thumb-asset="thumb">Play</button>');
    const build = new ArtifactBuilder(library);
    for (const [format, expected] of [
      ["video-assets", ["workspace video", "library video"]],
      ["ui-assets", ["button texture", "thumb texture", "tagged"]],
      ["all-assets", ["workspace video", "library video", "button texture", "thumb texture", "tagged", "fixture", "music"]],
    ] as const) {
      const archive = await build.prepareStoryDownload(project(workspace), format);
      try {
        const { stream, size } = archive.open();
        const bytes = await buffer(stream);
        expect(bytes.length).toBe(size);
        const files = await unzip(bytes);
        const manifest = JSON.parse(files.get("resources.json")!.toString()) as { resources: { file: string; assetIds: string[] }[] };
        expect([...files.keys()].sort()).toEqual(["resources.json", ...manifest.resources.map((r) => r.file)].sort());
        expect(manifest.resources.filter((r) => !r.file.startsWith("ui/layouts/")).map((r) => files.get(r.file)!.toString()).sort()).toEqual([...expected].sort());
        expect(files.has("ui/layouts/nodes/menu/index.html")).toBe(format !== "video-assets");
        expect(files.has("ui/layouts/nodes/menu/style.css")).toBe(format !== "video-assets");
        expect([...files.keys()].some((p) => p.endsWith(".js") || p.endsWith("graph.json"))).toBe(false);
        expect(new Set([...files.keys()].map((name) => name.toLowerCase())).size).toBe(files.size);
        if (format !== "ui-assets") expect(manifest.resources.find((r) => r.assetIds.includes("movie"))?.assetIds).toContain("alias");
      } finally { await archive.dispose(); }
    }
  });

  it("exports a Tomato handoff package with source graph, project media and an honest preflight report", async () => {
    const workspace = await temporary("putenggame-tomato-handoff-workspace-");
    const data = await temporary("putenggame-tomato-handoff-data-");
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    await writePlayableFixtureWorkspace(workspace, graph);
    const library = new AssetLibrary(data);
    await library.load();

    const archive = await new ArtifactBuilder(library).prepareStoryDownload(
      project(workspace),
      "tomato-handoff",
    );
    try {
      const files = await unzip(await buffer(archive.open().stream));
      const report = JSON.parse(files.get("preflight-report.json")!.toString("utf8"));

      expect(files.has("graph.json")).toBe(true);
      expect(files.has("delivery-index.json")).toBe(true);
      expect(files.has("media/resources.json")).toBe(true);
      expect([...files.keys()].some((file) => file.startsWith("media/images/"))).toBe(true);
      expect(report.packageKind).toBe("handoff-preparation-only");
      expect(report.checks.some((check: { level: string; text: string }) =>
        check.level === "blocked" && check.text.includes("尚无已保存的剧情树"),
      )).toBe(true);
      expect(report.checks.some((check: { level: string; text: string }) =>
        check.text.includes("不是官方平台上传包"),
      )).toBe(true);
    } finally {
      await archive.dispose();
    }
  });

  it("indexes active screenplay interactions and reports detached canvas nodes in the Tomato ZIP", async () => {
    const workspace = await temporary("story-tomato-index-");
    const library = new AssetLibrary(await temporary("story-tomato-library-"));
    await library.load();
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    graph.nodes.find((node) => node.id === "lobby")!.assets = [];
    await writePlayableFixtureWorkspace(workspace, graph);
    const { tree } = parseScreenplayText([
      "第1集：初见", "1-1 木屋", "选项一：推门",
      "1-2 旧路", "选项一：返回", "【操作：长按】门把手",
    ], "screenplay.txt");
    const [active, removed] = playableStoryTreeSections(tree);
    active!.canvasNodeId = "menu";
    removed!.canvasNodeId = "lobby";
    removed!.sourceRemoved = true;
    await writePlayableStoryTree(workspace, tree, (await readPlayableStoryTree(workspace)).revision);

    const archive = await new ArtifactBuilder(library).prepareStoryDownload(project(workspace), "tomato-handoff");
    try {
      const files = await unzip(await buffer(archive.open().stream));
      const index = JSON.parse(files.get("delivery-index.json")!.toString());
      const report = JSON.parse(files.get("preflight-report.json")!.toString());
      expect(report.interactions).toEqual({ choices: 1, operations: 0 });
      expect(index.episodes[0].scenes).toEqual([expect.objectContaining({
        canvasNodeId: "menu", interactionTypes: ["choice"],
        exits: expect.arrayContaining([{ label: "Start", targets: ["lobby"] }]),
      })]);
      expect(index.scenesWithoutStoryTree.map((node: { id: string }) => node.id)).toEqual(["lobby", "archive"]);
      expect(files.get("screenplay.txt")!.toString()).toContain("推门");
      expect(files.get("screenplay.txt")!.toString()).not.toContain("旧路");
    } finally {
      await archive.dispose();
    }
  });

  it("builds an importable Douyin mini program alongside the actual player, without copying media into the code package", async () => {
    const workspace = await temporary("story-miniapp-");
    const library = new AssetLibrary(await temporary("story-library-"));
    await library.load();
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    await writePlayableFixtureWorkspace(workspace, graph);
    const builder = new ArtifactBuilder(library, await playerFixture());
    const archive = await builder.prepareStoryDownload(project(workspace), "douyin-mini-app", {
      appId: "tt12345678", playerUrl: "https://story.example.org/film/",
    });
    try {
      const files = await unzip(await buffer(archive.open().stream));
      const json = (p: string) => JSON.parse(files.get(p)!.toString());
      expect(json("miniapp/project.config.json")).toMatchObject({ appid: "tt12345678", compileType: "miniprogram" });
      const entry = "miniapp/" + json("miniapp/app.json").pages[0];
      expect(files.get(entry + ".ttml")?.toString()).toContain('<web-view');
      expect(files.get(entry + ".js")?.toString()).toContain('require("../../config.js")');
      expect(files.get("miniapp/config.js")?.toString()).toContain("https://story.example.org/film/");
      expect(files.has("open-douyin.cmd")).toBe(true);
      expect(files.has("open-douyin.ps1")).toBe(true);
      expect(files.has("douyin.cjs")).toBe(true);
      expect([...files.keys()].filter((p) => p.startsWith("miniapp/")).some((p) => /\.(mp4|webp|html)$/.test(p))).toBe(false);
      expect(files.has("web/index.html")).toBe(true);
      expect(json("web/playable.json").graph.edges).toEqual(graph.edges);
      const manifest = json("web/manifest.json");
      expect(manifest.mediaLoading).toBe("scene");
      const snapshot = await builder.prepareDouyinPlayer(project(workspace));
      try {
        for (const file of ["manifest.json", "playable.json", manifest.assets.background.path.slice(2)]) {
          expect(await readFile(path.join(snapshot, file))).toEqual(files.get("web/" + file));
        }
      } finally { await rm(snapshot, { recursive: true, force: true }); }
      expect(files.get("web/" + manifest.assets.background.path.slice(2))?.toString()).toBe("fixture");
    } finally { await archive.dispose(); }
  });

  it("requires explicit consent for unfinished Douyin exits, labels the preview and still rejects missing files", async () => {
    const workspace = await temporary("story-miniapp-preview-");
    const library = new AssetLibrary(await temporary("story-library-"));
    await library.load();
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    graph.edges.shift();
    await writePlayableFixtureWorkspace(workspace, graph);
    const builder = new ArtifactBuilder(library, await playerFixture());
    const prepare = (previewUnconnected?: true) =>
      builder.prepareStoryDownload(project(workspace), "douyin-mini-app", { previewUnconnected });
    await expect(prepare()).rejects.toMatchObject({ code: "export_unconnected_exits" });
    const preview = await prepare(true);
    try {
      expect(preview.preview).toBe(true);
      const files = await unzip(await buffer(preview.open().stream));
      expect(files.get("README.md")?.toString()).toContain("仅供预览");
      expect(JSON.parse(files.get("web/playable.json")!.toString()).graph.edges).toEqual(graph.edges);
    } finally { await preview.dispose(); }
    await rm(path.join(workspace, graph.nodes[0]!.source.html));
    await expect(prepare(true)).rejects.toThrow(/not found|missing|exist/i);
  });

  it("releases unclaimed download snapshots on expiry and shutdown, but leaves a claimed snapshot to the sender", async () => {
    vi.useFakeTimers();
    try {
      const downloads = new StoryDownloads((error) => { throw error; });
      const snapshot = () => ({ format: "editable" as const, dispose: vi.fn(async () => {}), open: vi.fn() });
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

  it("hardlinks same-filesystem Library media into exports without breaking Library removal isolation", async () => {
    const sharedRoot = await temporary("story-same-fs-");
    const dataDirectory = path.join(sharedRoot, "data");
    const workspace = path.join(sharedRoot, "workspace");
    const library = new AssetLibrary(dataDirectory);
    await library.load();
    const saved = await library.add("backdrop.png", randomBytes(1024));
    const libraryFile = (await library.content(saved.id)).absolutePath;
    const initialLinks = (await stat(libraryFile)).nlink;

    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    graph.assets.background!.source = { kind: "library", assetId: saved.id };
    graph.assets.poster = structuredClone(graph.assets.background!);
    await writePlayableFixtureWorkspace(workspace, graph);

    const builder = new ArtifactBuilder(library, await playerFixture(), dataDirectory);
    const snapshot = await builder.prepareDouyinPlayer(project(workspace));
    try {
      expect(snapshot.startsWith(path.join(dataDirectory, "tmp", "exports"))).toBe(true);
      const manifest = JSON.parse(await readFile(path.join(snapshot, "manifest.json"), "utf8"));
      const exportedAsset = path.join(snapshot, manifest.assets.background.path);
      expect(manifest.assets.background.path).toBe(manifest.assets.poster.path);
      if (process.platform !== "win32") {
        expect((await stat(exportedAsset)).ino).toBe((await stat(libraryFile)).ino);
        expect((await stat(libraryFile)).nlink).toBeGreaterThanOrEqual(initialLinks + 1);
      }
      await expect(validatePlayableExportDirectory(snapshot)).resolves.toBeUndefined();
      await library.delete(saved.id);
      expect(await readFile(exportedAsset)).toHaveLength(1024);
    } finally {
      await rm(snapshot, { recursive: true, force: true });
    }
  });

  it("verifies DouyinWorkbench.exe and streams an appended Windows EXE bundle", async () => {
    const sharedRoot = await temporary("story-win-bundle-");
    const dataDirectory = path.join(sharedRoot, "data");
    const workspace = path.join(sharedRoot, "workspace");
    const repoRoot = path.join(sharedRoot, "repo");
    const launcherDir = path.join(repoRoot, "dist", "tenant-renderer", "downloads");
    await mkdir(launcherDir, { recursive: true });

    const peStub = Buffer.alloc(512, 0);
    peStub.write("MZ", 0, "ascii");
    peStub.writeUInt32LE(128, 60);
    peStub.write("PE\0\0", 128, "ascii");
    const exeSha256 = createHash("sha256").update(peStub).digest("hex");
    await writeFile(path.join(launcherDir, "DouyinWorkbench.exe"), peStub);
    await writeFile(
      path.join(launcherDir, "DouyinWorkbench.json"),
      JSON.stringify({ format: "HDIDE001", bytes: peStub.length, sha256: exeSha256 }),
    );

    const resolved = await resolveVerifiedWindowsLauncher(repoRoot);
    expect(resolved).toEqual({
      path: path.join(launcherDir, "DouyinWorkbench.exe"),
      size: peStub.length,
      sha256: exeSha256,
    });

    const library = new AssetLibrary(dataDirectory);
    await library.load();
    const graph = createNodeGraphFixture();
    delete graph.assets.theme;
    for (const node of graph.nodes) node.assets = node.assets.filter((id) => id !== "theme");
    await writePlayableFixtureWorkspace(workspace, graph);

    const builder = new ArtifactBuilder(library, await playerFixture(), dataDirectory);
    await expect(
      builder.prepareStoryDownload(project(workspace), "editable", {}, { launcher: resolved!, container: "windows-exe" }),
    ).rejects.toThrow("A Windows container requires Douyin mini program export.");

    const archive = await builder.prepareStoryDownload(
      project(workspace),
      "douyin-mini-app",
      { appId: "tt12345678" },
      { launcher: resolved!, container: "windows-preview-exe" },
    );
    try {
      expect(archive.container).toBe("windows-preview-exe");
      expect(archive.assetCount).toBeGreaterThan(0);
      const { stream, size } = archive.open();
      const payload = await buffer(stream);
      expect(payload.length).toBe(size);
      expect(payload.subarray(0, peStub.length)).toEqual(peStub);
      const tail = payload.subarray(payload.length - 16);
      expect(tail.subarray(0, 8).toString("ascii")).toBe("HDWBPK01");
      const zipSize = Number(tail.readBigUInt64LE(8));
      const zipBytes = payload.subarray(peStub.length, payload.length - 16);
      expect(zipBytes.length).toBe(zipSize);
      const unzipped = await unzip(zipBytes);
      expect(unzipped.has("miniapp/app.json")).toBe(true);
      expect(unzipped.has("web/playable.json")).toBe(true);
    } finally {
      await archive.dispose();
    }

    await writeFile(path.join(launcherDir, "DouyinWorkbench.exe"), Buffer.alloc(512, 1));
    await expect(resolveVerifiedWindowsLauncher(repoRoot)).resolves.toBeUndefined();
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
