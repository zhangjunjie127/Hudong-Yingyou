// @vitest-environment happy-dom
import path from "node:path";
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseScreenplayText } from "../src/shared/playable-story-tree.js";
import type { ConversationDetail } from "../src/shared/contracts.js";

const PLAYABLE_WORKSPACE = path.resolve("src/renderer/playable-editor-workspace.tsx");

describe("ProjectShell screenplay continuation", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    window.localStorage.setItem("ohmygame:language", "zh-CN");
    window.localStorage.setItem("ohmygame-local-debug-session", "signed-in");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.doUnmock(PLAYABLE_WORKSPACE);
  });

  it("sends English continuation instructions with a CLI runtime without consuming playtest attachments", async () => {
    const capture = vi.fn(async () => ({
      name: "preview.png",
      mimeType: "image/png",
      dataBase64: "AQID",
    }));
    const clearAttachments = vi.fn();
    vi.doMock(PLAYABLE_WORKSPACE, () => ({
      PlayableEditorWorkspace: ({
        onChatStateChange,
      }: {
        onChatStateChange?: (state: unknown) => void;
      }) => {
        useEffect(() => {
          onChatStateChange?.({
            surface: {
              chip: { key: "surface", kind: "scene", label: "Scene" },
              context: { kind: "scene", text: "SURFACE_SHOULD_NOT_SEND" },
              references: [{ path: "src/surface.ts", label: "surface.ts" }],
            },
            attachments: [
              {
                id: "att-1",
                chip: { key: "att-1", kind: "selection", label: "Playtest note" },
                context: { kind: "selection", text: "PLAYTEST_NOTE_SHOULD_STAY" },
              },
            ],
            capture,
            clearAttachments,
          });
        }, [onChatStateChange]);
        return <div data-testid="mock-playable-workspace" />;
      },
    }));

    const tree = parseScreenplayText(
      ["第1集：开端", "1-1 房间", "主角收到来信。"],
      "story.txt",
    ).tree;
    const sentMessages: Array<Record<string, unknown>> = [];
    const timestamp = new Date(0).toISOString();
    const conversationDetail: ConversationDetail = {
      conversation: {
        id: "conversation",
        projectId: "project",
        title: "Chat",
        createdAt: timestamp,
        updatedAt: timestamp,
        messageCount: 0,
      },
      cursor: 0,
      agent: { status: "idle" },
      settings: { model: { provider: "claude-code", id: "default" } },
      plan: { mode: "normal" },
      pendingPrompts: [],
      turns: [],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const { pathname } = new URL(url, "http://localhost");
        const route = pathname.replace(/^\/api(?=\/)/, "");
        if (route.endsWith("/events")) {
          return new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                init.signal?.addEventListener(
                  "abort",
                  () => controller.error(new DOMException("Aborted", "AbortError")),
                  { once: true },
                );
              },
            }),
            { headers: { "content-type": "text/event-stream" } },
          );
        }
        if (route === "/projects/project") {
          return Response.json({
            id: "project",
            name: "Test Story",
            type: "interactive-story",
            webPreviewEnabled: false,
            workspacePath: "/tmp/project",
            updatedAt: timestamp,
            preview: { status: "stopped" },
          });
        }
        if (route === "/projects/project/conversations") {
          return Response.json([conversationDetail.conversation]);
        }
        if (route === "/projects/project/conversations/conversation") {
          return Response.json(conversationDetail);
        }
        if (route === "/projects/project/conversations/conversation/turns" && init.method === "POST") {
          sentMessages.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          return Response.json({ ok: true });
        }
        if (route === "/projects/project/playable/story-tree") {
          return Response.json({ tree, revision: "rev-1" });
        }
        if (route.endsWith("/checkpoints/unfinished")) {
          return Response.json({ unfinished: false });
        }
        if (route.endsWith("/models") || route.endsWith("/catalog")) {
          return Response.json({
            models: [{ provider: "claude-code", id: "default", name: "Claude Code" }],
            providers: [],
          });
        }
        if (route.includes("capabilities")) {
          return Response.json({ plugins: [], skills: [] });
        }
        return Response.json([]);
      }),
    );

    const { ProjectShell } = await import("../src/renderer/project-shell.js");
    const { AuthProvider } = await import("../src/renderer/auth.js");
    await act(async () => {
      root.render(
        <AuthProvider>
          <ProjectShell
            projectId="project"
            conversationId="conversation"
            onOpenConversation={() => {}}
            onHome={() => {}}
          />
        </AuthProvider>,
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const continueButton = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (btn) => btn.textContent?.includes("续写剧本"),
    );
    expect(continueButton).toBeDefined();
    expect(continueButton!.disabled).toBe(false);

    await act(async () => {
      continueButton!.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(sentMessages).toHaveLength(1);
    const body = sentMessages[0]!;
    expect(String(body.prompt)).toContain("I want to continue the interactive screenplay");
    expect(String(body.prompt)).toContain("currently has 1 episodes");
    expect(body.replyLanguage).toBe("zh-CN");
    expect(String(body.prompt)).not.toContain("我想续写");
    expect(body.contexts).toBeUndefined();
    expect(body.references).toBeUndefined();
    expect(body.images).toBeUndefined();
    expect(capture).not.toHaveBeenCalled();
    expect(clearAttachments).not.toHaveBeenCalled();
  });
});
