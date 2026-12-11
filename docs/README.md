# Documentation

[Windows Douyin workbench](douyin-windows-workbench.md) covers the EXE export, local phone preview and Codex-assisted official IDE tests.


Start with [CONTRIBUTING.md](../CONTRIBUTING.md) for your first contribution.
The [中文快速指引](contributing.zh-CN.md) summarizes the same workflow in Chinese.
[maintaining.md](maintaining.md) covers triage, review, the `dev`/`main` transition,
and release preparation.
[Public account access](public-accounts.md) covers the live account service and recovery.
[本机多账号开发](local-tenant-development.md) explains local accounts and workspace isolation.

Product usage and project development workflows are described in the root-level
[user manual](../使用者使用手册.md) and
[developer manual](../开发者使用手册.md).

Interactive Story teaching materials (Chinese):

- [Scriptwriting demonstration handout, updated](互动影游剧本创作演示课件（更新版）.docx).
- [Full workflow demonstration handout](互动影游工具完整流程演示课件（补充剧本导入与视频匹配）.docx), including script import and video matching.

The [course material scripts](../scripts/course-materials/README.md) retain the
generation and update workflows.

## Where to change things

The browser renderer talks to a local Fastify daemon over HTTP and SSE. The
daemon owns Pi sessions, workspaces, assets, previews, and export builds;
shared modules define contracts.

