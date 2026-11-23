import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DouyinMiniAppOptions } from "../../shared/story-download-formats.js";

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
        "1. 把 web/ 中的全部内容（包括 assets/ 和视频）上传到自己控制的 HTTPS 静态站点。保持目录结构，用手机浏览器确认入口能播放和选择分支。",
        "2. 在抖音开放平台为自己的小程序配置并验证这个 web-view 业务域名。网页、iframe 和媒体使用的域名均须符合平台规则。",
        "3. 在 miniapp/config.js 的 playerUrl 填写已部署的完整网页地址。若导出时已填，直接核对地址即可。",
        "4. 在抖音开发者工具中以「小程序」导入 miniapp/，选择自己的 AppID（也可填在 project.config.json）。不要导入整个 ZIP 或 web/。",
        "5. 在真机上验证视频、声音、按钮、横竖屏和分支后，通过开发者工具上传并在平台提交审核。本次导出不会代为发布。",
        "",
        "播放器与可试玩网页包相同，网页和大视频不占小程序代码包空间。",
        "业务域名配置：https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/tutorial/basic-ability/web-view-component",
        "",
      ].join("\n"),
    ),
  ]);
}
