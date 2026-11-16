# 抖音小游戏与红果短剧宿主导出调研

**核查日期：2026-11-13**

本文只依据抖音开放平台/字节跳动官方开发文档和抖音开发者工具官方说明。没有打开或操作任何 GUI，没有启动开发者工具、模拟器或真机调试。

## 结论摘要

- **已确认：**抖音小游戏是使用平台工程结构和 `tt` API 的小游戏项目。抖音开发者工具负责编译、预览、上传测试版本；平台审核和发布在后续流程完成。官方没有把普通 H5 ZIP 定义为抖音小游戏正式交付物。
- **已确认：**小游戏运行在 JavaScript VM 中，不提供浏览器 BOM/DOM。官方 `web-view` 组件文档属于“小程序”而不是“小游戏”，不能据此认为小游戏可用 WebView。
- **已确认：**小游戏提供 `tt.createVideo` 和 `tt.createOffscreenVideo` 视频对象 API。
- **已确认：**抖音小游戏多端支持表列出“红果短剧”，状态为“双端”；官方发行指引称符合接入标准的小游戏可自动上线至合作 App。
- **未确认：**公开文档没有逐项确认 `Video` API 在红果当前客户端版本中的可用性、红果侧具体视频编码/本地视频限制、单个小游戏是否必然获得红果分发，以及红果短剧内容合作流程是否接受小游戏工程。
- **需谨慎：**官方当前开发指南列出非分包包体上限 20MB，但开发者工具官方更新日志中的旧版 `1.1.0-game` 条目写非分包上限 16MB。文档没有明确解释两种口径的适用版本差异；发布前应以当前工具对目标工程的预检结果和开发者平台反馈为准。

## 正式工程与提交流程

### 已确认

官方小游戏开发指南列出的基础工程结构为：

```text
project/
├── game.js
├── game.json
└── project.config.json
```

其中 `game.js` 是入口，`game.json` 是小游戏配置，`project.config.json` 是工程配置；其他脚本、音频、图片等资源可按需放在项目目录下。`game.json` 可设置屏幕方向等配置，分包时也在其中配置 `subPackages`。

开发者工具要求项目使用小游戏 AppID。官方工具概览说明，可创建或导入小游戏工程、编译、预览、真机调试，并上传代码到平台；测试号只支持预览调试，不支持上传。官方提审指引给出的正式路径是：使用 IDE 编译上传测试版本，在开放平台测试后提交审核，审核通过后全量或灰度发布。

截至核查日，开发者工具官方更新页最新列出的版本为 **4.5.7（2026-10-22）**。这是官方更新页中列出的最新条目，不代表已验证该版本在本机安装或运行。

普通小游戏文档描述的是工程目录由开发者工具编译上传，没有给出“任何工程都可直接提交的通用 ZIP 文件规范”。Unity 新旧包体格式是专门的 Unity 流程：旧格式为 ZIP，新格式为包含产物及配置文件的目录；不能将这条 Unity 专用说明推广为普通 JavaScript 小游戏必须导出 ZIP。

### 未确认

- 普通小游戏是否存在可脱离开发者工具、面向所有项目统一适用的独立最终 ZIP/二进制规范：公开普通小游戏文档未确认。
- 不依赖游戏引擎的入门说明称包含 `project.config.json` 和 `game.json` 即可运行，而核心开发指南将 `game.js` 也列为必要文件。对于空入口是否由工具或构建链生成，公开页面没有解释；正式导出应按有效工程模板保留 `game.js`。
- 账户、主体、类别、备案/资质等具体提审条件依项目类型和后台状态而定；本文不推断某个项目已具备资格。

**官方来源：**[小游戏开发指南（文件结构与运行环境）](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/dev-guide/bytedance-mini-game)、[开发小游戏（工程创建、预览与上传）](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/guide/minigame/develop)、[开发者工具概览](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/mini-app-developer-instrument)、[版本提审指引](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/guide/minigame/examineguide)、[开发者工具下载与更新日志](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/developer-instrument-update-and-download)。

## 运行环境、DOM 与 WebView

### 已确认

- 小游戏代码运行在绑定平台方法的 JavaScript VM，官方明确说明该环境**没有 BOM 和 DOM API**，不是常规浏览器页面，也没有浏览器 `window` 对象。
- 基础画面可由 `tt.createCanvas()` 创建的 Canvas 绘制，并使用 `tt` 系列 API 和触摸事件等平台接口。
- 从 H5/HTML5 引擎迁移时，需要引擎适配层处理浏览器 API 差异；官方举例说明适配层可用 `tt.createCanvas`、`tt.createImage` 等替代部分 DOM 行为。这是引擎的兼容实现，不代表小游戏原生提供完整 DOM。
- 抖音开放平台的 `<web-view>`/`web-view` 资料列在小程序文档中，说明的是小程序内的网页容器，且需配置业务域名。它不能作为小游戏具备 WebView 的证据。

