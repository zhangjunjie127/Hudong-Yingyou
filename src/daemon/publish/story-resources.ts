import { createHash } from "node:crypto";
import { constants, createReadStream, createWriteStream } from "node:fs";
import { copyFile, link, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { isNodeGraph } from "../../shared/playable-graph-validation.js";
import { PLAYABLE_MOTION_ATTRIBUTES as motion } from "../../shared/playable-motion.js";
import { playableHtmlStartTags } from "../../shared/playable-source-locations.js";
import type { NodeGraph } from "../../shared/playable-nodes.js";
import type { ResourceExportFormat } from "../../shared/story-download-formats.js";
import type { AssetLibrary } from "../asset-library.js";
import {
  getWorkspaceMedia,
  listWorkspaceFiles,
  resolveWorkspaceEntry,
} from "../workspace.js";

const CROSS_LINK_FALLBACK_CODES = new Set([
  "EXDEV",
  "EPERM",
  "EACCES",
  "ENOTSUP",
  "EOPNOTSUPP",
  "ENOSYS",
  "EMLINK",
]);

function isCrossLinkFallback(cause: unknown): boolean {
  return CROSS_LINK_FALLBACK_CODES.has(
    (cause as NodeJS.ErrnoException).code ?? "",
  );
}

/** Streams a file once to compute its SHA-256 digest and byte size. */
export async function hashFileSha256(
  file: string,
): Promise<{ digest: Buffer; size: number }> {
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of createReadStream(file)) {
    hash.update(chunk);
    size += chunk.length;
  }
  return { digest: hash.digest(), size };
}

export async function copyExportResource(
  source: string,
  destination: string,
  libraryBlob: boolean,
): Promise<void> {
  if (libraryBlob) {
    // Library writes replace the inode. A hard link keeps this revision alive through a slow download.
    try {
      await link(source, destination);
      return;
    } catch (cause) {
      if (!isCrossLinkFallback(cause)) throw cause;
    }
  }
  await copyFile(
    source,
    destination,
    constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL,
  );
}

/** Hardlinks immutable library assets or copies workspace files while computing SHA-256 in a single pass. */
export async function copyAndHashExportResource(
  source: string,
  destination: string,
  libraryBlob: boolean,
  getCachedDigest?: (file: string) => Promise<{ digest: Buffer; size: number }>,
): Promise<{ digest: Buffer; size: number }> {
  if (libraryBlob) {
    try {
      await link(source, destination);
      return await (getCachedDigest
        ? getCachedDigest(source)
        : hashFileSha256(source));
    } catch (cause) {
      if (!isCrossLinkFallback(cause)) throw cause;
    }
  }
  const hash = createHash("sha256");
  let size = 0;
  const input = createReadStream(source);
  const output = createWriteStream(destination, { flags: "wx" });
  const tap = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      size += chunk.length;
      callback(null, chunk);
    },
  });
  try {
    await pipeline(input, tap, output);
    return { digest: hash.digest(), size };
  } catch (cause) {
    await rm(destination, { force: true }).catch(() => {});
    throw cause;
  }
}

const uiAttributes = new Set<string>([
  motion.asset,
  motion.pressedAsset,
  motion.ringAsset,
  motion.barAsset,
  motion.swipeAsset,
  motion.swipeThumbAsset,
]);
const excluded = new Set(["node_modules", "build", "dist", "out"]);
function projectFile(name: string): boolean {
  return name
    .split("/")
    .every((part) => part && !part.startsWith(".") && !excluded.has(part));
}

async function uiBindings(
  workspace: string,
  graph: NodeGraph,
): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const file of new Set(graph.nodes.map((node) => node.source.html))) {
    const { absolutePath } = await resolveWorkspaceEntry(workspace, file);
    const html = await readFile(absolutePath, "utf8");
    for (const { tag } of playableHtmlStartTags(html)) {
      for (const attr of tag.matchAll(
        /\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/g,
      )) {
        if (uiAttributes.has(attr[1]!.toLowerCase())) {
          const id = attr[2] ?? attr[3] ?? attr[4];
          if (id) ids.add(id);
        }
      }
    }
  }
  return ids;
}

type Media = "video" | "image" | "audio" | "model" | "font";
type Resource = {
  name: string;
  media: Media;
  ui: boolean;
  source:
    { kind: "library"; assetId: string } | { kind: "workspace"; path: string };
  assetIds: string[];
};
const folders = {
  video: "videos",
  image: "images",
  audio: "audio",
  model: "models",
  font: "fonts",
} as const;

function filename(name: string, taken: Set<string>): string {
  const base = path.posix
    .basename(name.replaceAll("\\", "/"))
    .normalize("NFC")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/[ .]+$/, "");
  const ext = path.extname(base).slice(0, 16);
  let stem =
    [...path.basename(base, path.extname(base))]
      .slice(0, 96)
      .join("")
      .replace(/[ .]+$/, "") || "asset";
  while (Buffer.byteLength(stem) > 190) stem = [...stem].slice(0, -1).join("");
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem))
    stem = "_" + stem;
  let result = stem + ext;
  for (let i = 2; taken.has(result.toLowerCase()); i++)
    result = stem + "-" + i + ext;
  taken.add(result.toLowerCase());
  return result;
}

