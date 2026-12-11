import Fastify from "fastify";
import http, { type IncomingMessage } from "node:http";
import { chmod } from "node:fs/promises";
import {
  MediaStoreError,
  type TenantVideoStore,
  mediaId,
} from "./tenant-media.js";
import {
  VIDEO_UPLOAD_TYPES,
  type VideoUploadType,
} from "../shared/video-upload.js";

/** Private per-worker socket; no tenant choice, cloud credentials, URLs or filesystem paths from callers. */
export async function startMediaRelay(socket: string, store: TenantVideoStore) {
  const app = Fastify({ logger: false, bodyLimit: 4096 });
  app.setErrorHandler((err, _req, reply) => {
    // SDK errors can contain signed URLs or headers.
    const status = err instanceof MediaStoreError ? err.statusCode : 502;
    return reply
      .code(status)
      .send({
        error:
          err instanceof MediaStoreError
            ? err.message
            : "Media storage unavailable.",
      });
  });
  app.post<{
    Params: { id: string; action: string };
    Body: {
      size?: number;
      type?: VideoUploadType;
      published?: boolean;
      method?: "GET" | "HEAD";
    };
  }>("/:id/:action", async (req, reply) => {
    const { id, action } = req.params,
      body = req.body ?? {};
    if (!mediaId.test(id)) return reply.code(400).send();
    switch (action) {
      case "begin":
        if (
          !body.type ||
          !VIDEO_UPLOAD_TYPES.includes(body.type) ||
          typeof body.size !== "number"
        )
          return reply.code(400).send();
        return { urls: await store.begin(id, body.size, body.type) };
      case "finish":
        await store.finish(id);
        break;
      case "release":
        await store.release(id, body.published === true);
        break;
      case "url":
        return {
          url: await store.readUrl(id, body.method === "HEAD" ? "HEAD" : "GET"),
        };
      case "read":
        return reply.send(await store.read(id));
      case "remove":
        await store.remove(id);
        break;
      default:
        return reply.code(404).send();
    }
    return reply.code(204).send();
  });
  await app.listen({ path: socket });
  await chmod(socket, 0o600);
  return () => app.close();
}

export function connectMediaRelay(socketPath: string): TenantVideoStore {
  async function call(
    id: string,
    action: string,
    body: object = {},
  ): Promise<IncomingMessage> {
    if (!mediaId.test(id)) throw new MediaStoreError(400, "Invalid media ID.");
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      const req = http.request(
        {
          socketPath,
          path: `/${id}/${action}`,
          method: "POST",
          headers: { "content-type": "application/json" },
        },
        resolve,
      );
      req.on("error", reject);
      req.end(JSON.stringify(body));
    });
    if (!response.statusCode || response.statusCode >= 400) {
      response.resume();
      throw new MediaStoreError(
        response.statusCode ?? 502,
        "Media storage operation failed.",
      );
    }
    return response;
  }
  async function json(id: string, action: string, body: object = {}) {
    const res = await call(id, action, body);
    let data = "";
    for await (const chunk of res) data += chunk;
    return data ? JSON.parse(data) : undefined;
  }
  return {
    begin: async (id, size, type) =>
      (await json(id, "begin", { size, type })).urls,
    finish: async (id) => {
      await json(id, "finish");
    },
    release: async (id, published) => {
      await json(id, "release", { published });
    },
    readUrl: async (id, method) => (await json(id, "url", { method })).url,
    read: (id) => call(id, "read"),
    remove: async (id) => {
      await json(id, "remove");
    },
  };
}
