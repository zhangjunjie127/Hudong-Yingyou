import { randomUUID } from "node:crypto";
import { open, readFile, rm } from "node:fs/promises";
import path from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ProjectState } from "../shared/contracts.js";
import { isPublishedNodeManifest } from "../shared/playable-publish.js";
import { ArtifactBuildError } from "./artifact-builder.js";

const ROUTE = "/projects/:projectId/interactive-story/douyin-previews";
const IDLE_MS = 30 * 60_000;
const MAX_SNAPSHOTS = 8;

interface Snapshot {
  projectId: string;
  directory: string;
  files: Set<string>;
  timer: NodeJS.Timeout;
}

/** Only the manifest's data files are readable. Page code always runs in the editor's existing player sandbox. */
export function registerDouyinPreviews(
  app: FastifyInstance,
  deps: {
    project: (id: string) => ProjectState | undefined;
    busy: (id: string) => boolean;
    prepare: (
      project: ProjectState,
      previewUnconnected?: true,
    ) => Promise<string>;
    release: (request: FastifyRequest) => void;
  },
) {
  const snapshots = new Map<string, Snapshot>();
  let preparing = 0;
  const remove = (dir: string) =>
    rm(dir, { recursive: true, force: true, maxRetries: 4 });
  async function discard(id: string) {
    const item = snapshots.get(id);
    if (!item) return;
    clearTimeout(item.timer);
    snapshots.delete(id);
    await remove(item.directory);
  }
  type Params = { projectId: string; id: string };
  app.post<{
    Params: { projectId: string };
    Body: { previewUnconnected?: true } | undefined;
  }>(
    ROUTE,
    {
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          properties: { previewUnconnected: { const: true } },
        },
      },
    },
    async (request, reply) => {
      const project = deps.project(request.params.projectId);
      if (!project) return reply.code(404).send({ error: "Project not found" });
      if (project.type !== "interactive-story")
        return reply
          .code(409)
          .send({ error: "Preview requires an Interactive Story project" });
      if (deps.busy(project.id))
        return reply
          .code(409)
          .send({ error: "Wait for the agent to finish before previewing" });
      if (snapshots.size + preparing >= MAX_SNAPSHOTS)
        return reply.code(429).send({
          error: "Close another export preview and try again.",
          code: "preview_limit",
        });
      preparing++;
      let directory: string | undefined;
      try {
        directory = await deps.prepare(
          project,
          request.body?.previewUnconnected,
        );
        const manifest: unknown = JSON.parse(
          await readFile(path.join(directory, "manifest.json"), "utf8"),
        );
        if (!isPublishedNodeManifest(manifest))
          throw new Error("Invalid exported player manifest");
        if (reply.raw.destroyed) return;
        const id = randomUUID();
        const files = new Set([
          manifest.definition.path,
          ...Object.values(manifest.assets).map((asset) => asset.path),
        ]);
        const timer = setTimeout(() => {
          void discard(id).catch((err) =>
            app.log.warn({ err }, "Could not remove export preview"),
          );
        }, IDLE_MS).unref();
        snapshots.set(id, { projectId: project.id, directory, files, timer });
        directory = undefined;
        return reply
          .header("cache-control", "private, no-store")
          .send({ id, manifest });
      } catch (cause) {
        const error = cause instanceof ArtifactBuildError ? cause : undefined;
        return reply.code(error?.statusCode ?? 500).send({
          error: cause instanceof Error ? cause.message : String(cause),
          ...(error?.code ? { code: error.code } : {}),
        });
      } finally {
        preparing--;
        if (directory) await remove(directory);
      }
    },
  );
  app.get<{ Params: Params; Querystring: { path?: string } }>(
    ROUTE + "/:id/file",
    async (request, reply) => {
      const { projectId, id } = request.params;
      const item = snapshots.get(id);
      reply.header("cache-control", "private, no-store");
      if (!deps.project(projectId) || !item || item.projectId !== projectId)
        return reply.code(404).send({
          error: "Preview expired. Open it again.",
          code: "preview_expired",
        });
      const file = request.query.path;
      if (!file || !item.files.has(file))
        return reply.code(404).send({ error: "File not in preview" });
      item.timer.refresh();
      const handle = await open(path.join(item.directory, file), "r");
      try {
        const stat = await handle.stat();
        const stream = handle.createReadStream();
        const abort = () => stream.destroy();
        reply.raw.once("close", abort);
        stream.once("close", () => reply.raw.off("close", abort));
        if (reply.raw.destroyed) stream.destroy();
        deps.release(request);
        return reply
          .type("application/octet-stream")
          .header("content-length", stat.size)
          .header("x-content-type-options", "nosniff")
          .header("content-disposition", "attachment")
          .send(stream);
      } catch (cause) {
        await handle.close();
        throw cause;
      }
    },
  );
  app.delete<{ Params: Params }>(ROUTE + "/:id", async (request, reply) => {
    if (
      snapshots.get(request.params.id)?.projectId === request.params.projectId
    )
      await discard(request.params.id);
    return reply.code(204).send();
  });
  app.addHook("onClose", async () => {
    await Promise.all([...snapshots.keys()].map(discard));
  });
  return async (projectId: string) => {
    await Promise.all(
      [...snapshots]
        .filter(([, item]) => item.projectId === projectId)
        .map(([id]) => discard(id)),
    );
  };
}
