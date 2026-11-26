# Contributing to puteng game

puteng game is in beta. Bug reports, documentation improvements, small fixes,
plugins, and feedback from making real games are welcome.

This guide covers the path from choosing work to getting a PR reviewed.
See the [documentation index](docs/README.md) for module guides and the
[中文快速指引](docs/contributing.zh-CN.md) for a short introduction in Chinese.

## Choose something to work on

- Search [existing issues](https://github.com/WhiteTowerAI/ohmygame/issues)
  before reporting a bug. Use the bug report form and include reproduction
  steps, version, platform, and logs with credentials removed.
- Discuss new features and large changes in an issue before implementation.
  Small fixes and documentation corrections can go straight to a PR; an issue
  is useful when the intended behavior needs discussion.
- Look for [`good first issue`](https://github.com/WhiteTowerAI/ohmygame/labels/good%20first%20issue)
  or [`help wanted`](https://github.com/WhiteTowerAI/ohmygame/labels/help%20wanted).
  If none fit, describe the contribution you have in mind in an issue.
- Ask questions and discuss ideas on [Discord](https://discord.gg/TkrgvGQ2Zc).
  Keep decisions and reproduction details in the related issue or PR so others
  can follow them.

Maintainers manage type, area, and progress labels using
[the label workflow](.github/LABELS.md). Acceptance of a feature request does
not by itself mean implementation has been scheduled.

## Fork and create a branch

`dev` is the development integration branch. Start contribution branches from
`dev` and open ordinary PRs against `dev`. `main` is the release branch;
maintainers merge release PRs from `dev` into `main`.

Fork [the repository](https://github.com/WhiteTowerAI/ohmygame/fork), then
replace `YOUR_USERNAME` below with your GitHub username:

```bash
git clone https://github.com/YOUR_USERNAME/ohmygame.git
cd ohmygame
git remote add upstream https://github.com/WhiteTowerAI/ohmygame.git
git fetch upstream
git switch --no-track -c fix/short-description upstream/dev
```

Use `feat/<short-name>`, `fix/<short-name>`, `docs/<short-name>`,
`chore/<short-name>`, or `refactor/<short-name>` for your branch. The long-lived
`dev` and `main` branches are maintained separately. Contributors with write
access can use the same branch conventions in the upstream repository.

Choose the PR's base branch explicitly; GitHub may still suggest `main` during
this transition. The [maintainer guide](docs/maintaining.md) covers migration
and releases.

## Start local development

Install Git, Bun 1.4.2 or newer, and Node.js 22.19 or newer, including npm.
CI pins Bun 1.4.2 and Node.js 22.19.0. Use those versions when investigating a
difference between local checks and CI.

```bash
bun install --frozen-lockfile
bun run dev            # browser app + local daemon
```

For browser development, open <http://127.0.0.1:43120>. Vite forwards API
requests to the daemon at `127.0.0.1:43110`.

No `.env.local`, Supabase setup, or model credentials are needed to start the
app and work on its interface or run the public checks. Development on
localhost uses a local debug account when either Supabase value is missing.
Click **Sign in** to use it.

To develop with separate accounts and workspaces on Linux or WSL, use
[`bun run dev:tenants`](docs/local-tenant-development.md). It serves its own
sign-in page at <http://127.0.0.1:43130/>. The default manual mode uses accounts
issued by the operator; verified email registration is a separate opt-in mode.

New installations show a two-step welcome and model connection flow. Click
**Start creating** on the provider screen after connecting a language model,
or **Skip and start** to enter without setup. Connect a language model there or via
**Manage models** in **Settings → Agents** when testing real agent conversations. Image
and video generation need their corresponding providers, which can be
connected in Settings when needed. Public tests use fixtures and simulated
providers.

Bun installs dependencies and runs the build/test toolchain. The standalone
daemon and pinned plugin preparation use Node. Game workspaces retain their own
package-manager choices. See [runtime.md](docs/runtime.md) for these boundaries.

### First-start preparation and common problems

- The development commands prepare pinned plugins under `.runtime/`.
  First startup needs network access to GitHub and package registries; prepared
  resources are reused on later starts.
- Plugin preparation is required. If its download or checksum check fails,
  check the connection and run `bun run prepare:preinstalled-plugins` again.
- Browser development uses fixed ports. Stop another local instance if either
  port is occupied.

Browser development stores project data under `.data/`. Set `OHMYGAME_DATA_DIR` and
`PI_CODING_AGENT_DIR` to separate temporary directories when a manual test needs
isolated projects and agent settings. Neither directory belongs in a PR.

## Make and check your change

Keep each PR focused on one feature, bug fix, documentation change, chore, or
refactor. Use the [module map](docs/README.md#where-to-change-things) to find
related code, documents, and tests. Update public behavior documentation when
your change affects it.

Maintainers update [CHANGELOG.md](CHANGELOG.md) during release preparation.
Ordinary contribution PRs do not need a changelog entry; explain user-visible
changes in the PR description so they can be summarized for the next release.

| Change                                    | Local verification                                                                                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Documentation only                        | Check local links, examples, and formatting; run `git diff --check`. Application builds and tests are optional locally.                                      |
| Application behavior, dependencies, or CI | Run the public checks below. Add or update tests for new behavior and bug fixes; use a focused test while developing.                                        |
| Browser UI behavior                       | Run the public checks and exercise the affected flow in a browser. Include screenshots or a short recording for visual changes. |
| Plugin instructions or examples           | Check the relevant package/file contract and try the affected workflow in a project. If host behavior changes, run the public checks too.                    |

For changes that need the public checks, run:

```bash
bun run prepare:preinstalled-plugins
bun run changelog:check
bun run typecheck
bun run test
bun run build:renderer
bun run test:node-runtime
```

For example, run a focused suite with `bun run test -- test/preview.test.ts`.
The [CI workflow](.github/workflows/ci.yml) runs on PRs and pushes to `dev` and
`main`, including documentation PRs. It checks the changelog, plugin preparation,
types, tests, the renderer build, and the Node daemon/player build and startup.
`test:node-runtime` builds the host and player before checking Node startup, so
this sequence covers the full application build without building them twice.

Windows workbench downloads are cross-built with Go 1.22 or newer during the renderer build. Run `go test ./...` in `desktop/douyin-workbench/` for the archive and native tool handoff checks. See [Windows workbench](docs/douyin-windows-workbench.md).

## Formatting

Match the surrounding style when editing an existing file and keep formatting
changes limited to the parts you touch. The repository has not been fully
formatted with Prettier; whole-file checks are not required for existing files.

Use the repository's Prettier configuration for new supported files:

```bash
bunx --bun --no-install prettier --check <new files>
```

Keep broad formatting cleanup in a separate PR. CI does not enforce
repository-wide formatting.

## Open a pull request

Commit your change and push your contribution branch to your fork:

```bash
git push --set-upstream origin fix/short-description
```

Open a PR against **`WhiteTowerAI/ohmygame:dev`**. Use a Conventional Commit
title, such as `fix(runtime): handle missing tween state` or
`docs(contributing): clarify local setup`.

Fill in the PR template with what changed, why it changed, and how it was
checked. Link related issues; use `Closes #123` only when the PR fully resolves
the issue. Record the commands, results, skipped checks, and any manual
verification still needed. Include screenshots or a short recording for UI
changes.

Draft PRs are welcome for early feedback. Mark the PR ready when its intended
scope is complete. Respond to review comments and push follow-up changes to
the same branch. If it needs to catch up with development:

```bash
git fetch upstream
git merge upstream/dev
```

Resolve conflicts and rerun the affected checks. If you get stuck, explain the
blocker in the PR; maintainers can help narrow the remaining work. Maintainers
review scope, behavior, and verification before merging. See
[review and merge](docs/maintaining.md#review-and-merge) for that process.

## Configuration

Local development works with the defaults above. Use [.env.example](.env.example)
as a reference when an integration needs configuration; put only the settings
you need in an ignored `.env.local` and restart development after changing them.

### Sign-in (Supabase)

The app uses Supabase Auth for email/password registration, sign-in, password
recovery, and the optional Google and GitHub providers. Configure email
confirmation and email delivery in Supabase as desired. Add the renderer URL to
its allowed redirect URLs and set these public values:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your-key
```

Configuring both values disables debug sign-in. Production builds never enable
the debug fallback.

### Projects and proxies

- Removing a project that uses an existing workspace folder never deletes
  that folder.
- Network defaults to Direct. Select Automatic in **Settings → Network** to
  honor `HTTP_PROXY`, `HTTPS_PROXY`, and `NO_PROXY` (either case), or select Manual
  to set a proxy URL. Local traffic bypasses the proxy. See
  [network proxy](docs/runtime.md#network-proxy).
- The browser renderer has no Node.js access; the local daemon owns project
  files and integrations.

## Security and license

Report security issues privately using [SECURITY.md](SECURITY.md).
By contributing, you agree that your contributions are licensed under the
[Apache License 2.0](LICENSE).
