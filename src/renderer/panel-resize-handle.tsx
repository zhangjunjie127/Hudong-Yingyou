import { useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Pointer capture keeps pane drags working over canvases and embedded previews. */
export function PanelResizeHandle({
  label,
  className = "",
  value,
  minimum,
  maximum,
  reversed = false,
  orientation = "vertical",
  onChange,
  onReset,
}: {
  label: string;
  className?: string;
  value: number;
  minimum: number;
  maximum: number;
  reversed?: boolean;
  orientation?: "vertical" | "horizontal";
  onChange: (width: number) => void;
  onReset: () => void;
}) {
  const drag = useRef<{
    x: number;
    y: number;
    value: number;
  } | null>(null);
  const [resizing, setResizing] = useState(false);
  const isHorizontal = orientation === "horizontal";
  const clamp = (width: number) =>
    Math.round(Math.max(minimum, Math.min(maximum, width)));
  const finish = () => {
    drag.current = null;
    setResizing(false);
  };

  return (
    <>
      <div
        className={`panel-resize-handle${isHorizontal ? " is-horizontal" : ""} ${className}${resizing ? " is-resizing" : ""}`}
        role="separator"
        aria-label={label}
        aria-orientation={orientation}
        aria-valuemin={minimum}
        aria-valuemax={maximum}
        aria-valuenow={Math.round(value)}
        tabIndex={0}
        title={label}
        onDoubleClick={onReset}
        onKeyDown={(event) => {
          const decreaseKey = isHorizontal ? "ArrowUp" : "ArrowLeft";
          const increaseKey = isHorizontal ? "ArrowDown" : "ArrowRight";
          if (event.key !== decreaseKey && event.key !== increaseKey) return;
          event.preventDefault();
          const direction =
            (event.key === increaseKey ? 1 : -1) * (reversed ? -1 : 1);
          onChange(clamp(value + direction * 16));
        }}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, value };
          setResizing(true);
        }}
        onPointerMove={(event) => {
          if (
            !drag.current ||
            !event.currentTarget.hasPointerCapture(event.pointerId)
          )
            return;
          const delta = isHorizontal
            ? event.clientY - drag.current.y
            : event.clientX - drag.current.x;
          onChange(
            clamp(drag.current.value + delta * (reversed ? -1 : 1)),
          );
        }}
        onPointerUp={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          finish();
        }}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
      />
      {resizing
        ? createPortal(
            <div className="workspace-resize-shield" />,
            document.body,
          )
        : null}
    </>
  );
}
