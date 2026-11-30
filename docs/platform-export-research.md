# 平台导出格式与发布流程调研

**核查日期：2026-11-05**

## 结论摘要

没有一种通用的“游戏包”可以直接提交到以下所有平台。桌面商店分发平台构建，移动商店要求原生应用构建与签名；小游戏要求平台运行时适配和开发者工具；互动视频和短剧平台主要接收视频内容或平台内应用，不等同于游戏包。

如需交给另一位开发者继续编辑，在「项目设置 → 导出」选择「可编辑项目包（ZIP）」。文件准备好后即可在浏览器下载列表查看进度或取消；关闭项目设置不影响下载。ZIP 保留点击导出时的项目文件和引用的素材，解压后可作为已有项目文件夹打开。

「通用格式」还提供按用途导出的 ZIP：

| 格式 | 包内内容 |
| --- | --- |
| 导出视频资源 | 当前项目目录中的视频，以及剧情引用的素材库视频；保留原文件。 |
| 导出美术资源（UI） | 各场景的 HTML 布局、CSS 和共享样式保存在 `ui/layouts/`。另外收集素材库标记为 UI 的项目图片、`ui/` 目录中的图片、编辑器按钮和交互效果实际使用的贴图，以及项目字体。普通背景图片不算 UI；纯 CSS 按钮以布局和样式交付，不会被转换成图片，也不包含场景脚本。 |
| 全部资源导出 | 项目的所有受支持媒体（视频、图片、音频、GLB 模型）、字体和 UI 布局、样式。不会打包其他项目的素材、隐藏缓存或编辑器源码。 |
| 导出抖音小程序 | `miniapp/` 是抖音开发者工具可导入的小程序工程，`web/` 是包含原版 UI、剧情、分支和媒体的播放器。两者一起交付，视频不计入小程序代码包。 |

另有「番茄互动剧交付准备包（ZIP）」，收集连续剧本、剧情树、互动场景图、项目素材、按集整理的 `delivery-index.json` 和 `preflight-report.json`。该包是非官方准备格式，不代表番茄可直接导入、平台审核通过或已具备投稿资格；官方模板、元数据、媒体规格和投稿接口仍待合作渠道确认后才能适配。

前三种包的 `resources.json` 记录文件名和剧情引用，同名文件不互相覆盖。抖音小程序使用官方 [web-view 组件](https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/component/open-capacity/web-view)：将 `web/` 单独部署到自己的 HTTPS 站点，在开放平台[验证业务域名](https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/tutorial/basic-ability/web-view-component)，并在开发者工具中选择自己的小程序 AppID。网址和 AppID 可在导出时填好，也可以解压后配置。此入口不生成小游戏工程，也不执行平台上传或审核。

Windows 用户完整解压后可双击 `open-douyin.cmd`，无需提前安装 Node.js 或全局 CLI：它会优先通过本机抖音开发者工具 4.5.7+ 的 `douyinide.cmd` 以完整模式打开并触发编译；若导出时未填写作品网址，还会自动用 Windows PowerShell 启动本地静态服务并生成 `.hudong-debug/miniapp/` 调试工程。在命令行安装了官方 [tt-ide-cli](https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/dev-tools/developer-instrument/development-assistance/ide-cli) 的作者也可使用包内 `douyin.cjs`：`size` 输出小程序体积，`preview` 成功后将本次二维码写在工程外的 `qr.png`，`upload "更新说明"` 上传开发版本。预览和上传先查体积；账号登录或 AppID token 均由本机官方工具管理。编辑器和 WSL 只负责生成 ZIP。按官方 web-view 文档，个人类型小程序暂不支持此播放器。

若正式校验仅发现剧情出口未连接，弹窗会在底部固定提示区列出出口明细，并明确提供对应包型（抖音 ZIP / 一键导入 EXE / 本机试玩 EXE）的预览导出按钮；在补好连线前，会暂禁用重复触发相同拦截的正式导出按钮。预览包的文件名、工程标题和说明都标明预览，保留原图且不会自动补线；其 Windows 助手也会拒绝上传。文件缺失、脚本编译错误等其他问题仍须修复。

