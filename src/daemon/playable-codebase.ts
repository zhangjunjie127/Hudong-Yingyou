import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, realpath, rename, rm, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { EDITOR_LAYOUT_SCHEMA } from "../shared/editor-layout-schema.js";
import { PLAYABLE_GRAPH_SCHEMA } from "../shared/playable-graph-schema.js";
import {
  removeRetiredPlayableGraphSettings,
  validateNodeGraph,
} from "../shared/playable-graph-validation.js";
import { clearPlayableBackdropLoopSetting } from "../shared/playable-backdrop.js";
import { stripRemovedButtonEffectAttributesFromHtml } from "../shared/playable-motion.js";
import {
  fitPlayableLayout,
  isNodeEditorLayout,
  playableLayoutMatchesGraph,
  type NodeCodebase,
  type NodeCodebaseDetail,
  type NodeCodebaseUpdate,
  type NodeEditorLayout,
} from "../shared/playable-codebase.js";
import type { NodeGraph } from "../shared/playable-nodes.js";
import { blankSource } from "./playable-presets.js";
import { PLAYABLE_PROJECT_STYLE_FILES, removeLegacyBackdropOverlay } from "./playable-style.js";
import { listWorkspaceFiles, readWorkspaceFile } from "./workspace.js";

const GRAPH_FILE = "graph.json";
const LAYOUT_FILE = "editor/layout.json";
const GRAPH_SCHEMA_FILE = "schemas/graph.schema.json";
const LAYOUT_SCHEMA_FILE = "schemas/editor-layout.schema.json";
const PROJECT_STYLE_FILES = Object.keys(PLAYABLE_PROJECT_STYLE_FILES);
const PROJECT_STYLE_MIGRATION_FILE = "schemas/project-style.version.json";
const PROJECT_STYLE_MIGRATION_VERSION = 6;
const PROJECT_STYLE_MIGRATION_CONTENT = jsonText({ version: PROJECT_STYLE_MIGRATION_VERSION });
const codebaseOperations = new Map<string, Promise<void>>();

export class NodeCodebaseError extends Error {
  override readonly name: string = "NodeCodebaseError";
}

/** The files changed since the revision an update was made from. */
export class NodeCodebaseConflictError extends NodeCodebaseError {
  override readonly name = "NodeCodebaseConflictError";
}

