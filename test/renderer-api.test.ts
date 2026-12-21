import { observeWorkspaceVersion, workspaceVersion } from "../src/renderer/workspace-version.js";
import { getPlayableNodePreview, request } from "../src/renderer/api.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { approvePlan, cancelPlan, compactConversation, createConversation, createLibraryImage, createProject, deleteWorkspaceEntry, deleteLibraryAsset, deleteProject, duplicateProject, forceDeleteLibraryAsset, getConversation, getConversationCapabilities, getConversationContextUsage, getHomeComposerCapabilities, getLibraryAsset, getOpenAIEndpointSettings, getNodeCodebase, getProjectCover, getWorkspaceAsset, getWorkspaceFile, inspectPluginSource, installPlugin, listLibraryAssetReferences, listLibraryAssets, listModels, listPlugins, listProjects, listWorkspaceFiles, readPlugin, readPluginSkill, refinePlan, removePendingPrompt, renameWorkspaceEntry, renameConversation, renameLibraryAsset, renameProject, reviseLastPrompt, sendPrompt, setConversationModel, setConversationReasoning, setProjectCover, steerPendingPrompt, subscribeToProject, uninstallPlugin, updateAgentDefaults, updateOpenAIEndpointSettings, updateNodeCodebase, updatePluginSettings, updateProjectRunSettings, updateProjectStartupDirectory, uploadLibraryAsset, getCheckpointChanges, getCheckpointFile, getUnfinishedChanges, getUnfinishedRestore, restoreCheckpoint, restoreUnfinished, undoCheckpoint, reapplyCheckpoint } from "../src/renderer/api.js";
import { readPluginIconImage, updatePluginDraftIcon, cancelToolJob, getProjectCoverState, listToolJobs, setProjectCoverMode, retryToolJob, startToolJob, prepareDouyinWindowsDownload, prepareStoryDownload } from "../src/renderer/api.js";
import { translatePlayableScreenplay, writePlayableScreenplaySection } from "../src/renderer/api.js";
import type { RuntimeEvent } from "../src/shared/contracts.js";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Scene preview connection recovery", () => {
  const disconnected = () => new Response("", { status: 500, headers: { "Content-Type": "text/plain" } });

  it("recovers the preview, source and assets after a local service restart", async () => {
    vi.useFakeTimers();
    installWindow();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(disconnected())
      .mockResolvedValueOnce(disconnected())
      .mockResolvedValueOnce(Response.json({ available: true }))
      .mockResolvedValueOnce(disconnected())
      .mockResolvedValueOnce(Response.json({ content: "menu" }))
      .mockResolvedValueOnce(disconnected())
      .mockResolvedValueOnce(new Response("image"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(new Response("background"));
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    const check = (async () => {
      expect(await getPlayableNodePreview("project", "main-menu", signal)).toEqual({ available: true });
      expect(await getWorkspaceFile("project", "nodes/main-menu/index.html", signal)).toEqual({ content: "menu" });
      expect(await (await getLibraryAsset("menu", signal)).text()).toBe("image");
      expect(await (await getWorkspaceAsset("project", "background.jpg", signal)).text()).toBe("background");
    })();
    await Promise.all([check, vi.advanceTimersByTimeAsync(20_000)]);
    expect(fetchMock).toHaveBeenCalledTimes(9);
  });

  it("stops retrying when the user leaves the Scene", async () => {
    vi.useFakeTimers();
    installWindow();
    const fetchMock = vi.fn(disconnected);
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const check = expect(getPlayableNodePreview("project", "main-menu", controller.signal))
      .rejects.toMatchObject({ name: "AbortError" });
    setTimeout(() => controller.abort(), 100);
    await Promise.all([check, vi.advanceTimersByTimeAsync(20_000)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("limits retries during a persistent outage and reports a connection error", async () => {
    vi.useFakeTimers();
    installWindow();
    const fetchMock = vi.fn(disconnected);
    vi.stubGlobal("fetch", fetchMock);
    const check = expect(getPlayableNodePreview("project", "main-menu"))
      .rejects.toMatchObject({ code: "runtime_unavailable" });
    await Promise.all([check, vi.advanceTimersByTimeAsync(20_000)]);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(7);
  });

  it("does not replay edits, background scans or genuine Scene errors", async () => {
    installWindow();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ message: "Invalid Scene" }, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ message: "Not found" }, { status: 404 }))
      .mockResolvedValueOnce(disconnected())
      .mockResolvedValueOnce(disconnected());
    vi.stubGlobal("fetch", fetchMock);
    await expect(getPlayableNodePreview("project", "main-menu")).rejects.toThrow("Invalid Scene");
    await expect(getLibraryAsset("missing", new AbortController().signal)).rejects.toThrow("Not found");
    await expect(getWorkspaceFile("project", "nodes/start/index.html")).rejects.toMatchObject({ status: 500 });
    await expect(request("/projects/project/playable/codebase", { method: "PUT" })).rejects.toMatchObject({ status: 500 });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe("renderer event stream", () => {
  it("sends the screenplay and translation direction to the project API", async () => {
    installWindow();
    const result = {
      translatedText: "Episode 1\n1-1 Cabin\nShe opens the door.",
      reviewNotes: ["Verify the character name."],
    };
    const fetchMock = vi.fn(async () => Response.json(result));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      translatePlayableScreenplay("project-1", {
        direction: "en-zh",
        scriptText: "Episode 1\n1-1 Cabin\nShe opens the door.",
        model: { provider: "openai", id: "translator" },
      }),
    ).resolves.toEqual(result);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/playable/story-tree/translate",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          direction: "en-zh",
          scriptText: "Episode 1\n1-1 Cabin\nShe opens the door.",
          model: { provider: "openai", id: "translator" },
        }),
      }),
    );
  });

  it("sends scene screenplay writing requests with the current story tree revision", async () => {
    installWindow();
    const tree = { version: 1, chapters: [], links: [] } as never;
    const draft = { sectionId: "scene-1", scriptText: "新草稿" };
    const fetchMock = vi.fn(async () => Response.json(draft));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      writePlayableScreenplaySection(
        "project-1",
        tree,
        "revision-1",
        "scene-1",
        "revise",
        "把冲突写得更清楚",
        { provider: "openai", id: "writer" },
      ),
    ).resolves.toEqual(draft);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/playable/story-tree/write",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          tree,
          revision: "revision-1",
          sectionId: "scene-1",
          mode: "revise",
          instruction: "把冲突写得更清楚",
          model: { provider: "openai", id: "writer" },
        }),
      }),
    );
  });

  it("saves the configured project startup directory", async () => {
    installWindow();
    const project = { id: "project-1", name: "Game", type: "web-game", updatedAt: new Date(0).toISOString(), workspacePath: "/tmp/project-1", startupDirectory: "apps/game", preview: { status: "stopped" } };
    const fetchMock = vi.fn(async () => Response.json(project));
    vi.stubGlobal("fetch", fetchMock);

    await expect(updateProjectStartupDirectory(project.id, project.startupDirectory)).resolves.toEqual(project);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/settings/startup-directory",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ startupDirectory: "apps/game" }) }),
    );
  });

  it("saves a project's run and playtest settings together", async () => {
    installWindow();
    const project = { id: "project-1", name: "Game", type: "web-game", updatedAt: new Date(0).toISOString(), workspacePath: "/tmp/project-1", startupDirectory: "apps/game", startupScript: "start", packageManager: "pnpm", previewPath: "/play", previewViewport: "mobile", preview: { status: "stopped" } };
    const input = { startupDirectory: "apps/game", startupScript: "start", packageManager: "pnpm" as const, previewPath: "/play", previewViewport: "mobile" as const };
    const fetchMock = vi.fn(async () => Response.json(project));
    vi.stubGlobal("fetch", fetchMock);

    await expect(updateProjectRunSettings(project.id, input)).resolves.toEqual(project);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/settings/run",
      expect.objectContaining({ method: "PUT", body: JSON.stringify(input) }),
    );
  });

  it("shows the specific API error message", async () => {
    installWindow();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      error: "Bad Request",
      message: "querystring/page must be valid",
    }, { status: 400 })));

    await expect(listProjects()).rejects.toThrow(
      "querystring/page must be valid",
    );
  });

  it("prepares a Douyin preview and returns its native download URL", async () => {
    installWindow();
    const fetchMock = vi.fn(async () => Response.json({ downloadId: "archive-id" }));
    vi.stubGlobal("fetch", fetchMock);
    const options = { appId: "tt12345678", previewUnconnected: true } as const;

    await expect(prepareStoryDownload("project-1", "douyin-mini-app", options))
      .resolves.toBe("/api/projects/project-1/interactive-story/downloads/archive-id");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/interactive-story/build?format=douyin-mini-app&delivery=download",
      expect.objectContaining({ method: "POST", body: JSON.stringify(options) }),
    );
  });

  it("prepares a Douyin Windows EXE download and distinguishes server-bundled vs fallback responses", async () => {
    installWindow();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ downloadId: "exe-id", container: "windows-exe" }))
      .mockResolvedValueOnce(Response.json({ downloadId: "zip-id" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      prepareDouyinWindowsDownload("project-1", { previewUnconnected: true }, "windows-exe"),
    ).resolves.toEqual({
      url: "/api/projects/project-1/interactive-story/downloads/exe-id",
      bundled: true,
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/projects/project-1/interactive-story/build?format=douyin-mini-app&delivery=download&container=windows-exe",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ previewUnconnected: true }) }),
    );

    await expect(
      prepareDouyinWindowsDownload("project-1", {}, "windows-preview-exe"),
    ).resolves.toEqual({
      url: "/api/projects/project-1/interactive-story/downloads/zip-id",
      bundled: false,
    });
  });

  it("creates a project with the requested type", async () => {
    installWindow();
    const project = { id: "project", name: "Story", type: "interactive-story", updatedAt: new Date(0).toISOString(), workspacePath: "/tmp/project", preview: { status: "waiting" } };
    const fetchMock = vi.fn(async () => Response.json(project, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    await createProject({ type: "interactive-story" });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ type: "interactive-story" }),
      }),
    );
  });

  it("loads and updates the Playable codebase contract", async () => {
    installWindow();
    const codebase = {
      graph: { version: 1, title: "Story" },
      editorLayout: { version: 1, nodes: {} },
      revision: "revision-1",
    } as Awaited<ReturnType<typeof getNodeCodebase>>;
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json(codebase))
      .mockResolvedValueOnce(Response.json({ revision: "revision-2" }))
      .mockResolvedValueOnce(Response.json({ error: "The project changed. Reload the latest version before saving." }, { status: 409 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getNodeCodebase("project-1")).resolves.toEqual(codebase);
    const update = { ...codebase, sources: { "nodes/start/node.js": "export function mount() {}\n" } };
    await expect(updateNodeCodebase("project-1", update)).resolves.toEqual({ revision: "revision-2" });
    await expect(updateNodeCodebase("project-1", update)).rejects.toMatchObject({ status: 409 });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/projects/project-1/playable/codebase",
      expect.objectContaining({ headers: { "x-workspace-version": "0" } }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/projects/project-1/playable/codebase",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify(update),
        keepalive: true,
      }),
    );
  });

  it("uploads a Library asset as binary data", async () => {
    installWindow();
    const file = new File(["video"], "opening.mp4", { type: "video/mp4" });
    const asset = { id: "asset-1", name: file.name, mediaType: "video" };
    const fetchMock = vi.fn(async () => Response.json(asset, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(uploadLibraryAsset(file, "video/mp4", 6.5)).resolves.toEqual(asset);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/library/assets/upload?name=opening.mp4&mediaType=video%2Fmp4&duration=6.5",
      expect.objectContaining({ method: "POST", body: file, headers: expect.objectContaining({ "content-type": "application/octet-stream" }) }),
    );
  });

  it("backs off on an explicit rate limit without repeating an ambiguous upload", async () => {
    vi.useFakeTimers();
    installWindow();
    const limited = () => new Response("Too many requests", { status: 429 });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(limited())
      .mockResolvedValueOnce(Response.json({ available: true }))
      .mockResolvedValueOnce(limited())
      .mockResolvedValueOnce(Response.json({ id: "uploaded" }, { status: 201 }))
      .mockRejectedValueOnce(new TypeError("Lost response"));
    vi.stubGlobal("fetch", fetchMock);
    const file = new File(["clip"], "intro.mp4", { type: "video/mp4" });
    const check = (async () => {
      await expect(getPlayableNodePreview("project", "opening")).resolves.toEqual({ available: true });
      await expect(uploadLibraryAsset(file, "video/mp4")).resolves.toEqual({ id: "uploaded" });
      await expect(uploadLibraryAsset(file, "video/mp4")).rejects.toThrow("Lost response");
    })();
    await Promise.all([check, vi.advanceTimersByTimeAsync(20_000)]);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("retries only the refused upload session before sending video parts", async () => {
    vi.useFakeTimers();
    installWindow();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 429 }))
      .mockResolvedValueOnce(Response.json({ id: "v" }, { status: 201 }))
      .mockImplementation(async (url: string) => url.endsWith("/finish")
        ? Response.json({ id: "uploaded" }) : new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const file = new File([new Uint8Array(16 * 1024 * 1024)], "clip.mp4");
    const result = uploadLibraryAsset(file, "video/mp4");
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(result).resolves.toEqual({ id: "uploaded" });
    const paths = fetchMock.mock.calls.map(([url]) => url as string);
    expect(paths.filter((path) => path.endsWith("/video-uploads"))).toHaveLength(2);
    expect(paths.filter((path) => path.includes("/parts/"))).toHaveLength(4);
    expect(paths.filter((path) => path.endsWith("/finish"))).toHaveLength(1);
  });

  it("sends files from remembered folders through the source sync endpoint", async () => {
    installWindow();
    const file = new File(["image"], "scene.png", { type: "image/png" });
    const asset = { id: "asset-1", name: file.name, mediaType: "image" };
    const fetchMock = vi.fn(async () => Response.json(asset, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      uploadLibraryAsset(file, "image/png", undefined, undefined, {
        category: "image",
        sourceKey: "browser-folder:image:scene.png",
        modifiedAt: "2026-10-18T10:00:00.000Z",
      }),
    ).resolves.toEqual(asset);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/library/assets/source-sync?name=scene.png&mediaType=image%2Fpng&category=image&sourceKey=browser-folder%3Aimage%3Ascene.png&modifiedAt=2026-10-18T10%3A00%3A00.000Z",
      expect.objectContaining({
        method: "POST",
        body: file,
        headers: expect.objectContaining({
          "content-type": "application/octet-stream",
        }),
      }),
    );
  });

  it("handles chunked UTF-8 and ignores malformed events", async () => {
    installWindow();
    const content = [
      sse(1, "agent.started", { prompt: "Build" }),
      "event: item.agentMessage.delta\ndata: {bad json}\n\n",
      sse(2, "item.agentMessage.delta", { itemId: "assistant-1", delta: "你好" }),
    ].join("");
    const encoded = new TextEncoder().encode(content);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(chunkedStream(encoded, [17, 83, 121]), {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    })));

    const received: RuntimeEvent[] = [];
    let unsubscribe = () => {};
    await new Promise<void>((resolve) => {
      unsubscribe = subscribeToProject("project", 0, {
        onEvent: (event) => {
          received.push(event);
          if (event.id === 2) {
            unsubscribe();
            resolve();
          }
        },
        onOpen: () => {},
        onError: () => {},
      });
    });

    expect(received.map((event) => event.id)).toEqual([1, 2]);
    expect(received[1]?.data).toEqual({ itemId: "assistant-1", delta: "你好" });
  });

  it("reconnects from the latest event cursor", async () => {
    installWindow();
    const urls: string[] = [];
    let unsubscribe = () => {};
    let resolveReconnect = () => {};
    const reconnected = new Promise<void>((resolve) => { resolveReconnect = resolve; });
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      urls.push(String(input));
      if (urls.length === 1) {
        return new Response(streamFrom(sse(7, "preview.updated", { preview: { status: "starting" } })), { status: 200 });
      }
      queueMicrotask(() => {
        unsubscribe();
        resolveReconnect();
      });
      return new Response(streamFrom(""), { status: 200 });
    }));

    unsubscribe = subscribeToProject("project", 5, {
      onEvent: () => {},
      onOpen: () => {},
      onError: () => {},
    });
    await reconnected;

    expect(urls[0]).toContain("cursor=5");
    expect(urls[1]).toContain("cursor=7");
  });

  it("keeps the latest delivered cursor when the stream rejects", async () => {
    installWindow();
    const urls: string[] = [];
    let unsubscribe = () => {};
    let failStream!: ReadableStreamDefaultController<Uint8Array>;
    let finish!: () => void;
    const reconnected = new Promise<void>((resolve) => { finish = resolve; });
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      urls.push(String(input));
      if (urls.length === 1) return new Response(new ReadableStream<Uint8Array>({ start(controller) {
        failStream = controller;
        controller.enqueue(new TextEncoder().encode(sse(7, "preview.updated", { preview: { status: "starting" } })));
      } }));
      queueMicrotask(() => { unsubscribe(); finish(); });
      return new Response(streamFrom(""));
    }));
    unsubscribe = subscribeToProject("project", 5, {
      onEvent: () => failStream.error(new Error("Disconnected")), onOpen: () => {}, onError: () => {},
    });
    await reconnected;
    expect(urls[1]).toContain("cursor=7");
  });

  it("reloads a snapshot after the event cursor expires", async () => {
    installWindow();
    const urls: string[] = [];
    let unsubscribe = () => {};
    let resolveReset = () => {};
    const reset = new Promise<void>((resolve) => { resolveReset = resolve; });
    const onReset = vi.fn(async () => 40);
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      urls.push(String(input));
      if (urls.length === 1) return Response.json({ error: "Event cursor expired" }, { status: 409 });
      queueMicrotask(() => {
        unsubscribe();
        resolveReset();
      });
      return new Response(streamFrom(""), { status: 200 });
    }));

    unsubscribe = subscribeToProject("project", 3, {
      onEvent: () => {},
      onOpen: () => {},
      onError: () => {},
      onReset,
    });
    await reset;

    expect(onReset).toHaveBeenCalledOnce();
    expect(urls[0]).toContain("cursor=3");
    expect(urls[1]).toContain("cursor=40");
  });
});

