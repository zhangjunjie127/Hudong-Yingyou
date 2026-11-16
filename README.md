<div align="center">

<img src="docs/assets/banner-puteng.webp" alt="puteng game — the open-source studio for making games with AI" width="100%" />

**Your own one-person game studio.** Everything you need to make games with AI, in one app. Bring your own key.

<p>
  <a href="#how-its-built"><img src="https://img.shields.io/badge/built%20on-Pi-7c3aed?style=flat-square" alt="Built on Pi" /></a>
  <a href="#any-model-your-keys"><img src="https://img.shields.io/badge/models-40%2B%20providers%20%C2%B7%20BYOK-black?style=flat-square" alt="40+ model providers, BYOK" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-blue?style=flat-square" alt="License Apache 2.0" /></a>
  <a href="https://discord.gg/TkrgvGQ2Zc"><img src="https://img.shields.io/badge/Discord-join-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Join Discord" /></a>
</p>

<p>
  <b>English</b> · <a href="README.zh-CN.md">简体中文</a>
</p>

https://github.com/user-attachments/assets/4d5805fe-92a2-40b4-a232-c7452f9a796a

</div>

> [!NOTE]
> 🚧 puteng game is in beta. Expect rough edges. Join us and let's build it together!

## What it is

Making a game takes design docs, 2D art, models, video, code, and somewhere
to put it when it's done. Today those live in five or six different tools.
puteng game puts them in one app: describe your game, and the agent helps design
it, make assets, and build it for you to run in the browser.

Two core design ideas shape it:

1. **Everything lives on a canvas.** Design docs, concept art, imported 3D
   models, and video sit side by side on one board. One character sketch can
   grow into more art or a video, and everything is ready to use in your game.
2. **The agent does the work.** It drives the canvas the way you would:
   drafting the design doc, creating artwork from a character sketch, and
   writing the code.

It's open source and works with 40+ model providers through Pi, from Anthropic
and OpenAI to DeepSeek and Qwen. Your keys stay on your machine, there are no
per-run credits, and what you make is yours.

## Features

### 🤖 Agent: drives the canvas and builds the game

The agent works the canvas the way you would: it drafts the design doc, lays
out boards, and generates assets on them. Then it reads the design doc, writes
the code, and runs the game in a live browser preview for you to play. Along the
way it can generate images and video, search the web, and use MCP servers or
the Codex and Claude Code plugins you already have.

### 🎨 Canvas: design docs, art, video, and 3D on one board

Every game project has a design space: a main design doc plus boards where
the doc, images, video, and imported 3D models sit side by side. Nodes can use
each other as references, so one character design can lead to more images or a
video. Imported GLB models can be inspected and previewed in the shared Asset
Library.

https://github.com/user-attachments/assets/5a35964d-87b3-4153-8b1b-fc6deced5bb3

## What you can make

Three games our team made with puteng game:

<table>
  <tr>
    <td width="33%"><img src="docs/assets/showcase/interactive-film.webp" alt="Interactive film made with puteng game: a monkey warrior dodges a sword strike" width="100%" /></td>
    <td width="33%"><img src="docs/assets/showcase/island-builder.webp" alt="Island builder made with puteng game: building a workshop on a floating dock" width="100%" /></td>
    <td width="33%"><img src="docs/assets/showcase/deckbuilding-roguelike.webp" alt="Deckbuilding roguelike made with puteng game: playing cards in a gothic battle" width="100%" /></td>
  </tr>
  <tr>
    <td align="center">Interactive film</td>
    <td align="center">Island builder</td>
    <td align="center">Deckbuilding roguelike</td>
  </tr>
</table>

### 🎮 Web games

**The best place to start.** 2D and 3D games for the browser, built with
Three.js, React Three Fiber, or Phaser. The agent follows a complete web game
workflow: a design doc, key-screen mockups, production art, a playable core
loop, and playtesting in the live preview. Games fit any window size and support
touch. The project is a normal web project you can open in any editor.

### 🎬 Interactive stories

Interactive films, visual novels, and story games. Each screen is a free web
page with its own images, video, and code: a main menu, a case archive, a
dialogue, a puzzle. You connect them on a graph, and the runtime handles state,
saves, and navigation. The architecture and authoring model are documented in
[Playable Nodes](docs/playable-nodes/README.md).

<!-- TODO(asset): screenshot or GIF, Node Graph with two finished screens,
made with puteng game. Leave out until there is a real one. -->

### 🎲 General games: any engine or stack

**General Game** doesn't assume an engine or stack. Start from an idea, bring a
project in any engine, or make tools and content for your game. The Game Studio
plugin coordinates design, production art, implementation, and verification
across engines.