const AGENT_INSTRUCTIONS = `# Playable Nodes Project

This workspace is the source of truth for an PutengGame Playable Nodes project.

- \`graph.json\` declares the viewport, initial State, Assets, Nodes, Signals, and navigation edges.
- Every Node follows the same protocol. Its HTML, CSS, and JavaScript are ordinary source files referenced by \`node.source\`.
- Node JavaScript exports \`mount(context)\`. Render into \`context.root\` and optionally return a cleanup function.
- Emit only Signals declared by the current Node: \`context.navigation.emit(signalId)\`. Signals describe outcomes; they do not name target Nodes. For a failed interaction or timeout, use \`context.navigation.fail(signalId)\`; the Scene's “continue without input” setting can then suppress that failure Exit. Use \`emit()\` for success and other intentional outcomes.
- Read and update authoritative project State through \`context.state\`. Do not keep navigation-critical state only in the DOM.
- A top-level State key is a Variable: something that crosses Nodes or belongs in the save, such as \`trust\` or an \`inventory\` list. Progress inside one Node stays in that Node's code, and content such as item definitions goes in \`shared/\` modules.
- When you add a Variable, give it a starting value in \`initialState\` and a one-line description in \`variables\`, such as \`"trust": "How much the guard trusts the player"\`. The user sees them read-only in Project → Variables.
- To branch on progress, read State in the Node and emit a different Signal for each outcome. Give each such Signal a \`when\`: one short sentence saying when it is taken, such as \`"if trust is 3 or more"\` or \`"needs the brass key"\`. The canvas shows it on the Exit.
- \`variables\` and \`when\` are display only; the Node's code decides. Update them in the same change whenever that logic changes, and remove a description when you remove its Variable.
- Every Node must show something sensible with the initial State, because the editor previews each Node from a new game.
- A Node may use only Assets listed in its \`assets\` array. Resolve them with \`context.assets.url(assetId)\`.
- When using an image as button artwork, preserve its original aspect ratio and show the full image with \`object-fit: contain\` or \`background-size: contain\`. Do not stretch it with \`100% 100%\` or crop it with \`cover\` unless the author explicitly asks.
- Build every screen with the Project Style in \`shared/style/\`: import \`shared/style/components.css\` from a Node's CSS and use its tokens and classes. Add a token or component there instead of hard-coding values in a Node, and restyle the game by changing \`shared/style/\` first.
- A Node's background is one \`<div class="backdrop" data-media="backdrop" data-asset="ID" data-type="video|image">\` inside a \`.has-backdrop\` container. The author sets \`data-asset\` and \`data-type\` from the editor, so keep exactly one such element in the Node's HTML and never replace it; to change the background, change those two attributes. Background videos play once and stop on their last frame. \`showBackdrop(context)\` from \`shared/style/components.js\` shows it, and returns \`{ video, cleanup }\`.
- playScene(context, { signal }) from the same file shows the background and chooses its automatic advance behavior from the media and Scene controls. A video advances on ended only when the Scene has no interactive controls; an image or empty background advances on a Scene click only when the Scene has no interactive controls. Clicks on controls never trigger the Scene-level action. The Blank Template uses it; change or replace it freely.
- Use normal modules under \`shared/\` for code shared by Nodes. Imports must remain inside this workspace; project dependencies resolve from this project's own \`node_modules\`.
- UI that appears on more than one Node, such as a top bar or a Home button, is a shared component under \`shared/components/\`. Each Node that shows it imports it, and declares and routes the Signals it emits like its own. There is no layer drawn over every Node; State carries whatever must continue across Nodes.
- A Signal that is a way around the game rather than a step in the story, such as Home, Menu, or Settings, has \`"role": "navigation"\`. The editor names its target on the Exit instead of drawing a line; routing is the same.
- A Signal for an in-scene control that completes inside the current Scene instead of moving to another Scene can declare \`"role": "interaction"\`. Without an edge, it emits inside the current Node without entering navigation history or blocking export; an authored edge from it still navigates normally.
- Use \`replace\` for forward progression and \`push\` only when the player should be able to return with \`navigation.back()\`.
- A Node that is not a step in the story, such as a menu or settings, has \`"story": { "hidden": true }\`, so the Story Map leaves it out and joins the Nodes before and after it. A Node counts as an ending when it has no Signals other than navigation or in-scene interaction ones; set \`story.ending\` only where that guess is wrong, and \`story.label\` when players should see another name than the title.
- A Story Map Scene (the \`story-map\` Preset) shows the story with \`context.story.map()\`. Reach it with a \`push\` edge from a menu, a pause button, or an ending; it returns with \`navigation.back()\`. A Main menu's \`story-map\` navigation Exit is the usual way in; connect it to the Story Map Scene.
- An entry, button, or link whose Signal may go nowhere checks \`context.navigation.connected(signalId)\` and shows disabled instead of emitting. Export requires every Signal other than navigation or in-scene interaction ones to be connected.
- A new project has no Nodes. \`playable_add_node\` makes the first Node the Entry Node; when you add the first Node to graph.json yourself, set \`entryNodeId\` to it.
- Keep IDs and source paths stable when editing existing objects. You do not need to edit \`editor/layout.json\`; the editor places new Nodes.
- Read \`README.md\` and the schemas in \`schemas/\` before changing the contract. Do not copy or modify the PutengGame Runtime inside this project.

## Words the editor uses

The user sees the editor, not this contract. Talk to them in its words: say "the \`trust\` Variable" and "the Exit is taken if trust is 3 or more", not keys, values, and code.

| Editor | Contract |
| --- | --- |
| Scene | Node |
| Exit | Signal and the edge that routes it |
| Start | \`entryNodeId\` |
| Variables | \`initialState\` keys, described in \`variables\` |
| Exit condition | Signal \`when\` |
| Allow Back | edge \`mode: "push"\` |
| Template | Preset |
| On Story map, Ending | \`story.hidden\`, \`story.ending\` |
`;

