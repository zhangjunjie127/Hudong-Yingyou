import { useEffect, useRef, type RefObject } from "react";
import type { PromptContext, PromptImage, PromptReference } from "../shared/contracts.js";
import type { NodeGraph } from "../shared/playable-nodes.js";
import type { PlayablePickResult } from "../shared/playable-picker.js";
import { playableAssetContext, playableElementContext, playableNodeContext, playableNodeReferences } from "../shared/playable-chat-context.js";
import type { ChatContextChip } from "./chat-reference.js";
import { captureElementImage } from "./page-capture.js";

/** Screenshots sent with picks stay small; they only show where things are. */
const ELEMENT_SCREENSHOT_WIDTH = 960;
const MARK_COLOR = "#ff5a1f";
const MEDIA_KEY = "media:";

/** An image or video added from the preview and declared on the Node, waiting for the message that places it. */
export interface PlayableMediaAttachment {
  assetId: string;
  name: string;
  type: "image" | "video";
}

/** Something the next chat message carries besides the open Node. */
export interface PlayableChatAttachment {
  chip: ChatContextChip;
  context: PromptContext;
}

/**
 * What the Playable editor contributes to the next chat message: the Node
 * (Scene) open in its Workbench, the elements picked in that preview,
 * and media added from it.
 */
export interface PlayableChatState {
  surface?: {
    /** Identifies the Node, so a removed chip comes back for another one. */
    key: string;
    chip: ChatContextChip;
    context: PromptContext;
    references: PromptReference[];
  };
  attachments: PlayableChatAttachment[];
  /** A screenshot of the preview with the picks outlined. */
  capture: () => Promise<PromptImage | undefined>;
  removeAttachment: (key: string) => void;
  clearAttachments: () => void;
}

/** Picks are told apart by where they came from. */
export function playablePickKey(pick: PlayablePickResult): string {
  return `pick:${pick.nodeId}:${pick.source ?? ""}:${pick.cssPath}:${pick.part ?? ""}:${pick.partId ?? ""}`;
}

/**
 * Reports what an open Workbench adds to the next chat message, and nothing
 * once it closes. `stage` holds the preview whose frame is captured.
 */
export function usePlayableChatReport({ graph, nodeId, picks, media, onRemovePick, onClearPicks, onRemoveMedia, onClearMedia, stage, onChange }: {
  graph: NodeGraph;
  nodeId: string;
  picks: readonly PlayablePickResult[];
  media: readonly PlayableMediaAttachment[];
  onRemovePick: (key: string) => void;
  onClearPicks: () => void;
  onRemoveMedia: (assetId: string) => void;
  onClearMedia: () => void;
  stage: RefObject<HTMLElement | null>;
  onChange?: (state: PlayableChatState | undefined) => void;
}): void {
  const handlers = useRef({ onRemovePick, onClearPicks, onRemoveMedia, onClearMedia });
  handlers.current = { onRemovePick, onClearPicks, onRemoveMedia, onClearMedia };

  useEffect(() => {
    if (!onChange) return;
    const context = playableNodeContext(graph, nodeId);
    const attachments: PlayableChatAttachment[] = picks.map((pick) => {
      const elementContext = playableElementContext(pick);
      return {
        chip: { key: playablePickKey(pick), kind: "playable-element", label: elementContext.label, detail: pick.source ?? pick.cssPath },
        context: elementContext,
      };
    });
    for (const item of media) {
      const assetContext = playableAssetContext(nodeId, item.assetId, item);
      attachments.push({ chip: { key: `${MEDIA_KEY}${item.assetId}`, kind: "playable-asset", label: item.name, detail: item.type }, context: assetContext });
    }
    onChange({
      ...(context ? {
        surface: {
          key: `node:${nodeId}`,
          chip: { key: `node:${nodeId}`, kind: "playable-node", label: context.label, detail: "Scene" },
          context,
          references: playableNodeReferences(graph, nodeId),
        },
      } : {}),
      attachments,
      capture: async () => {
        if (!picks.length) return undefined;
        const frame = stage.current?.querySelector(".playable-player-frame");
        return frame ? capturePlayablePreview(frame, graph.viewport, picks.map((pick) => pick.box)) : undefined;
      },
      removeAttachment: (key) => {
        if (key.startsWith(MEDIA_KEY)) handlers.current.onRemoveMedia(key.slice(MEDIA_KEY.length));
        else handlers.current.onRemovePick(key);
      },
      clearAttachments: () => {
        handlers.current.onClearPicks();
        handlers.current.onClearMedia();
      },
    });
  }, [graph, nodeId, picks, media, onChange]);

  useEffect(() => () => onChange?.(undefined), [onChange]);
}

/**
 * Captures a preview frame with selected boxes outlined in viewport pixels.
 * Returns undefined when the window cannot be captured.
 */
export async function capturePlayablePreview(
  frame: Element,
  viewport: { width: number; height: number },
  boxes: readonly { x: number; y: number; width: number; height: number }[],
): Promise<PromptImage | undefined> {
  // Hide preview controls while capturing the frame.
  const preview = frame.closest(".story-workbench-preview");
  preview?.classList.add("is-capturing");
  await nextPaint();
  const image = await captureElementImage(frame, ELEMENT_SCREENSHOT_WIDTH, (context, width, height) => {
    const scaleX = width / viewport.width;
    const scaleY = height / viewport.height;
    const lineWidth = Math.max(2, Math.round(width / 320));
    context.strokeStyle = MARK_COLOR;
    context.lineWidth = lineWidth;
    for (const box of boxes) {
      context.strokeRect(
        box.x * scaleX - lineWidth / 2,
        box.y * scaleY - lineWidth / 2,
        box.width * scaleX + lineWidth,
        box.height * scaleY + lineWidth,
      );
    }
  }).finally(() => preview?.classList.remove("is-capturing"));
  if (!image) return undefined;
  return { name: "picked-element.webp", mediaType: "image/webp", data: await blobBase64(image) };
}

/** Waits for a paint, or a short while when the window is hidden and does not paint. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    const timeout = setTimeout(resolve, 100);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      clearTimeout(timeout);
      resolve();
    }));
  });
}

async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}