| Area                             | Code to start with                                                                                                                            | Read first                                                                                                              | Example tests                                                                                                                       |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Agent, chat, and model requests  | `src/daemon/agent.ts`, `src/daemon/pi-agent.ts`, `src/daemon/session-images.ts`, `src/renderer/agent-timeline.tsx`                            | [Runtime](runtime.md), [agent errors](agent-errors.md), [image history](model-image-history.md)                         | `test/agent.test.ts`, `test/agent-errors.test.ts`, `test/session-images.test.ts`                                                    |
| Design and Asset Canvas          | `src/daemon/canvas-workspace.ts`, `src/daemon/canvas-routes.ts`, `src/renderer/canvas-workspace.tsx`, `src/shared/canvas-workspace.ts`        | [Canvas file contract](canvas-agent.md)                                                                                 | `test/canvas-api.test.ts`, `test/asset-canvas-document.test.ts`, `test/canvas-table.test.ts`                                        |
| Preview and game use             | `src/daemon/preview.ts`, `src/daemon/preview-proxy.ts`, `src/renderer/coding-workspace.tsx`, `src/shared/web-game-player.ts`                    | [Preview lifecycle](preview-runtime.md), [game use](runtime.md#agent-game-use) | `test/preview.test.ts`, `test/browser-game-player.test.ts`, `test/preview-proxy.test.ts`                                              |
| Coding agents (Claude Code, Codex, OpenCode) | `src/daemon/agent-runtimes/`, `src/renderer/coding-agents-settings.tsx`, `src/renderer/approval-card.tsx`, `src/shared/agent-runtimes.ts` | [Coding agents](coding-agents.md)                                                                                         | `test/agent-runtime-session.test.ts`, `test/agent-runtime-drivers.test.ts`, `test/agent-runtime-routes.test.ts`                    |
| Providers and media              | `src/daemon/provider-model-settings.ts`, `src/renderer/provider-models.tsx`  | [Custom models](custom-models.md) | `test/provider-model-settings.test.ts`, `test/provider-model-discovery.test.ts` |
| Audio providers                  | `src/shared/audio.ts`, `src/daemon/audio-generation.ts`, `src/daemon/volcengine-tts-provider.ts`, `src/daemon/volcengine-seed-audio-provider.ts`, `src/daemon/canvas-workspace.ts` | [Audio providers](audio-providers.md) | `test/volcengine-tts-provider.test.ts`, `test/volcengine-tts-settings.test.ts`, `test/volcengine-seed-audio-provider.test.ts`, `test/volcengine-seed-audio-settings.test.ts`, `test/tools.test.ts`, `test/game-design.test.ts` |
| Interactive Stories              | `src/shared/playable-*.ts`, `src/daemon/playable-project.ts`, `src/daemon/text-generation.ts`, `src/renderer/playable-editor-workspace.tsx`, `src/renderer/playable-story-tree-panel.tsx`, `src/renderer/playable-script-import.ts` | [Playable Nodes](playable-nodes/README.md) | `test/playable-graph.test.ts`, `test/playable-runtime.test.ts`, `test/playable-project.test.ts`, `test/playable-story-tree.test.ts`, `test/playable-story-tree-sync.test.ts`, `test/playable-story-tree-api.test.ts`, `test/playable-script-import.test.ts`, `test/text-generation.test.ts` |
| Plugins, Skills, and MCP         | `src/daemon/plugin-capabilities.ts`, `src/daemon/plugin-runtime.ts`, `src/daemon/plugin-authoring.ts`, `src/renderer/plugins.tsx`, `plugins/` | [Plugin package and runtime contract](plugins.md)                                                                       | `test/plugin-capabilities.test.ts`, `test/plugin-builder.test.ts`, `test/bundled-plugins.test.ts`                                   |
| Interactive Story exports         | `src/daemon/artifact-builder.ts`, `src/daemon/publish/android-story.ts`, `src/daemon/publish/douyin-prototype.ts`, `src/daemon/publish/pico-apk.ts`, `src/renderer/playable-project-settings-dialog.tsx` | [Android export](android-story-export.md), [platform research](platform-export-research.md) | `test/android-story.test.ts`, `test/playable-project-settings-dialog.test.tsx`, `test/app.test.ts` |
| Shared UI and project navigation | `src/renderer/app.tsx`, `src/renderer/projects.tsx`, `src/renderer/project-shell.tsx`, `src/renderer/styles.css`                              | [Local setup](../CONTRIBUTING.md#start-local-development), the affected module guide                                    | `test/projects-page.test.ts`, `test/project-card.test.ts`, `test/project-types.test.ts`                                             |
| First-run setup                  | `src/renderer/onboarding.tsx`, `src/renderer/onboarding-demo.tsx`, `src/renderer/use-onboarding.ts`, `src/renderer/use-model-provider-auth.ts`, `src/renderer/custom-provider-dialog.tsx`, `src/daemon/onboarding.ts`       | [First run](../README.md#first-run), [setup state](runtime.md#first-run-setup)                                             | `test/onboarding.test.ts`, `test/onboarding-renderer.test.tsx`                                                                         |

These are entry points, not an exhaustive ownership map. HTTP API and event
definitions live in the code; use the corresponding shared types and tests
when changing a contract.

Project workspaces return to their entry page using the top-left Back arrow.
The destination survives conversation/view changes and refreshes in the same
tab; a project link opened without an entry page returns to Projects. The
Projects URL preserves its type filter, search (`q`), and name sorting
(`sort=name`) when returning or refreshing. See the
[workspace return example](assets/project-return-navigation.webp).

## Architecture and feature guides

[Workbench appearance](workbench-appearance.md) covers the black-and-cyan browser
theme, appearance preferences, and the boundary between editor chrome and game
content.

[Git changes in Code](workspace-git.md) covers the read-only project changes
view, its comparison baseline and refresh behavior.

[Douyin web preview](douyin-web-preview.md) describes previewing the current export and opening an existing package locally in the browser.
[Platform export research](platform-export-research.md) compares domestic and
international game, interactive-video, and short-drama delivery formats, SDKs,
developer tools, and the limits of the current exporters.
[Douyin Mini Game and Red Fruit research](douyin-redfruit-export-research.md)
records official runtime, video, package-size, host, and submission findings,
including what remains unverified.
[Interactive short-drama gap analysis](interactive-short-drama-gap-analysis.md)
compares the supplied industry方案 with current editor, runtime, export, risk,
and validation capabilities, and includes a staged delivery schedule.
[Android Interactive Story export](android-story-export.md) documents local
APK/AAB builds, signed content-only updates, and the store-signing boundary.

[Turn file changes and Undo](checkpoints.md) covers message checkpoints, file
conflicts, workspace versions, and recovery. Start with `src/daemon/checkpoints.ts`,
`src/daemon/agent.ts`, and `src/renderer/turn-changes.tsx`; the focused suites
are `test/checkpoints.test.ts`, `test/turn-checkpoints.test.ts`, and
`test/checkpoint-routes.test.ts`.

| Document                                         | Purpose                                                                                                                        |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| [runtime.md](runtime.md)                         | Process boundaries, toolchains, proxies, trust boundary, game use, and persistence.                                            |
| [agent-runtimes.md](agent-runtimes.md) | Native runtime architecture, accepted design decisions, delivery status, and validation boundaries. |
| [preview-runtime.md](preview-runtime.md)         | Startup modes, dependency installation, leases, browser storage, and diagnostics.                                              |
| [runtime-recovery.md](runtime-recovery.md)       | Preview isolation, daemon supervision, reconnect behavior, and recovery scenarios.                                             |
| [canvas-agent.md](canvas-agent.md)               | Canvas files, concurrent editing, agent tools, media, and migration.                                                           |
| [coding-agents.md](coding-agents.md)             | Coding agent CLIs: discovery, sessions, tools, approvals, isolation, and adding an agent.                                      |
| [plugins.md](plugins.md)                         | Plugin packages, configuration, credentials, MCP sessions, authoring, and migration.                                           |
| [custom-models.md](custom-models.md)             | Provider protocols, capabilities, visibility, model definitions, and defaults.                                                 |
| [agent-errors.md](agent-errors.md)               | Error classification, diagnostics, redaction, and the Pi compatibility patch.                                                  |
| [model-image-history.md](model-image-history.md) | Request image budgets, recall, OpenAI continuation, and file lifecycle.                                                        |
| [ui-languages.md](ui-languages.md)               | Renderer translations, language selection, what stays in English, and terminology.                                             |

[Playable Nodes](playable-nodes/README.md) has its own vocabulary and index:
[runtime](playable-nodes/runtime.md) is the node contract,
[authoring](playable-nodes/authoring.md) describes the editor, and
[agent](playable-nodes/agent.md) describes agent context and tools.
[vision](playable-nodes/vision.md) preserves the rationale for the redesign.

## Contribution and repository policies

| Document                                           | Purpose                                                                            |
| -------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [README.md](../README.md)                          | Product overview, installation, and first-run instructions.                        |
| [CHANGELOG.md](../CHANGELOG.md)                    | User-visible changes collected during release preparation.                        |
| [CONTRIBUTING.md](../CONTRIBUTING.md)              | Setup, branches, verification, PRs, and optional integrations.                     |
| [中文快速指引](contributing.zh-CN.md)              | A short Chinese entry point; the full contribution rules are in `CONTRIBUTING.md`. |
| [maintaining.md](maintaining.md)                   | Maintainer triage, reviews, repository settings, and releases.                     |
| [AGENTS.md](../AGENTS.md)                          | Repository instructions for coding agents.                                         |
| [Issue and PR labels](../.github/LABELS.md)        | Label definitions, progress states, and automation.                                |
| [PR template](../.github/PULL_REQUEST_TEMPLATE.md) | Change rationale, related issues, verification, and limitations.                   |
| [SECURITY.md](../SECURITY.md)                      | Private vulnerability reporting and supported versions.                            |
| [LICENSE](../LICENSE)                              | Apache 2.0 contribution and distribution terms.                                    |

Issue forms and CI configuration live in `.github/`. Toolchain versions and
commands live in `package.json`; environment examples are in `.env.example`.

## Bundled plugin instructions and asset licenses

These instructions are shipped with the product and guide its game-making
agent. Editing them changes a plugin workflow; see the plugin verification
guidance in [CONTRIBUTING.md](../CONTRIBUTING.md#make-and-check-your-change).

- [Game Studio](../plugins/game-studio/skills/game-studio/SKILL.md),
  [Game Foundations](../plugins/game-studio/skills/game-foundations/SKILL.md),
  and [Game QA](../plugins/game-studio/skills/game-qa/SKILL.md).
- [Web Game Studio](../plugins/web-game-studio/skills/web-game-studio/SKILL.md),
  [Web Game Foundations](../plugins/web-game-studio/skills/web-game-foundations/SKILL.md),
  [Game Playtest](../plugins/web-game-studio/skills/game-playtest/SKILL.md),
  [Game UI Frontend](../plugins/web-game-studio/skills/game-ui-frontend/SKILL.md),
  [Phaser 2D](../plugins/web-game-studio/skills/phaser-2d-game/SKILL.md),
  [React Three Fiber](../plugins/web-game-studio/skills/react-three-fiber-game/SKILL.md),
  [Three.js](../plugins/web-game-studio/skills/three-webgl-game/SKILL.md),
  [Sprite Pipeline](../plugins/web-game-studio/skills/sprite-pipeline/SKILL.md),
  and [Web 3D Assets](../plugins/web-game-studio/skills/web-3d-asset-pipeline/SKILL.md).
- [Three.js World](../plugins/threejs-world/skills/threejs-world/SKILL.md) and
  its references: [world contract](../plugins/threejs-world/skills/threejs-world/references/world-contract.md),
  [world expansion](../plugins/threejs-world/skills/threejs-world/references/world-expansion.md),
  [presentation](../plugins/threejs-world/skills/threejs-world/references/presentation.md),
  [validation](../plugins/threejs-world/skills/threejs-world/references/validation.md),
  and [expansion example](../plugins/threejs-world/skills/threejs-world/references/expansion-example.txt).

Asset-specific terms are documented in the
[provider logo notes](../src/renderer/assets/providers/README.md) and the
[Home](../src/renderer/assets/home/OFL.txt) and
[Sidebar](../src/renderer/assets/sidebar/OFL.txt) font licenses.