const PROJECT_DOCUMENTATION = `# Playable Nodes Project

This project is made of one graph plus ordinary browser source files. Every Node has the same capabilities; names such as menu, scene, archive, or puzzle are authoring ideas rather than runtime types.

## Files

- \`graph.json\` is the runtime graph and dependency manifest.
- \`nodes/<id>/\` contains a Node's HTML, CSS, and JavaScript.
- \`shared/\` contains ordinary modules imported by more than one Node.
- \`shared/components/\` contains UI shown on more than one Node, such as a Home button.
- \`shared/style/\` is the Project Style: \`theme.css\` tokens, \`components.css\` classes, and \`components.js\` components such as \`playScene()\`.
- \`editor/layout.json\` contains editor-only positions and viewport state.
- \`schemas/\` contains the exact persisted JSON contracts.
- \`.putenggame/\` is editor cache, such as Node thumbnails. It is never included in exports; leave it alone.

## Node API

Each Node module exports \`mount(context)\`. The Runtime supplies:

- \`context.root\`: the Node's isolated ShadowRoot.
- \`context.assets.url(id)\`: a URL for an Asset declared by this Node.
- \`context.state.get(key)\`, \`set(key, value)\`, \`patch(values)\`, and \`subscribe(listener)\`.
- \`context.navigation.emit(signalId)\` for normal outcomes, \`fail(signalId)\` for failed interactions/timeouts, \`back()\`, and \`connected(signalId)\`, which is true when this Node declares the Signal and an edge routes it. A Scene configured to continue without input suppresses only connected failure Exits sent through \`fail()\`; success via \`emit()\` is unaffected.
- \`context.session.hasSave()\`, \`save()\`, \`continue()\`, \`restart()\`, and \`reset()\`.
- \`context.story.map()\`: the story laid out from the graph in rows from the Start, with what the player has reached during this Runtime session. Nodes have \`id\`, \`label\`, \`row\`, \`column\` (from the left of its row of \`rowSize\`), \`ending\`, and \`seen\`; edges have \`from\`, \`to\`, and \`seen\`. It leaves out \`push\` side screens, navigation Signals, steps back up the story, and Nodes with \`story.hidden\`.
- \`context.lifecycle.signal\`: aborted before cleanup when the Node exits.
- \`context.lifecycle.onExit(listener)\`: optionally registers async work that must finish before the Node exits.

A shared component receives the Node's context from the Node that mounts it, so it emits that Node's Signals: every Node that shows it declares them in \`graph.json\`.

The mount function may return a synchronous or asynchronous cleanup function. Source may import local Shared Modules and dependencies declared by this project. Network access is unavailable at runtime.
`;

export function createPlayableStarterCodebase(
  title: string,
  viewport: { width: number; height: number },
): NodeCodebase {
  return blankCodebase(title, viewport);
}

export async function createNodeCodebase(
  workspacePath: string,
  codebase: NodeCodebase,
): Promise<void> {
  await withCodebaseLock(workspacePath, async () => {
    await validateCodebase(workspacePath, codebase, false);
    const existingProject = await workspaceFileExists(workspacePath, GRAPH_FILE);
    const files: Record<string, string> = existingProject
      ? { [LAYOUT_FILE]: jsonText(layout({})) }
      : {
          [GRAPH_FILE]: jsonText(codebase.graph),
          [LAYOUT_FILE]: jsonText(codebase.editorLayout),
          ...starterSources(codebase.graph),
        };
    const touchedFiles = [
      ...Object.keys(files),
      "AGENTS.md",
      "README.md",
      GRAPH_SCHEMA_FILE,
      LAYOUT_SCHEMA_FILE,
      PROJECT_STYLE_MIGRATION_FILE,
    ];
    const snapshot = await snapshotFiles(workspacePath, touchedFiles);
    try {
      for (const [file, content] of Object.entries(files)) {
        await ensureFile(
          await resolveWorkspaceMutationPath(workspacePath, file),
          content,
        );
      }
      await ensureNodeCodebaseContract(workspacePath);
    } catch (cause) {
      await restoreFiles(workspacePath, snapshot);
      throw cause;
    }
  });
}

export async function readNodeCodebase(
  workspacePath: string,
): Promise<NodeCodebase> {
  const { revision: _revision, ...codebase } = await readNodeCodebaseDetail(workspacePath);
  return codebase;
}

/**
 * Reads the codebase with the revision of its files. Writing that revision
 * back with a change refuses to overwrite what the Agent, the editor, or
 * anything else wrote to graph.json or editor/layout.json in the meantime.
 */
export async function readNodeCodebaseDetail(
  workspacePath: string,
): Promise<NodeCodebaseDetail> {
  return withCodebaseLock(workspacePath, () => readCodebase(workspacePath));
}

