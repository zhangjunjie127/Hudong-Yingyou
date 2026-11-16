// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { PanelResizeHandle } from "../src/renderer/panel-resize-handle.js";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

it("supports horizontal dragging, keyboard movement, and reset", async () => {
  const onChange = vi.fn();
  const onReset = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(
      <PanelResizeHandle
        label="Resize scene editor sections"
        orientation="horizontal"
        value={300}
        minimum={200}
        maximum={500}
        onChange={onChange}
        onReset={onReset}
      />,
    );
  });

  const handle = host.querySelector<HTMLElement>('[role="separator"]')!;
  expect(handle.getAttribute("aria-orientation")).toBe("horizontal");
  expect(handle.classList.contains("is-horizontal")).toBe(true);

  let captured = false;
  handle.setPointerCapture = () => {
    captured = true;
  };
  handle.hasPointerCapture = () => captured;
  handle.releasePointerCapture = () => {
    captured = false;
  };

  await act(async () =>
    handle.dispatchEvent(
      new PointerEvent("pointerdown", {
        isPrimary: true,
        button: 0,
        clientY: 100,
        pointerId: 1,
        bubbles: true,
      }),
    ),
  );
  await act(async () =>
    handle.dispatchEvent(
      new PointerEvent("pointermove", {
        clientY: 150,
        pointerId: 1,
        bubbles: true,
      }),
    ),
  );
  expect(onChange).toHaveBeenLastCalledWith(350);

  await act(async () =>
    handle.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
    ),
  );
  expect(onChange).toHaveBeenLastCalledWith(284);

  await act(async () =>
    handle.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })),
  );
  expect(onReset).toHaveBeenCalledTimes(1);
});