| 平台                                                | 官方交付形态                                                        | 当前工具能否直接导出可上架包                                                        |
| --------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| itch.io                                             | HTML5 游戏 ZIP，入口为根目录 `index.html`                           | 可生成浏览器包；上传前需检查 itch.io 的文件数、路径和大小限制                       |
| Steam                                               | Steamworks 应用构建与 SteamPipe depot                               | 否                                                                                  |
| Epic Games Store                                    | Epic Developer Portal 中配置和发布的游戏构建                        | 否                                                                                  |
| Google Play / Android                               | 签名的 Android App Bundle（AAB）                                    | 可本机生成 AAB；仍需 Play Console 配置、审核，Play App Signing 可能使用不同分发证书 |
| 国内 Android 应用商店                               | 按各商店当前规则提交的签名 Android 包                               | 可本机生成签名 APK/AAB；各渠道格式、应用资料及审核要求需分别确认                    |
| Apple App Store / iOS                               | Xcode 构建并签名的 iOS 应用构建，经 App Store Connect 上传          | 否                                                                                  |
| 微信小游戏                                          | 微信小游戏运行时项目/代码包，经微信开发者工具提交                   | 否                                                                                  |
| 抖音小游戏                                          | 抖音小游戏运行时项目/代码包，经抖音开发者工具提交                   | 否                                                                                  |
| B站互动视频                                         | 视频分支素材与站内互动结构                                          | 否；不是可上传的独立游戏包                                                          |
| TikTok Mini Drama                                   | TikTok Minis 集成后的 H5 项目 ZIP                                   | 否；可玩网页包仍需接入 Minis SDK/CLI                                                |
| TikTok Mini Games                                   | 面向 TikTok 原生运行时的小游戏代码包                                | 否；当前网页包不能转换成原生包                                                      |
| 快手短剧小程序                                      | 快手小程序工程，另接短剧播放器能力及内容备案流程                    | 否                                                                                  |
| PICO                                                | WebXR/PWA 网站包或由网页播放器启动的 Android APK                    | 可生成 PWA；APK 是调试签名的播放器启动器，不是原生 VR 游戏或商店发布包              |
| 抖音集团短剧创作者中心、爱奇艺、ReelShort、DramaBox | 公开资料描述的是短剧内容合作/投稿流程；未确认有通用第三方互动游戏包 | 否；公开资料未给出游戏 SDK/上架包规范                                               |

## 平台核查

### Steam