/** Read only the declared scene HTML, from one codebase snapshot, for a bulk editor operation. */
export function readButtonAppearanceSources(workspacePath: string) {
  return withCodebaseLock(workspacePath, async () => {
    const { graph, revision } = await readCodebase(workspacePath);
    const sources: Record<string, string> = Object.create(null);
    const hashes: Record<string, string> = Object.create(null);
    let bytes = 0;
    for (const file of new Set(graph.nodes.map((node) => node.source.html))) {
      const entry = await readWorkspaceFile(workspacePath, file);
      if (entry.truncated || entry.content === undefined)
        throw new NodeCodebaseError(`Cannot read complete Scene HTML: ${file}`);
      bytes += entry.size;
      if (bytes > 16 * 1024 * 1024) throw new NodeCodebaseError("Scene HTML exceeds the 16 MiB bulk edit limit.");
      sources[file] = entry.content;
      hashes[file] = createHash("sha256").update(entry.content).digest("hex");
    }
    return { revision, sources, hashes };
  });
}

/** Reads a codebase after applying one-time migrations needed by the editor. */
export async function openNodeCodebaseDetail(
  workspacePath: string,
): Promise<NodeCodebaseDetail> {
  return withCodebaseLock(workspacePath, async () => {
    const codebase = await readCodebase(workspacePath);
    await migratePlayableProjectStyle(workspacePath);
    return codebase;
  });
}

/** Resolves with the revision of the written files. */
export async function writeNodeCodebase(
  workspacePath: string,
  update: NodeCodebaseUpdate,
): Promise<string> {
  return withCodebaseLock(workspacePath, () => writeCodebase(workspacePath, update));
}

/**
 * Reads the codebase, lets `change` make an update from it, and writes that
 * update, all in one step that no other read or write through the daemon can
 * land inside. `change` returns undefined to write nothing.
 * An optional companion commit runs last, inside the rollback boundary. It must
 * either atomically commit its own file or throw without changing it.
 */
export async function changeNodeCodebase(
  workspacePath: string,
  change: (
    codebase: NodeCodebaseDetail,
  ) => NodeCodebaseUpdate | undefined | Promise<NodeCodebaseUpdate | undefined>,
  commitCompanion?: () => Promise<void>,
): Promise<void> {
  await withCodebaseLock(workspacePath, async () => {
    const current = await readCodebase(workspacePath);
    const update = await change(current);
    // The revision still refuses to write over a file the Agent edited in the meantime.
    if (update) await writeCodebase(
      workspacePath, { ...update, revision: current.revision }, commitCompanion,
    );
  });
}

async function readCodebase(workspacePath: string): Promise<NodeCodebaseDetail> {
  const [graphText, layoutText] = await readCodebaseTexts(workspacePath);
  const graph = removeRetiredPlayableGraphSettings(
    parseJson(graphText, GRAPH_FILE),
  ) as NodeGraph;
  const layout = parseJson(layoutText, LAYOUT_FILE) as NodeEditorLayout;
  if (!isNodeEditorLayout(layout)) throw new Error("Invalid editor/layout.json.");
  const codebase = { graph, editorLayout: fitPlayableLayout(graph, layout) };
  await validateCodebase(workspacePath, codebase, true);
  return { ...codebase, revision: codebaseRevision(graphText, layoutText) };
}

async function writeCodebase(
  workspacePath: string,
  update: NodeCodebaseUpdate,
  commitCompanion?: () => Promise<void>,
): Promise<string> {
  if (update.revision !== undefined) {
    const [graphText, layoutText] = await readCodebaseTexts(workspacePath);
    if (codebaseRevision(graphText, layoutText) !== update.revision) {
      throw new NodeCodebaseConflictError(
        "The project changed. Reload the latest version before saving.",
      );
    }
  }
  const codebase: NodeCodebase = {
    graph: update.graph,
    editorLayout: update.editorLayout,
  };
  const sources = validateSourceUpdates(codebase.graph, update.sources);
  const sourceDeletions = await validateSourceDeletions(
    workspacePath,
    codebase.graph,
    update.sourceDeletions,
    Object.keys(sources),
  );
  await validateCodebase(workspacePath, codebase, true, Object.keys(sources));
  const touchedFiles = [
    GRAPH_FILE,
    LAYOUT_FILE,
    ...Object.keys(sources),
    ...sourceDeletions,
    "AGENTS.md",
    "README.md",
    GRAPH_SCHEMA_FILE,
    LAYOUT_SCHEMA_FILE,
    ...PROJECT_STYLE_FILES,
    PROJECT_STYLE_MIGRATION_FILE,
  ];
  const snapshot = await snapshotFiles(workspacePath, touchedFiles);
  if (update.expectedSourceHashes !== undefined) {
    for (const file of Object.keys(sources)) {
      const bytes = snapshot.get(file);
      if (!bytes || createHash("sha256").update(bytes).digest("hex") !== update.expectedSourceHashes?.[file])
        throw new NodeCodebaseConflictError("A Scene changed while applying the appearance. Retry using its latest version.");
    }
  }
  try {
    for (const [relative, content] of Object.entries(sources)) {
      await writeTextAtomic(workspacePath, relative, content);
    }
    for (const relative of sourceDeletions) {
      await rm(await resolveWorkspaceMutationPath(workspacePath, relative), { force: true });
    }
    const graphText = jsonText(codebase.graph);
    const layoutText = jsonText(codebase.editorLayout);
    await writeTextAtomic(workspacePath, GRAPH_FILE, graphText);
    await writeTextAtomic(workspacePath, LAYOUT_FILE, layoutText);
    await ensureNodeCodebaseContract(workspacePath);
    await removeEmptySourceDirectories(workspacePath, sourceDeletions);
    await commitCompanion?.();
    return codebaseRevision(graphText, layoutText);
  } catch (cause) {
    await restoreFiles(workspacePath, snapshot);
    throw cause;
  }
}

