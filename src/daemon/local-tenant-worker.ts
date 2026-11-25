import { mkdir } from "node:fs/promises";
import path from "node:path";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { createApp } from "./app.js";
import { ensureOhMyGamePiEnvironment } from "./pi-agent.js";
import { OnboardingStore } from "./onboarding.js";
import {
  LOCAL_MODEL_PROVIDER,
  LOCAL_MODEL_SOCKET,
  startWorkspaceModelBridge,
  type LocalModelManifest,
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
const modelManifest = process.env.OHMYGAME_TENANT_MODEL
  ? (JSON.parse(process.env.OHMYGAME_TENANT_MODEL) as LocalModelManifest)
  : undefined;
const bridge = modelManifest
  ? await startWorkspaceModelBridge(
      path.join(path.dirname(socket), LOCAL_MODEL_SOCKET),
    )
  : undefined;
const app = createApp({
  dataDirectory,
  piAgentDirectory,
  preinstalledPluginsDirectory: "/app/.runtime/preinstalled-plugins",
  localDebug: false,
  ...(bridge && modelManifest
    ? {
        createModelRuntime: async () => {
          const runtime = await ModelRuntime.create({
            authPath: path.join(piAgentDirectory, "auth.json"),
            modelsPath: path.join(piAgentDirectory, "models.json"),
          });
          runtime.registerProvider(LOCAL_MODEL_PROVIDER, {
            name: modelManifest.providerName,
            api: "openai-completions",
            baseUrl: bridge.baseUrl,
            apiKey: "local-model-relay",
            models: [modelManifest.model],
          });
          return runtime;
        },
      }
    : {}),
});
let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  bridge?.close();
  await app.close().finally(() => process.exit());
}
process.once("SIGTERM", () => void stop());
process.once("SIGINT", () => void stop());
try {
  await app.listen({ path: socket });
  console.log("LOCAL_TENANT_WORKER_READY");
} catch (error) {
  bridge?.close();
  await app.close();
  throw error;
}
