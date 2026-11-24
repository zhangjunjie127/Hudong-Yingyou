# Runtime

The canvas text generation endpoint accepts an optional `maxOutputTokens`
integer from 1 to 12,000. When supplied, the daemon caps it at the selected
model's output limit and reports a length-truncated response as an error. When
omitted, the existing 2,000-token default remains in effect. Screenplay
analysis requests a larger budget for its structured per-scene result.

```text
┌──────────── Browser renderer ───────────────────────┐
│  Conversation            │  Live preview / watch    │
└──────────────┬──────────────────────────────────────┘
               │ local HTTP + SSE (127.0.0.1)
┌──────────────┴──────── Local daemon ────────────────┐
│  Pi agent · playtest · Asset Canvas · plugins · MCP │
│  project workspaces · preview dev server            │
└──────────────────────────────────────────────────────┘
```

The app and project data run locally. The code is the source of truth for
the HTTP API and event names; this document covers the parts that are not
obvious from it.

## Processes

`bun run dev` starts the React renderer on `http://127.0.0.1:43120` and the
Fastify daemon on `http://127.0.0.1:43110`. Vite proxies the renderer's `/api`
requests to the daemon.

Bun 1.4.2 installs dependencies and executes builds, tests, and most preparation
scripts. Pinned Plugin archives are prepared with Node and store their entries
uncompressed, so their locked ZIP checksums do not depend on the zlib build;
the standalone daemon and `bun run start` use Node.js 22.19+ explicitly.
New workspaces still default to npm, and existing package-manager choices remain
authoritative.

Build and test commands select Bun explicitly. `bunfig.toml` disables automatic
dotenv loading, automatic peer installation, and global Node-to-Bun substitution,
so a daemon's `node` command runs the real Node executable. Runtime preparation
loads `.env.local` while preserving values supplied by the parent process.
`bun run test:node-runtime` builds the daemon and checks startup and its API
with Node. `PI_CODING_AGENT_DIR` can isolate agent configuration during
verification.

The renderer receives a small runtime event stream over SSE rather than Pi's
internal event objects. Reconnects replay recent events, and conversations are
restored from Pi's session files, so a reload does not lose or duplicate turns.

The conversation history menu can delete an idle conversation after confirmation.
This removes its session history and local composer draft while keeping the
project and its workspace files. Other open views receive the deletion event.
Images in conversation messages can be opened in a larger preview and closed
with Escape.

Preview failures stay with their project and do not stop the daemon. Restart the
local development command if the daemon itself exits.
See [preview configuration and lifecycle](preview-runtime.md) for startup modes,
automatic policy, idle collection, logs, and browser storage.

## First-run setup

The home route reads the daemon's `/settings/onboarding` preference before
opening the studio. The daemon stores version 1 state in `onboarding.json`
under its data directory: `status` is `pending`, `completed`, or `skipped`,
and `step` is `welcome` or `connect`. Atomic, serialized writes retain the
current step across restarts. Completing setup requires a language model in
the same enabled, visible catalog used by the home composer. This checks
configuration and catalog availability, without sending an inference request.
The provider screen enables **Start creating** only when a language model is
available; it records `completed`. Until then, a separate **Skip and start**
text button without a hover background records `skipped` and allows
configuration later in Settings; it is hidden once a model is ready.
**Next** and the provider screen's actions sit near the bottom, above the
step indicators.

Settings → Providers and the setup list share one grouping. Every working
connection, including free cloud and local services, is under **Connected
providers**. Unconnected providers follow as **Free cloud**, **Popular
providers** (OpenAI, Anthropic, OpenRouter, Google, DeepSeek,
filtered by capability), **Local providers**, and the collapsed **More
providers**.

The setup list shows language providers only. Without a search, connected and
popular providers come first, and the rest, including local services, stay
under **More providers**. The legacy OpenAI Codex entry is hidden unless it is
already connected, because OpenAI sign-in covers ChatGPT subscriptions.
Searching lists every match. Saved
built-in and custom connections show **Connected** instead of offering setup
again. Disabled connections offer **Enable** without changing credentials.
Before starting or retrying setup, the renderer refreshes the provider's saved
state to avoid reopening a connection that changed since the list loaded.
Existing provider credentials and models can be edited from Settings.

Connecting, adding, or enabling a provider during setup makes its recommended
language model the global default. Navigation and completion stay disabled
until the default is saved, including during catalog refreshes. If saving
fails, **Retry** saves the default again without repeating authorization.
The recommendation mirrors Pi's
per-provider defaults for the popular providers and falls back to the
provider's first visible model. The ready line names the default model and its
provider; with more than one model available, it is a menu that changes the
default.