export async function ensureNodeCodebaseContract(
  workspacePath: string,
): Promise<void> {
  await Promise.all([
    ensureFile(path.join(workspacePath, "AGENTS.md"), AGENT_INSTRUCTIONS),
    ensureFile(path.join(workspacePath, "README.md"), PROJECT_DOCUMENTATION),
    migratePlayableProjectStyle(workspacePath),
    writeJsonIfChanged(
      path.join(workspacePath, GRAPH_SCHEMA_FILE),
      PLAYABLE_GRAPH_SCHEMA,
    ),
    writeJsonIfChanged(
      path.join(workspacePath, LAYOUT_SCHEMA_FILE),
      EDITOR_LAYOUT_SCHEMA,
    ),
  ]);
}

async function migratePlayableProjectStyle(
  workspacePath: string,
): Promise<void> {
  const marker = await resolveWorkspaceMutationPath(
    workspacePath,
    PROJECT_STYLE_MIGRATION_FILE,
  );
  let version = 0;
  try {
    const saved = JSON.parse(await readFile(marker, "utf8")) as {
      version?: unknown;
    };
    if (typeof saved.version === "number") version = saved.version;
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
  }
  if (version >= PROJECT_STYLE_MIGRATION_VERSION) return;

  const stylePath = "shared/style/components.css";
  const retiredSettings = version < 5 ? await readRetiredPlayableSettings(workspacePath) : [];
  const snapshot = await snapshotFiles(workspacePath, [
    ...(version < 5 ? [...PROJECT_STYLE_FILES, "AGENTS.md", GRAPH_FILE] : [stylePath]),
    PROJECT_STYLE_MIGRATION_FILE,
    ...retiredSettings.map(({ relative }) => relative),
  ]);
  try {
    if (version < 5) {
      for (const [relative, content] of Object.entries(PLAYABLE_PROJECT_STYLE_FILES)) {
        await ensureFile(
          await resolveWorkspaceMutationPath(workspacePath, relative),
          content,
        );
      }
      for (const { relative, content } of retiredSettings)
        await writeTextAtomic(workspacePath, relative, content);
      await migrateRetiredProjectInstructions(workspacePath);
      await migrateRetiredBackdropHelper(workspacePath);
    }
    const style = snapshot.get(stylePath)?.toString("utf8");
    if (style !== undefined) {
      const updatedStyle = removeLegacyBackdropOverlay(
        version < 5 ? removePlayableLetterboxBars(style) : style,
      );
      if (updatedStyle !== style)
        await writeTextAtomic(workspacePath, stylePath, updatedStyle);
    }
    await writeTextAtomic(
      workspacePath,
      PROJECT_STYLE_MIGRATION_FILE,
      PROJECT_STYLE_MIGRATION_CONTENT,
    );
  } catch (cause) {
    await restoreFiles(workspacePath, snapshot);
    throw cause;
  }
}

