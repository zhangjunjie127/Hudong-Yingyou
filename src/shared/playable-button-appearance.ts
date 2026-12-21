import type { NodeGraph, PlayableNode } from "./playable-nodes.js";
import { playableHtmlStartTags } from "./playable-source-locations.js";
import { effectVariables } from "./playable-text-effects.js";
import {
  PLAYABLE_TEXT_COLOR,
  PLAYABLE_TEXT_SIZE,
  PLAYABLE_TEXT_STROKE,
  PLAYABLE_TEXT_STROKE_COLOR,
  setPlayableElementStyles,
} from "./playable-move.js";
import {
  isPlayableMenuButtonAction,
  PLAYABLE_MOTION_ATTRIBUTES,
  setPlayableElementAttributes,
} from "./playable-motion.js";
import {
  offsetOf,
  parsePlayableSourceLocation,
} from "./playable-text-edit.js";

const BUTTON_STYLE_PROPERTIES = [
  "background",
  "background-color",
  "border",
  "border-radius",
  "box-shadow",
  "text-shadow",
  "color",
  "font",
  "font-family",
  "font-size",
  PLAYABLE_TEXT_SIZE,
  PLAYABLE_TEXT_COLOR,
  PLAYABLE_TEXT_STROKE,
  PLAYABLE_TEXT_STROKE_COLOR,
  ...Object.values(effectVariables),
  "scale",
  "font-weight",
  "font-style",
  "font-variant",
  "line-height",
  "letter-spacing",
  "text-decoration",
  "text-transform",
  "width",
  "height",
  "min-width",
  "min-height",
  "padding",
  "aspect-ratio",
  "opacity",
] as const;

const BUTTON_APPEARANCE_ATTRIBUTES = [
  "data-putenggame-system-art",
  "data-putenggame-system-art-opaque",
  PLAYABLE_MOTION_ATTRIBUTES.buttonShape,
  PLAYABLE_MOTION_ATTRIBUTES.buttonTheme,
  PLAYABLE_MOTION_ATTRIBUTES.buttonVariant,
  PLAYABLE_MOTION_ATTRIBUTES.asset,
  PLAYABLE_MOTION_ATTRIBUTES.pressedAsset,
  PLAYABLE_MOTION_ATTRIBUTES.assetScale,
  PLAYABLE_MOTION_ATTRIBUTES.assetScaleX,
  PLAYABLE_MOTION_ATTRIBUTES.assetScaleY,
] as const;

export interface ButtonAppearanceSummary {
  matchedButtons: number;
  updatedButtons: number;
}

export interface AppliedButtonAppearance extends ButtonAppearanceSummary {
  graph: NodeGraph;
  sources: Record<string, string>;
  before: Record<string, string>;
}

function buttonAppearanceGroup(node: PlayableNode, attributes: Record<string, string>) {
  // Continue loads a save directly, unlike Start and Story map which emit signals.
  const action = attributes[PLAYABLE_MOTION_ATTRIBUTES.buttonAction];
  if (isPlayableMenuButtonAction(action)) return "menu";
  const signal = attributes["data-signal"];
  return signal && node.signals.some((candidate) => candidate.id === signal)
    ? "option"
    : "click";
}

