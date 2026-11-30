# Windows 抖音工作台

在互动影游的「项目设置 → 导出抖音小程序」点「导出本机试玩 EXE」，双击下载的文件即可在手机画面里试玩当前作品。作品和本机播放器都包含在 EXE 中，无需填写网址、AppID、登录或连接抖音；Windows 10/11 x64 需要 Microsoft Edge WebView2。每个 EXE 包含导出时所选作品的快照，不会引用其他项目。

同一窗口的「导出一键导入 EXE」用于抖音官方开发者工具。在 Windows 双击该文件，会自动按压缩包快照解包当前作品，已填写作品网址时用抖音开发者工具以完整模式打开原工程并请求自动编译，不需要手动选目录、安装 Codex 或运行 npm。先安装 Windows 版抖音开发者工具 4.5.7 或更高版本；首次运行时，若官方工具要求授权 `HudongWorkbench` 或信任工程，请在官方提示中自行决定。重复打开同一份安装包保留本机对工程的修改；同一作品更新导出后会保留独立版本快照。导入不会上传、生成预览码或发布。

未填写作品网址时，EXE 会向官方模拟器以完整模式打开固定调试目录 `_ide-debug/<project>/miniapp` 并请求编译，模拟器直接加载播放器，不需要再点「进入作品」。打开期间工作台不会抢占官方授权或信任提示窗口；当官方窗口确认打开并接受编译请求（或在工作台内手动点「在抖音工具打开」并确认目标窗口已打开）后，工作台会自动最小化到任务栏，继续在本机提供播放器与视频，试玩结束后关闭任务栏工作台即可。该调试工程只供本机使用，不会改动发布工程的 AppID、作品网址或域名校验设置。如果官方窗口卡在授权、登录或信任提示，工作台会保持显示并给出提示，也可先在工作台左侧试玩。

一键导入只核实工程窗口并向模拟器发起编译请求，不宣称页面运行或真机测试通过。成功时直接进入官方窗口；未能确认时，程序会说明原因，并可打开已经准备好的工程目录。可在工程旁的 `.hudong/last-open.json` 查看目标路径、请求状态、阶段、编译请求回执和核实到的窗口 ID。仅安装旧版官方 tma 时，导入回执只能确认已发出打开请求。

「互动影游」首页另有不带作品的 Windows 手机工作台，可导入以前导出的完整 ZIP。本机试玩使用 Microsoft Edge WebView2，不需要 AppID、Codex、抖音登录或联网。

- 左侧为可交互的本机手机画面，可以旋转、播放和走剧情分支。
- 「在抖音工具打开」直接请求打开当前工程；「仅运行本机检查」在本机校验剧情与媒体、检查包体积，用 Windows 抖音开发者工具 4.5.7+ 的 `douyinide` 按绝对路径锁定 `miniapp` 窗口、发起编译、核对入口页面并保存截图。官方弹出授权、信任或登录时，需要在官方工具中完成；只有打开请求，没有运行时证据时会显示待确认。
- 「让 Codex 操作」启动本机 Codex CLI 的 app-server 会话。Codex 请求测试时，工作台会显示本次动作清单；点「仅允许这一次」才会实际调用官方工具。「导入并用 Codex 测试」在选完 ZIP 后直接进入这一流程。
- 「本机联调 + Codex 分析」先按用户点击执行固定的官方测试，再把回执交给 Windows Codex CLI 分析。CLI 使用只读模式，无需授予后台代理任意运行命令的权限。沿用本机 Codex 的登录、配置与用量。
- 「打开桌面 Codex」把工程交给桌面应用。工作台会预填测试指令，由你点「发送」；也可在新会话输入 **`$douyin-workbench 测试这个项目`**。桌面 Codex 的本机工作区与网页版 ChatGPT 是不同入口。
- 真机预览码需单独点击，会将小程序发给抖音生成临时预览码。请配置自己的 AppID、已验证的 HTTPS 业务域名及本机抖音登录。工作台不自动上传开发版本、提审或发布。

项目保存在 `%LOCALAPPDATA%\Puteng\DouyinWorkbench\projects\`。重复导入相同 ZIP 保留已经修改的作品文件；「工程目录」打开 `miniapp/`、`web/` 和 `.hudong/last-test.json`。导入不会运行 ZIP 所带的命令脚本。本机预览使用工作台内置的成品播放器；正式工程中的 web-view 读取配置的作品网址，域名过不了抖音校验时两者表现可能不同。

构建：在仓库根目录运行 `node scripts/build-douyin-workbench.mjs`（需要 Bun 和 Go 1.22+）。通用程序在 `.runtime/windows-workbench/`。网页构建自动生成 `downloads/DouyinWorkbench.exe` 和校验信息；导出时把当前项目的 ZIP 追加到 PE，并在尾部写入八字节模式标记（`HDIDE001` 打开抖音工具，`HDWBPK01` 打开本机手机工作台）和八字节小端 ZIP 长度。私有作品不放在公用下载目录。

[抖音开发者工具官方 Skill](https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/dev-tools/developer-instrument/ai/ide-skill) · [Codex 项目技能](https://developers.openai.com/codex/skills/) · [Codex 非交互运行](https://developers.openai.com/codex/noninteractive/)