async function readRetiredPlayableSettings(
  workspacePath: string,
): Promise<Array<{ relative: string; content: string }>> {
  let graph: unknown;
  try {
    graph = JSON.parse(
      await readFile(path.join(workspacePath, GRAPH_FILE), "utf8"),
    ) as unknown;
  } catch (cause) {
    if (
      cause instanceof SyntaxError ||
      (cause as NodeJS.ErrnoException).code === "ENOENT"
    )
      return [];
    throw cause;
  }

  const normalizedGraph = removeRetiredPlayableGraphSettings(graph);
  const updates: Array<{ relative: string; content: string }> = [];
  if (normalizedGraph !== graph) {
    updates.push({
      relative: GRAPH_FILE,
      content: `${JSON.stringify(normalizedGraph, null, 2)}\n`,
    });
  }
  if (
    normalizedGraph === null ||
    typeof normalizedGraph !== "object" ||
    !Array.isArray((normalizedGraph as Record<string, unknown>).nodes)
  )
    return updates;

  const htmlPaths = new Set<string>();
  for (const node of (normalizedGraph as { nodes: unknown[] }).nodes) {
    if (node === null || typeof node !== "object") continue;
    const source = (node as Record<string, unknown>).source;
    if (
      source !== null &&
      typeof source === "object" &&
      typeof (source as Record<string, unknown>).html === "string"
    )
      htmlPaths.add((source as { html: string }).html);
  }
  for (const relative of htmlPaths) {
    const file = await resolveWorkspaceMutationPath(workspacePath, relative);
    let html: string;
    try {
      html = await readFile(file, "utf8");
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw cause;
    }
    const withoutLoop = clearPlayableBackdropLoopSetting(html) ?? html;
    const updated = stripRemovedButtonEffectAttributesFromHtml(withoutLoop);
    if (updated !== undefined && updated !== html)
      updates.push({ relative, content: updated });
  }
  return updates;
}

async function migrateRetiredProjectInstructions(
  workspacePath: string,
): Promise<void> {
  const file = "AGENTS.md";
  const target = await resolveWorkspaceMutationPath(workspacePath, file);
  let content: string;
  try {
    content = await readFile(target, "utf8");
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return;
    throw cause;
  }
  const updated = content
    .replace(
      'Set `data-loop="true"` on the backdrop for looping video; otherwise it plays once and stops on its last frame.',
      "Background videos play once and stop on their last frame.",
    )
    .replace(
      "A single-play video advances on ended only when the Scene has no interactive controls; an image, looping video, or empty background advances on a Scene click only when the Scene has no interactive controls.",
      "A video advances on ended only when the Scene has no interactive controls; an image or empty background advances on a Scene click only when the Scene has no interactive controls.",
    );
  if (updated !== content)
    await writeTextAtomic(workspacePath, file, updated);
}

async function migrateRetiredBackdropHelper(
  workspacePath: string,
): Promise<void> {
  const file = "shared/style/components.js";
  const target = await resolveWorkspaceMutationPath(workspacePath, file);
  let content: string;
  try {
    content = await readFile(target, "utf8");
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return;
    throw cause;
  }
  const updated = content.replace(
    /by default;\r?\n\s*\* set data-loop="true" on the backdrop to loop it\./g,
    "by default.",
  ).replace(
    /^\s*video\.loop = backdrop\.getAttribute\("data-loop"\) === "true";\r?\n/gm,
    "",
  );
  if (updated !== content)
    await writeTextAtomic(workspacePath, file, updated);
}

function removePlayableLetterboxBars(css: string): string {
  return css.replace(
    /\.has-backdrop::before\s*,\s*\.has-backdrop::after\s*\{[^{}]*\}/g,
    (rule) =>
      /height\s*:\s*var\(\s*--letterbox\s*\)/i.test(rule) ? "" : rule,
  );
}

async function validateCodebase(
  workspacePath: string,
  codebase: NodeCodebase,
  requireFiles: boolean,
  additionalFiles: string[] = [],
): Promise<void> {
  const availableFiles = requireFiles
    ? new Set(
        [
          ...(await listWorkspaceFiles(workspacePath))
          .filter((file) => !file.directory)
          .map((file) => file.path),
          ...additionalFiles,
        ],
      )
    : undefined;
  const validation = validateNodeGraph(codebase.graph, {
    mode: "draft",
    ...(availableFiles ? { availableFiles } : {}),
  });
  if (!validation.ok) {
    const first = validation.issues[0]!;
    throw new Error(`${first.path}: ${first.message}`);
  }
  if (!isNodeEditorLayout(codebase.editorLayout)) {
    throw new Error("Invalid editor/layout.json.");
  }
  if (!playableLayoutMatchesGraph(codebase.graph, codebase.editorLayout)) {
    throw new Error(
      "editor/layout.json Node IDs must exactly match graph.json Nodes.",
    );
  }
}

