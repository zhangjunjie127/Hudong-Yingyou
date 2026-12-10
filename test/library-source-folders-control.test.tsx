// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LibrarySourceFoldersControl } from "../src/renderer/library-source-folders-control.js";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let onClear: ReturnType<typeof vi.fn>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  onClear = vi.fn();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it("shows the four supported source folders even when a legacy model folder is configured", async () => {
  await act(async () => {
    root.render(
      <LibrarySourceFoldersControl
        folders={{ video: "video", audio: "audio", image: "image", ui: "ui", model: "model" }}
        onChoose={vi.fn()}
        onClear={onClear}
      />,
    );
  });

  await act(async () => {
    container.querySelector<HTMLButtonElement>(".library-folder-trigger")?.click();
  });

  expect(
    [...container.querySelectorAll<HTMLElement>(".library-folder-row")].map(
      (row) => row.dataset.folderCategory,
    ),
  ).toEqual(["video", "audio", "image", "ui"]);

  await act(async () => {
    container
      .querySelector<HTMLButtonElement>(
        '.library-folder-row[data-folder-category="ui"] .library-folder-action.is-clear',
      )
      ?.click();
  });
  expect(onClear).toHaveBeenCalledWith("ui");
});
