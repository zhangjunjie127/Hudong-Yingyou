# Windows 抖音工作台

在互动影游的「项目设置 → 导出抖音小程序」点「导出 Windows EXE」。作品和播放器随 EXE 一起下载。桌面工作台使用 Windows 10/11 x64 和 Microsoft Edge WebView2；本机试玩不需要 AppID、Codex、抖音登录或联网。「互动影游」首页另有不带作品的工作台，可导入本编辑器以前导出的完整 ZIP。

- 左侧为可交互的本机手机画面，可以旋转、播放和走剧情分支。
- 「在抖音工具打开」直接请求打开当前工程；「仅运行本机检查」在本机校验剧情与媒体、检查包体积，用 Windows 抖音开发者工具 4.5.7+ 的 `douyinide` 按绝对路径锁定 `miniapp` 窗口、发起编译、核对入口页面并保存截图。官方弹出授权、信任或登录时，需要在官方工具中完成；只有打开请求，没有运行时证据时会显示待确认。
- 「让 Codex 操作」启动本机 Codex CLI 的 app-server 会话。Codex 请求测试时，工作台会显示本次动作清单；点「仅允许这一次」才会实际调用官方工具。「导入并用 Codex 测试」在选完 ZIP 后直接进入这一流程。
- 「本机联调 + Codex 分析」先按用户点击执行固定的官方测试，再把回执交给 Windows Codex CLI 分析。CLI 使用只读模式，无需授予后台代理任意运行命令的权限。沿用本机 Codex 的登录、配置与用量。
- 「打开桌面 Codex」把工程交给桌面应用。工作台会预填测试指令，由你点「发送」；也可在新会话输入 **`$douyin-workbench 测试这个项目`**。桌面 Codex 的本机工作区与网页版 ChatGPT 是不同入口。
- 真机预览码需单独点击，会将小程序发给抖音生成临时预览码。请配置自己的 AppID、已验证的 HTTPS 业务域名及本机抖音登录。工作台不自动上传开发版本、提审或发布。

项目保存在 `%LOCALAPPDATA%\Puteng\DouyinWorkbench\projects\`。重复导入相同 ZIP 保留已经修改的作品文件；「工程目录」打开 `miniapp/`、`web/` 和 `.hudong/last-test.json`。导入不会运行 ZIP 所带的命令脚本。本机预览使用工作台内置的成品播放器；官方 IDE 中的 web-view 读取工程配置的作品网址，域名过不了抖音校验时两者表现可能不同。

构建：在仓库根目录运行 `node scripts/build-douyin-workbench.mjs`（需要 Bun 和 Go 1.22+）。通用程序在 `.runtime/windows-workbench/`。网页构建自动生成 `downloads/DouyinWorkbench.exe` 和校验信息；导出时把当前项目的 ZIP 追加到 PE，并在尾部写入八字节 `HDWBPK01` 和八字节小端 ZIP 长度。私有作品不放在公用下载目录。

[抖音开发者工具官方 Skill](https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/dev-tools/developer-instrument/ai/ide-skill) · [Codex 项目技能](https://developers.openai.com/codex/skills/) · [Codex 非交互运行](https://developers.openai.com/codex/noninteractive/)
