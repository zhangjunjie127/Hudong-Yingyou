# Public account access

Open <https://hudong.putongputong.cfd> and sign in with the username and password your administrator gave you. Each account has its own projects and settings. This site currently offers no self-registration, CAPTCHA, email verification or email sending. Existing accounts and projects are retained.

The public proxy does not impose a request-size limit on authenticated Library
file uploads or browser-folder file synchronization. Other API routes retain
their own limits. Available workspace storage, server memory, and network
conditions still bound the size of a file that can be uploaded successfully.

## Issue accounts without restarting the site

On the operator's own machine, create a private CSV in a private directory. The generator chooses a different random password for each username, does not print passwords, and refuses to overwrite the output file. The following example assumes an SSH alias named `hudong-vps` with operator access to the deployment.

```bash
mkdir -p -m 0700 ~/hudong-credentials
node ops/public-accounts/issue-accounts.mjs generate ~/hudong-credentials/new.csv editor01 editor02
ssh hudong-vps '/opt/node-v26.7.0-linux-x64/bin/node /opt/hudong-public/current/ops/public-accounts/issue-accounts.mjs import' < ~/hudong-credentials/new.csv
```

Give each person only their own row. The create command runs through a private Unix socket (mode 0600 inside a 0700 directory) on the VPS. No provisioning endpoint is available over HTTP on the public site. A batch is applied in one write; conflicts do not change existing accounts. Reimporting the same CSV is safe while an account still keeps its initial password; once a user changes their password in **Settings → Account**, reimporting the original CSV reports a username conflict without overwriting accounts. Keep this file outside the repository and out of shared logs. Passwords are hashed in the account store; the original private CSV is the operator's copy. Signed-in users can update their display name (without changing their login username or workspace ID) and update their password in **Settings → Account**; changing a password revokes other active sessions for that account.

The public gateway is a separate installation of the account server. The old single-user daemon and its project directory are not a source for new accounts. Do not point the public proxy at that daemon or copy a personal workspace, environment file or provider credentials into a public release. The account server retains its initial limit of 24 registered accounts. Sessions last up to eight hours and are cleared when the gateway restarts; accounts and projects persist. Sandboxed workspaces have no direct internet connection. A shared model is a separate, optional server configuration.

## Share language models with selected accounts

The gateway can offer OpenAI-compatible chat providers and native Google Gemini text models to a set of immutable account IDs. It mounts a separate, fixed model relay in each eligible workspace. Other accounts receive no shared catalog or relay, including later registrations. Workspaces keep independent projects, conversations and model preferences. Model usage is charged to the configured upstream provider.

Store the catalog **outside** the release and account state as a private administrator file. Its JSON shape is `{ "version": 1, "accounts": ["<account UUID>"], "providers": [...] }`. Each provider has a unique `hudong-shared-...` ID, a display `name`, `api` (`openai-completions` or `google-generative-ai`), trusted `baseUrl`, private `apiKey` and a nonempty `models` list with `id` and `name`. For Google, include the API version in the base URL. Never put the catalog or a credential in a checkout, screenshot, browser configuration or tenant folder.

Pass the file to the systemd gateway with `LoadCredential=tenant-models:/path/to/private/catalog.json` and `Environment=HUDONG_TENANT_MODEL_CATALOG=%d/tenant-models`; restart to apply a changed catalog. Only the host reads the credentials. Check an issued account’s models and a real streamed reply, and check an unlisted account does not receive the catalog. A missing or invalid public policy grants no model access. Removing the drop-in and restarting the gateway revokes the shared capability without changing account data. The unscoped legacy model source is only supported by the local, loopback development installation.

## Deploy and recover

The examples for the public hostname are in [ops/public-accounts](../ops/public-accounts). Build from a clean checkout using the pinned lockfile and Node version. Run `bun run prepare:preinstalled-plugins`, `bun run build:daemon` and `bun run build:tenant-renderer`. Install the built daemon, shared modules, player, tenant renderer, matching dependencies, bundled plugins, prepared plugin archives and package manifest together in a root-owned release directory. Point `/opt/hudong-public/current` at that directory. Avoid symlinks to the shared workspace's writable files.

