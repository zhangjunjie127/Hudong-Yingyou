import { Errors } from "typebox/schema";
import { PLAYABLE_GRAPH_SCHEMA } from "./playable-graph-schema.js";
import { isJsonObject } from "./playable-state.js";
import type { NodeGraph, NodeSource, PlayableSignal } from "./playable-nodes.js";

export type NodeGraphValidationMode = "draft" | "export";

export interface NodeGraphValidationIssue {
  code:
    | "schema"
    | "duplicate-id"
    | "missing-node"
    | "missing-signal"
    | "duplicate-route"
    | "missing-asset"
    | "invalid-settings-button-asset"
    | "invalid-return-button-asset"
    | "missing-file"
    | "file-list-required"
    | "unconnected-signal"
    | "invalid-state"
    | "unknown-variable";
  path: string;
  message: string;
}

export type NodeGraphValidationOptions =
  | { mode?: "draft"; availableFiles?: ReadonlySet<string> }
  | { mode: "export"; availableFiles: ReadonlySet<string> };

export interface NodeGraphValidationResult {
  ok: boolean;
  issues: NodeGraphValidationIssue[];
}

export function isNodeGraph(value: unknown): value is NodeGraph {
  return validateNodeGraph(value).ok;
}

export function validateNodeGraph(
  value: unknown,
  options: NodeGraphValidationOptions = {},
): NodeGraphValidationResult {
  const normalizedValue = removeRetiredPlayableGraphSettings(value);
  const [valid, schemaErrors] = Errors(PLAYABLE_GRAPH_SCHEMA, normalizedValue);
  if (!valid) {
    return {
      ok: false,
      issues: schemaErrors.flatMap((error) => {
        if (error.keyword === "additionalProperties") {
          return error.params.additionalProperties.map((property) => ({
            code: "schema" as const,
            path: `${error.instancePath}/${pointer(property)}`,
            message: `Unexpected property "${property}".`,
          }));
        }
        return [
          {
            code: "schema" as const,
            path: error.instancePath || "/",
            message: error.message,
          },
        ];
      }),
    };
  }

  const graph = normalizedValue as NodeGraph;
  const issues: NodeGraphValidationIssue[] = [];
  if (options.mode === "export" && !options.availableFiles) {
    issue(
      issues,
      "file-list-required",
      "/",
      "Export validation requires the complete set of available workspace files.",
    );
  }
  const nodes = uniqueIndex(graph.nodes, (node) => node.id, "/nodes", issues);
  uniqueIndex(graph.edges, (edge) => edge.id, "/edges", issues);

  if (!isJsonObject(graph.initialState)) {
    issue(
      issues,
      "invalid-state",
      "/initialState",
      "initialState must be a JSON-serializable object.",
    );
  }
  for (const name of Object.keys(graph.variables ?? {})) {
    if (!isJsonObject(graph.initialState) || !Object.hasOwn(graph.initialState, name)) {
      issue(
        issues,
        "unknown-variable",
        `/variables/${name.replaceAll("~", "~0").replaceAll("/", "~1")}`,
        `Variable "${name}" is described but has no starting value in initialState.`,
      );
    }
  }
  // An empty project is a valid draft, but there is nothing to export.
  if (!graph.nodes.length) {
    if (options.mode === "export") {
      issue(issues, "missing-node", "/nodes", "The project has no Scenes. Add a Scene before exporting.");
    }
  } else if (!nodes.has(graph.entryNodeId)) {
    issue(
      issues,
      "missing-node",
      "/entryNodeId",
      `Entry Node "${graph.entryNodeId}" does not exist.`,
    );
  }

  const signalKeys = new Set<string>();
  /** Signal IDs by Node. */
  const sources = new Map<string, Map<string, PlayableSignal>>();
  for (const [nodeIndex, node] of graph.nodes.entries()) {
    const signals = uniqueIndex(
      node.signals,
      (signal) => signal.id,
      `/nodes/${nodeIndex}/signals`,
      issues,
    );
    if (!sources.has(node.id)) sources.set(node.id, signals);
    for (const signal of signals.keys())
      signalKeys.add(routeKey(node.id, signal));
    validateAssetDependencies(
      node.assets,
      `/nodes/${nodeIndex}/assets`,
      `Node "${node.id}"`,
      graph,
      issues,
    );
    validateSourceFiles(
      node.source,
      `/nodes/${nodeIndex}/source`,
      options.availableFiles,
      issues,
    );
  }

  for (const [assetId, asset] of Object.entries(graph.assets)) {
    if (
      asset.source.kind === "workspace" &&
      options.availableFiles &&
      !options.availableFiles.has(asset.source.path)
    ) {
      issue(
        issues,
        "missing-file",
        `/assets/${pointer(assetId)}/source/path`,
        `Asset "${assetId}" references missing file "${asset.source.path}".`,
      );
    }
  }
  if (graph.settingsButton?.iconAssetId) {
    const icon = graph.assets[graph.settingsButton.iconAssetId];
    if (!icon || icon.type !== "image") {
      issue(
        issues,
        "invalid-settings-button-asset",
        "/settingsButton/iconAssetId",
        `Settings button Asset "${graph.settingsButton.iconAssetId}" must reference an image in graph.assets.`,
      );
    }
  }
  if (graph.returnButton?.iconAssetId) {
    const icon = graph.assets[graph.returnButton.iconAssetId];
    if (!icon || icon.type !== "image") {
      issue(
        issues,
        "invalid-return-button-asset",
        "/returnButton/iconAssetId",
        `Return button Asset "${graph.returnButton.iconAssetId}" must reference an image in graph.assets.`,
      );
    }
  }
  const routedSignals = new Set<string>();
  for (const [edgeIndex, edge] of graph.edges.entries()) {
    const sourceSignals = sources.get(edge.source.nodeId);
    if (!sourceSignals) {
      issue(
        issues,
        "missing-node",
        `/edges/${edgeIndex}/source/nodeId`,
        `Edge "${edge.id}" references missing source Node "${edge.source.nodeId}".`,
      );
    } else if (!sourceSignals.has(edge.source.signal)) {
      issue(
        issues,
        "missing-signal",
        `/edges/${edgeIndex}/source/signal`,
        `Edge "${edge.id}" references undeclared Signal "${edge.source.signal}" on Node "${edge.source.nodeId}".`,
      );
    }
    if (!nodes.has(edge.targetNodeId)) {
      issue(
        issues,
        "missing-node",
        `/edges/${edgeIndex}/targetNodeId`,
        `Edge "${edge.id}" targets missing Node "${edge.targetNodeId}".`,
      );
    }
    const key = routeKey(edge.source.nodeId, edge.source.signal);
    if (routedSignals.has(key)) {
      issue(
        issues,
        "duplicate-route",
        `/edges/${edgeIndex}/source`,
        `Signal "${edge.source.nodeId}.${edge.source.signal}" has more than one Edge.`,
      );
    }
    routedSignals.add(key);
  }

  // A navigation Exit that goes nowhere can show disabled, as a Main menu's
  // Story map entry does without a Story map; a story Exit cannot.
  if (options.mode === "export") {
    for (const key of signalKeys) {
      const [nodeId, signal] = splitRouteKey(key);
      if (sources.get(nodeId)?.get(signal)?.role === "navigation") continue;
      if (!routedSignals.has(key)) {
        issue(
          issues,
          "unconnected-signal",
          `/nodes/${graph.nodes.findIndex((node) => node.id === nodeId)}/signals`,
          `Signal "${nodeId}.${signal}" must be connected before exporting.`,
        );
      }
    }
  }

  return { ok: issues.length === 0, issues };
}

