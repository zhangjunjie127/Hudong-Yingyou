import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  removeRetiredPlayableGraphSettings,
  validateNodeGraph,
  type NodeGraphValidationMode,
} from "../shared/playable-graph-validation.js";
import type { NodeGraph } from "../shared/playable-nodes.js";
import type { NodePlayerDefinition } from "../shared/playable-player-protocol.js";
import { compileNodeGraph, compilePreviewSurface, NodeCompilerError } from "./playable-compiler.js";
import type { PlayableProjectValidationResult } from "../shared/playable-editor.js";
import { listWorkspaceFiles, resolveWorkspaceEntry } from "./workspace.js";

export async function buildPlayableProject(
  workspacePath: string,
  mode: NodeGraphValidationMode = "draft",
): Promise<NodePlayerDefinition | undefined> {
  const validation = await validatePlayableProject(workspacePath, mode);
  if (validation.missing) return undefined;
  if (!validation.ok || !validation.definition) {
    const issue = validation.issues[0]!;
    throw new Error(`${issue.path}: ${issue.message}`);
  }
  return validation.definition;
}

export class PlayablePreviewNodeNotFoundError extends Error {}

/** Preserve routes, variables and story map metadata, but only build the Scene the workbench can mount. */
export async function buildPlayableNodePreview(
  workspacePath: string,
  nodeId: string,
): Promise<NodePlayerDefinition | undefined> {
  const loaded = await readPlayableGraph(workspacePath);
  if ("error" in loaded) {
    if (loaded.error.missing) return undefined;
    throw new Error(loaded.error.issues[0]!.message);
  }
  const { graph } = loaded;
  const validation = validateNodeGraph(graph);
  if (!validation.ok) {
    const issue = validation.issues[0]!;
    throw new Error(`${issue.path}: ${issue.message}`);
  }
  const node = graph.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) throw new PlayablePreviewNodeNotFoundError(`Scene "${nodeId}" not found.`);
  const surface = await compilePreviewSurface(workspacePath, node);
  return {
    version: 1,
    graph,
    compiled: { version: 1, nodes: { [node.id]: surface } },
    graphSignature: nodeGraphSignature(graph),
  };
}

async function readPlayableGraph(
  workspacePath: string,
): Promise<{ graph: NodeGraph } | { error: PlayableProjectValidationResult }> {
  let source: string;
  try {
    const { absolutePath } = await resolveWorkspaceEntry(workspacePath, "graph.json");
    source = await readFile(absolutePath, "utf8");
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") {
      return {
        error: {
          ok: false,
          missing: true,
          issues: [{ phase: "graph", code: "missing-graph", path: "/", message: "graph.json is missing." }],
        },
      };
    }
    throw cause;
  }

  try {
    return { graph: removeRetiredPlayableGraphSettings(JSON.parse(source) as unknown) as NodeGraph };
  } catch {
    return {
      error: {
        ok: false,
        issues: [{ phase: "graph", code: "invalid-json", path: "/", message: "graph.json is not valid JSON." }],
      },
    };
  }
}

export async function validatePlayableProject(
  workspacePath: string,
  mode: NodeGraphValidationMode = "draft",
  options: { previewUnconnected?: true } = {},
): Promise<PlayableProjectValidationResult> {
  const loaded = await readPlayableGraph(workspacePath);
  if ("error" in loaded) return loaded.error;
  const { graph } = loaded;
  const files = new Set(
    (await listWorkspaceFiles(workspacePath))
      .filter((file) => !file.directory)
      .map((file) => file.path),
  );
  const graphValidation = validateNodeGraph(graph, {
    mode,
    availableFiles: files,
  });
  // A preview package may keep unfinished story exits. Still use the export
  // compiler and all other publish checks; never invent routes in the graph.
  const issues = graphValidation.issues.filter((issue) =>
    !(mode === "export" && options.previewUnconnected && issue.code === "unconnected-signal"));
  if (issues.length) return {
    ok: false,
    issues: issues.map((issue) => ({ ...issue, phase: "graph" })),
  };
  let compiled;
  try {
    compiled = await compileNodeGraph(workspacePath, graph, {
      minify: mode === "export",
      sourcemap: mode === "draft",
      sourceLocations: mode === "draft",
    });
  } catch (cause) {
    if (!(cause instanceof NodeCompilerError)) throw cause;
    return {
      ok: false,
      issues: [{
        phase: "compiler",
        code: cause.code,
        path: cause.surfaceId ? `/surfaces/${escapePointer(cause.surfaceId)}` : "/",
        message: cause.message,
        ...(cause.surfaceId ? { surfaceId: cause.surfaceId } : {}),
      }],
    };
  }
  return { ok: true, issues: [], definition: { version: 1, graph, compiled, graphSignature: nodeGraphSignature(graph) } };
}

// Saves are keyed to the graph, so a code-only edit keeps the playtest save.
export function nodeGraphSignature(graph: NodeGraph): string {
  return createHash("sha256").update(JSON.stringify(graph)).digest("hex");
}

function escapePointer(value: string): string {
  return value.replaceAll("~", "~0").replaceAll("/", "~1");
}
