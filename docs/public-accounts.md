# Public account registration

On <https://hudong.putongputong.cfd>, choose **立即注册**, enter a username, a password and its confirmation. No email is required. Returning users sign in with the same username. The Projects page, settings and drafts belong to that account. To leave, open **设置 → 账户 → 退出登录**. Binding an email later is optional and requires a separately configured sender and human verification.

The public gateway is a separate installation of the account server. The old single-user daemon and its project directory are not a source for new accounts. Do not point the public proxy at that daemon or copy a personal workspace, environment file or provider credentials into a public release. The account server retains its initial limit of 24 registered accounts. Sessions last up to eight hours and are cleared when the gateway restarts; accounts and projects persist. Sandboxed workspaces have no direct internet connection. A shared model is a separate, optional server configuration.

## Deploy and recover

The examples for the public hostname are in [ops/public-accounts](../ops/public-accounts). Build from a clean checkout using the pinned lockfile and Node version. Run `bun run prepare:preinstalled-plugins`, `bun run build:daemon` and `bun run build:tenant-renderer`. Install the built daemon, shared modules, player, tenant renderer, matching dependencies, bundled plugins, prepared plugin archives and package manifest together in a root-owned release directory. Point `/opt/hudong-public/current` at that directory. Avoid symlinks to the shared workspace's writable files.

On the Ubuntu host the unit runs as `hudong-public`, with a separate capped filesystem mounted at `/var/lib/hudongpublic`. The state volume and its backups must remain private. If preparing a new volume, use a new ext4 image at `/var/lib/hudong-public-volume/workspaces.ext4` (4 GiB for the initial rollout). Never format an existing image. Enable `var-lib-hudongpublic.mount`, then set the mounted directory to mode 0700, owned by the service account.

Install the distribution's Bubblewrap; copy its executable to `/opt/hudong-public/bin/bwrap` as root, group `hudong-public`, mode 0750. Load the supplied AppArmor profile for that executable. Refresh the copy after Bubblewrap package updates. Public workers use separate user, process, mount and network namespaces; nested user namespaces are disabled. Keep the host's default AppArmor and user namespace restrictions enabled.

Start `hudong-public.service` and verify an account can load its own project list through loopback with the configured public host and origin before changing the TLS entry. Set aside a copy of the current Nginx site, install the supplied site, run `nginx -t`, then reload. All public paths, including `/api/`, must go to the account gateway on loopback port 43130. A clean browser should see the application login form, registration, an empty new workspace, sign-out and sign-in; an anonymous projects request should return 401 **without** a Basic authentication challenge.

To roll back the first cutover, restore the saved Nginx site, run `nginx -t` and reload. This restores the original Basic-protected application. Keep the public account state and both application releases. For later gateway-only changes, switch the release symlink back and restart the gateway; this ends sessions but preserves data.
