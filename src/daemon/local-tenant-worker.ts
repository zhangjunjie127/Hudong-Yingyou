import { connectMediaRelay } from "./tenant-media-relay.js";
import { MEDIA_SOCKET } from "./tenant-media.js";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { createApp } from "./app.js";
import { ensureOhMyGamePiEnvironment } from "./pi-agent.js";
import { OnboardingStore } from "./onboarding.js";
import {
  tenantModelSocket,
  startWorkspaceModelBridge,
  type TenantProviderManifest,
} from "./local-tenant-model.js";

const socket = process.env.OHMYGAME_TENANT_SOCKET;
if (socket !== "/run/hudong-tenant/daemon.sock") {
  throw new Error("Start the worker through the local tenant launcher.");
}
const home = "/tenant/home";
const dataDirectory = "/tenant/data";
const piAgentDirectory = path.join(dataDirectory, "pi-agent");
process.env.PI_CODING_AGENT_DIR = piAgentDirectory;
await mkdir(home, { recursive: true, mode: 0o700 });
await mkdir(dataDirectory, { recursive: true, mode: 0o700 });
await ensureOhMyGamePiEnvironment(piAgentDirectory);
const onboarding = new OnboardingStore(dataDirectory);
await onboarding.load();
await onboarding.initialize({ status: "skipped", step: "welcome" });
const manifests: TenantProviderManifest[] = JSON.parse(
  process.env.OHMYGAME_TENANT_MODELS ?? "[]",
);
const bridges = await Promise.all(
  manifests.map((manifest, index) =>
    startWorkspaceModelBridge(
      path.join(path.dirname(socket), tenantModelSocket(index)),
      manifest.api,
    ),
  ),
);
const personal = manifests.find(m => m.id === "hudong-personal")?.models[0];
const app = createApp({
  personalModel: personal ? { provider: "hudong-personal", id: personal.id } : undefined,
  tenantMedia: process.env.HUDONG_MEDIA_RELAY === "1" ? connectMediaRelay(path.join(path.dirname(socket), MEDIA_SOCKET)) : undefined,
  dataDirectory,
  piAgentDirectory,
  preinstalledPluginsDirectory: "/app/.runtime/preinstalled-plugins",
  localDebug: false,
  ...(manifests.length
    ? {
        createModelRuntime: async () => {
          const runtime = await ModelRuntime.create({
            authPath: path.join(piAgentDirectory, "auth.json"),
            modelsPath: path.join(piAgentDirectory, "models.json"),
          });
          for (const [index, manifest] of manifests.entries()) {
            runtime.registerProvider(manifest.id, {
              name: manifest.name,
              api: manifest.api,
              baseUrl: bridges[index]!.baseUrl,
              apiKey: "local-model-relay",
              models: manifest.models,
            });
          }
          return runtime;
        },
      }
    : {}),
});
let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  for (const bridge of bridges) bridge.close();
  await app.close().finally(() => process.exit());
}
process.once("SIGTERM", () => void stop());
process.once("SIGINT", () => void stop());
try {
  await app.listen({ path: socket });
  console.log("LOCAL_TENANT_WORKER_READY");
} catch (error) {
  for (const bridge of bridges) bridge.close();
  await app.close();
  throw error;
}