An installation with no preference but existing projects or a configured
language provider is marked completed once. Media credentials alone do not
count as language setup. A saved completion or skip remains valid if providers
are later removed. Damaged preferences are logged and reinitialized rather
than blocking project access. Project links, playtest windows, and thumbnail
renderers do not pass through the home gate.

**Settings → About → View getting started** reopens the welcome. Moving to the
connection step with **Next** saves a pending preference again. The two bottom
step indicators are buttons for switching between the welcome and provider
screens. Selecting the provider step also returns from its inline forms to
the provider list. Step navigation is disabled while saving. The welcome's
illustration plays once per visit in 5.2 seconds. Only the forming game world
is visible at first: terrain rises, paths unfold, water reshapes, and trees
grow in sequence. Its outline then morphs into a small puteng game logo beside
the wordmark, followed by **Your own game studio.** and **Next**. Hidden
controls stay out of keyboard navigation. Reduced-motion preferences show the
final logo, title, and controls immediately. The connection screen reuses
the daemon's provider authentication flow and custom-provider form; it does
not require a puteng game cloud account. The add button beside provider search
opens that form inline. Settings uses the same form in its existing dialog.
Saving or cancelling returns to the provider list without adding a persisted
setup step. Image and video connections and default models are configured
in Settings and do not change the language-only completion requirement.

## Network proxy

**Settings → Network** configures the application's network connection. Pi's
agent sessions and model requests run in the local daemon, so proxying only the
renderer would not cover the agent.

![Network settings with Manual selected and a saved proxy URL](assets/network-settings.webp)

- **Direct** is the default for new installations. It clears inherited
  application proxy variables. System TUN and VPN routing still apply. An
  installation that already has projects, agent settings or a setup record but
  never saved network settings keeps **Automatic**, its earlier behavior. The
  first start records the chosen mode in `network-settings.json`.
- **Manual proxy** uses one HTTP/HTTPS proxy URL for both request schemes. For
  Clash, enter its HTTP or Mixed port, such as `http://127.0.0.1:7890`.
- **Automatic** uses `HTTP_PROXY` / `HTTPS_PROXY` (including lowercase variants)
  when present, otherwise it connects directly.

Existing saved modes are retained. Users who previously used the default
Automatic mode without saving settings now start with Direct; select and save
Automatic to keep inheriting proxy settings.

Settings are stored in `network-settings.json` under the daemon data directory.
The panel opens with the saved proxy mode selected, or Direct when no settings
have been saved. Unsaved edits are marked.
Saving a new proxy does not change active connections. Restart the standalone
daemon to apply a changed effective proxy route and refresh existing MCP child
processes and long-lived network connections. Environment files load before
proxy initialization, with parent variables taking precedence.

The daemon fetch dispatcher and new tool/MCP child-process environments share
the startup policy. Tools such as Python and npm must still support the proxy
variables they inherit. `localhost`, `.localhost`, `127.0.0.1`, and IPv6 `::1`
always bypass the proxy; advanced settings add more hosts. Automatic mode also
preserves inherited `NO_PROXY` exclusions. Proxy credentials supplied through
environment variables stay in the host processes and are removed from
settings/diagnostics returned to the renderer.

**Test connection** tests the current form, including unsaved settings, through
an isolated connection. It makes a bounded HTTPS HEAD request to
`https://api.openai.com/v1/models` without model credentials or redirects. An
HTTP response, including 401 or 403, confirms transport reachability, not model
access or successful inference. Results show elapsed time, with the tested
connection and HTTP status in a tooltip. The test neither saves the draft nor
changes the global dispatcher or the next-startup configuration. Automatic mode
uses the environment variables available to the daemon.

This first version accepts HTTP/HTTPS proxies. Manual SOCKS proxies, proxy
authentication fields, and `ALL_PROXY` are not supported. System detection
selects the first supported route for `https://api.openai.com` at startup; it
does not reproduce PAC rules for each destination or retry a PAC fallback list.
Use a fixed HTTP/Mixed proxy or TUN when destination-specific PAC rules are
required. Model **Base URL** fields describe API service/relay endpoints and
must not contain a Clash forward-proxy address.

## Trust boundary

Pi runs in trusted-local mode. The workspace is Pi's working directory, but
`cwd` is not an operating-system security boundary, and enabled Pi tools run
without a puteng game approval prompt. Provider credentials stay in the daemon
and are never written to workspaces or returned to the renderer.

The daemon may receive its access token in `OHMYGAME_DAEMON_TOKEN`; it removes
the variable at startup, though the original environment may still be visible
in process listings. No process the daemon starts inherits the token: preview
servers, dependency installs, export builds, the Agent's shell, stdio MCP
servers, and Git. Project processes also run without the daemon's other
settings (`OHMYGAME_*`, `DAEMON_HOST`, `DAEMON_PORT`).

