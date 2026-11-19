import { mkdir, rename } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const port = Number(Bun.env.PORT || 43122);
const statePath = resolve(import.meta.dir, "../../../.data/gantt-web/shared-state.json");
const workbookPath = resolve(import.meta.dir, "../影游工具功能_甘特统计暂无排期.xlsx");
const stateFile = Bun.file(statePath);
let state = { revision: 0, updatedAt: null, data: null };
let commitQueue = Promise.resolve();

if (await stateFile.exists()) {
  const saved = await stateFile.json();
  if (
    !Number.isInteger(saved.revision) ||
    !saved.data ||
    !Array.isArray(saved.data.tasks) ||
    !Array.isArray(saved.data.modules)
  ) {
    throw new Error(`Shared schedule state is invalid: ${statePath}`);
  }
  state = saved;
}

const json = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

function validSchedule(data) {
  return (
    data &&
    Array.isArray(data.tasks) &&
    Array.isArray(data.modules) &&
    data.tasks.length <= 2000 &&
    data.modules.length <= 500 &&
    data.tasks.every((task) => task && typeof task === "object") &&
    data.modules.every((module) => module && typeof module === "object")
  );
}

async function commit(body) {
  const operation = async () => {
    if (body.baseRevision !== state.revision) {
      return { conflict: true, revision: state.revision, updatedAt: state.updatedAt, data: state.data };
    }

    const next = {
      revision: state.revision + 1,
      updatedAt: new Date().toISOString(),
      data: body.data,
    };
    await mkdir(dirname(statePath), { recursive: true });
    const temporaryPath = `${statePath}.tmp`;
    await Bun.write(temporaryPath, JSON.stringify(next));
    await rename(temporaryPath, statePath);
    state = next;
    return { conflict: false, ...next };
  };

  const pending = commitQueue.then(operation, operation);
  commitQueue = pending.then(
    () => undefined,
    () => undefined,
  );
  return pending;
}

Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/api/state") {
      if (request.method === "GET") return json(state);
      if (request.method !== "PUT") return json({ error: "Method not allowed" }, 405);

      const declaredLength = Number(request.headers.get("content-length") || 0);
      if (declaredLength > 1_000_000) return json({ error: "Payload too large" }, 413);

      let body;
      try {
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 1_000_000) {
          return json({ error: "Payload too large" }, 413);
        }
        body = JSON.parse(raw);
      } catch {
        return json({ error: "Invalid JSON" }, 400);
      }

      if (!Number.isInteger(body.baseRevision) || !validSchedule(body.data)) {
        return json({ error: "Invalid schedule data" }, 400);
      }

      try {
        const result = await commit(body);
        return result.conflict ? json(result, 409) : json(result);
      } catch (error) {
        console.error("Could not persist shared schedule:", error);
        return json({ error: "Could not save shared schedule" }, 500);
      }
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      return new Response(Bun.file(resolve(import.meta.dir, "index.html")), {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    if (decodeURIComponent(url.pathname) === "/影游工具功能_甘特统计暂无排期.xlsx") {
      return new Response(Bun.file(workbookPath));
    }
    return new Response("Not found", { status: 404 });
  },
});

console.log(`Shared gantt is listening at http://127.0.0.1:${port}`);
console.log(`Shared state is stored at ${statePath}`);