describe("renderer project API", () => {
  it("lists and reads plugins through the unified API", async () => {
    installWindow();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ plugins: [], errors: [] }))
      .mockResolvedValueOnce(Response.json({ id: "ohmygame:godot" }))
      .mockResolvedValueOnce(Response.json({ id: "skills/godot/SKILL.md", content: "# Godot" }));
    vi.stubGlobal("fetch", fetchMock);

    await listPlugins();
    await readPlugin("ohmygame:godot");
    await readPluginSkill("ohmygame:godot", "skills/godot/SKILL.md");

    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/plugins", expect.objectContaining({ headers: {} }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/plugins/ohmygame%3Agodot", expect.objectContaining({ headers: {} }));
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/plugins/ohmygame%3Agodot/skill-content?id=skills%2Fgodot%2FSKILL.md", expect.objectContaining({ headers: {} }));
  });

  it("loads Composer capabilities before a project exists", async () => {
    installWindow();
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ plugins: [], skills: [] }));
    vi.stubGlobal("fetch", fetchMock);

    await getHomeComposerCapabilities();

    expect(fetchMock).toHaveBeenCalledWith("/api/composer/capabilities", expect.objectContaining({ headers: {} }));
  });

  it("updates settings and removes personal plugins through the unified API", async () => {
    installWindow();
    const plugin = { id: "personal:character-writer" };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json(plugin))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await updatePluginSettings(plugin.id, { enabled: false, components: {} });
    await uninstallPlugin(plugin.id);

    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/plugins/personal%3Acharacter-writer/settings", expect.objectContaining({
      method: "PUT",
      body: JSON.stringify({ enabled: false, components: {} }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/plugins/personal%3Acharacter-writer", expect.objectContaining({ method: "DELETE" }));
  });

  it("installs plugins through the unified API", async () => {
    installWindow();
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: "personal:test" }, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    await installPlugin({ type: "git", url: "https://example.com/test.git" });

    expect(fetchMock).toHaveBeenCalledWith("/api/plugins/install", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ type: "git", url: "https://example.com/test.git" }),
    }));
  });

  it("inspects plugin sources through the unified API", async () => {
    installWindow();
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ candidates: [] }));
    vi.stubGlobal("fetch", fetchMock);

    await inspectPluginSource({ type: "directory", path: "/plugins/test" });

    expect(fetchMock).toHaveBeenCalledWith("/api/plugins/inspect", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ type: "directory", path: "/plugins/test" }),
    }));
  });

  it("lists projects", async () => {
    installWindow();
    const projects = [{ id: "project-1", name: "First" }];
    const fetchMock = vi.fn(async () => Response.json(projects));
    vi.stubGlobal("fetch", fetchMock);

    await expect(listProjects()).resolves.toEqual(projects);
    expect(fetchMock).toHaveBeenCalledWith("/api/projects", expect.objectContaining({ headers: {} }));
  });

  it("renames, duplicates, and deletes projects", async () => {
    installWindow();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ id: "project-1", name: "Renamed" }))
      .mockResolvedValueOnce(Response.json({ id: "project-2", name: "Renamed copy" }, { status: 201 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await renameProject("project-1", "Renamed");
    await duplicateProject("project-1");
    await deleteProject("project-1");

    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/projects/project-1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ name: "Renamed" }) }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/projects/project-1/duplicate", expect.objectContaining({ method: "POST" }));
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/projects/project-1", expect.objectContaining({ method: "DELETE" }));
  });

  it("loads a project's persisted conversation", async () => {
    installWindow();
    const detail = {
      conversation: { id: "conversation-1", projectId: "project-1", title: "Conversation", createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString(), messageCount: 1 },
      agent: { status: "idle" },
      settings: {},
      plan: { mode: "normal" },
      items: [{ id: "one", turnId: "turn-1", type: "userMessage", text: "Hi" }],
      pendingPrompts: [],
      cursor: 4,
    };
    const fetchMock = vi.fn(async () => Response.json(detail));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getConversation("project-1", "conversation-1")).resolves.toEqual(detail);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/conversations/conversation-1",
      expect.objectContaining({ headers: { "x-workspace-version": "0" } }),
    );

    await getConversation("project-1", "conversation-1", true);
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/projects/project-1/conversations/conversation-1?reset=1",
      expect.objectContaining({ headers: { "x-workspace-version": "0" } }),
    );
  });

  it("lists models and selects one for a conversation", async () => {
    installWindow();
    const model = { provider: "openai-codex", providerName: "OpenAI Codex", id: "gpt-5.5", name: "GPT-5.5", reasoningLevels: ["low", "medium", "high"] as const };
    const settings = { model, reasoningLevel: "medium" };
    const conversation = { id: "conversation-1", projectId: "project-1", title: "New conversation", createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString(), messageCount: 0 };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ models: [model], defaultModel: model, defaultReasoningLevel: "medium" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json(conversation, { status: 201 }))
      .mockResolvedValueOnce(Response.json(settings))
      .mockResolvedValueOnce(Response.json({ level: "high" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(listModels()).resolves.toEqual({ models: [model], defaultModel: model, defaultReasoningLevel: "medium" });
    await expect(updateAgentDefaults({ model, reasoningLevel: "high" })).resolves.toBeUndefined();
    await createConversation("project-1", model, "medium");
    await setConversationModel("project-1", "conversation-1", model);
    await setConversationReasoning("project-1", "conversation-1", "high");

    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/models/default", expect.objectContaining({
      method: "PUT",
      body: JSON.stringify({ model: { provider: model.provider, id: model.id }, reasoningLevel: "high" }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/projects/project-1/conversations", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ model: { provider: model.provider, id: model.id }, reasoningLevel: "medium" }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(4, "/api/projects/project-1/conversations/conversation-1/model", expect.objectContaining({
      method: "PUT",
      body: JSON.stringify({ provider: model.provider, id: model.id }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(5, "/api/projects/project-1/conversations/conversation-1/reasoning", expect.objectContaining({
      method: "PUT",
      body: JSON.stringify({ level: "high" }),
    }));
  });

  it("loads and updates the OpenAI endpoint", async () => {
    installWindow();
    const settings = { baseUrl: "https://api.openai.com/v1" };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json(settings))
      .mockResolvedValueOnce(Response.json({ ...settings, baseUrl: "https://relay.example/v1" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getOpenAIEndpointSettings()).resolves.toEqual(settings);
    await expect(updateOpenAIEndpointSettings("https://relay.example/v1")).resolves.toEqual({ ...settings, baseUrl: "https://relay.example/v1" });
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/settings/models/providers/openai/endpoint", expect.objectContaining({
      method: "PUT",
      body: JSON.stringify({ baseUrl: "https://relay.example/v1" }),
    }));
  });

  it("sends a prompt to a project", async () => {
    installWindow();
    const fetchMock = vi.fn(async () => Response.json({ accepted: true, turnId: "turn-1" }, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendPrompt("project-1", "conversation-1", "Build a game")).resolves.toMatchObject({ turnId: "turn-1" });

    expect(fetchMock).toHaveBeenCalledWith("/api/projects/project-1/conversations/conversation-1/turns", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ prompt: "Build a game", replyLanguage: "en" }),
      headers: { "content-type": "application/json", "x-workspace-version": "0" },
    }));
  });

  it("sends structured Plugin mentions with the visible prompt", async () => {
    installWindow();
    const fetchMock = vi.fn(async () => Response.json({ queued: false, turnId: "turn-1" }, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);
    const mention = { name: "godot", displayName: "Godot", marketplaceId: "ohmygame" };

    await sendPrompt("project-1", "conversation-1", "Use @Godot", [], [], "normal", [mention]);

    expect(fetchMock).toHaveBeenCalledWith("/api/projects/project-1/conversations/conversation-1/turns", expect.objectContaining({
      body: JSON.stringify({ prompt: "Use @Godot", replyLanguage: "en", mentions: [mention] }),
    }));
  });

  it("compacts a conversation and reads Pi context usage", async () => {
    installWindow();
    const usage = { tokens: 74_000, contextWindow: 100_000, percent: 74 };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ contextUsage: usage }));
    vi.stubGlobal("fetch", fetchMock);

    await compactConversation("project-1", "conversation-1", "Keep API decisions");
    await expect(getConversationContextUsage("project-1", "conversation-1")).resolves.toEqual(usage);

    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/projects/project-1/conversations/conversation-1/compact", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ instructions: "Keep API decisions" }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/projects/project-1/conversations/conversation-1/context-usage", expect.any(Object));
  });

  it("sends planning prompts and plan decisions", async () => {
    installWindow();
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => init?.method === "DELETE"
      ? new Response(null, { status: 204 })
      : Response.json({ queued: false, turnId: "turn-plan" }, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    await sendPrompt("project-1", "conversation-1", "Plan this", [], [], "planning");
    await approvePlan("project-1", "conversation-1");
    await refinePlan("project-1", "conversation-1");
    await cancelPlan("project-1", "conversation-1");

    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/projects/project-1/conversations/conversation-1/turns", expect.objectContaining({
      body: JSON.stringify({ prompt: "Plan this", replyLanguage: "en", mode: "planning" }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/projects/project-1/conversations/conversation-1/plan/approve", expect.objectContaining({ method: "POST" }));
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/projects/project-1/conversations/conversation-1/plan/refine", expect.objectContaining({ method: "POST" }));
    expect(fetchMock).toHaveBeenNthCalledWith(4, "/api/projects/project-1/conversations/conversation-1/plan", expect.objectContaining({ method: "DELETE" }));
  });

  it("revises the latest user message", async () => {
    installWindow();
    const fetchMock = vi.fn(async () => Response.json({ queued: false, turnId: "turn-2" }, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    await reviseLastPrompt("project-1", "conversation-1", "Build a platformer");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/conversations/conversation-1/revise-last",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ prompt: "Build a platformer" }) }),
    );
  });

  it("restores a checkpoint and reports a refusal", async () => {
    installWindow();
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await restoreCheckpoint("project-1", "conversation-1", "checkpoint 1");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/conversations/conversation-1/checkpoints/checkpoint%201/restore",
      expect.objectContaining({ method: "POST" }),
    );
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Wait for the agent to finish before restoring" }, { status: 409 })));
    await expect(restoreCheckpoint("project-1", "conversation-1", "checkpoint-1")).rejects.toMatchObject({ status: 409, message: "Wait for the agent to finish before restoring" });
  });

  it("reads the changes of a turn and one of its files", async () => {
    installWindow();
    const changes = [{ path: "src/a b.js", kind: "modified", state: "applied" }];
    const file = { path: "src/a b.js", before: { binary: false, content: "old\n" }, after: { binary: false, content: "new\n" } };
    const fetchMock = vi.fn(async (url: string) => Response.json(url.includes("/file?") ? file : { changes }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getCheckpointChanges("project-1", "conversation-1", "checkpoint 1")).resolves.toEqual(changes);
    await expect(getCheckpointFile("project-1", "conversation-1", "checkpoint 1", "src/a b.js")).resolves.toEqual(file);

    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/projects/project-1/conversations/conversation-1/checkpoints/checkpoint%201/changes", { headers: { "x-workspace-version": "0" } });
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/projects/project-1/conversations/conversation-1/checkpoints/checkpoint%201/file?path=src%2Fa%20b.js", { headers: { "x-workspace-version": "0" } });
  });

  it("undoes a turn with a JSON body whether or not conflicts are decided", async () => {
    installWindow();
    const result = { changed: ["src/a.js"], conflicts: ["src/b.js"] };
    const fetchMock = vi.fn(async () => Response.json(result));
    vi.stubGlobal("fetch", fetchMock);

    await expect(undoCheckpoint("project-1", "conversation-1", "checkpoint 1")).resolves.toEqual(result);
    await undoCheckpoint("project-1", "conversation-1", "checkpoint 1", "keep");
    // To overwrite, the files the user was shown go along.
    await undoCheckpoint("project-1", "conversation-1", "checkpoint 1", "overwrite", ["src/b.js"]);

    const url = "/api/projects/project-1/conversations/conversation-1/checkpoints/checkpoint%201/undo";
    expect(fetchMock).toHaveBeenNthCalledWith(1, url, expect.objectContaining({ method: "POST", body: "{}", headers: { "content-type": "application/json", "x-workspace-version": "0" } }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, url, expect.objectContaining({ method: "POST", body: JSON.stringify({ conflicts: "keep" }) }));
    expect(fetchMock).toHaveBeenNthCalledWith(3, url, expect.objectContaining({ method: "POST", body: JSON.stringify({ conflicts: "overwrite", expected: ["src/b.js"] }) }));
  });

  it("sends Reapply with explicit conflict consent and returns the remaining Undo state", async () => {
    installWindow();
    const result = {
      changed: ["src/a.js"],
      conflicts: [],
      undone: false,
      kept: 0,
    };
    const fetchMock = vi.fn(async () => Response.json(result));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      reapplyCheckpoint(
        "project-1",
        "conversation-1",
        "checkpoint 1",
        "overwrite",
        ["src/a.js"],
      ),
    ).resolves.toEqual(result);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/conversations/conversation-1/checkpoints/checkpoint%201/reapply",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          conflicts: "overwrite",
          expected: ["src/a.js"],
        }),
      }),
    );
  });

  it("keeps the conflicts of a refused undo on the error", async () => {
    installWindow();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Files were changed after this turn", conflicts: ["src/a.js", "src/b.js"] }, { status: 409 })));
    const refused = await undoCheckpoint("project-1", "conversation-1", "checkpoint-1").catch((error: unknown) => error);
    expect(refused).toMatchObject({ status: 409, message: "Files were changed after this turn", conflicts: ["src/a.js", "src/b.js"] });
    expect(refused).not.toHaveProperty("blocked", true);

    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Some files cannot be put back", conflicts: ["src/a.js"], blocked: true }, { status: 409 })));
    await expect(undoCheckpoint("project-1", "conversation-1", "checkpoint-1", "overwrite")).rejects.toMatchObject({ status: 409, conflicts: ["src/a.js"], blocked: true });

    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "The workspace was left partly changed", code: "CHECKPOINT_INCOMPLETE" }, { status: 409 })));
    const incomplete = await undoCheckpoint("project-1", "conversation-1", "checkpoint-1").catch((error: unknown) => error);
    expect(incomplete).toMatchObject({ status: 409, code: "CHECKPOINT_INCOMPLETE" });
    expect(incomplete).toHaveProperty("conflicts", undefined);

    // Anything but a list of paths and a plain true is left out.
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Refused", conflicts: ["src/a.js", 2], blocked: "yes" }, { status: 409 })));
    const malformed = await undoCheckpoint("project-1", "conversation-1", "checkpoint-1").catch((error: unknown) => error);
    expect(malformed).toMatchObject({ status: 409, message: "Refused" });
    expect(malformed).toHaveProperty("conflicts", undefined);
    expect(malformed).toHaveProperty("blocked", undefined);
  });

  it("asks for an unfinished restore and puts the files back", async () => {
    installWindow();
    const fetchMock = vi.fn(async (_url: string, init: RequestInit = {}) => init.method === "POST" ? new Response(null, { status: 204 }) : Response.json({ unfinished: true }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getUnfinishedRestore("project-1")).resolves.toBe(true);
    await expect(restoreUnfinished("project-1")).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/projects/project-1/checkpoints/unfinished", { headers: { "x-workspace-version": "0" } });
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/projects/project-1/checkpoints/unfinished/restore", expect.objectContaining({ method: "POST" }));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Wait for the agent to finish" }, { status: 409 })));
    await expect(restoreUnfinished("project-1")).rejects.toMatchObject({ status: 409, message: "Wait for the agent to finish" });
  });

  it("reads what putting the files back would do", async () => {
    installWindow();
    const changes = [{ path: "src/a.js", kind: "added" }, { path: "src/b.js", kind: "removed" }];
    const fetchMock = vi.fn(async () => Response.json({ changes }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getUnfinishedChanges("project-1")).resolves.toEqual(changes);

    expect(fetchMock).toHaveBeenCalledWith("/api/projects/project-1/checkpoints/unfinished/changes", { headers: { "x-workspace-version": "0" } });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "No restore or undo was left unfinished" }, { status: 404 })));
    await expect(getUnfinishedChanges("project-1")).rejects.toMatchObject({ status: 404 });
  });

  it("sends image attachments with a prompt", async () => {
    installWindow();
    const fetchMock = vi.fn(async () => Response.json({ queued: false, turnId: "turn-1" }, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);
    const image = { mediaType: "image/png" as const, data: "aW1hZ2U=" };

    await sendPrompt("project-1", "conversation-1", "Describe this", [], [image]);

    expect(fetchMock).toHaveBeenCalledWith("/api/projects/project-1/conversations/conversation-1/turns", expect.objectContaining({
      body: JSON.stringify({ prompt: "Describe this", replyLanguage: "en", images: [image] }),
    }));
  });

  it("sends file references and removes a pending follow-up", async () => {
    installWindow();
    const fetchMock = vi.fn(async () => Response.json({ queued: true, turnId: "turn-2" }, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    await sendPrompt("project-1", "conversation-1", "Review this", [{ type: "workspace-file", path: "src/app.ts" }]);
    await removePendingPrompt("project-1", "conversation-1", "turn-2");

    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/projects/project-1/conversations/conversation-1/turns", expect.objectContaining({
      body: JSON.stringify({ prompt: "Review this", replyLanguage: "en", references: [{ type: "workspace-file", path: "src/app.ts" }] }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/projects/project-1/conversations/conversation-1/queue/turn-2", expect.objectContaining({
      method: "DELETE",
    }));
  });

  it("loads Composer capabilities for a conversation", async () => {
    installWindow();
    const fetchMock = vi.fn(async () => Response.json({ plugins: [], skills: [{ name: "review", description: "Review changes" }] }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getConversationCapabilities("project-1", "conversation-1")).resolves.toEqual({
      plugins: [],
      skills: [{ name: "review", description: "Review changes" }],
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/projects/project-1/conversations/conversation-1/capabilities",
      expect.any(Object),
    );
  });

  it("steers queued messages", async () => {
    installWindow();
    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await steerPendingPrompt("project-1", "conversation-1", "turn-2");

    expect(fetchMock.mock.calls.map(([url, options]) => [url, (options as RequestInit).method, (options as RequestInit).body])).toEqual([
      ["/api/projects/project-1/conversations/conversation-1/queue/turn-2/steer", "POST", undefined],
    ]);
  });

  it("renames a conversation", async () => {
    installWindow();
    const renamed = { id: "conversation-1", title: "New title" };
    const fetchMock = vi.fn(async () => Response.json(renamed));
    vi.stubGlobal("fetch", fetchMock);

    await expect(renameConversation("project-1", "conversation-1", "New title")).resolves.toEqual(renamed);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/conversations/conversation-1",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ title: "New title" }),
        headers: { "content-type": "application/json", "x-workspace-version": "0" },
      }),
    );
  });

  it("loads workspace files and encodes file paths", async () => {
    installWindow();
    const fetchMock = vi.fn(async (_input: string | URL | Request) => Response.json([]));
    vi.stubGlobal("fetch", fetchMock);

    await listWorkspaceFiles("project-1");
    await getWorkspaceFile("project-1", "src/my file.ts");
    await getWorkspaceAsset("project-1", "public/cover image.png");

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/projects/project-1/files",
      "/api/projects/project-1/files/content?path=src%2Fmy%20file.ts",
      "/api/projects/project-1/files/raw?path=public%2Fcover%20image.png",
    ]);
  });

  it("renames and deletes workspace files", async () => {
    installWindow();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ path: "assets/new name.glb" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await renameWorkspaceEntry("project-1", "assets/old name.glb", "new name.glb");
    await deleteWorkspaceEntry("project-1", "assets/new name.glb");

    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/projects/project-1/files?path=assets%2Fold%20name.glb", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ name: "new name.glb" }) }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/projects/project-1/files?path=assets%2Fnew%20name.glb", expect.objectContaining({ method: "DELETE" }));
  });

  it("uses global Library asset endpoints", async () => {
    installWindow();
    const asset = { id: "video", name: "opening.mp4" };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json([asset]))
      .mockResolvedValueOnce(Response.json(asset, { status: 201 }))
      .mockResolvedValueOnce(new Response(new Blob(["video"])))
      .mockResolvedValueOnce(Response.json(asset))
      .mockResolvedValueOnce(Response.json([{ id: "project", name: "Story", type: "interactive-story" }]))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(listLibraryAssets()).resolves.toEqual([asset]);
    await expect(createLibraryImage({ name: "reference.png", image: { mediaType: "image/png", data: "aW1hZ2U=" } })).resolves.toEqual(asset);
    await expect(getLibraryAsset("video")).resolves.toBeInstanceOf(Blob);
    await expect(renameLibraryAsset("video", "Opening")).resolves.toEqual(asset);
    await expect(listLibraryAssetReferences("video")).resolves.toEqual([{ id: "project", name: "Story", type: "interactive-story" }]);
    await expect(deleteLibraryAsset("video")).resolves.toBeUndefined();
    await expect(forceDeleteLibraryAsset("video")).resolves.toBeUndefined();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/library/assets",
      "/api/library/assets",
      "/api/library/assets/video/content",
      "/api/library/assets/video",
      "/api/library/assets/video/references",
      "/api/library/assets/video",
      "/api/library/assets/video?force=true",
    ]);
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/library/assets", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ name: "reference.png", image: { mediaType: "image/png", data: "aW1hZ2U=" } }),
    }));
  });

  it("downloads workspace assets through the browser API", async () => {
    const fetchMock = vi.fn(async () => new Response(new Blob(["image"], { type: "image/png" })));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getWorkspaceAsset("project-1", "cover.png")).resolves.toBeInstanceOf(Blob);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/files/raw?path=cover.png",
      { headers: {} },
    );
  });

  it("loads plugin icons through the browser API and saves draft revisions", async () => {
    const fetchMock = vi.fn(async () => new Response("icon", { headers: { "content-type": "image/png" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(readPluginIconImage("personal:review")).resolves.toBeInstanceOf(Blob);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/plugins/personal%3Areview/icon", { headers: {}, signal: undefined });
    await readPluginIconImage("personal:review", "workspace", undefined, "./assets/logo.png");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/plugins/setup-sessions/workspace/icon?path=.%2Fassets%2Flogo.png", { headers: {}, signal: undefined });
    fetchMock.mockImplementation(async () => Response.json({ errors: [], revision: "next" }));
    await updatePluginDraftIcon("workspace", { revision: "reviewed", icon: { type: "preset", id: "image" } });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/plugins/setup-sessions/workspace/icon", expect.objectContaining({ method: "PUT", body: JSON.stringify({ revision: "reviewed", icon: { type: "preset", id: "image" } }) }));
  });

  it("loads and stores project covers through the browser API", async () => {
    const cover = new Blob(["cover"], { type: "image/webp" });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(cover))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getProjectCover("project-1")).resolves.toBeInstanceOf(Blob);
    await expect(setProjectCover("project-1", cover)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/projects/project-1/cover", {
      headers: {},
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/projects/project-1/cover", {
      method: "PUT",
      headers: { "content-type": "image/webp", "x-workspace-version": "0" },
      body: cover,
    });
  });

  it("marks automatic cover writes and switches cover mode without publishing", async () => {
    const cover = new Blob(["cover"], { type: "image/webp" });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ mode: "custom" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getProjectCoverState("project-1")).resolves.toEqual({ mode: "custom" });
    await setProjectCover("project-1", cover, "auto");
    await setProjectCoverMode("project-1", "custom");
    await setProjectCoverMode("project-1", "auto");
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/projects/project-1/cover?source=auto", {
      method: "PUT", headers: { "content-type": "image/webp", "x-workspace-version": "0" }, body: cover,
    });
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/projects/project-1/cover/state", {
      method: "PUT", headers: { "content-type": "application/json", "x-workspace-version": "0" }, body: JSON.stringify({ mode: "custom" }),
    });
    expect(fetchMock).toHaveBeenNthCalledWith(4, "/api/projects/project-1/cover/state", {
      method: "PUT", headers: { "content-type": "application/json", "x-workspace-version": "0" }, body: JSON.stringify({ mode: "auto" }),
    });
  });

});