### 未确认

- 本次查阅的小游戏官方文档没有找到供普通小游戏直接承载任意网页的 `web-view` 组件或 WebView API。
- 因而不能把现有浏览器 H5 页面直接作为小游戏正式工程，也不能依赖 DOM、HTML/CSS 布局、`document.createElement` 或网页播放器。若项目需要网页内容容器，应先取得抖音官方针对目标小游戏类型/宿主的明确支持说明；仅通过 JavaScript 自建部分 DOM 兼容对象不等于拥有网页容器。

**官方来源：**[小游戏开发指南](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/dev-guide/bytedance-mini-game)、[Cocos/Laya/Egret 引擎适配说明](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/game-engine/cocos-laya-egret)、[开发 web-view 组件（小程序）](https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/tutorial/basic-ability/web-view-component)。

## 视频播放 API

### 已确认

- `tt.createVideo()` 从基础库 **1.37.0** 起支持，同步创建上屏 `Video` 对象；调用前必须先创建上屏 Canvas。官方示例在设置 `src` 后监听 `onCanplay` 并调用 `play()`。
- `tt.createOffscreenVideo()` 同样从基础库 **1.37.0** 起支持，创建离屏视频对象；开发者需自行绘制，可通过 `paintTo(canvas, ...)` 画到 Canvas。
- 官方 `Video` 对象文档列有 `src`、`volume`、`muted`、`loop`、`autoplay`、`currentTime`、`duration` 等属性，以及 `play()`、`pause()`、`stop()`、`seek()`、`destroy()` 等方法；事件包括 `onCanplay`、`onCandraw`、`onEnded` 和 `onError`。官方特别提示，部分机型只依赖 `onCanplay` 绘制首帧可能黑屏，可监听 `onCandraw`。
- `createOffscreenVideo` 示例中的视频 `src` 可使用以 `tt` 开头的本地路径或网络路径。小游戏上传文件扩展名列表包含 `.mp4`、`.ogv`、`.webm`、`.mkv` 等视频后缀。

### 未确认

- 文件扩展名在上传白名单中，不等于相应编码、码率、分辨率或音轨一定能在每款设备和宿主解码播放。
- 本次找到的小游戏视频 API 资料没有列出面向所有小游戏宿主的完整编解码兼容矩阵，也没有给出独立于代码包限制的视频文件大小上限。
- 多端支持资料说明宿主能力会有差异，但其差异 API 表没有逐项列出 `tt.createVideo` / `tt.createOffscreenVideo`；因此**红果短剧内这两个 API 的具体支持、行为与视频格式限制未确认**。
- 不能将小程序 `<video>` 组件的说明或宿主格式表直接套用到小游戏 `Video` 对象。

**官方来源：**[`tt.createVideo`](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/api/javascript-api/media/video/tt-create-video)、[`tt.createOffscreenVideo`](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/api/javascript-api/media/video/tt-create-offscreen-video)、[小游戏 Video 对象](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/api/javascript-api/media/video/video)、[小游戏开发指南（可上传文件类型）](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/dev-guide/bytedance-mini-game)。

## 包体与分包规则

### 已确认

官方开发指南对普通 JavaScript 小游戏给出的默认规则：

| 场景 | 官方文档所列限制 |
| --- | --- |
| 不分包 | 总代码包不超过 20MB |
| 分包 | 整体包不超过 20MB；主包不超过 4MB；单个分包不超过 20MB |
| 开通虚拟支付的分包小游戏 | 分包说明页称整体包及单个分包可不超过 30MB；主包仍列为不超过 4MB |
| 开放数据域 | 文件/目录不超过 4MB |

分包从基础库 **1.88.0** 起支持，官方要求开发者工具 **2.0.6 或以上**。在 `game.json` 配置 `subPackages`，通过 `tt.loadSubpackage()` 触发分包下载和加载；未列入 `subPackages` 的文件归入主包。分包之间有引用边界，官方文档说明一个分包不能引用另一个分包的脚本或资源。

官方指南还说明，开发者工具包大小计算不包含 Unix dot 隐藏文件/目录、`node_modules` 和 `.js.map`；超过大小限制会阻止预览或上传。小游戏项目可上传文件后缀受官方白名单限制，具体清单见开发指南。

### 官方口径冲突 / 未确认

