import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { once } from "node:events";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

assert(
  !process.versions.bun,
  "The application runtime check must execute with Node.js",
);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const directory = await mkdtemp(path.join(tmpdir(), "ohmygame-node-runtime-"));
const port = await freePort();
const environment = {
  ...process.env,
  DAEMON_HOST: "127.0.0.1",
  DAEMON_PORT: String(port),
  OHMYGAME_DATA_DIR: path.join(directory, "data"),
  PI_CODING_AGENT_DIR: path.join(directory, "pi-agent"),
  OHMYGAME_DAEMON_TOKEN: "node-runtime-check",
  OHMYGAME_ALLOWED_ORIGINS: "",
};
const daemon = spawn(process.execPath, [path.join(root, "dist", "daemon", "server.js")], {
  cwd: root,
  env: environment,
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
daemon.stdout.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
daemon.stderr.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
const baseUrl = `http://127.0.0.1:${port}`;
try {
  await waitForDaemon();
  const unauthorized = await fetch(`${baseUrl}/projects`);
  assert.equal(unauthorized.status, 401);
  for (const route of ["/health", "/projects"]) {
    const response = await fetch(`${baseUrl}${route}`, {
      headers: { authorization: "Bearer node-runtime-check" },
      signal: AbortSignal.timeout(5_000),
    });
    assert.equal(response.status, 200, `${route} must be available on Node`);
    const body = await response.json();
    if (route === "/projects") assert.deepEqual(body, []);
  }
  const headers = { authorization: "Bearer node-runtime-check", "content-type": "application/json" };
  const installedResponse = await fetch(`${baseUrl}/plugins/mcp`, {
    method: "POST", headers, body: JSON.stringify({ name: "node-runtime-fixture", servers: { local: {
      command: process.execPath, args: [path.join(root, "test", "fixtures", "plugin-mcp-server.mjs")],
    } } }), signal: AbortSignal.timeout(10_000),
  });
  assert.equal(installedResponse.status, 201, await installedResponse.text());
  // Retrieve the stable ID after installation through the catalog.
  const catalog = await fetch(`${baseUrl}/plugins`, { headers }).then(response => response.json());
  const fixture = catalog.plugins.find(plugin => plugin.name === "node-runtime-fixture");
  assert(fixture, "MCP plugin must appear in the Node daemon catalog");
  const tested = await fetch(`${baseUrl}/plugins/${encodeURIComponent(fixture.id)}/mcp/local/test`, {
    method: "POST", headers, body: "{}", signal: AbortSignal.timeout(30_000),
  });
  assert.equal(tested.status, 200);
  const result = await tested.json();
  assert.equal(result.status, "connected", JSON.stringify(result));
  assert.equal(result.toolCount, 1);
} finally {
  if (daemon.exitCode === null) {
    daemon.kill("SIGTERM");
    const stopped = await Promise.race([
      once(daemon, "exit").then(() => true),
      new Promise((resolve) => setTimeout(() => resolve(false), 10_000)),
    ]);
    if (!stopped && daemon.exitCode === null) {
      daemon.kill("SIGKILL");
      await once(daemon, "exit");
    }
  }
  await rm(directory, { recursive: true, force: true });
}
console.log(
  `Node.js ${process.versions.node}: daemon startup, authenticated API, native MCP runtime and graceful shutdown passed`,
);

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not select a free port");
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

async function waitForDaemon() {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (daemon.exitCode !== null) throw new Error(`Daemon exited before becoming ready:\n${output}`);
    try {
      const response = await fetch(`${baseUrl}/health`, {
        headers: { authorization: "Bearer node-runtime-check" },
        signal: AbortSignal.timeout(500),
      });
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Daemon did not become ready:\n${output}`);
}
