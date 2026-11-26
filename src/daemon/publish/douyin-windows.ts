/** These two files live beside miniapp/, so neither the tools nor the QR code ship as app code. */
export const openDouyinCmd = [
  "@echo off",
  "setlocal EnableExtensions DisableDelayedExpansion",
  "chcp 65001 >nul",
  'pushd "%~dp0" || exit /b 1',
  "where.exe node.exe >nul 2>nul || goto :manual",
  'node.exe ".\\douyin.cjs" open',
  "if not errorlevel 1 exit /b 0",
  ":manual",
  "echo 请打开 Windows 抖音开发者工具，选择「导入小程序」，选择解压后的 miniapp 文件夹。",
  "pause",
  "exit /b 1",
  "",
].join("\r\n");

export function douyinWindowsTool(previewOnly: boolean): string {
  return String.raw`const fs = require("node:fs/promises");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const project = { path: path.join(__dirname, "miniapp") };

async function run(action, changeLog, tma) {
  if (!["open", "size", "preview", "upload"].includes(action)) {
    throw new Error("用法：node douyin.cjs open | size | preview | upload \"更新说明\"");
  }
  const config = JSON.parse(await fs.readFile(path.join(project.path, "project.config.json"), "utf8"));
  if (action === "open") return tma.open({ project: { ...project, mode: "full" } });
  if (action === "upload") {
    if (${previewOnly}) throw new Error("这是保留未连接出口的预览工程。请先补好连线，再重新导出正式工程。");
    if (!/^tt[A-Za-z0-9]{2,64}$/.test(config.appid)) throw new Error("请先在 miniapp/project.config.json 填写自己的抖音小程序 AppID。");
    if (!changeLog?.trim()) throw new Error('请填写本次更新说明，例如：node douyin.cjs upload "调整难度曲线"');
  }
  if (action !== "size") {
    const { playerUrl } = require("./miniapp/config.js");
    let url;
    try { url = new URL(playerUrl); } catch {}
    if (url?.protocol !== "https:" || url.username || url.password) {
      throw new Error("请先部署 web/ 并在 miniapp/config.js 填写已验证业务域名下的 HTTPS 作品网址。");
    }
  }
  console.log(JSON.stringify(await tma.getProjectSize(project.path)));
  if (action === "size") return;
  if (action === "preview") {
    const temp = await fs.mkdtemp(path.join(__dirname, ".douyin-qr-"));
    try {
      const file = path.join(temp, "qr.png");
      await tma.preview({ project, page: {}, qrcode: { format: "imageFile", output: file } });
      const output = path.join(__dirname, "qr.png");
      await fs.rename(file, output);
      console.log("请用抖音扫描本次预览码：" + output);
    } finally { await fs.rm(temp, { recursive: true, force: true }); }
  } else {
    const result = await tma.upload({ project, changeLog: changeLog.trim(), qrcode: { format: null }, needUploadSourcemap: true });
    if (!result) throw new Error("抖音工具没有返回上传成功结果，请在开放平台核对开发版本。");
    console.log("开发版本已上传至 " + config.appid + "。请到抖音开放平台核对版本。");
  }
}

function installedTools() {
  if (process.platform !== "win32") throw new Error("请在 Windows 中解压并运行，不要在 WSL 中运行。");
  try {
    const root = execFileSync("cmd.exe", ["/d", "/c", "npm.cmd root -g"], { encoding: "utf8" }).trim();
    // Match the official tma entry point so it reads the same CLI configuration and login.
    process.env.isCli = "true";
    return require(path.join(root, "tt-ide-cli"));
  } catch {
    throw new Error("请安装 Windows 版 Node.js，在 Windows 终端执行 npm.cmd i -g tt-ide-cli 后重试。");
  }
}

if (require.main === module) {
  Promise.resolve().then(() => run(process.argv[2], process.argv[3], installedTools())).catch((error) => {
    console.error(error.message || String(error));
    process.exitCode = 1;
  });
}
module.exports = { run };
`;
}