- 当前开发指南列出非分包总包 **20MB**；开发者工具更新日志的 `1.1.0-game` 条目称非分包上限“提升至 **16MB**”。该更新条目没有在页面中清楚标明发布日期或它与当前 4.x 工具的适用关系，官方资料未解释冲突。因此本文不把 16MB 或 20MB 单独宣称为所有当前上传场景的最终实际值。
- “开通虚拟支付”对应的 30MB 特例只见于分包说明页；资格条件、适用主体/游戏、后台开通状态及最终上传计算方式未在该页展开，需以目标项目后台为准。
- 代码包限额与实际媒体可播放性是两件事；官方没有给出适用于所有视频素材的独立包内视频大小额度。

**建议用于导出校验：**保留分包余量，使用 `game.json` 分包配置和官方加载 API；最终以当前版本开发者工具对目标 AppID 工程的编译/上传前体积检查及开发者平台响应确认，不能只按静态目录文件总和或旧版 IDE 日志判断。

**官方来源：**[代码包限制](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/basic-function/subpackages/introduction)、[分包加载](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/basic-function/subpackages/basic)、[小游戏开发指南（包体、文件白名单）](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/dev-guide/bytedance-mini-game)、[开发者工具更新日志](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/developer-instrument-update-and-download)。

## 红果短剧宿主与分发边界

### 已确认

- 抖音小游戏[多端支持表](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/open-ability/using-restriction)明确列出“红果短剧”，支持情况为“双端”。同一页面提示不同宿主的运行环境、更新频率不完全一致，能力支持存在差异；因此这个表确认红果是小游戏宿主，不代表所有接口在各宿主完全一致。
- 多端支持表同时说明小游戏不支持游客访问，进入小游戏需要登录和实名认证；这描述的是平台统一的访问要求，不是红果特有的额外认证流程。
- 官方[小游戏 Unity 新包体格式文档](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/game-engine/rd-to-SCgame/unity-game-access/install-connect/unity-new)也把红果短剧列入当前支持新包体的宿主名单。这是 Unity 新包体相关证据，不应拿来替代普通 JavaScript 小游戏的工程规范。
- 官方[版本提审指引](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/guide/minigame/examineguide)称，全量发布的版本会发布到线上全部合作 App；灰度发布覆盖 App 受当前线上版本覆盖范围限制。官方[侧边栏复访指南](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/open-ability/Introduction-for-tech)另称，自 **2026-04-20** 起，符合接入标准的新上架或已在线小游戏会自动上线到平台全部合作 App，无需在新版本提审时手动选择上线 App。
- 官方[场景值文档](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/framework/scene-value)列有红果短剧宿主前缀 `26`，并在入口映射中将游戏中心等入口列为包含红果短剧的场景。

### 未确认

- “红果短剧是支持宿主”不等于任意账号、任意游戏、任意小游戏包体都自动获得红果上线资格；官方自动上线说明以“符合接入标准”为条件。具体项目当前具备哪些宿主分发权限，应向项目后台核验。
- 多端支持表没有给出红果客户端最低版本，也没有为红果逐项列出 `tt.createVideo`、本地视频路径、编解码器、广告、支付等 API 的全量差异，目标游戏必须逐项确认。
- 公开资料没有确认普通小游戏可直接进入红果短剧内容投稿/创作者合作流程，也没有找到可将普通网页 ZIP、剧情树或短剧素材工程自动转换成红果小游戏的专用导入规范/API。
- 短剧行业解决方案的“小程序”类型说明不能证明红果提供了专属“互动短剧小游戏”包体、内容类目、审核豁免或商业化权限。

**结论边界：**官方资料支持“按抖音小游戏规范开发，并通过抖音小游戏平台审核/发布后，有机会作为合作宿主小游戏在红果短剧运行/分发”这一平台路径；不支持把它表述为“导出即能在红果上架”，也未确认其等同于红果短剧内容投稿。具体项目的宿主资格、视频 API 与播放表现、内容分类及商业化条件仍需后台/平台确认。

## 正式导出的实际阻塞点

1. **浏览器工程需移植。**若现有项目依赖 DOM、CSS 布局、网页路由或 HTML `<video>`，需要改为小游戏 Canvas/`tt` API 或使用官方列出的适配引擎；直接把 H5 文件夹打包不是已确认的正式小游戏工程。
2. **视频不能仅凭通用 API 断言红果可用。**小游戏有视频 API，但官方多端资料没有明确标注红果的逐 API 支持和视频格式；需要红果目标客户端/账号的专项验证或官方答复。
3. **导出体积需要官方工具预检。**官方公开文档存在 16MB 与 20MB 的非分包口径冲突，30MB 规则也带虚拟支付资格条件；不要在导出器中把未经确认的数字写成唯一发布承诺。
4. **宿主分发不是自动准入承诺。**红果已列为小游戏宿主，但具体游戏仍须满足接入标准、完成提审/发布，并确认该 App 是否在当前线上覆盖范围。
5. **本次未做运行时/真机验证。**遵照研究范围，没有启动 GUI、开发者工具、模拟器或红果客户端；所以本文是官方资料研究，不是工程可运行、视频兼容或审核通过证明。