/** Only project-owned workspace media and this graph's Library references are eligible. */
export async function writeProjectResources(
  output: string,
  workspace: string,
  library: AssetLibrary,
  format: ResourceExportFormat,
): Promise<number> {
  const graphFile = await resolveWorkspaceEntry(workspace, "graph.json");
  const graph: unknown = JSON.parse(
    await readFile(graphFile.absolutePath, "utf8"),
  );
  if (!isNodeGraph(graph)) throw new Error("The project graph is invalid.");
  const bindings =
    format === "video-assets"
      ? new Set<string>()
      : await uiBindings(workspace, graph);
  const resources = new Map<string, Resource>();
  const workspaceFiles = await listWorkspaceFiles(workspace);
  for (const f of workspaceFiles) {
    if (f.directory || !projectFile(f.path)) continue;
    const media =
      f.mediaType ?? (/\.(woff2?|[ot]tf)$/i.test(f.path) ? "font" : undefined);
    if (!media) continue;
    const tagged =
      f.libraryAssetId && library.get(f.libraryAssetId)?.category === "ui";
    resources.set("workspace:" + f.path, {
      name: path.posix.basename(f.path),
      media,
      ui:
        media === "font" ||
        (media === "image" && (!!tagged || /(?:^|\/)ui\//i.test(f.path))),
      source: { kind: "workspace", path: f.path },
      assetIds: [],
    });
  }
  for (const [id, def] of Object.entries(graph.assets)) {
    const src = def.source;
    const rel =
      src.kind === "workspace" ? src.path.replaceAll("\\", "/") : undefined;
    if (rel !== undefined && !projectFile(rel))
      throw new Error("Invalid project resource path: " + id);
    const key =
      src.kind === "library" ? "library:" + src.assetId : "workspace:" + rel;
    const meta = src.kind === "library" ? library.get(src.assetId) : undefined;
    const resource = resources.get(key) ?? {
      name: meta?.name ?? (rel ? path.posix.basename(rel) : id),
      media: def.type,
      ui: false,
      source: src,
      assetIds: [],
    };
    if (resource.media !== def.type || (meta && meta.mediaType !== def.type))
      throw new Error("Project resource type mismatch: " + id);
    if (def.type === "image" && (meta?.category === "ui" || bindings.has(id)))
      resource.ui = true;
    resource.assetIds.push(id);
    resources.set(key, resource);
  }
  const names = new Map<string, Set<string>>();
  const manifest: {
    file: string;
    name: string;
    type: Media | "layout" | "stylesheet";
    ui: boolean;
    assetIds: string[];
    sceneIds?: string[];
  }[] = [];
  if (format !== "video-assets" && graph.nodes.length) {
    // A scene can draw its entire UI with HTML/CSS and have no bitmap assets at all.
    const layouts = new Map<string, Set<string>>();
    for (const node of graph.nodes) {
      for (const source of [node.source.html, node.source.css]) {
        const sceneIds = layouts.get(source) ?? new Set<string>();
        sceneIds.add(node.id);
        layouts.set(source, sceneIds);
      }
    }
    for (const file of workspaceFiles) {
      if (
        !file.directory &&
        /^shared\/.*\.css$/i.test(file.path) &&
        projectFile(file.path) &&
        !layouts.has(file.path)
      )
        layouts.set(file.path, new Set());
    }
    for (const [source, sceneIds] of layouts) {
      if (!projectFile(source) || !/\.(html|css)$/i.test(source))
        throw new Error("Invalid scene UI source: " + source);
      const { absolutePath, relativePath } = await resolveWorkspaceEntry(
        workspace,
        source,
      );
      const file = "ui/layouts/" + relativePath;
      const target = path.join(output, file);
      await mkdir(path.dirname(target), { recursive: true });
      await copyExportResource(absolutePath, target, false);
      manifest.push({
        file,
        name: path.posix.basename(relativePath),
        type: /\.css$/i.test(source) ? "stylesheet" : "layout",
        ui: true,
        assetIds: [],
        sceneIds: [...sceneIds],
      });
    }
  }
  for (const resource of resources.values()) {
    if (
      (format === "video-assets" && resource.media !== "video") ||
      (format === "ui-assets" && !resource.ui)
    )
      continue;
    const folder =
      resource.ui && resource.media === "image"
        ? "ui"
        : folders[resource.media];
    const used = names.get(folder) ?? new Set<string>();
    names.set(folder, used);
    const relative = folder + "/" + filename(resource.name, used);
    const src = resource.source;
    let absolutePath: string;
    let media: Media;
    if (src.kind === "library") {
      const content = await library.content(src.assetId);
      absolutePath = content.absolutePath;
      media = content.asset.mediaType;
    } else if (resource.media === "font") {
      absolutePath = (await resolveWorkspaceEntry(workspace, src.path))
        .absolutePath;
      media = "font";
    } else {
      const content = await getWorkspaceMedia(workspace, src.path);
      absolutePath = content.absolutePath;
      media = content.mediaType;
    }
    if (media !== resource.media)
      throw new Error("Project resource type mismatch: " + resource.name);
    await mkdir(path.join(output, folder), { recursive: true });
    await copyExportResource(
      absolutePath,
      path.join(output, relative),
      src.kind === "library",
    );
    manifest.push({
      file: relative,
      name: resource.name,
      type: resource.media,
      ui: resource.ui,
      assetIds: resource.assetIds,
    });
  }
  if (manifest.length)
    await writeFile(
      path.join(output, "resources.json"),
      JSON.stringify({ version: 1, resources: manifest }, null, 2) + "\n",
    );
  return manifest.length;
}