On the Ubuntu host the unit runs as `hudong-public`, with a separate capped filesystem mounted at `/var/lib/hudongpublic`. The state volume and its backups must remain private. If preparing a new volume, use a new ext4 image at `/var/lib/hudong-public-volume/workspaces.ext4` (4 GiB for the initial rollout). Never format an existing image. Enable `var-lib-hudongpublic.mount`, then set the mounted directory to mode 0700, owned by the service account.

Install the distribution's Bubblewrap; copy its executable to `/opt/hudong-public/bin/bwrap` as root, group `hudong-public`, mode 0750. Load the supplied AppArmor profile for that executable. Refresh the copy after Bubblewrap package updates. Public workers use separate user, process, mount and network namespaces; nested user namespaces are disabled. Keep the host's default AppArmor and user namespace restrictions enabled.

The supplied unit sets `HUDONG_TENANT_ACCOUNT_MODE=manual` and a private operator socket under `/run/hudong-public`. It does not load SMTP credentials. The supplied Nginx site also blocks external signup and email-binding paths. Verified signup remains a separate optional installation mode: changing to it requires updating both the gateway configuration and the edge policy; see [local tenant setup](local-tenant-development.md).

Start `hudong-public.service` and verify an issued account can load its own project list through loopback with the configured public host and origin before changing the TLS entry. Set aside a copy of the current Nginx site, install the supplied site, run `nginx -t`, then reload. All account and workspace APIs must go to the account gateway on loopback port 43130. Nginx serves only the public renderer entry points, bundled assets and downloads from `current/dist/tenant-renderer`. A renderer-only rollout can switch the release symlink without restarting the account gateway when its runtime and dependencies are identical; retain the previous hashed assets for open tabs. A clean browser should see only the username/password form, the assigned workspace after sign-in, and sign-out; an anonymous projects request should return 401 **without** a Basic authentication challenge.

To roll back the first cutover, restore the saved Nginx site, run `nginx -t` and reload. This restores the original Basic-protected application. Keep the public account state and both application releases. When reverting to a release without mandatory email verification, first block its signup endpoint at the edge or restore the original Basic-protected site. Do not reopen password-only signup. When rolling back manual mode, keep the signup and email paths denied at the edge. For other gateway-only changes, switch the release symlink back and restart the gateway; this ends sessions but preserves data.

## Personal language models

Set `HUDONG_PERSONAL_CHAT=1` on the gateway and restart to replace the shared catalog for every account. Remove the shared credential drop-in when switching. Under Settings → Providers and models, enter a public HTTPS base URL (default port, IPv4 DNS), a model ID and an API key for OpenAI-compatible Chat Completions. Saving or removing restarts only that account's worker and reloads the page. Finish active tasks first. Saving validates the format, not the upstream credentials.

The gateway stores one configuration per account under `HUDONG_TENANT_STATE/personal-chat` (plaintext, mode 0600). Protect this directory and backups like other secrets. Only the gateway uses the key. The worker receives a model manifest and a local bridge. Changing the endpoint requires entering a key again. Deleting removes the live configuration; there is no shared fallback.

Enter the base URL and key and select Auto-select and save. The gateway queries GET /models; the UI prefers the previous choice for the same endpoint, then a general chat model. Choose a model opens the list for manual selection. The personal model is the default for new conversations and story or canvas generation unless a request explicitly selects another model. Use manual entry for providers without discovery. For a known legacy endpoint, set HUDONG_CHAT_LEGACY_BASE and HUDONG_CHAT_SECURE_BASE together to translate an exact old base URL to its verified HTTPS equivalent before making any requests.

With personal settings enabled, Settings → Providers and models → EggAPI accepts one key per account. The gateway checks GET /v1/usage/key before replacing a key. GET /eggapi under the authenticated workspace prefix returns only the configured flag. Keys are stored in HUDONG_TENANT_STATE/eggapi (0600, plaintext); protect backups accordingly. Saving enables GPT Image 2.6 and PixVerse V7 in the media catalogs. Select EggAPI as the image or video provider in the editor or defaults. The private worker socket accepts only supported generation options and reference bytes. The gateway uploads references, submits one task, polls and downloads its result. Cancelling stops local polling; submitted tasks may still be billed. Removing the key blocks new jobs.
