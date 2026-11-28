import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DouyinMiniAppOptions } from "../../shared/story-download-formats.js";
import { douyinWindowsTool, openDouyinCmd, openDouyinPs1 } from "./douyin-windows.js";

/** The domain is fixed by the author; launch/query parameters never choose a web-view destination. */
export async function writeDouyinMiniApp(
  output: string,
  title: string,
  options: DouyinMiniAppOptions,
): Promise<void> {
  const app = path.join(output, "miniapp");
  const displayTitle = options.previewUnconnected ? title + "（预览）" : title;
  await mkdir(path.join(app, "pages", "play"), { recursive: true });
  const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
  const write = (file: string, text: string) =>
    writeFile(path.join(app, file), text);
  await Promise.all([
    write(
      "project.config.json",
      json({
        projectname: displayTitle,
        appid: options.appId ?? "testappId",
        miniprogramRoot: "./",
        compileType: "miniprogram",
        douyinProjectType: "native",
        setting: { es6: true, urlCheck: true },
      }),
    ),
    write(
      "app.json",
      json({
        pages: ["pages/play/index"],
        window: {
          navigationBarTitleText: displayTitle,
          backgroundColor: "#10131a",
        },
      }),
    ),
    write("app.js", "App({});\n"),
    write("app.ttss", "page { background: #10131a; color: white; }\n"),
    write(
      "config.js",
      "module.exports = " +
        json({ playerUrl: options.playerUrl || "" }).trimEnd() +
        ";\n",
    ),
    write(
      "pages/play/index.js",
      [
        'const config = require("../../config.js");',
        "Page({",
        "  data: { playerUrl: config.playerUrl, failed: false },",
        "  onPlayerError() { this.setData({ failed: true }); },",
        "  retry() { this.setData({ failed: false }); }",
        "});",
        "",
      ].join("\n"),
    ),
    write(
      "pages/play/index.ttml",
      [
        '<web-view tt:if="{{playerUrl && !failed}}" src="{{playerUrl}}" binderror="onPlayerError" />',
        '<view tt:elif="{{failed}}" class="message"><text>暂时无法打开作品，请稍后重试。</text><button bindtap="retry">重试</button></view>',
        '<view tt:else class="message">尚未配置作品网址。请先部署 web 目录，再在 config.js 填写 HTTPS 网址。</view>',
        "",
      ].join("\n"),
    ),
    write(
      "pages/play/index.ttss",
      ".message { padding: 96rpx 48rpx; } button { margin-top: 32rpx; }\n",
    ),
    writeFile(path.join(output, "open-douyin.cmd"), openDouyinCmd),
    writeFile(path.join(output, "open-douyin.ps1"), openDouyinPs1),
    writeFile(path.join(output, "douyin.cjs"), douyinWindowsTool(options.previewUnconnected === true)),
    writeFile(
      path.join(output, "README.md"),
      [
        "# 抖音小程序工程",
        "",
        ...(options.previewUnconnected
          ? [
              "**仅供预览。** 当前剧情按编辑时的状态导出。未连接的出口没有下一场景；正式发布前请补好连线，然后重新导出。",
              "",
            ]
          : []),
        "## 在 Windows 打开工程",
        "",
        "先把整个 ZIP 解压到 Windows 本地文件夹，直接双击 `open-douyin.cmd`。它会自动调用本机抖音开发者工具（full 模式）打开并编译；如果导出时还没填写作品网址，还会临时启动本机静态服务并生成 `.hudong-debug/miniapp/` 调试工程，不用手改 `config.js` 或手动导入。",
        "如果改用手动在抖音开发者工具中选「小程序 → 导入」选择 `miniapp/`，则不需要安装 CLI；首次打开自己的导出工程，若 IDE 询问「是否信任此项目」，核对目录后选择「信任并运行」。直接手动导入原始 `miniapp/` 且未填写作品网址时，模拟器会显示配置提示。",
        "",
        "## 让作品能在抖音里播放",
        "",
        "1. 确认小程序主体支持 web-view。抖音官方目前不向个人类型小程序开放该组件。",
        "2. 把 `web/` 的内容（包括 assets/ 和视频）按原目录结构部署到自己控制的 HTTPS 静态站点，在抖音开放平台验证业务域名。用手机浏览器打开作品网址，检查播放和分支。",
        "3. 核对 `miniapp/config.js` 的 playerUrl 和 `miniapp/project.config.json` 的 appid。导出时留空的可以在这里补填；上传开发版本须用自己的小程序 AppID。",
        "",
        "## 命令行：首次设置",
        "",
        "安装 Windows 版 Node.js 和抖音开发者工具，在 Windows PowerShell 中运行。不要在 WSL 里安装或运行这套工具。",
        "",
        "```powershell",
        "npm.cmd i -g tt-ide-cli",
        "tma.cmd login -e",
        "```",
        "",
        "也可以不用邮箱登录：在 Windows 本机为同一 AppID 配置官方 CLI token。将真实 AppID 赋给 $appId，令牌通过本机环境变量传入，不要写入工程。",
        "",
        "```powershell",
        "tma.cmd set-app-config $appId --token $env:DOUYIN_CLI_TOKEN",
        "```",
        "",
        "## 每次导出后",
        "",
        "在解压目录（与本说明同级）打开 Windows PowerShell：",
        "",
        "```powershell",
        "node .\\douyin.cjs size     # 查看 miniapp/ 体积，输出 JSON",
        "node .\\douyin.cjs preview  # 先查体积，再生成根目录下的 qr.png",
        "```",
        "",
        "扫码后用抖音真机检查视频、声音、按钮、横竖屏和剧情分支。二维码、网页和视频均不计入小程序代码包。",
        ...(options.previewUnconnected ? [] : [
          "",
          "确认要上传开发版本时才运行（请换成本次实际改动）：",
          "",
          "```powershell",
          'node .\\douyin.cjs upload "调整难度曲线"',
          "```",
          "",
          "上传成功后到抖音开放平台查看开发版本，提审和发布另行操作。",
        ]),
        "",
        "也可直接用官方 CLI：在解压目录运行 `tma.cmd project-size .\\miniapp --json`、`tma.cmd preview --qrcode-output .\\qr.png .\\miniapp`。",
        ...(options.previewUnconnected ? [] : ['上传命令为 `tma.cmd upload -c "本次实际改动" .\\miniapp`。']),
        "",
        "官方 CLI：https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/dev-tools/developer-instrument/development-assistance/ide-cli",
        "业务域名配置：https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/tutorial/basic-ability/web-view-component",
        "",
      ].join("\n"),
    ),
  ]);
}