/** Drops a setting removed from the graph contract while reading older projects. */
export function removeRetiredPlayableGraphSettings(value: unknown): unknown {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !Object.hasOwn(value, "buttonSoundAssetId")
  )
    return value;
  const graph = { ...value } as Record<string, unknown>;
  const soundAssetId = graph.buttonSoundAssetId;
  delete graph.buttonSoundAssetId;
  if (
    typeof soundAssetId === "string" &&
    graph.assets !== null &&
    typeof graph.assets === "object" &&
    !Array.isArray(graph.assets)
  ) {
    const isReferencedByNode =
      Array.isArray(graph.nodes) &&
      graph.nodes.some(
        (node) =>
          node !== null &&
          typeof node === "object" &&
          Array.isArray((node as Record<string, unknown>).assets) &&
          ((node as Record<string, unknown>).assets as unknown[]).includes(
            soundAssetId,
          ),
      );
    const isReferencedByPlayerButton = [graph.settingsButton, graph.returnButton].some(
      (button) =>
        button !== null &&
        typeof button === "object" &&
        (button as Record<string, unknown>).iconAssetId === soundAssetId,
    );
    if (!isReferencedByNode && !isReferencedByPlayerButton) {
      const assets = { ...(graph.assets as Record<string, unknown>) };
      delete assets[soundAssetId];
      graph.assets = assets;
    }
  }
  return graph;
}

function uniqueIndex<T>(
  items: readonly T[],
  id: (item: T) => string,
  path: string,
  issues: NodeGraphValidationIssue[],
): Map<string, T> {
  const result = new Map<string, T>();
  for (const [index, item] of items.entries()) {
    const value = id(item);
    if (result.has(value))
      issue(
        issues,
        "duplicate-id",
        `${path}/${index}/id`,
        `ID "${value}" is duplicated in this scope.`,
      );
    else result.set(value, item);
  }
  return result;
}

function validateAssetDependencies(
  assetIds: readonly string[],
  path: string,
  owner: string,
  graph: NodeGraph,
  issues: NodeGraphValidationIssue[],
): void {
  for (const [index, assetId] of assetIds.entries()) {
    if (!Object.hasOwn(graph.assets, assetId))
      issue(
        issues,
        "missing-asset",
        `${path}/${index}`,
        `${owner} references missing Asset "${assetId}".`,
      );
  }
}

function validateSourceFiles(
  source: NodeSource,
  path: string,
  files: ReadonlySet<string> | undefined,
  issues: NodeGraphValidationIssue[],
): void {
  if (!files) return;
  for (const [name, sourcePath] of Object.entries(source)) {
    if (!files.has(sourcePath))
      issue(
        issues,
        "missing-file",
        `${path}/${name}`,
        `Source file "${sourcePath}" does not exist.`,
      );
  }
}

function issue(
  issues: NodeGraphValidationIssue[],
  code: NodeGraphValidationIssue["code"],
  path: string,
  message: string,
): void {
  issues.push({ code, path, message });
}

function pointer(value: string): string {
  return value.replaceAll("~", "~0").replaceAll("/", "~1");
}

function routeKey(nodeId: string, signal: string): string {
  return `${nodeId}\u0000${signal}`;
}

function splitRouteKey(key: string): [string, string] {
  const separator = key.indexOf("\u0000");
  return [key.slice(0, separator), key.slice(separator + 1)];
}
