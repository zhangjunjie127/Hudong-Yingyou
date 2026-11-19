# 影游工具（浏览器版）

用于创作互动影游、互动故事和网页游戏的浏览器版工具。项目文件保存在本地，可按需接入 AI 服务。

[English](README.md)

## 功能

- 按场景组织故事内容，制作带分支的互动体验。
- 在同一项目中管理文件和媒体素材。
- 预览互动作品和网页游戏，并导出作品。
- 按需配置模型服务商；启动和打开应用不需要模型密钥。

## 从源码启动

开发环境要求：Bun 1.4.2 或更高版本、Node.js 22.19 或更高版本。开发者手册以 Windows 10/11 为环境说明。

```powershell
git clone https://github.com/zhangjunjie127/Hudong-Yingyou.git
cd Hudong-Yingyou
bun install --frozen-lockfile
bun run dev
```

开发服务器启动后，在浏览器打开 `http://127.0.0.1:43120`。使用期间请保持终端窗口运行。首次启动需要网络来安装依赖并准备内置插件和示例。

真实 AI 对话、图片或视频生成需要在应用设置中配置相应服务商。请勿将 API 密钥或个人配置提交到仓库。

## 开发检查

```powershell
bun run test
bun run typecheck
bun run build:renderer
bun run test:node-runtime
```

## 使用手册

- [使用者手册](使用者使用手册.md)：工具页面、创作流程、剧本与剧情树、试玩和导出。
- [开发者手册](开发者使用手册.md)：本地启动、代码结构、验证及共享注意事项。

贡献流程见[贡献指南](CONTRIBUTING.md)。

## 项目来源与许可

本浏览器版基于 [WhiteTowerAI/ohmygame](https://github.com/WhiteTowerAI/ohmygame) 修改。源码采用 [Apache-2.0](LICENSE) 许可证分发；再分发时请保留许可证及适用的署名声明。
