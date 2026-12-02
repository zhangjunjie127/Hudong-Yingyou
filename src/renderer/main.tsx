import { createRoot } from "react-dom/client";
import { App } from "./app.js";
import { AuthProvider, LocalTenantAuthProvider } from "./auth.js";
import { localTenantMode } from "./local-tenant-session.js";
import { PlaytestPage } from "./playtest.js";
import { NodeThumbnailPage } from "./node-thumbnail.js";
import { parseAppRoute } from "./routes.js";
import { applyAppearance, readAppearance } from "./appearance.js";
import { initializeAnalytics } from "./analytics.js";
import { initializeRuntimeConnection } from "./runtime-connection.js";
import { installInsecureContextFallbacks } from "./insecure-context.js";
import { ErrorBoundary } from "./error-boundary.js";
import "./styles.css";
import "./vertex-theme.css";
import "./sign-in-page.css";
import { t } from "./i18n.js";

// Runs before any component reads `crypto.randomUUID` or `navigator.clipboard`.
installInsecureContextFallbacks();

const root = document.getElementById("root");
if (!root) throw new Error("Renderer root was not found");
const route = parseAppRoute(window.location.hash);
if (!localTenantMode) initializeAnalytics();
applyAppearance(readAppearance());
await initializeRuntimeConnection();
const page = route.page === "thumbnail" ? (
  <NodeThumbnailPage projectId={route.projectId} nodeId={route.nodeId} />
) : route.page === "playtest" ? (
  <PlaytestPage projectId={route.projectId} conversationId={route.conversationId} />
) : null;
createRoot(root).render(
  <ErrorBoundary
    label={t("errorBoundary.label.application")}
    onHome={page ? undefined : () => { window.location.hash = "#/projects"; }}
  >
    {localTenantMode ? (
      <LocalTenantAuthProvider>{page ?? <App />}</LocalTenantAuthProvider>
    ) : route.page === "thumbnail" ? page : <AuthProvider>{page ?? <App />}</AuthProvider>}
  </ErrorBoundary>,
);