When the output is a web page, preview and playtesting work as they do for Web
games; native games use their engine's own tools. See
[General Game details](docs/runtime.md#agent-game-use). **Making a browser
game? Choose Web Game**: it is tuned for the browser.

## How it's built

The idea that holds this together: one agent drives every part of the studio.

**1 · A full Pi agent with a GUI.** puteng game runs
[Pi](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) with its
full toolset and persistent sessions, in a GUI built for watching results
rather than reading diffs. Close the app, come back, and the project,
conversation, and context are still there. You describe, review, and steer;
editing by hand is always possible, but it is not the main path.

**2 · Every workspace is files.** A web game is a normal web project. A design
doc is Markdown, and boards and the Asset Canvas share one JSON node model. An
interactive story is a node graph on disk. Each comes with an `AGENTS.md` and
JSON schemas, so the agent edits them the same way it edits code, and the
visual editors read and write the same files.

**3 · Games are tool calls.** Playing the game (`game_use`), generating media,
and checking story nodes are ordinary Pi tools, next to its coding tools. That
is why the agent can chain them: draft a design, make the art, write the code,
and play the result in one conversation.

## Any model, your keys

puteng game does not lock you into one model or charge per run.

- **Coding models from 40+ providers** through Pi, including Anthropic,
  OpenAI, Google, DeepSeek, Qwen, Kimi, GLM, MiniMax, xAI, Mistral, Groq,
  OpenRouter, Amazon Bedrock, and Vercel AI Gateway.
- **Sign in with a subscription you already have**, such as ChatGPT Plus/Pro or
  GitHub Copilot, or paste an API key.
  <!-- TODO(legal): check each provider's terms before naming more subscriptions -->
- **Coding agents you already use**: Claude Code, Codex, and OpenCode run a
  conversation with their own sign-in, while puteng game keeps its history, Undo,
  canvas, media tools, and plugins. Enable them in Settings; native CLI
  permission limits apply. See [coding agents](docs/coding-agents.md).
- **Media models** for images and video through OpenAI, OpenRouter, Volcengine
  Ark / BytePlus ModelArk.
- **Custom providers and model aliases** with selectable language, image, video
  uses, protocol templates and generation defaults.
  See [custom model configuration](docs/custom-models.md).

Keys stay in the local daemon. They never reach the agent's workspace, your
game, or the renderer.

## Quick start

### Release notes

See [the changelog](CHANGELOG.md) for changes in each release, or open
**Settings → About → Changelog** inside the app.

### First run

![First-run welcome and provider connection screens](docs/assets/first-run-onboarding.png)

puteng game ships without a model. On first launch, a small game world forms and
transforms into the puteng game logo. The wordmark, **Your own game studio.**, and
**Next** appear in sequence over about five seconds.
Click **Next** to connect a model before your first prompt:

1. **Connect a language model.** **Choose your provider** lists available
   providers with their sign-in or API key options. Use the **+** button beside
   search to add a custom or local compatible endpoint in the same window.
   **Start creating** becomes available when a language model is ready. You can
   also choose **Skip and start** to enter without setup and configure a model
   later in **Settings → Providers & Models**. Saved connections show **Connected**.
   Setup resumes where you left off; existing installations go straight to
   the studio.
2. **Add media providers if you want them.** The agent can design and build a
   game with only a language model. Connect image and video providers and
   choose default models in **Settings → Providers & Models** whenever you
   need them. Generating art or video needs its own provider. 3D models can be
   imported as GLB files:

   | To make                      | Connect                                                             |
   | ---------------------------- | ------------------------------------------------------------------- |
   | Design docs, code, playtests | Any language model provider                                         |
   | Images and sprites           | OpenAI (API key), OpenRouter, or Volcengine Ark / BytePlus ModelArk |
   | Video                        | OpenRouter, or Volcengine Ark / BytePlus ModelArk                   |

   Signing in with ChatGPT does not cover image generation. In the OpenAI
   provider's **Image models** section, configure a separate API key and Base URL,
   fetch or manually add image models, enable them and save. This works alongside
   browser sign-in and supports compatible GPT Image relays. API-key chat
   connections can also share their key and endpoint with image generation.

3. **Pick a model and describe your game.** Choose the model in the prompt box
   on the home screen, then describe what you want to make.

Web search works without setup. Sign in under **Account** for account-based
integrations such as free cloud models; local projects need no account.
Reopen the welcome from **Settings → About → View getting started**.

### Run from source

Requires Bun 1.4.2 or newer for the toolchain and Node.js 22.19+ for the daemon.

```bash
git clone --branch main https://github.com/WhiteTowerAI/ohmygame.git
cd ohmygame
bun install --frozen-lockfile
bun run dev            # browser app + local daemon
```

This uses the release branch. For development contributions, start from `dev`
using [CONTRIBUTING.md](CONTRIBUTING.md#fork-and-create-a-branch).
Local development can start without cloud configuration; see
[CONTRIBUTING.md](CONTRIBUTING.md#configuration) for optional integrations.

Design and Asset Canvas share boards, Markdown documents, and local media
under `canvas/`. See [Canvas workspace](docs/canvas-agent.md) for the file
contract and offline migration instructions.

## Privacy

Your projects and keys stay on your machine. Prompts and generation requests go
directly to the model providers you choose. Release builds check for updates
and send anonymous usage events (PostHog, no session recording) and crash
reports (Sentry, no personal data). Builds from source send no telemetry.

## Roadmap

We're working on plain-language playtest reports. See
[Issues](https://github.com/WhiteTowerAI/ohmygame/issues) for what's next, and
vote with 👍 on what matters to you. Want to help? Look for
[`help wanted`](https://github.com/WhiteTowerAI/ohmygame/labels/help%20wanted)
issues.

## Contributing

Issues and PRs are welcome. Start contribution branches from `dev` and target
ordinary PRs at `dev`; `main` receives releases. See
[CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks, and review,
[中文快速指引](docs/contributing.zh-CN.md) for a short Chinese introduction, and
[the documentation index](docs/README.md) for module guides.
Report security issues using [SECURITY.md](SECURITY.md).

## Star History

<a href="https://www.star-history.com/?repos=whitetowerai%2Fohmygame&type=date&legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=whitetowerai/ohmygame&type=date&theme=dark&legend=top-left" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=whitetowerai/ohmygame&type=date&legend=top-left" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=whitetowerai/ohmygame&type=date&legend=top-left" />
  </picture>
</a>

## License

[Apache-2.0](LICENSE). The puteng game name and logo are not covered by the
license.
