// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProjectState } from "../src/shared/contracts.js";

let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.localStorage.setItem("ohmygame:language", "en");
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
});

it("tracks preview navigation and opens or reloads the current scene", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([])));
  const { CodingWorkspace } = await import("../src/renderer/coding-workspace.js");
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const project: ProjectState = {
    id: "routes",
    name: "Routes",
    type: "web-game",
    updatedAt: new Date(0).toISOString(),
    workspacePath: "/tmp/routes",
    preview: { status: "ready", url: "http://127.0.0.1:4000" },
  };
  const props = {
    project,
    agentBusy: false,
    workspaceRevision: 0,
    onRestart: () => {},
    onStop: async () => {},
  };
  await act(async () => root.render(createElement(CodingWorkspace, props)));
  const frame = container.querySelector("iframe")!;
  const client = new URL(frame.src).searchParams.get("__ohmygame_client")!;
  const moved = {
    ...project,
    preview: {
      ...project.preview,
      pages: [{ client, source: "editor" as const, path: "/scene-2?level=2#boss" }],
    },
  };
  await act(async () =>
    root.render(createElement(CodingWorkspace, { ...props, project: moved })),
  );
  expect(container.querySelector("iframe")).toBe(frame);
  expect(new URL(frame.src).pathname).toBe("/");
  expect(container.querySelector(".preview-location-path")?.textContent).toBe(
    "/scene-2?level=2#boss",
  );
  await act(async () =>
    (container.querySelector('[aria-label="Project settings"]') as HTMLButtonElement).click(),
  );
  const browser = [...container.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "Open preview in browser",
  )!;
  await act(async () => browser.click());
  const url = new URL(String(open.mock.calls[0][0]));
  expect(`${url.pathname}?level=${url.searchParams.get("level")}${url.hash}`).toBe(
    "/scene-2?level=2#boss",
  );
  expect(container.querySelector(".preview-run-menu")).toBeNull();
  await act(async () =>
    (container.querySelector('.project-settings-dialog [aria-label="Close"]') as HTMLButtonElement).click(),
  );
  await act(async () =>
    (container.querySelector('[aria-label="Reload preview"]') as HTMLButtonElement).click(),
  );
  expect(container.querySelector("iframe")).not.toBe(frame);
  const reloaded = new URL(container.querySelector("iframe")!.src);
  expect(reloaded.pathname).toBe("/scene-2");
  expect(reloaded.searchParams.get("level")).toBe("2");
  expect(reloaded.hash).toBe("#boss");
});

it("opens preview logs from Code without changing the active view", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([])));
  const { CodingWorkspace } = await import("../src/renderer/coding-workspace.js");
  const project: ProjectState = {
    id: "logs",
    name: "Logs",
    type: "web-game",
    updatedAt: new Date(0).toISOString(),
    workspacePath: "/tmp/logs",
    preview: { status: "stopped", logs: "Preview was stopped." },
  };
  await act(async () =>
    root.render(
      createElement(CodingWorkspace, {
        project,
        agentBusy: false,
        workspaceRevision: 0,
        onRestart: () => {},
      }),
    ),
  );
  await act(async () =>
    (container.querySelector('.workspace-tab[title="Code"]') as HTMLButtonElement).click(),
  );
  await act(async () =>
    (container.querySelector('[aria-label="Project settings"]') as HTMLButtonElement).click(),
  );
  const logs = [...container.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "Preview logs",
  )!;
  await act(async () => logs.click());
  expect(container.querySelector(".coding-workspace")?.getAttribute("data-active-tab")).toBe(
    "code",
  );
  expect(container.querySelector(".project-settings-dialog")).toBeNull();
  expect(container.querySelector(".coding-workspace > .preview-logs")?.textContent).toContain(
    "Preview was stopped.",
  );
  await act(async () =>
    (container.querySelector('[aria-label="Close preview logs"]') as HTMLButtonElement).click(),
  );
  expect(container.querySelector(".preview-logs")).toBeNull();
  expect(container.querySelector(".coding-workspace")?.getAttribute("data-active-tab")).toBe(
    "code",
  );
});

it("keeps sibling input available when a pane throws and permits a retry", async () => {
  const { ErrorBoundary } = await import("../src/renderer/error-boundary.js");
  vi.spyOn(console, "error").mockImplementation(() => {});
  let broken = true;
  function Pane() {
    if (broken) throw new Error("Bad preview component");
    return <span>Recovered pane</span>;
  }
  await act(async () =>
    root.render(
      <>
        <textarea defaultValue="Keep this" />
        <ErrorBoundary label="Preview">
          <Pane />
        </ErrorBoundary>
      </>,
    ),
  );
  const input = container.querySelector("textarea")!;
  expect(container.textContent).toContain("Preview could not be displayed");
  broken = false;
  await act(async () => container.querySelector("button")!.click());
  expect(container.textContent).toContain("Recovered pane");
  expect(container.querySelector("textarea")).toBe(input);
  expect(input.value).toBe("Keep this");
});

it("shows and clears preview diagnostics while retaining the iframe", async () => {
  const originalError = console.error;
  vi.spyOn(console, "error").mockImplementation((...args) => {
    if (
      args[0] instanceof DOMException &&
      args[0].message.includes("Iframe page loading is disabled")
    )
      return;
    originalError(...args);
  });
  (
    window as unknown as {
      happyDOM: { settings: { disableIframePageLoading: boolean } };
    }
  ).happyDOM.settings.disableIframePageLoading = true;
  const { PreviewView } = await import("../src/renderer/coding-workspace.js");
  const project: ProjectState = {
    id: "project",
    name: "Game",
    type: "web-game",
    updatedAt: new Date(0).toISOString(),
    workspacePath: "/tmp/project",
    preview: { status: "ready", url: "http://127.0.0.1:4000" },
  };
  const props = {
    project,
    url: project.preview.url,
    reload: 0,
    revision: 0,
    viewport: "fit" as const,
  };
  await act(async () => root.render(createElement(PreviewView, props)));
  const frame = container.querySelector("iframe")!;
  await act(async () =>
    root.render(
      createElement(PreviewView, {
        ...props,
        project: {
          ...project,
          preview: {
            ...project.preview,
            diagnostic: { kind: "runtime", message: "Broken game script" },
          },
        },
      }),
    ),
  );
  expect(container.textContent).toContain("Broken game script");
  expect(container.querySelector("iframe")).toBe(frame);
  await act(async () => root.render(createElement(PreviewView, props)));
  expect(container.querySelector(".preview-diagnostic")).toBeNull();
  expect(container.querySelector("iframe")).toBe(frame);
});
