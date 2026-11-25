import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import {
  legacyTenantProvider,
  loadLocalModelUpstream,
  startLocalModelRelay,
  startWorkspaceModelBridge,
} from "../src/daemon/local-tenant-model.js";

test.skipIf(process.platform === "win32")(
  "relays only the selected model, keeps the real key host-side and streams the result",
  async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "hudong-model-"));
    const key = "test-upstream-credential";
    const modelId = "cn:test-flash";
    const seen: { url?: string; auth?: string; body: unknown }[] = [];
    const stream =
      'data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n';
    const provider = http.createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on("data", (chunk: Buffer) => parts.push(chunk));
      req.on("end", () => {
        seen.push({
          url: req.url,
          auth: req.headers.authorization,
          body: JSON.parse(Buffer.concat(parts).toString("utf8")),
        });
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(stream.slice(0, 15));
        res.end(stream.slice(15));
      });
    });
    let host: Awaited<ReturnType<typeof startLocalModelRelay>> | undefined;
    let bridge:
      Awaited<ReturnType<typeof startWorkspaceModelBridge>> | undefined;
    try {
      provider.listen(0, "127.0.0.1");
      await once(provider, "listening");
      const baseUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`;
      await Promise.all([
        writeFile(
          path.join(directory, "settings.json"),
          JSON.stringify({
            defaultProvider: "existing",
            defaultModel: modelId,
          }),
        ),
        writeFile(
          path.join(directory, "models.json"),
          JSON.stringify({
            providers: {
              existing: {
                api: "openai-completions",
                baseUrl,
                apiKey: key,
                models: [
                  {
                    id: modelId,
                    name: "Test Flash",
                    headers: { Authorization: key },
                  },
                ],
              },
            },
          }),
        ),
      ]);
      const upstream = await loadLocalModelUpstream({
        HUDONG_TENANT_MODEL_SOURCE: directory,
      });
      if (!upstream) throw new Error("Expected the configured test model");
      expect(upstream.manifest.model.id).toBe(modelId);
      expect(JSON.stringify(upstream.manifest)).not.toContain(key);

      const socket = path.join(directory, "model.sock");
      host = await startLocalModelRelay(socket, legacyTenantProvider(upstream));
      bridge = await startWorkspaceModelBridge(socket);
      expect((await fetch(bridge.baseUrl + "/models")).status).toBe(404);
      const send = (model: string) =>
        fetch(bridge!.baseUrl + "/chat/completions", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: "Bearer workspace-placeholder",
          },
          body: JSON.stringify({
            model,
            messages: [{ role: "user", content: "Say OK." }],
            stream: true,
          }),
        });
      expect((await send("other-model")).status).toBe(400);
      expect(seen).toEqual([]);
      const good = await send(modelId);
      expect(good.status).toBe(200);
      expect(good.headers.get("content-type")).toBe("text/event-stream");
      expect(await good.text()).toBe(stream);
      expect(seen).toEqual([
        {
          url: "/v1/chat/completions",
          auth: `Bearer ${key}`,
          body: {
            model: modelId,
            messages: [{ role: "user", content: "Say OK." }],
            stream: true,
          },
        },
      ]);
    } finally {
      bridge?.close();
      host?.close();
      await new Promise<void>((resolve) => {
        provider.close(() => resolve());
        provider.closeAllConnections();
      });
      await rm(directory, { force: true, recursive: true });
    }
  },
);
