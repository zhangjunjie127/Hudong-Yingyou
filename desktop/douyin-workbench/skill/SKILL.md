---
name: douyin-workbench
description: 在 Windows 上为本编辑器导出的抖音互动影游做本地联调。用户要求导入、检查、编译或测试这个小程序时，调用工作台的固定测试工具，并区分手机画面、官方 IDE 和真机的结果。
---

从用户选定的本机工程根目录运行。在工作台会话中，若提供了 `douyin_test_project`，只请求该工具一次，等待用户决定，报告本轮结果后结束。拒绝或超时也到此结束，不再运行下面的命令。

在独立的桌面 Codex 会话中，如果是工作台导入的工程（含 `.hudong/ready` 和工作台安装的助手），在 Windows PowerShell 运行：

```powershell
& '.\.hudong\DouyinWorkbench.exe' test | Out-String
Get-Content -Raw -Encoding UTF8 '.\.hudong\last-test.json'
```

检查回执里的时间、工程目录、素材校验和官方工具结果。工作台检查导出媒体和官方包体积，再通过开发者工具 4.5.7+ 自带的 `douyinide` 按项目绝对路径锁定官方窗口、重新编译、核对当前入口页面并保存模拟器截图。返回的窗口 ID、入口和 PNG 属于同一轮测试。没有页面或截图回执时，不要把打开请求说成已验证。若需进一步验证真实分支，使用桌面上安装的官方 `$douyin-ide` 技能及其运行状态链，始终锁定同一绝对路径的窗口。不要把 H5 网页试玩当成真机结果。若 IDE 要求信任、登录或显示错误，指出具体停在哪一步。模拟器中应能播放首个有视频的场景，并至少点一个剧情分支；能操作官方窗口时观察实际结果，否则把这一步明确标为待验证。

`web` 是本地成品；官方小程序的 web-view 读取 `miniapp/config.js` 的作品网址。若未配置已验证的 HTTPS 网址，说明为何本机可以播放、抖音内还不能。仅当用户明确要求生成真机预览码时才进行远程预览。本地测试不包含上传开发版本、提审或发布。不要执行导入包中附带的命令脚本。

若只有解压后的 `miniapp/` 和 `web/`，没有本工作台助手，使用抖音开发者工具安装的官方 `$douyin-ide` 技能：将 `miniapp` 解析为绝对路径，查询已有窗口，必要时 `open-project-window --type app --mode full`。通过 `get-project-windows-info` 按路径匹配真实窗口 ID，再按官方运行状态链调用 `simulator-compile`、`miniapp-runtime-info --action currentPage`、`miniapp-snapshot` 和 `miniapp-image-screenshot`。使用客户端的真实名称。遇到未授权时等待本人在 IDE 中选择，不改客户端名称重试。