/** Copies presentation only, keeping each target's action, position and exits. */
export function applyPlayableButtonAppearance(
  graph: NodeGraph,
  sourceNodeId: string,
  source: string,
  sourceLocationValue: string,
  sourceHtmlByPath: Readonly<Record<string, string>>,
): AppliedButtonAppearance | undefined {
  const sourceNode = graph.nodes.find((node) => node.id === sourceNodeId);
  const sourceLocation = parsePlayableSourceLocation(sourceLocationValue);
  if (
    !sourceNode ||
    !sourceLocation ||
    sourceLocation.file !== source ||
    sourceNode.source.html !== source ||
    sourceHtmlByPath[source] === undefined
  )
    return undefined;

  const sourceHtml = sourceHtmlByPath[source]!;
  const selectedOffset = offsetOf(
    sourceHtml,
    sourceLocation.line,
    sourceLocation.column,
  );
  const selectedTag = selectedOffset === undefined
    ? undefined
    : [...playableHtmlStartTags(sourceHtml)].find(
        (entry) => entry.open === selectedOffset,
      );
  if (
    !selectedTag ||
    !/^button(?:\s|\/?>)/i.test(selectedTag.tag.slice(1))
  )
    return undefined;

  const selectedAttributes = readAttributes(selectedTag.tag);
  const group = buttonAppearanceGroup(sourceNode, selectedAttributes);
  const selectedStyle = readStyle(selectedAttributes.style ?? "");
  const baseAttributes = BUTTON_APPEARANCE_ATTRIBUTES;
  const swipeAttributes = [PLAYABLE_MOTION_ATTRIBUTES.swipeAsset, PLAYABLE_MOTION_ATTRIBUTES.swipeThumbAsset];
  const baseArt = [PLAYABLE_MOTION_ATTRIBUTES.asset, PLAYABLE_MOTION_ATTRIBUTES.pressedAsset];
  const sources: Record<string, string> = {};
  const before: Record<string, string> = {};
  let nextGraph = graph;
  let matchedButtons = 0;
  let updatedButtons = 0;

  for (const node of graph.nodes) {
    const original = sourceHtmlByPath[node.source.html];
    if (original === undefined) continue;
    const targets = [...playableHtmlStartTags(original)]
      .filter(({ tag }) => /^button(?:\s|\/?>)/i.test(tag.slice(1)))
      .filter(({ open }) => node.id !== sourceNodeId || open !== selectedOffset)
      .filter(({ tag }) => buttonAppearanceGroup(node, readAttributes(tag)) === group)
      .map(({ open, tag }) => ({
        attributes: readAttributes(tag),
        line: original.slice(0, open).split("\n").length,
        column: open - original.lastIndexOf("\n", open - 1),
      }))
      .sort((first, second) =>
        second.line - first.line || second.column - first.column,
      );
    if (!targets.length) continue;

    matchedButtons += targets.length;
    let html = original;
    const missingAssetIds = new Set<string>();
    for (const location of targets) {
      const layeredSwipe =
        selectedAttributes[PLAYABLE_MOTION_ATTRIBUTES.kind] === "swipe-button" &&
        location.attributes[PLAYABLE_MOTION_ATTRIBUTES.kind] === "swipe-button";
      const keys = layeredSwipe ? [...baseAttributes, ...swipeAttributes] : baseAttributes;
      const attributeValues = Object.fromEntries(keys.map((k) => [k, selectedAttributes[k]]));
      const assets = layeredSwipe ? [...baseArt, ...swipeAttributes] : baseArt;
      let missing = false;
      for (const key of assets) {
        const id = selectedAttributes[key];
        if (id && graph.assets[id] && !node.assets.includes(id)) {
          missingAssetIds.add(id);
          missing = true;
        }
      }
      const otherStyle = readStyle(location.attributes.style ?? "");
      if (keys.every((k) => selectedAttributes[k] === location.attributes[k]) &&
          BUTTON_STYLE_PROPERTIES.every((k) => selectedStyle[k] === otherStyle[k])) {
        if (missing) updatedButtons++;
        continue;
      }
      let updated = setPlayableElementAttributes(
        html,
        location,
        "button",
        attributeValues,
      );
      if (updated === undefined) return undefined;
      html = updated;
      updated = setPlayableElementStyles(
        html,
        location,
        "button",
        selectedStyle,
      );
      if (updated === undefined) return undefined;
      html = updated;
      updatedButtons += 1;
    }
    if (html !== original) {
      sources[node.source.html] = html;
      before[node.source.html] = original;
    }
    if (missingAssetIds.size) {
      nextGraph = {
        ...nextGraph,
        nodes: nextGraph.nodes.map((candidate) =>
          candidate.id === node.id
            ? {
                ...candidate,
                  assets: [...candidate.assets, ...missingAssetIds],
              }
            : candidate,
        ),
      };
    }
  }

  return {
    graph: nextGraph,
    sources,
    before,
    matchedButtons,
    updatedButtons,
  };
}

function readAttributes(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const expression =
    /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = expression.exec(tag.slice(1)))) {
    const name = match[1]!.toLowerCase();
    if (name === "button" || name.endsWith("/")) continue;
    attributes[name] = decodeAttribute(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attributes;
}

function readStyle(value: string): Record<string, string | undefined> {
  const declarations = new Map<string, string>();
  for (const declaration of value.split(";")) {
    const colon = declaration.indexOf(":");
    if (colon < 1) continue;
    declarations.set(
      declaration.slice(0, colon).trim().toLowerCase(),
      declaration.slice(colon + 1).trim(),
    );
  }
  return Object.fromEntries(
    BUTTON_STYLE_PROPERTIES.map((property) => [property, declarations.get(property)]),
  );
}

function decodeAttribute(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}