## Agent game use

General Game projects open on Design as engine-independent workspaces with
Code, Design, Assets and Web preview. The bundled Game Studio plugin provides game production,
architecture, and verification Skills for General Game, Godot, and Interactive
Story projects. Web Game keeps its independent Web Game Studio plugin and
existing creation instructions. Plugins are enabled by default; a saved disabled
setting is respected when creating a project or agent session. Compatible
Skills are listed for the agent, which reads the relevant ones for its task.

General Game's **Web preview** switch in **Project settings** is on for newly
created projects. Existing projects retain their saved switch; projects without
the setting remain off. Adding a dev script does not override an explicit opt-out.
The switch is available from Design, Code and Preview, and exposes Preview and
Play. It can be enabled before browser
output exists; automatic preview starts when its
configured script, static HTML, or custom command becomes runnable. Disabling it stops the preview server and returns
the workspace to Code if Preview was selected. The switch survives reload and
duplication. Native Electron, Tauri and Godot scripts are not treated as Web
servers. Web Game keeps its existing preview behavior.

The browser editor displays web previews in an iframe and can open a preview in
a separate browser tab. Use the browser's normal controls to play and inspect
the game. This browser-only build does not include native playtest windows or
Electron's `game_use` driver. See [preview lifecycle](preview-runtime.md) for
storage, diagnostics, and browser behavior.

## Persistence

Each project lives under the daemon data directory:

```text
projects/<project-id>/
├── project.json   project identity and latest publication
├── cover.webp     uploaded cover, retained while automatic mode is enabled
├── cover-auto.webp last automatic cover, retained when a custom cover is applied
├── cover-frozen.webp frozen automatic cover or Interactive Story thumbnail
├── cover-state.json explicit cover mode, including when no cover exists
├── preview-origin.json stable local preview port
├── checkpoints/   snapshots of the workspace, one bare Git repository
├── workspace/     the project files or an existing local folder
└── session/       Pi session files, one per conversation
```

Removing a project never deletes an existing folder used as its workspace.
Choosing a folder that is already a project's workspace when creating a project
opens that project instead; a folder inside another workspace can hold a
project of its own.

New projects created without an explicit name can be named once from their first
meaningful chat request, using the conversation's selected language model and
the request's language. This separate background request has a 15-second limit
and never blocks the agent turn. Greetings, attachment-only messages and failed
naming requests leave the project eligible for a later message. Manual names,
duplicates and legacy projects are preserved; a delayed AI result cannot replace
a manual rename. The optional `nameSource` field in `project.json` records
`default`, `ai` or `manual`; an absent field is treated as legacy data.
Project lists use the existing two-second activity poll to receive names, even
after a short turn finishes. `/projects/activity` returns `{ activity, names }`;
`names` contains only each project's `id`, `name` and optional `nameSource`.

## Checkpoints

When the user stops a conversation, Chat immediately shows that stopping is in
progress and keeps the turn active until cancellation completes. Interactive
Story creation propagates the stop signal through novel generation, summaries,
adaptation, and scene analysis; it does not start saving the Story Tree after
cancellation. A source novel saved before the stop remains available.

All project types record private workspace snapshots before each consumed user
message and when its run ends. Finished, failed and cancelled turns show their
net file changes in Chat. The project does not need Git; snapshot storage stays
beside the workspace without changing its `.git`, branches or index.

**Undo** takes back one turn's files while preserving the conversation, and
**Reapply** restores their exact pre-undo contents. Editing a message preserves
files. **Restore to before this message** explicitly restores the workspace and
rewinds the selected conversation. These operations coordinate project writes,
check later edits for conflicts, and retain recovery data if interrupted.

See [turn file changes and recovery](checkpoints.md) for the UI, file scope,
workspace versions, model notices, storage limits, and API routes, and
[Git changes in Code](workspace-git.md) for the read-only repository view.

## Project covers

Projects without an image use a small Solar outline icon on a moderately saturated
background. The project ID selects a stable combination, so sorting, filtering,
refreshing or renaming never changes the placeholder. The same renderer is used
on Home, Projects and the project-type entry pages. These placeholders are not
saved as images. Both themes share the palette centralized
in the `--project-cover-*` variables in `src/renderer/styles.css`.

![Stable default project covers](assets/project-placeholders.webp)

Project covers are local project metadata. Automatic capture uses the latest
preview image or an Interactive Story Scene thumbnail when available. Disabling
**Automatic** freezes the current cover; enabling it returns to the latest
automatic cover. Automatic captures cannot overwrite a custom cover, including
captures already in flight. Existing covers from older app versions are
protected as custom covers until **Automatic** is enabled. The preference
survives restarts, and duplicating a project preserves its covers and mode.
