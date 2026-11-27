import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/daemon/app.js";
import type { LibraryAsset, LibraryAssetSummary, ProjectState } from "../src/shared/contracts.js";
import type { CanvasBoardDetail } from "../src/shared/canvas-workspace.js";

type App = Awaited<ReturnType<typeof createApp>>;
const fixtures: { app: App; directory: string }[] = [];
afterEach(async () => {
  for (const { app, directory } of fixtures.splice(0)) {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

async function setup() {
  const directory = await mkdtemp(path.join(tmpdir(), "putenggame-library-filters-"));
  const app = createApp({ dataDirectory: directory });
  fixtures.push({ app, directory });
  return app;
}

async function upload(app: App, purpose: "asset" | "reference" = "asset"): Promise<LibraryAsset> {
  const response = await app.inject({ method: "POST", url: "/library/assets", payload: {
    name: "portrait.png", purpose,
    image: { mediaType: "image/png", data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64") },
  } });
  expect(response.statusCode, response.body).toBe(201);
  return response.json();
}

async function list(app: App): Promise<LibraryAssetSummary[]> {
  const response = await app.inject({ method: "GET", url: "/library/assets" });
  expect(response.statusCode, response.body).toBe(200);
  return response.json();
}

describe("Library provenance and project filters", () => {
  it("syncs browser folder files idempotently and updates changed content in place", async () => {
    const app = await setup();
    const source = {
      name: "scene.png",
      mediaType: "image/png",
      category: "image",
      sourceKey: "browser-folder:image:subfolder/scene.png",
      modifiedAt: "2026-10-18T10:00:00.000Z",
    };
    const url = `/library/assets/source-sync?${new URLSearchParams(source)}`;
    const headers = { "content-type": "application/octet-stream" };
    const contents = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const first = await app.inject({ method: "POST", url, headers, payload: contents });
    expect(first.statusCode, first.body).toBe(200);
    const repeated = await app.inject({ method: "POST", url, headers, payload: contents });
    expect(repeated.statusCode, repeated.body).toBe(200);
    expect(repeated.json<LibraryAsset>().id).toBe(first.json<LibraryAsset>().id);
    expect(await list(app)).toHaveLength(1);

    const changed = await app.inject({
      method: "POST",
      url: `/library/assets/source-sync?${new URLSearchParams({
        ...source,
        modifiedAt: "2026-10-18T10:01:00.000Z",
      })}`,
      headers,
      payload: Buffer.concat([contents, Buffer.from("new")]),
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json<LibraryAsset>()).toMatchObject({
      id: first.json<LibraryAsset>().id,
      size: contents.length + 3,
      origin: "local",
      category: "image",
    });
    expect(await list(app)).toHaveLength(1);
  });

  it("isolates browser folder scans, migrates matching legacy IDs, and compares exact video contents on demand", async () => {
    const app = await setup();
    const first = "01111111-1111-4111-8111-111111111111";
    const second = "02222222-2222-4222-8222-222222222222";
    const key = (id?: string) => id ? `browser-folder-v2:video:${id}:scene.mp4` : "browser-folder:video:scene.mp4";
    const sync = async (folderId?: string, suffix = 1) => {
      const body = Buffer.from([0, 0, 0, 20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, suffix]);
      const query = new URLSearchParams({ name: "scene.mp4", mediaType: "video/mp4", category: "video",
        sourceKey: key(folderId), modifiedAt: new Date(1000 * suffix).toISOString() });
      const r = await app.inject({ method: "POST", url: `/library/assets/source-sync?${query}`,
        headers: { "content-type": "application/octet-stream" }, payload: body });
      expect(r.statusCode, r.body).toBe(200);
      return r.json<LibraryAsset>().id;
    };
    const prune = (folderId: string | undefined, sourceKeys: string[]) => app.inject({
      method: "PUT", url: "/library/assets/source-sync/browser/video", payload: { folderId, sourceKeys },
    });
    const matches = async () => (await app.inject({ method: "GET", url: "/library/assets?videoMatch=1" })).json() as Array<{id: string; videoContentSha256?: string}>;
    const old = await sync();
    expect(await sync(first)).toBe(old);
    const other = await sync(second);
    expect(other).not.toBe(old);
    const copies = await matches();
    expect(copies).toHaveLength(2);
    expect(copies[0]!.videoContentSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(copies[1]!.videoContentSha256).toBe(copies[0]!.videoContentSha256);
    expect((await list(app))[0]).not.toHaveProperty("videoContentSha256");
    expect(await sync(second, 2)).toBe(other);
    const cuts = await matches();
    expect(cuts[0]!.videoContentSha256).not.toBe(cuts[1]!.videoContentSha256);
    expect((await prune(first, [key(second)])).statusCode).toBe(400);
    expect((await prune(undefined, [])).statusCode).toBe(204);
    expect((await list(app)).map((a) => a.id).sort()).toEqual([old, other].sort());
    expect((await prune(second, [])).statusCode).toBe(204);
    expect((await list(app)).map((a) => a.id)).toEqual([old]);
  });

  it("removes missing browser-folder assets while retaining other Library assets", async () => {
    const app = await setup();
    const source = {
      name: "scene.png",
      mediaType: "image/png",
      category: "image",
      sourceKey: "browser-folder:image:scene.png",
      modifiedAt: "2026-10-18T10:00:00.000Z",
    };
    const imported = await app.inject({
      method: "POST",
      url: `/library/assets/source-sync?${new URLSearchParams(source)}`,
      headers: { "content-type": "application/octet-stream" },
      payload: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    });
    expect(imported.statusCode, imported.body).toBe(200);
    const uploaded = await upload(app);

    const reconciled = await app.inject({
      method: "PUT",
      url: "/library/assets/source-sync/browser/image",
      payload: { sourceKeys: [] },
    });
    expect(reconciled.statusCode, reconciled.body).toBe(204);
    expect(await list(app)).toEqual([expect.objectContaining({ id: uploaded.id, origin: "uploaded" })]);
    expect((await app.inject({
      method: "GET",
      url: `/library/assets/${imported.json<LibraryAsset>().id}/content`,
    })).statusCode).toBe(404);
  });

  it("accepts and refreshes browser-synced videos larger than the default request limit", async () => {
    const app = await setup();
    const source = {
      name: "opening.mp4",
      mediaType: "video/mp4",
      category: "video",
      sourceKey: "browser-folder:video:opening.mp4",
      modifiedAt: "2026-10-18T10:00:00.000Z",
    };
    const url = `/library/assets/source-sync?${new URLSearchParams(source)}`;
    const headers = { "content-type": "application/octet-stream" };
    const original = Buffer.alloc(1024 * 1024 + 1);
    original.writeUInt32BE(24, 0);
    original.write("ftyp", 4);

    const first = await app.inject({ method: "POST", url, headers, payload: original });
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json<LibraryAsset>().size).toBe(original.length);

    const updated = Buffer.concat([original, Buffer.from("updated")]);
    const changed = await app.inject({
      method: "POST",
      url: `/library/assets/source-sync?${new URLSearchParams({
        ...source,
        modifiedAt: "2026-10-18T10:01:00.000Z",
      })}`,
      headers,
      payload: updated,
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json<LibraryAsset>()).toMatchObject({
      id: first.json<LibraryAsset>().id,
      size: updated.length,
    });
    const content = await app.inject({
      method: "GET",
      url: `/library/assets/${changed.json<LibraryAsset>().id}/content`,
    });
    expect(content.rawPayload).toEqual(updated);
  });

  it("accepts uploaded video assets larger than the default request limit", async () => {
    const app = await setup();
    const video = Buffer.alloc(1024 * 1024 + 1);
    video.writeUInt32BE(24, 0);
    video.write("ftyp", 4);
    const response = await app.inject({
      method: "POST",
      url: "/library/assets/upload?name=opening.mp4&mediaType=video%2Fmp4",
      headers: { "content-type": "application/octet-stream" },
      payload: video,
    });
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json<LibraryAsset>().size).toBe(video.length);
  });

  it("accepts image Library uploads larger than the former image limit", async () => {
    const app = await setup();
    const image = Buffer.alloc(10 * 1024 * 1024 + 1);
    image.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const response = await app.inject({
      method: "POST",
      url: "/library/assets",
      payload: {
        name: "large-reference.png",
        purpose: "reference",
        image: {
          mediaType: "image/png",
          data: image.toString("base64"),
        },
      },
    });

    expect(response.statusCode, response.body).toBe(201);
    expect(response.json<LibraryAsset>().size).toBe(image.length);
  });

  it("persists separate local folders and scans matching assets into the Library API", async () => {
    const app = await setup();
    const folders = {
      video: path.join(fixtures.at(-1)!.directory, "videos"),
      audio: path.join(fixtures.at(-1)!.directory, "audio"),
      image: path.join(fixtures.at(-1)!.directory, "images"),
      ui: path.join(fixtures.at(-1)!.directory, "ui"),
      model: path.join(fixtures.at(-1)!.directory, "models"),
    };
    await Promise.all(Object.values(folders).map((folder) => mkdir(folder)));
    await Promise.all([
      writeFile(path.join(folders.video, "intro.mp4"), "video"),
      writeFile(path.join(folders.audio, "theme.mp3"), "audio"),
      writeFile(path.join(folders.image, "scene.png"), "image"),
      writeFile(path.join(folders.ui, "button.png"), "ui"),
      writeFile(path.join(folders.model, "prop.glb"), "model"),
    ]);

    for (const category of ["video", "audio", "image", "ui", "model"] as const) {
      const configured = await app.inject({
        method: "PUT",
        url: `/library/source-folders/${category}`,
        payload: { path: folders[category] },
      });
      expect(configured.statusCode, configured.body).toBe(200);
    }

    expect((await app.inject({ method: "GET", url: "/library/source-folders" })).json()).toEqual(folders);
    expect(await list(app)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "intro.mp4", category: "video", origin: "local" }),
        expect.objectContaining({ name: "theme.mp3", mediaType: "audio", origin: "local" }),
        expect.objectContaining({ name: "scene.png", category: "image", origin: "local" }),
        expect.objectContaining({ name: "button.png", category: "ui", origin: "local" }),
        expect.objectContaining({ name: "prop.glb", mediaType: "model", origin: "local" }),
      ]),
    );
    expect(await list(app)).toHaveLength(5);

    await writeFile(path.join(folders.image, "new-scene.png"), "new image");
    expect(await list(app)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        name: "new-scene.png",
        category: "image",
        origin: "local",
      }),
    ]));
    expect(await list(app)).toHaveLength(6);

    const cleared = await app.inject({
      method: "PUT",
      url: "/library/source-folders/image",
      payload: { path: null },
    });
    expect(cleared.statusCode, cleared.body).toBe(200);
    expect(cleared.json()).not.toHaveProperty("image");
    expect(await list(app)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ mediaType: "video", category: "video" }),
        expect.objectContaining({ mediaType: "audio", name: "theme.mp3" }),
        expect.objectContaining({ mediaType: "image", category: "ui" }),
        expect.objectContaining({ mediaType: "model", name: "prop.glb" }),
      ]),
    );
    expect(await list(app)).toHaveLength(4);
  });

  it("accepts browser-folder syncs for audio, UI images, and GLB models only in matching categories", async () => {
    const app = await setup();
    const glb = Buffer.alloc(12);
    glb.write("glTF", 0, "ascii");
    glb.writeUInt32LE(2, 4);
    glb.writeUInt32LE(12, 8);
    const sources = [
      {
        name: "theme.mp3",
        mediaType: "audio/mpeg",
        category: "audio",
        contents: Buffer.from("ID3audio"),
      },
      {
        name: "button.png",
        mediaType: "image/png",
        category: "ui",
        contents: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      },
      {
        name: "prop.glb",
        mediaType: "model/gltf-binary",
        category: "model",
        contents: glb,
      },
    ] as const;

    for (const source of sources) {
      const response = await app.inject({
        method: "POST",
        url: `/library/assets/source-sync?${new URLSearchParams({
          name: source.name,
          mediaType: source.mediaType,
          category: source.category,
          sourceKey: `browser-folder:${source.category}:${source.name}`,
          modifiedAt: "2026-10-18T10:00:00.000Z",
        })}`,
        headers: { "content-type": "application/octet-stream" },
        payload: source.contents,
      });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json<LibraryAsset>()).toMatchObject({
        name: source.name,
        mediaType: source.category === "ui" ? "image" : source.category,
      });
      if (source.category === "ui")
        expect(response.json<LibraryAsset>().category).toBe("ui");
      else expect(response.json<LibraryAsset>()).not.toHaveProperty("category");
    }

    const mismatched = await app.inject({
      method: "POST",
      url: `/library/assets/source-sync?${new URLSearchParams({
        name: "prop.glb",
        mediaType: "model/gltf-binary",
        category: "ui",
        sourceKey: "browser-folder:ui:prop.glb",
        modifiedAt: "2026-10-18T10:00:00.000Z",
      })}`,
      headers: { "content-type": "application/octet-stream" },
      payload: glb,
    });
    expect(mismatched.statusCode).toBe(400);
    expect(await list(app)).toHaveLength(3);
  });

  it("keeps upload provenance across projects and only saves project files explicitly", async () => {
    const app = await setup();
    const asset = await upload(app);
    const first = (await app.inject({ method: "POST", url: "/projects", payload: { name: "Forest" } })).json<ProjectState>();
    const second = (await app.inject({ method: "POST", url: "/projects", payload: { name: "City" } })).json<ProjectState>();
    for (const project of [first, second]) {
      expect((await app.inject({ method: "POST", url: `/projects/${project.id}/library-assets/${asset.id}` })).statusCode).toBe(201);
    }
    await writeFile(path.join(first.workspacePath, "sprite.png"), "project media");
    expect(await list(app)).toHaveLength(1);
    const saved = await app.inject({ method: "POST", url: `/projects/${first.id}/assets/library?path=sprite.png` });
    expect(saved.statusCode, saved.body).toBe(201);
    const assets = await list(app);
    expect(assets).toHaveLength(2);
    expect(assets.find((candidate) => candidate.id === asset.id)).toMatchObject({ origin: "uploaded", referenceOnly: false, projects: [{ id: first.id, name: "Forest" }, { id: second.id, name: "City" }] });
    expect(assets.find((candidate) => candidate.name === "sprite.png")).toMatchObject({ origin: "workspace", saved: true, projects: [{ id: first.id }] });
    expect(await list(app)).toEqual(assets);
    await app.inject({ method: "PATCH", url: `/projects/${first.id}`, payload: { name: "New Forest" } });
    expect((await list(app)).find((candidate) => candidate.id === asset.id)?.projects[0]?.name).toBe("New Forest");
  });

  it("keeps repeated saves stable and saves the latest contents after a project file changes", async () => {
    const app = await setup();
    const project = (await app.inject({ method: "POST", url: "/projects", payload: {} })).json<ProjectState>();
    const file = path.join(project.workspacePath, "sprite.png");
    await writeFile(file, "first");
    const url = `/projects/${project.id}/assets/library?path=sprite.png`;
    const first = (await app.inject({ method: "POST", url })).json<LibraryAsset>();
    const repeated = (await app.inject({ method: "POST", url })).json<LibraryAsset>();
    expect(repeated.id).toBe(first.id);
    await writeFile(file, "changed");
    const changed = (await app.inject({ method: "POST", url })).json<LibraryAsset>();
    expect(changed.id).not.toBe(first.id);
    expect(changed).toMatchObject({ saved: true, origin: "workspace" });
    expect((await app.inject({ method: "GET", url: `/library/assets/${changed.id}/content` })).body).toBe("changed");
    expect((await app.inject({ method: "POST", url: `/projects/${project.id}/assets/library?path=../outside.png` })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/library/assets/missing/save" })).statusCode).toBe(404);
  });

  it("distinguishes canvas reference inputs from materialized assets and standalone nodes", async () => {
    const app = await setup();
    const asset = await upload(app, "reference");
    const project = (await app.inject({ method: "POST", url: "/projects", payload: { name: "Art", type: "asset-canvas" } })).json<ProjectState>();
    const base = `/projects/${project.id}/canvas`;
    const workspace = (await app.inject({ method: "GET", url: `${base}/workspace` })).json();
    const boardUrl = `${base}/boards/${workspace.boards[0].id}`;
    const detail = (await app.inject({ method: "GET", url: boardUrl })).json<CanvasBoardDetail>();
    detail.board.nodes = [{ id: "image", type: "image", position: { x: 320, y: 0 }, data: { prompt: "Portrait", resolution: "1K", aspectRatio: "1:1", images: [{ type: "library", assetId: asset.id }] } }];
    detail.board.editorLayout.nodes = { image: { x: 320, y: 0 } };
    const saved = await app.inject({ method: "PUT", url: boardUrl, payload: detail });
    expect(saved.statusCode, saved.body).toBe(200);
    expect((await list(app))[0]).toMatchObject({ id: asset.id, referenceOnly: true, projects: [{ id: project.id }] });

    const asAsset = saved.json<CanvasBoardDetail>();
    asAsset.board.nodes.push({ id: "asset", type: "asset", position: { x: 0, y: 0 }, data: { assetId: asset.id, mediaType: "image" } });
    asAsset.board.editorLayout.nodes.asset = { x: 0, y: 0 };
    const promoted = await app.inject({ method: "PUT", url: boardUrl, payload: asAsset });
    expect(promoted.statusCode, promoted.body).toBe(200);
    expect((await list(app))[0]).toMatchObject({ id: asset.id, origin: "uploaded", referenceOnly: false });
  });

  it("promotes a reference explicitly added to a project", async () => {
    const app = await setup();
    const asset = await upload(app, "reference");
    expect((await list(app))[0]?.referenceOnly).toBe(true);
    const project = (await app.inject({ method: "POST", url: "/projects", payload: {} })).json<ProjectState>();
    const copied = await app.inject({ method: "POST", url: `/projects/${project.id}/library-assets/${asset.id}` });
    expect(copied.statusCode, copied.body).toBe(201);
    expect((await list(app))[0]).toMatchObject({ origin: "uploaded", purpose: "asset", referenceOnly: false });
  });

  it("inserts a local canvas image even when its Library link is stale", async () => {
    const app = await setup();
    const project = (await app.inject({ method: "POST", url: "/projects", payload: {} })).json<ProjectState>();
    const base = `/projects/${project.id}/canvas`;
    const document = (await app.inject({ method: "POST", url: `${base}/documents`, payload: { title: "Design" } })).json();
    await writeFile(path.join(project.workspacePath, "portrait.png"), "local image");
    await writeFile(path.join(project.workspacePath, "canvas", "assets.json"), JSON.stringify({
      version: 1, assets: { portrait: { name: "portrait.png", path: "portrait.png", libraryAssetId: "missing" } },
    }));
    const inserted = await app.inject({ method: "POST", url: `${base}/documents/${document.document.id}/images`, payload: { assetId: "portrait" } });
    expect(inserted.statusCode, inserted.body).toBe(200);
    expect(inserted.json().document.markdown).toContain("![portrait.png](../../portrait.png)");
    expect(await list(app)).toEqual([]);
  });

  it("promotes a reference inserted into a document and keeps browsing available for a broken canvas", async () => {
    const app = await setup();
    const asset = await upload(app, "reference");
    const project = (await app.inject({ method: "POST", url: "/projects", payload: {} })).json<ProjectState>();
    const base = `/projects/${project.id}/canvas`;
    const document = (await app.inject({ method: "POST", url: `${base}/documents`, payload: { title: "Design" } })).json();
    const inserted = await app.inject({ method: "POST", url: `${base}/documents/${document.document.id}/images`, payload: { assetId: asset.id } });
    expect(inserted.statusCode, inserted.body).toBe(200);
    expect((await list(app))[0]).toMatchObject({ purpose: "asset", referenceOnly: false, projects: [{ id: project.id }] });
    await writeFile(path.join(project.workspacePath, "canvas", "index.json"), "broken");
    expect((await list(app))[0]?.id).toBe(asset.id);
  });
});
