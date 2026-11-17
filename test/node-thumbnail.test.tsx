// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const { NodeThumbnailPage } = await import("../src/renderer/node-thumbnail.js");

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("loads a cached Scene thumbnail into the standalone page", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const fetchMock = vi.fn(async () =>
    new Response(new Blob(["thumbnail"], { type: "image/webp" })),
  );
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:scene-thumbnail");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root!.render(<NodeThumbnailPage projectId="project-1" nodeId="scene.one" />);
  });
  await act(async () => {
    await vi.waitFor(() => expect(host!.querySelector("img")).not.toBeNull());
  });

  expect(fetchMock).toHaveBeenCalledWith(
    expect.stringContaining("/projects/project-1/playable/thumbnails/scene.one"),
    expect.objectContaining({ headers: expect.any(Object) }),
  );
  expect(host.querySelector("img")?.getAttribute("src")).toBe(
    "blob:scene-thumbnail",
  );
});

it("shows an empty state when the Scene has no cached thumbnail", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 404 })),
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root!.render(<NodeThumbnailPage projectId="project-1" nodeId="scene.one" />);
  });
  await act(async () => {
    await vi.waitFor(() =>
      expect(host!.querySelector('[role="status"]')?.textContent).toBeTruthy(),
    );
  });

  expect(host.querySelector("img")).toBeNull();
});
