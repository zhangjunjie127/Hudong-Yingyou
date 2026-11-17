// @vitest-environment happy-dom
import path from "node:path";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const useWorkspaceAssetUrl = vi.fn(
  (
    _projectId: string | undefined,
    filePath: string,
    _revision: number,
    libraryAssetId?: string,
  ) => ({
    url: libraryAssetId ? `library:${libraryAssetId}` : filePath || undefined,
  }),
);
vi.doMock(path.resolve("src/renderer/use-workspace-asset-url.ts"), () => ({
  useWorkspaceAssetUrl,
}));

const { getPlayableNodeButtonPreviews, PlayableNodeButtonPreviews } =
  await import("../src/renderer/playable-node-button-preview.js");

it("extracts connected choice labels, default styling, and normal-state assets", () => {
  const previews = getPlayableNodeButtonPreviews(
    `<main>
      <button data-signal="open" data-putenggame-button-asset="normal"
        style="border-radius: 12px; color: rgb(255, 255, 255)">
        <span data-putenggame-button-label>Open the door</span>
      </button>
      <button>Not a choice</button>
      <button data-signal="missing">Continue</button>
    </main>`,
    {
      normal: {
        type: "image",
        source: { kind: "workspace", path: "assets/button.png" },
      },
      audio: {
        type: "audio",
        source: { kind: "workspace", path: "assets/click.wav" },
      },
    },
  );

  expect(previews).toHaveLength(2);
  expect(previews[0]).toMatchObject({
    label: "Open the door",
    asset: {
      type: "image",
      source: { kind: "workspace", path: "assets/button.png" },
    },
    style: {
      borderRadius: "12px",
      color: "rgb(255, 255, 255)",
      background: expect.any(String),
    },
  });
  expect(previews[1]).toMatchObject({ label: "Continue" });
  expect(previews[1]?.asset).toBeUndefined();
});

it("uses a replacement normal-state asset on the next preview render", () => {
  const previews = getPlayableNodeButtonPreviews(
    '<button data-signal="open" data-putenggame-button-asset="replacement">Open</button>',
    {
      replacement: {
        type: "image",
        source: { kind: "library", assetId: "replacement" },
      },
    },
  );

  expect(previews[0]?.asset).toEqual({
    type: "image",
    source: { kind: "library", assetId: "replacement" },
  });
});

it("does not keep the original background image behind a replacement asset", () => {
  const previews = getPlayableNodeButtonPreviews(
    `<button data-signal="open" data-putenggame-button-asset="replacement"
      style="background: url(old-button.png) center / cover no-repeat">
      <span data-putenggame-button-label>Open</span>
    </button>`,
    {
      replacement: {
        type: "image",
        source: { kind: "library", assetId: "replacement" },
      },
    },
  );

  expect(previews[0]?.style.background).toBe("transparent");
  expect(previews[0]?.asset?.source).toEqual({
    kind: "library",
    assetId: "replacement",
  });
});

it("updates the displayed image when the button asset changes", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const preview = (assetId: string) => ({
    id: "open-0",
    label: "Open",
    asset: {
      type: "image" as const,
      source: { kind: "library" as const, assetId },
    },
    style: {},
  });

  await act(async () => {
    root.render(
      createElement(PlayableNodeButtonPreviews, {
        previews: [preview("normal")],
      }),
    );
  });
  expect(container.querySelector("img")?.getAttribute("src")).toBe(
    "library:normal",
  );

  await act(async () => {
    root.render(
      createElement(PlayableNodeButtonPreviews, {
        previews: [preview("replacement")],
      }),
    );
  });
  expect(container.querySelector("img")?.getAttribute("src")).toBe(
    "library:replacement",
  );

  await act(async () => root.unmount());
  container.remove();
});