## 官方来源索引

以上各节已在相关结论旁标注官方链接。关键参考页均属抖音开放平台（`developer.open-douyin.com`）；未使用媒体报道、社区转述或非官方教程作为结论依据。

## 当前样例工程验证边界

- 真实工程有 126 个节点，原始剧情图有 168 条边；发布校验提示 8 个未连接出口。本轮只在系统临时目录中的副本补入 8 条测试连线，发布级图校验与节点编译均通过。原工程的 `graph.json` 未修改。
- 末集测试出口在副本中返回主菜单，并把该节点标记为结局；这只是为了闭合测试流程，不代表已确认该按钮的正式剧情语义。
- 真实工程的 `graph.json` 没有任何素材引用。素材库虽有 54 个视频（合计 4,942,167,529 字节），但它们尚未匹配到剧情节点；因此本轮通过的是剧情图与编译检查，不是视频匹配、播放或平台运行测试。
- 正式抖音/红果小游戏导出继续保持“暂不支持”。启用前仍需完成 Canvas/`tt` 运行时适配、媒体交付与包体预检，并通过抖音开发者工具构建和目标宿主验证。本轮没有打开窗口或启动模拟器，也没有验证红果端播放。

## 2026-11-13 后续本地验证

- 内部实验构建器现可接收显式场景清单和入口，只复制清单内的 MP4，检查场景 ID、入口、出口目标和 18 MiB 实验包体上限；旧的单视频烟测调用仍兼容。目标目录已存在时拒绝覆盖。
- 抖音实验构建器测试：6 项通过；`bun run typecheck` 通过。测试用的视频是文本夹具，`tt`/Canvas/视频对象均为模拟实现；本次新增测试只验证文件筛选、分支数据、模拟触摸时的节点切换、输出目录保护、超限拒绝和兼容调用的素材计数，不验证真实视频解码或平台兼容。
- 第一集前六个视频文件均可在本机素材库按节点名称找到；但它们尚未登记到 `graph.json` 的 Assets/节点资产中。当前第一集前 3 个节点的 2 条顺序出口和 3 个选项出口已连接；后续三支节点的目标超出这六段视频样例范围。
- 六个目标场景的互动并不相同：`木屋_1` 有长按接吻按钮并沿 `next` 前进；`木屋_2` 无交互控件并配置无操作继续；`金陵夫子庙古玩市场` 有三个剧情选项；`当场拆穿` 有“划动屏幕躲避”和“返回故事线”两个操作出口，当前都指向第三集场景；`默默离开` 无交互控件并有 `next` 出口；`以身入局` 有两个剧情选项和“点击菩提果进行拾取”操作按钮，但拾取出口未连接。完整复刻还要遵循现有视频播放结束、点击继续和操作失败规则，不能将这些交互一律降成普通点击。
- 当前原图的 8 个未连接出口为：第二集“以身入局”的“点击菩提果进行拾取”；第三集“古董摊”的“划动屏幕查看细节”；第五集“出租屋/门口”的“点击屏幕查看名片”；第六集“面馆”的“划动屏幕查看细节”；第十一集“跟着裴哥上山”的“扔石头”；第十二集“去救陆岑音”的“抓住石头”；第三十八集“郊区农庄·地下赌坊”的“都略懂”；第五十六集“草民旅社208房”的 `next`。原剧情图未修改。
- 互动语义尚未移植：当前实验运行时不能复现真实节点的长按、滑动、拾取、自动继续及交互失败处理；因此这六段视频的本地模拟路径不等价于实际游戏。
- 本机仍未通过抖音开发者工具编译/上传预检；本轮未打开 GUI、模拟器或红果客户端。红果端视频播放与宿主准入继续标记为“未验证”。正式抖音/红果导出仍为“暂不支持”，本节记录不构成平台提交包。
- 全量 `bun run test` 已运行但未通过：329 个测试文件中 242 个通过、86 个失败、1 个跳过；3,197 项通过、371 项失败、59 项跳过，另有 1 个未处理错误。失败分布在其他模块，包含测试期望英文但当前工作区本地化为中文、Windows 禁止创建符号链接，以及若干超时/环境相关失败；抖音实验构建器测试通过。没有为清理全量测试失败而改动其它模块。