/**
 * A new project has no Scenes: the author starts from a Template or the
 * Agent from the author's description, and the first Scene added becomes the
 * Start, which `entryNodeId` names until then.
 */
function blankCodebase(
  title: string,
  viewport: { width: number; height: number },
): NodeCodebase {
  return {
    graph: {
      version: 1,
      title,
      viewport,
      entryNodeId: "start",
      initialState: {},
      assets: {},
      nodes: [],
      edges: [],
    },
    editorLayout: layout({}),
  };
}

function layout(
  nodes: Record<string, { x: number; y: number }>,
): NodeEditorLayout {
  return {
    version: 1,
    nodes,
    viewport: { x: 0, y: 0, zoom: 1 },
    view: "canvas",
  };
}

// A new project brings the Project Style; any Node it starts with comes from
// the Blank Template. Examples, which ship their own sources, live in the
// the examples repository.
function starterSources(graph: NodeGraph): Record<string, string> {
  const sources: Record<string, string> = { ...PLAYABLE_PROJECT_STYLE_FILES };
  const blank = blankSource();
  for (const item of graph.nodes) {
    sources[item.source.html] = blank.html;
    sources[item.source.css] = blank.css;
    sources[item.source.javascript] = blank.javascript;
  }
  return sources;
}

async function readJson(file: string, label: string): Promise<unknown> {
  return parseJson(await readFile(file, "utf8"), label);
}

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (cause) {
    if (cause instanceof SyntaxError) throw new Error(`${label} is not valid JSON.`);
    throw cause;
  }
}

function readCodebaseTexts(workspacePath: string): Promise<[string, string]> {
  return Promise.all([
    readFile(path.join(workspacePath, GRAPH_FILE), "utf8"),
    readFile(path.join(workspacePath, LAYOUT_FILE), "utf8"),
  ]);
}

// The files' own text, so an edit made outside the daemon changes it too.
function codebaseRevision(graphText: string, layoutText: string): string {
  return createHash("sha256").update(JSON.stringify([graphText, layoutText])).digest("hex");
}

function jsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

async function workspaceFileExists(
  workspacePath: string,
  relative: string,
): Promise<boolean> {
  try {
    await lstat(await resolveWorkspaceMutationPath(workspacePath, relative));
    return true;
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw cause;
  }
}

async function ensureFile(file: string, content: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  try {
    await writeFile(file, content, { encoding: "utf8", flag: "wx" });
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "EEXIST") throw cause;
  }
}

async function writeJsonIfChanged(file: string, value: unknown): Promise<void> {
  const expected = jsonText(value);
  await mkdir(path.dirname(file), { recursive: true });
  try {
    if (await readFile(file, "utf8") === expected) return;
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
  }
  await writeFile(file, expected, "utf8");
}

async function writeTextAtomic(
  workspacePath: string,
  relative: string,
  content: string,
): Promise<void> {
  const destination = await resolveWorkspaceMutationPath(workspacePath, relative);
  const temporary = `${destination}.tmp-${process.pid}-${randomUUID()}`;
  await mkdir(path.dirname(destination), { recursive: true });
  try {
    await writeFile(temporary, content, "utf8");
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
}

function validateSourceUpdates(
  graph: NodeGraph,
  value: NodeCodebaseUpdate["sources"],
): Record<string, string> {
  if (value === undefined) return {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Playable source updates must be an object.");
  }
  const declared = new Set<string>();
  for (const node of graph.nodes) {
    declared.add(node.source.html);
    declared.add(node.source.css);
    declared.add(node.source.javascript);
  }
  for (const [relative, content] of Object.entries(value)) {
    if (!declared.has(relative)) {
      throw new Error(`Source update "${relative}" is not declared by a Node.`);
    }
    if (typeof content !== "string") {
      throw new Error(`Source update "${relative}" must be text.`);
    }
  }
  return value;
}

async function validateSourceDeletions(
  workspacePath: string,
  nextGraph: NodeGraph,
  value: NodeCodebaseUpdate["sourceDeletions"],
  updatedSources: string[],
): Promise<string[]> {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((relative) => typeof relative !== "string")) {
    throw new Error("Playable source deletions must be an array of paths.");
  }
  const deletions = [...new Set(value)];
  if (deletions.length !== value.length) {
    throw new Error("Playable source deletions must not contain duplicates.");
  }
  const currentValue = await readJson(path.join(workspacePath, GRAPH_FILE), GRAPH_FILE);
  const currentValidation = validateNodeGraph(currentValue);
  if (!currentValidation.ok) {
    throw new Error("The current graph.json is invalid and its sources cannot be deleted safely.");
  }
  const currentSources = declaredSourcePaths(currentValue as NodeGraph);
  const nextSources = declaredSourcePaths(nextGraph);
  const updates = new Set(updatedSources);
  for (const relative of deletions) {
    if (!currentSources.has(relative)) {
      throw new Error(`Source deletion "${relative}" is not declared by the current graph.`);
    }
    if (nextSources.has(relative)) {
      throw new Error(`Source deletion "${relative}" is still declared by a Node.`);
    }
    if (updates.has(relative)) {
      throw new Error(`Source "${relative}" cannot be updated and deleted together.`);
    }
  }
  return deletions;
}