describe("renderer tools API", () => {
  it("creates, lists, cancels, and retries background tool jobs", async () => {
    installWindow();
    const job = { id: "job-1", toolId: "generate-image", status: "running" };
    const retry = { ...job, id: "job-2" };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json(job, { status: 202 }))
      .mockResolvedValueOnce(Response.json([job]))
      .mockResolvedValueOnce(Response.json({ ...job, status: "cancelled" }))
      .mockResolvedValueOnce(Response.json(retry, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(startToolJob("generate-image", { prompt: "A forest", size: "1024x1024" }, undefined, { projectId: "project-1", nodeId: "node-1" })).resolves.toEqual(job);
    await expect(listToolJobs()).resolves.toEqual([job]);
    await expect(cancelToolJob("job-1")).resolves.toMatchObject({ status: "cancelled" });
    await expect(retryToolJob("job-1")).resolves.toEqual(retry);
    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/tools/generate-image/jobs", expect.objectContaining({ method: "POST" }));
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ projectId: "project-1", nodeId: "node-1" });
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/tool-jobs", expect.objectContaining({ headers: {} }));
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/tool-jobs/job-1/cancel", expect.objectContaining({ method: "POST" }));
    expect(fetchMock).toHaveBeenNthCalledWith(4, "/api/tool-jobs/job-1/retry", expect.objectContaining({ method: "POST" }));
  });

});

