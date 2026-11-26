import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import {
  loadTenantModelAccess,
  parseTenantModelAccess,
} from "../src/daemon/local-tenant-model-access.js";
import {
  startLocalModelRelay,
  startWorkspaceModelBridge,
} from "../src/daemon/local-tenant-model.js";
const member = "00000000-0000-4000-8000-000000000001",
  other = "00000000-0000-4000-8000-000000000002";
const google = (baseUrl: string) => ({
  id: "hudong-shared-google",
  name: "Gemini",
  api: "google-generative-ai",
  baseUrl,
  apiKey: "example-host-only-secret",
  models: [
    {
      id: "gemini-text",
      name: "Gemini Text",
      headers: { Authorization: "sensitive" },
      baseUrl: "https://never-expose.example",
      input: ["text", "image"],
    },
  ],
});
test("shares each paid provider only with explicitly assigned workspace IDs and strips upstream details from worker manifests", async () => {
  const g = google("https://upstream.example/v1beta");
  const w = {
    ...g,
    id: "hudong-shared-workbuddy",
    name: "WorkBuddy",
    api: "openai-completions",
    models: [{ id: "cn:flash", name: "WorkBuddy Flash" }],
  };
  const access = parseTenantModelAccess({
    version: 1,
    accounts: [member],
    providers: [g, w],
  });
  expect(access(other)).toEqual([]);
  expect(access(member).map((p) => p.manifest.id)).toEqual([g.id, w.id]);
  const manifest = JSON.stringify(access(member).map((p) => p.manifest));
  for (const hidden of [
    "example-host-only-secret",
    "upstream.example",
    "never-expose",
    "sensitive",
    "baseUrl",
    "apiKey",
  ])
    expect(manifest).not.toContain(hidden);
  expect(() =>
    parseTenantModelAccess({ version: 1, accounts: ["*"], providers: [g] }),
  ).toThrow();
  expect(() =>
    parseTenantModelAccess({
      version: 1,
      accounts: [member],
      providers: [g, g],
    }),
  ).toThrow();
  const noGrant = await loadTenantModelAccess({
    HUDONG_TENANT_PUBLIC_ORIGIN: "https://example.test",
    HUDONG_TENANT_MODEL_SOURCE: "/unscoped-local-config",
  });
  expect(noGrant(member)).toEqual([]);
});
test.skipIf(process.platform === "win32")(
  "streams Gemini's native function and text format for the selected model without forwarding tenant credentials or permitting unrelated resources",
  async () => {
    const seen: { url?: string; auth?: string; key?: string; body: unknown }[] =
      [];
    const stream =
      'data: {"candidates":[{"content":{"parts":[{"text":"seven"}]}}]}\n\n';
    const upstream = http.createServer(async (req, res) => {
      const pieces = [];
      for await (const b of req) pieces.push(b);
      seen.push({
        url: req.url,
        auth: req.headers.authorization,
        key: req.headers["x-goog-api-key"] as string,
        body: JSON.parse(Buffer.concat(pieces).toString()),
      });
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(stream);
    });
    const d = await mkdtemp(path.join(tmpdir(), "hudong-gemini-"));
    let relay: Awaited<ReturnType<typeof startLocalModelRelay>> | undefined;
    let bridge:
      Awaited<ReturnType<typeof startWorkspaceModelBridge>> | undefined;
    try {
      upstream.listen(0, "127.0.0.1");
      await once(upstream, "listening");
      const g = google(
        `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/v1beta`,
      );
      const [p] = parseTenantModelAccess({
        version: 1,
        accounts: [member],
        providers: [g],
      })(member);
      relay = await startLocalModelRelay(path.join(d, "model.sock"), p!);
      bridge = await startWorkspaceModelBridge(
        path.join(d, "model.sock"),
        "google-generative-ai",
      );
      const contents = [{ role: "user", parts: [{ text: "Say seven." }] }],
        tools = [
          {
            functionDeclarations: [
              { name: "lookup", description: "Look up a scene." },
            ],
          },
        ];
      const body = { contents, tools };
      const send = (route: string, data: unknown = body) =>
        fetch(bridge!.baseUrl + route, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": "workspace-placeholder",
            authorization: "untrusted",
          },
          body: JSON.stringify(data),
        });
      expect((await send("/models/different:generateContent")).status).toBe(
        400,
      );
      expect((await send("/files")).status).toBe(404);
      expect(
        (
          await send("/models/gemini-text:generateContent", {
            contents,
            cachedContent: "cachedContents/other",
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await send("/models/gemini-text:generateContent", {
            contents: [{ parts: [{ fileData: { fileUri: "files/other" } }] }],
          })
        ).status,
      ).toBe(400);
      expect(seen).toHaveLength(0);
      const rr = await send(
        "/models/gemini-text:streamGenerateContent?alt=sse",
      );
      expect(await rr.text()).toBe(stream);
      expect(seen).toEqual([
        {
          url: "/v1beta/models/gemini-text:streamGenerateContent?alt=sse",
          auth: undefined,
          key: g.apiKey,
          body,
        },
      ]);
    } finally {
      bridge?.close();
      relay?.close();
      upstream.closeAllConnections();
      await new Promise<void>((r) => upstream.close(() => r()));
      await rm(d, { force: true, recursive: true });
    }
  },
);