- **交付与工具：**Steamworks 将应用内容组织为构建和 depot，通过 SteamPipe 上传。它不是一个对所有游戏都相同的单文件扩展名；实际交付的是按目标系统准备并配置启动项的游戏内容。
- **SDK：**Steamworks SDK 用于 Steamworks 功能；SteamPipe 是内容构建和上传链路。是否接入具体 Steamworks 功能取决于游戏需求。
- **发布条件：**需完成 Steamworks 合作伙伴入驻及应用配置。Steam Direct 页面列出每个应用的费用及回收规则；商店资料和构建还需完成平台审核/发布流程。
- **本地生成器判断：**不能直接导出 Steam depot 或 Windows/macOS/Linux 游戏构建。当前静态网页 ZIP 不是可直接提交的 Steam 游戏构建；即使以网页技术制作游戏，也仍需自行制作并验证符合 Steam 启动和分发要求的桌面构建。
- **官方资料：**[Uploading to Steam / SteamPipe](https://partner.steamgames.com/doc/sdk/uploading)、[Steam Direct Fee](https://partner.steamgames.com/doc/gettingstarted/appfee)（核查日期：2026-11-05）。

### Epic Games Store

- **交付与工具：**Epic 官方发布文档将发布流程放在 Epic Games Store Publishing Tools / Developer Portal 中。产品信息、构建和版本发布属于该流程；不能把普通网页 ZIP 当作已验证的 EGS 成品包。
- **SDK：**本次公开资料核查未能确认一个适用于所有 EGS 游戏、且发布必需的通用 SDK。平台服务或具体商店功能应按游戏需要对照 Epic 的对应文档，不将服务 SDK 与构建上传流程混为一谈。
- **发布条件：**需在 Epic 的开发者发布流程中配置产品并完成平台要求的审核和发布步骤。当前可访问的公开资料没有足够明确地确认适用于所有产品的固定包扩展名、费用或统一命令行上传方式，因此不在此推断。
- **本地生成器判断：**不能直接产出 Epic Developer Portal 可发布的目标平台构建。当前静态网页包不是已确认的 EGS 上传工件。
- **官方资料：**[Publishing Tools](https://dev.epicgames.com/docs/epic-games-store/publishing-tools)、[Publishing Process](https://dev.epicgames.com/docs/epic-games-store/publishing-tools/publishing-process)、[Release Management](https://dev.epicgames.com/docs/epic-games-store/publishing-tools/release-management)（核查日期：2026-11-05）。上述官方页面可访问，但部分正文由页面脚本加载；正文未能完整读取的具体工件格式和费用标为**未确认**。

### Google Play / Android

- **交付与工具：**Google Play 使用 Android App Bundle（`.aab`）生成适配设备的 APK；开发者构建、签名并把 App Bundle 上传到 Play Console。包名创建后不能删除或重复使用。
- **SDK/工具：**Android SDK、Android Studio 或 Gradle 构建链；上传和发布通过 Play Console。发布签名和 Play App Signing 按 Google Play 的应用签名流程配置。
- **发布条件：**需要 Play Console 开发者账号、应用资料、签名和政策审核。新账号的测试、验证和目标 API 要求可能按账号与政策日期变化；提交时应以 Play Console 当时显示的要求为准，本报告不固定写入可能过期的数值。
- **本地生成器判断：**Interactive Story 现在可用本地 Android SDK/Gradle 生成签名 APK/AAB，并导出受签名校验的剧情/媒体内容更新包。`pico-apk` 仍是独立的 PICO 浏览器启动器，不等同于此安卓应用。完整的商店资料、账号设置、政策审核和 Play App Signing 配置仍需在平台完成。
- **官方资料：**[Upload your app to the Play Console](https://developer.android.com/studio/publish/upload-bundle)、[Create and set up your app](https://support.google.com/googleplay/android-developer/answer/9859152?hl=en)、[Use Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756?hl=en)（核查日期：2026-11-05）。

### Apple App Store / iOS

- **交付与工具：**通过 Xcode 构建和签名 iOS 应用，再使用 Xcode 或 Transporter 将构建上传到 App Store Connect；不是上传一个网页 ZIP。
- **SDK/工具：**Xcode 与相应 Apple 平台 SDK。商店分发还依赖 Apple Developer Program、签名凭证/配置，以及 App Store Connect 中的应用记录。
- **发布条件：**需加入 Apple Developer Program，配置应用信息、隐私与合规资料，上传构建并通过 App Review。具体构建上传要求会随 Apple 的工具链政策更新。
- **本地生成器判断：**不能直接产出 iOS/Xcode 工程、签名构建或 App Store Connect 上传构建。`pico-apk` 是 Android 目标，不适用于 iOS。
- **官方资料：**[Upload builds to App Store Connect](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/)、[Apple Developer Program enrollment](https://developer.apple.com/help/account/membership/program-enrollment/)、[App Review](https://developer.apple.com/app-store/review/)（核查日期：2026-11-05）。

### 微信小游戏

- **交付与工具：**微信小游戏运行在微信客户端提供的小游戏运行环境，使用小游戏代码包、基础库 API 和相应项目结构；微信开发者工具支持小游戏项目开发、调试、预览和发布。它不是把普通网页目录压成 ZIP 后就能直接上架。
- **SDK/工具：**微信小游戏基础库/API、微信开发者工具；使用 Unity、Cocos 等引擎时还需按官方引擎适配指南构建。
- **发布条件：**需要微信侧的小游戏项目与开发者工具发布流程。账号、AppID、类目、资质、代码包限制和审核条件应按微信公众平台当前后台与规范核验；本次不引用未确认的固定包体数值。
- **本地生成器判断：**不能直接输出微信小游戏运行时项目或已适配的代码包。当前播放器依赖浏览器 HTML/CSS/JS 环境；微信小游戏运行环境和平台 API 需要单独适配、构建与真机验证。
- **官方资料：**[微信小游戏开发指南](https://developers.weixin.qq.com/minigame/dev/guide/)、[代码包](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/code-package.html)、[运行环境](https://developers.weixin.qq.com/minigame/dev/guide/runtime/env.html)、[微信开发者工具](https://developers.weixin.qq.com/minigame/dev/devtools/devtools.html)、[开发者工具下载](https://developers.weixin.qq.com/minigame/dev/devtools/download.html)（核查日期：2026-11-05；运行环境页显示最后编辑日期为 2026-07-04）。

### 抖音小游戏

- **交付与工具：**抖音小游戏是运行在接入小游戏能力的抖音系 App 中的平台项目，使用对应小游戏 API 和代码包。官方开发者工具用于创建/调试/上传测试版本，再走平台审核与发布。
- **SDK/工具：**抖音小游戏开发者工具和小游戏平台 API/SDK；引擎项目还需按照官方适配或引擎发布指南构建。公开文档没有确认一个可替代平台项目构建的通用网页 ZIP 规格。
- **发布条件：**开发者平台入驻、创建小游戏项目、提交平台代码版本并完成审核。测试通道、账号资质和具体审核材料以开发者平台当前规则为准。
- **本地生成器判断：**不能直接导出抖音小游戏运行时包。当前静态网页 ZIP 不含抖音运行时适配、平台 API、开发者工具配置与发布审核材料。
- **官方资料：**[抖音小游戏开发文档](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/)、[开发指南](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/)、[抖音小游戏概览与文件结构入口](https://partner.open-douyin.com/docs/resource/zh-CN/mini-game/develop/api/mini-game/bytedance-mini-game/)、[小游戏开发者工具](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/developer-instrument/development-assistance/mini-app-developer-instrument)、[开发者文档中心](https://developer.open-douyin.com/docs-page)（核查日期：2026-11-05）。

#### 抖音小游戏：项目结构、视频和红果支持的官方证据

核查日期：2026-11-12。以下链接指向小游戏文档的具体页面；不同宿主、基础库版本和平台后台规则仍需分别验证。

- **项目结构与运行环境：**[开发指南](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/dev-guide/bytedance-mini-game)明确列出三个必要文件：根目录的 `game.js`（入口）、`game.json`（小游戏配置）和 `project.config.json`（工程配置）；其他资源可自行组织目录。该指南称运行环境为 JavaScript VM，没有浏览器 BOM 和 DOM API，提供 `tt` 系列 API。[小游戏配置](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/framework/mini-game-configuration)说明根目录 `game.json` 可配置屏幕方向、网络超时和 `subPackages` 等。
- **视频播放 API：**[tt.createVideo](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/api/javascript-api/media/video/tt-create-video)从基础库 1.37.0 起同步创建上屏 `Video`，调用前必须已有上屏 Canvas。[tt.createOffscreenVideo](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/api/javascript-api/media/video/tt-create-offscreen-video)同样从 1.37.0 起支持，离屏视频需自行绘制；其示例用 `paintTo` 绘到 Canvas。[Video](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/api/javascript-api/media/video/video)列出 `src`、`play`、`pause`、`seek`、`destroy`、`onEnded` 和 `onError` 等；页面提示部分机型用 `onCanplay` 绘制可能首帧黑屏，可监听 `onCandraw`。
- **包体：**[代码包](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/basic-function/subpackages/introduction)写明，未分包的代码包总大小上限为 20MB；分包默认整体不超过 20MB、主包不超过 4MB、单个分包不超过 20MB。该页另称开通虚拟支付的小游戏整体包和单个分包不超过 30M；[开发指南](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/dev-guide/bytedance-mini-game)只列出分包默认的 20MB，未提及这一例外，因此具体资格和计量应以当前平台后台核实。[分包加载](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/basic-function/subpackages/basic)说明基础库至少 1.88.0、开发者工具至少 2.0.6，在 `game.json` 配置并通过 `tt.loadSubpackage` 下载加载。
- **本地视频限制：**[开发指南的文件类型列表](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/dev-guide/bytedance-mini-game)允许上传的后缀包含 `.mp4`、`.ogv`、`.webm`、`.mkv`，但文件允许上传不等于设备一定能解码播放。[离屏视频示例](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/api/javascript-api/media/video/tt-create-offscreen-video)称 `src` 可为“tt开头本地路径”或网络路径；这不足以确认代码包内相对路径能否直接播放，也未给出独立于包体限制的本地视频大小上限、编码兼容清单或所有宿主的支持情况，均标为**未确认**。
- **红果支持：**[多端支持](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/open-ability/using-restriction)在支持宿主表中列出“红果短剧｜双端｜暂无”，并说明不同宿主的运行环境、更新频率和能力支持存在差异。它确认红果是小游戏宿主，但没有逐项确认上述视频 API、具体基础库版本、分发权限或互动短剧内容类目在红果可用；这些仍需官方或真机核实。
- **内部试验：**`buildDouyinPrototype` 可生成只包含单段测试视频与两个测试选项的独立小游戏工程。它不读取或转换用户剧情项目，也没有接入正式导出入口。2026-11-12 在抖音开发者工具模拟器中，本地代码包内的竖屏 MP4 能等比例居中播放；视频结束后保留画面和选项，分别点击 A、B 均由日志确认进入对应分支并重新显示视频。两个分支使用的是同一测试视频，故这不验证不同素材的匹配或切换。原型在视频结束时停止绘制，切换分支时恢复；本轮没有再观察到先前的调用栈溢出，但不能据此确定所有机型或场景下的原因已排除。横屏和缺少比例信息的情况只做了模拟接口测试；音频、红果真机播放、实际剧情项目、提交审核及平台分发均未验证，不能作为发布包使用。视频实例等待 `onCanplay` 后播放、等待 `onCandraw` 后调用七参数 `paintTo`；具体设备兼容性仍需验证。

### 快手小游戏

- **交付与工具：**快手小游戏需要由兼容的游戏引擎导出平台游戏包，再用快手小游戏开发者工具导入、真机预览、调试并上传至开放平台；不是普通网页 ZIP。
- **SDK/工具：**快手小游戏 JavaScript API（`ks` 命名空间）、兼容引擎的小游戏导出功能、快手小游戏开发者工具。
- **发布条件：**开发者主体和小游戏资质需通过平台审核；提交审核及上线材料以快手开放平台当前规则为准。
- **本地生成器判断：**当前工具不能直接导出快手小游戏兼容包，需要适配小游戏运行时和官方引擎/开发者工具链。
- **官方资料：**[快手小游戏开发流程](https://open.kuaishou.com/miniGameDocs/gameDev/start/start.html)、[快手小游戏开发者工具](https://open.kuaishou.com/miniGameDocs/gameDev/start/devtool.html)、[小游戏资质规范](https://open.kuaishou.com/miniGameDocs/operation/specification/qualifications.html)（核查日期：2026-11-05；开发者工具页显示最后更新于 2026-06-03）。

### B站互动视频

- **交付与工具：**这是 B 站站内视频互动创作流程，不是桌面/手机游戏商店包。创作者准备多个剧情视频片段，并在站内互动视频编辑流程里组织选择点和跳转结构。
- **SDK/工具：**本次查到的是 B 站互动视频功能说明、官方客服操作指南和创作中心；没有查到公开的通用 SDK、可上传的互动视频工程包格式或剧情树导入 API。
- **发布条件：**通过 B 站创作中心使用互动视频功能并按站内流程投稿；功能权限和投稿条件以账号创作中心实际状态为准。公开资料未能确认当前对所有账号统一适用的分支数、视频编码参数或项目导入规格。
- **本地生成器判断：**不能直接生成或上传 B 站互动视频项目。剧情树和素材清单可以作为人工录入的中间资料，但不能称为 B 站可直接发布包。
- **官方资料：**[互动视频功能详细介绍](https://www.bilibili.com/blackboard/interactive-video-introduction.html)、[哔哩哔哩客服：互动视频操作指南](https://www.bilibili.com/video/BV1Te411G7o9/)、[B站创作中心](https://member.bilibili.com/creator/)（核查日期：2026-11-05）。

### itch.io

- **交付与工具：**HTML5 游戏通过平台页面上传包含根目录 `index.html` 的 ZIP；游戏直接在浏览器嵌入运行。
- **SDK/工具：**无需通用平台 SDK；项目必须依赖网页技术，并把运行所需文件一起打包。
- **发布条件：**在 itch.io 创建 HTML 游戏页面并设置嵌入尺寸/启动方式。官方文档列出 ZIP 展开后的文件数、路径长度及大小限制，上传前应预检。
- **本地生成器判断：**当前网页试玩包以 `index.html` 为入口，可以作为 itch.io HTML5 ZIP 的基础；工具尚未预检平台限制，不能保证每个项目都符合其文件数和体积上限。
- **官方资料：**[Uploading HTML5 games](https://itch.io/docs/creators/html5)（核查日期：2026-11-05）。

### PICO

- **交付与工具：**当前工具生成 PICO WebXR/PWA ZIP，部署到 HTTPS 后由 PICO Browser 运行；另有 Android APK 启动器在设备本地启动网页播放器。
- **工具要求：**PICO WebXR/PWA 需要支持 WebXR 的 PICO Browser；APK 构建使用本地 Android SDK、Gradle 与 Java。
- **发布边界：**PWA 不是原生 Unity/OpenXR 游戏；APK 是调试签名的浏览器启动器，不是面向应用商店的原生游戏包。
- **本地生成器判断：**可生成以上两类既有格式，但不代表通过 PICO 商店审核或完成原生头显应用构建。PICO 导出与 Interactive Story 的独立 Android 包是不同目标。详细步骤见 `docs/playable-nodes/authoring.md` 的导出说明。

### TikTok Mini Drama

- **交付与工具：**TikTok Mini Drama 属于 TikTok Minis 的 H5/WebView 产品路径。官方开发指南要求以标准 H5 项目为基础，接入 TikTok Minis 客户端 JS API；上传代码资产为 ZIP，官方发布指南列出的上限为 200 MB。
- **SDK/工具：**TikTok Minis SDK（通过页面中的 `window.TTMinis` 能力访问）及 `tiktok-minis-cli` 命令行工具，用于初始化、调试和按平台规则打包。还要配置允许访问的请求域名。
- **发布条件：**官方发布指南要求组织完成企业验证和行业资质审核、应用基础信息获批、集成所需能力；上传后先预览、提交审核，再按获批流程发布。地区可能有额外要求；官方要求可能随地区和产品类别变化。
- **本地生成器判断：**不能直接生成最终 TikTok Minis 包。现有可玩网页 ZIP 可作为前端内容起点，但尚未接入 TikTok SDK、平台配置、域名白名单和 CLI 代码扫描/打包流程。
- **官方资料：**[Develop Your Mini Drama](https://developers.tiktok.com/docs/en/tiktok-minis-develop-your-mini-app)、[Mini Dramas Integration Workflow](https://developers.tiktok.com/docs/en/tiktok-minis-integration-workflow)、[Release Your Mini Drama](https://developers.tiktok.com/docs/en/tiktok-minis-release-your-mini-app)（核查日期：2026-11-05；发布指南显示最后更新于 2026-11-02）。

### TikTok Mini Games

- **交付与工具：**截至核查日，TikTok Mini Games 仍支持，但当前路径是 TikTok App 内的**原生小游戏运行时**，不是 App Store/Google Play 独立应用。官方技术概览称游戏以代码包交付，由 TikTok 客户端运行。
- **SDK/工具：**官方列出的引擎包括 Cocos Creator、LayaAir 和 Unity；使用 TikTok Mini Games SDK（例如 `TTMinis.game` 能力）、平台引擎插件和 TikTok DevTool 进行适配、调试、真机预览、上传及审核。
- **H5 状态：**旧版 HTML/H5 Mini Games 已按官方迁移计划退役：2026-08-28 起显示退役通知，2026-09-09 线上 H5 小游戏退役且不再接受新的 H5 小游戏，2026-09-30 清理旧 HTML 数据。**这是 H5 运行时退役，不是 TikTok Mini Games 整个平台退役。**
- **发布条件：**需完成开发者平台与小游戏配置、必要 API/商业化能力接入、DevTool 调试和真机测试、平台审核与发布。
- **本地生成器判断：**不能直接生成当前原生小游戏代码包。官方迁移指南明确说明普通网站、游戏 URL 或 HTML ZIP 不能直接转换成原生包，必须通过引擎和平台插件重新构建。当前工具输出的网页 ZIP 不满足该条件。
- **官方资料：**[Develop Your Mini Game](https://developers.tiktok.com/docs/en/develop-your-mini-game)、[Mini Games Technical Overview](https://developers.tiktok.com/docs/en/mini-games-technical-overview)、[Mini Games Integration Workflow](https://developers.tiktok.com/docs/en/mini-games-integration-workflow)、[Migrate from HTML to Native Runtime](https://developers.tiktok.com/docs/en/migrate-from-html-to-native-runtime)（核查日期：2026-11-05；迁移指南显示最后更新于 2026-10-02，集成流程显示最后更新于 2026-10-23）。

## 其他公开可查的短剧平台

这里区分“把短剧视频/版权内容提交给平台”和“把可交互游戏作为软件包上架”。公开的短剧投稿/合作流程不等于平台提供了游戏 SDK 或互动游戏包规范。

### 快手短剧小程序

- **交付与工具：**快手官方短剧行业方案描述的是快手小程序：提供短剧播放、付费订阅和授权分销等能力。使用快手小程序开发者工具；短剧业务还需要接入短剧播放器能力。
- **发布条件：**官方方案列出微短剧类目资质要求，包括《广播电视节目制作经营许可证》，并说明如有《信息网络传播视听节目许可证》请一并提供；要求小程序完成 ICP 备案，并接入短剧内容备案审核系统。作品审核通过并取得相应备案信息后才能经营推广。以官方方案和审核后台为准。
- **本地生成器判断：**不能直接产出快手小程序工程、短剧播放器接入或内容备案资料包。通用网页导出不能替代小程序开发者工具和平台插件。
- **未确认：**该公开页面未明确给出统一的可直接上传压缩包扩展名、短剧视频编码参数或第三方互动游戏 SDK 规格，因此不作推断。
- **官方资料：**[快手小程序短剧行业解决方案](https://open.kuaishou.com/docs/new_industry_solution/vertical_industry_solution/shortplay_solution)、[小程序开发者工具](https://open.kuaishou.com/docs/develop/developerTools/downloadPath.html)（核查日期：2026-11-05；方案页显示最后更新于 2025-03-18）。

### 抖音集团短剧创作者中心 / 红果短剧

- **明确确认：**[短剧创作者中心](https://www.shortdramas.com/page/playlet-workspace)是抖音集团面向短剧版权、创作与成品剧合作的入口；其公开页面展示“短剧版权方”“短剧创作者”“成品剧合作”等服务。该页面本身没有把互动剧工程或互动游戏包列为自助投稿工件。
- **明确确认：**红果短剧被抖音官方的[小游戏多端支持说明](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/open-ability/using-restriction)列为双端支持的小游戏宿主。因此，具有选择分支的作品若按“抖音小游戏”形态实现，可走该运行时并在红果短剧内运行；这与向短剧创作者中心交付短剧视频内容是不同流程。该资料确认的是小游戏宿主能力，不等同于确认存在“互动短剧”独立内容类目。
- **交付与上架边界：**该小游戏路径需要按抖音小游戏的开发者工具、小游戏 API/SDK、代码包、测试、审核与发布流程完成。公开资料没有确认普通视频切片、网页 ZIP 或剧情树文件可被短剧创作者中心直接导入并自动转成红果互动剧，也没有公开确认面向第三方的“互动短剧专用”代码包或自助投稿 API。
- **本地生成器判断：**可以把“红果内运行的互动剧”作为后续的抖音小游戏适配目标，但当前工具尚未适配抖音小游戏运行时，不能生成平台代码包或可提交审核的红果互动剧成品；不能把现有网页试玩包或短剧内容交付件标为可直接上架。
- **需联系官方确认：**账号主体和内容类目是否具备该能力、互动短剧的商业化/版权/内容审核要求、红果分发范围，以及是否存在仅对合作方开放的导入或运营接口，均未从本次公开官方资料中确认。
- **官方资料：**[短剧创作者中心](https://www.shortdramas.com/page/playlet-workspace)、[小游戏多端支持说明](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/open-ability/using-restriction)、[抖音小游戏开发指南](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/)、[抖音小游戏开发者工具](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/developer-instrument/development-assistance/mini-app-developer-instrument)（核查日期：2026-11-11）。

### 爱奇艺微剧

- **公开资料能确认的范围：**[爱奇艺微剧内容合作说明](https://www.iqiyi.com/common/microdrama.html)面向剧情化微短剧内容合作，页面列出单集时长 1–5 分钟、竖屏为主等内容要求。
- **未确认：**页面描述的是视频内容合作和分账，不是互动游戏 SDK 或游戏代码包规范；实际视频文件编码、传输方式和接入合同细节需向官方合作渠道确认。
- **本地生成器判断：**不能直接生成爱奇艺视频投稿/版权合作交付件，更不能作为游戏包上架。
- **核查日期：**2026-11-05。

### ReelShort

- **公开资料能确认的范围：**ReelShort 官方[创作者合作平台](https://partner.reelshort.com/)介绍短剧、小说和剧本的创作者投稿、审核及发布服务。
- **未确认：**公开页面未提供第三方互动游戏 SDK、可直接上架的游戏包格式或自助游戏开发者发布文档。
- **本地生成器判断：**不能据此生成 ReelShort 游戏上架包；内容合作的专用媒体交付规格需在合作渠道确认。
- **核查日期：**2026-11-05。

### DramaBox

- **公开资料能确认的范围：**DramaBox 官方[商业合作页面](https://www.dramaboxapp.com/business)提供 IP 授权、平台合作和品牌合作联系渠道。
- **未确认：**该公开页面不是游戏开发文档；没有确认公开的互动游戏 SDK、第三方游戏自助上传流程或代码包格式。
- **本地生成器判断：**不能据此生成 DramaBox 游戏上架包；若目标是短剧内容发行，应通过官方合作渠道另行确认媒体规范和权利要求。
- **核查日期：**2026-11-05。

## 对导出设计的建议

1. **把网页包和平台包分开命名。**保留通用“网页试玩包”，明确它适用于自托管/浏览器预览，不显示为“Steam包”“微信包”等。
2. **每个平台单独做适配器。**只有实现对应运行时、SDK、平台配置、构建工具、审核前校验后，才提供该平台的正式导出项；目前不应显示成可直接上架。
3. **短剧和互动视频提供中间交付物。**可以考虑单独输出视频切片清单、剧情分支映射、字幕/元数据等供平台人工录入；在未确认平台导入规范前，不标为“平台工程”或“可直接投稿包”。
4. **区分可本地构建与需平台账户/工具完成的步骤。**Android 本地签名包不替代商店元数据、账号配置、Play App Signing 选择和审核；iOS 签名、小游戏平台资质与审核，以及 TikTok 的平台 API/DevTool，也不能靠改 ZIP 后缀替代。
5. **为各平台保留官方规则链接和核查日期。**包体限制、SDK 版本、目标 API、账号审核及内容规范都可能更新；生成器应在提交前提醒按官方后台实时规则复核。

## 当前工具依据

- 通用导出格式定义位于 `src/renderer/api.ts`；平台目标定义位于 `src/shared/playable-export-platforms.ts`。
- PICO APK 构建位于 `src/daemon/publish/pico-apk.ts`；Interactive Story 独立 Android APK/AAB 和签名内容更新包位于 `src/daemon/publish/android-story.ts`。详细本机依赖和签名边界见 `docs/android-story-export.md`。
- 交互故事发布产物是静态播放器目录，见 `docs/playable-nodes/runtime.md` 的 Publishing 章节。

以上是平台公开资料的技术调研，不等同于平台准入承诺或平台审核结论。具体游戏的内容分类、版权、隐私、商业化、地区政策与账号资格仍需在准备发布时由平台后台逐项核对。