function installWindow(): void {
  vi.stubGlobal("window", {
    ohMyGameDesktop: undefined,
    setTimeout,
    clearTimeout,
  });
}

function sse(id: number, type: RuntimeEvent["type"], data: object): string {
  return `id: ${id}\nevent: ${type}\ndata: ${JSON.stringify({
    id,
    projectId: "project",
    type,
    timestamp: new Date(0).toISOString(),
    data,
  })}\n\n`;
}

function streamFrom(content: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(content);
  return new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } });
}

function chunkedStream(bytes: Uint8Array, boundaries: number[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      let offset = 0;
      for (const boundary of boundaries) {
        controller.enqueue(bytes.slice(offset, boundary));
        offset = boundary;
      }
      controller.enqueue(bytes.slice(offset));
      controller.close();
    },
  });
}


it("keeps a restore event's version when an older read settles and refuses the old editor's delayed write", async () => {
  installWindow();
  observeWorkspaceVersion("versioned-project", "0");
  let finish!: (response: Response) => void;
  const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
  vi.stubGlobal("fetch", fetchMock);
  const pending = request("/projects/versioned-project/files");
  observeWorkspaceVersion("versioned-project", "restored");
  finish(Response.json([], { headers: { "x-workspace-version": "0" } }));
  await pending;
  expect(workspaceVersion("versioned-project")).toBe("restored");
  await expect(request("/projects/versioned-project/files", { method: "POST", workspaceVersion: "0", body: "{}" })).rejects.toMatchObject({ code: "workspace_stale" });
  expect(fetchMock).toHaveBeenCalledOnce();
});
