# Interactive Story & Game Studio

Browser edition for creating interactive stories, films, and games with local project files and optional AI assistance.

[简体中文](README.zh-CN.md)

## What you can do

- Organize stories into scenes and build branching interactive experiences.
- Work with project files and media assets in one place.
- Preview interactive experiences and browser games, then export your work.
- Add model providers when you need AI features. The app can be opened without model credentials.

## Checking an interactive film

Use **Project settings → Project check** to review scene links, video timing and unplayed exits. The 30-second video minimum applies to a whole independent branch before convergence, not to each scene. Short or unmeasured branches are advisory only. Simulated transitions check links, not gestures. Actual playtest coverage is local to this browser.

Download the **Video delivery list** from the screenplay download menu. Match filenames such as `01-04A.mp4` to episode 1, scene 4A. Multiple scenes competing for the same file require confirmation. The model list's **Test writing** sends a small, potentially billable sample only after confirmation; it does not send the project script.

## Run from source

Requirements: Bun 1.4.2 or newer and Node.js 22.19 or newer. Windows 10/11 is the documented development environment.

```powershell
git clone https://github.com/zhangjunjie127/Hudong-Yingyou.git
cd Hudong-Yingyou
bun install --frozen-lockfile
bun run dev
```

Open `http://127.0.0.1:43120` after the development server starts. Keep the terminal open while using the app. The first run needs network access to install dependencies and prepare bundled plugins.

AI conversations and media generation require providers configured in the app's settings. Keep API keys and personal configuration out of the repository.

## Developer checks

```powershell
bun run test
bun run typecheck
bun run build:renderer
bun run test:node-runtime
```

For setup and project structure, see the [contribution guide](CONTRIBUTING.md).

## Manuals

- [User manual](使用者使用手册.md): product areas and the interactive-story workflow.
- [Developer manual](开发者使用手册.md): local setup, architecture, verification, and sharing boundaries.

## Source and license

This browser edition is based on [WhiteTowerAI/ohmygame](https://github.com/WhiteTowerAI/ohmygame). The source is distributed under [Apache-2.0](LICENSE); retain the license and applicable attribution notices when redistributing it.
