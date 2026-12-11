# 本机多账号开发

在 Linux 或 WSL 中安装仓库所需的 Bun、Node.js，以及支持 `--disable-userns` 的 Bubblewrap（`bwrap`）。系统需要允许非特权用户命名空间。在这个工作树内运行：

```bash
bun install --frozen-lockfile
bun run dev:tenants
```

当前默认由管理员分配账号。将 `HUDONG_TENANT_ADMIN_SOCKET` 指到当前用户拥有的 0700 私有目录内（如先执行 `mkdir -p -m 0700 ~/.local/state/hudong-admin`，再设置为该目录下的 `provision.sock`），启动后用 [管理员开账号工具](public-accounts.md#issue-accounts-without-restarting-the-site) 生成 CSV 并导入。开发机可直接执行 `node ops/public-accounts/issue-accounts.mjs import "$HUDONG_TENANT_ADMIN_SOCKET" < new.csv`。在 <http://127.0.0.1:43130/> 只需用分到的用户名和密码登录，不发邮件。

如需在独立环境测试邮箱注册，显式设置 `HUDONG_TENANT_ACCOUNT_MODE=verified`、发信配置和人机验证方式。届时注册页才显示邮箱验证流程；公网的人工开账号配置不受影响。

**设置 → 账户 → 退出登录**可以切换账号。同时比较两个工作区时，请使用两个浏览器配置文件，或普通窗口与无痕窗口。同一浏览器配置文件的标签页共用登录状态。

代码或页面改动后用 `bun run dev:tenants` 重新构建；已有构建只需 `bun run start:tenants`。账号和项目数据会保留，应用登录会话会在重启时清除。

每个账号有独立的项目、素材、设置和后台进程；数据保存在 `~/.local/state/hudong-local-tenants/tenants/`。浏览器中的编辑草稿、提示词历史和素材文件夹记录也按账号保存。可设 `HUDONG_TENANT_STATE` 以使用另一份状态目录，设 `HUDONG_TENANT_PORT` 切换端口；同时跑两套时必须使用不同的目录和端口。

多账号开发服务只监听本机。创作工作区的隔离进程不能直连网络，依赖本机端口的功能（例如代码项目的独立网页预览）也不在这个模式的支持范围。首次下载依赖和准备预置插件仍可能需要联网。常规 `bun run dev` 仍沿用原配置；[公网注册](public-accounts.md)由独立部署提供，账号和项目与本机开发服务分开保存。

## 使用本机已有的语言模型

可让各个本地账号共用一个已有的 OpenAI 兼容聊天模型。将 `HUDONG_TENANT_MODEL_SOURCE` 指向本机已配置的 Pi agent 目录；服务会读取这里的 `models.json`，默认选 `settings.json` 中的模型。需要指定时，将 `HUDONG_TENANT_MODEL` 设为 `服务商 ID/模型 ID`，例如：

```dotenv
HUDONG_TENANT_MODEL_SOURCE=/path/to/Hudong-Yingyou/.data/pi-agent
HUDONG_TENANT_MODEL=workbuddy/cn:deepseek-v4.1-flash
```

只把路径和模型名写入 `.env.local`，然后重启本地服务。API 密钥仍由宿主机从原配置读取；各个账号的工作区、对话和存储保持独立，模型服务的使用量由同一个上游账号承担。

## 配置邮箱验证

旧账号如果还没有验证邮箱，可在登录后到 **设置 → 账户 → 邮箱验证** 输入地址，完成人机验证，点 **发送验证码**，再填写邮件中的 6 位验证码。有效期 10 分钟，可在 60 秒后重发；每个账号每天最多发送 10 次，每个收件地址每天最多接收 5 次。每次发送或重发都需要一张新的人机验证凭证。未配置 SMTP 或人机验证、验证失败或验证服务暂时不可用时，应用不会发邮件，未满足注册验证时不能新建账号；已有账号仍可登录和编辑项目。已绑定的邮箱会保留；服务重启会清除未使用的验证码和本地发信频率记录。

影游可以读取扑腾扑腾使用的同一套 SMTP 参数。将 `HUDONG_SMTP_ENV_FILE` 指向一份权限为 `0600` 的本机文件（可在启动时传入，也可仅将文件路径写入本项目的 `.env.local`）：

```bash
HUDONG_SMTP_ENV_FILE="$HOME/.config/hudong-local-tenants/shared-smtp.env" bun run start:tenants
```

文件使用 `SMTP_HOST`、`SMTP_PORT`、`SMTP_SECURE`、`SMTP_USER`、`SMTP_PASS` 和 `MAIL_FROM`，字段与扑腾扑腾一致。`SMTP_SECURE=true` 使用连接时加密（通常是 465）；`false` 需要服务支持 STARTTLS（通常是 587）。未指定文件时可以从启动环境传入同名变量。发信由本机的登录服务处理，项目沙箱不会拿到凭据。两个应用的账号和邮箱绑定记录各自保存。

在 [Cloudflare Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile) 创建一个「托管（Managed）」组件，允许你在浏览器里使用的主机名（如 `localhost` 或 `127.0.0.1`，不带端口）。建议为本地开发创建单独的组件。将实际的 Site Key 和 Secret Key 写入本机的 `.env.local`（权限 `0600`）或通过启动环境传入，然后重启服务：

```dotenv
HUDONG_TURNSTILE_SITE_KEY=
HUDONG_TURNSTILE_SECRET_KEY=
```

浏览器只会收到公开的 Site Key；Secret Key 仅供本地服务向 Cloudflare 验证时使用。Cloudflare 的测试密钥不能用来发送真实邮件。人机验证需要浏览器和本地服务都能访问 `challenges.cloudflare.com`。

### Private OSS video storage (public gateway)

Set `HUDONG_OSS_CONFIG` on the **gateway** to a service-readable credential
file with `region` (for example `cn-hangzhou`), `bucket`, `accessKeyId` and
`accessKeySecret`. Use a dedicated RAM identity limited to object operations
on `hudong-media/v1/*` in this bucket. Never use an account owner's key or
put keys in browser settings or tenant environments. A per-tenant Unix
socket fixes the object namespace before issuing any temporary URL.

Build the tenant renderer with `HUDONG_OSS_BROWSER_ORIGIN=https://BUCKET.oss-REGION.aliyuncs.com`
so its connect-src permits that one endpoint. Keep the bucket private, block public access, and allow the editor's exact
HTTPS origin to use PUT, GET and HEAD (Content-Type and Range request
headers). Configure an OSS lifecycle rule to abort unfinished multipart uploads
under this prefix after one day. Browser upload parts and playback bytes go
directly to OSS. Server-side exports materialize a private local cache on first
use. Existing disk assets, old clients and videos above the direct upload size
limit keep their previous paths. Keep the relay configured while the Library
contains remote assets, including when rolling the renderer back.

The sample [RAM policy](../ops/public-accounts/oss-media-policy.example.json)
is for a dedicated service identity; substitute the actual bucket. On systemd
use a root-only file and a service drop-in with
`LoadCredential=media.json:/etc/hudong-oss/gateway.json` and
`Environment=HUDONG_OSS_CONFIG=%d/media.json`. The sandbox mounts neither
the source file nor the service credentials directory.