function declaredSourcePaths(graph: NodeGraph): Set<string> {
  const declared = new Set<string>();
  for (const node of graph.nodes) {
    for (const kind of ["html", "css", "javascript"] as const) declared.add(node.source[kind]);
  }
  return declared;
}

type FileSnapshot = Map<string, Buffer | undefined>;

async function snapshotFiles(
  workspacePath: string,
  files: string[],
): Promise<FileSnapshot> {
  const snapshot: FileSnapshot = new Map();
  for (const relative of new Set(files)) {
    const file = await resolveWorkspaceMutationPath(workspacePath, relative);
    try {
      snapshot.set(relative, await readFile(file));
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
      snapshot.set(relative, undefined);
    }
  }
  return snapshot;
}

async function restoreFiles(
  workspacePath: string,
  snapshot: FileSnapshot,
): Promise<void> {
  for (const [relative, content] of snapshot) {
    const file = await resolveWorkspaceMutationPath(workspacePath, relative);
    if (content === undefined) {
      await rm(file, { force: true });
      continue;
    }
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
}

async function removeEmptySourceDirectories(
  workspacePath: string,
  deletedSources: string[],
): Promise<void> {
  const directories = [...new Set(deletedSources.map((relative) => path.posix.dirname(relative)))]
    .filter((relative) => relative !== ".")
    .sort((left, right) => right.length - left.length);
  for (const relative of directories) {
    try {
      await rmdir(await resolveWorkspaceMutationPath(workspacePath, relative));
    } catch (cause) {
      const code = (cause as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "ENOTEMPTY") throw cause;
    }
  }
}

async function resolveWorkspaceMutationPath(
  workspacePath: string,
  relative: string,
): Promise<string> {
  const normalized = relative.replaceAll("\\", "/");
  if (
    !normalized ||
    path.posix.isAbsolute(normalized) ||
    normalized.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    throw new NodeCodebaseError(`Invalid workspace path "${relative}".`);
  }
  const root = await realpath(workspacePath);
  const candidate = path.resolve(root, ...normalized.split("/"));
  assertInsideWorkspace(root, candidate, relative);

  try {
    if ((await lstat(candidate)).isSymbolicLink()) {
      throw new NodeCodebaseError(`Workspace path "${relative}" cannot be a symbolic link.`);
    }
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
  }

  let existingParent = path.dirname(candidate);
  while (true) {
    try {
      const resolvedParent = await realpath(existingParent);
      assertInsideWorkspace(root, resolvedParent, relative);
      return candidate;
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
      const parent = path.dirname(existingParent);
      if (parent === existingParent) throw cause;
      existingParent = parent;
    }
  }
}

function assertInsideWorkspace(root: string, candidate: string, relative: string): void {
  const relation = path.relative(root, candidate);
  if (relation.startsWith(`..${path.sep}`) || path.isAbsolute(relation)) {
    throw new NodeCodebaseError(`Workspace path "${relative}" leaves the project workspace.`);
  }
}

async function withCodebaseLock<T>(
  workspacePath: string,
  operation: () => Promise<T>,
): Promise<T> {
  const key = path.resolve(workspacePath);
  const previous = codebaseOperations.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const queued = previous.catch(() => {}).then(() => gate);
  codebaseOperations.set(key, queued);
  await previous.catch(() => {});
  try {
    return await operation();
  } finally {
    release();
    if (codebaseOperations.get(key) === queued) codebaseOperations.delete(key);
  }
}
