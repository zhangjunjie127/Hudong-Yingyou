/** These launcher files live beside miniapp/, so neither the tools nor the QR code ship as app code. */
export const openDouyinCmd = [
  "@echo off",
  "setlocal EnableExtensions DisableDelayedExpansion",
  "chcp 65001 >nul",
  'pushd "%~dp0" || exit /b 1',
  'set "PS=%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"',
  'if exist "%PS%" (',
  '  "%PS%" -NoProfile -ExecutionPolicy Bypass -File ".\\open-douyin.ps1"',
  "  if not errorlevel 1 exit /b 0",
  "  pause",
  "  exit /b 1",
  ")",
  "where.exe node.exe >nul 2>nul || goto :manual",
  'node.exe ".\\douyin.cjs" open',
  "if not errorlevel 1 exit /b 0",
  ":manual",
  "echo 请打开 Windows 抖音开发者工具，选择「项目 -^> 导入项目」，选择解压后的 miniapp 文件夹。",
  "pause",
  "exit /b 1",
  "",
].join("\r\n");

export const openDouyinPs1 =
  "\ufeff" +
  String.raw`$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$root = [System.IO.Path]::GetFullPath($PSScriptRoot)
$miniapp = Join-Path $root "miniapp"

function Assert-NoReparsePoint([string]$targetPath, [string]$label, [bool]$requireContainer) {
  if (-not (Test-Path -LiteralPath $targetPath)) {
    throw ("缺少 " + $label + "，无法继续；请在抖音开发者工具手动导入 miniapp。")
  }
  if (([System.IO.File]::GetAttributes($targetPath) -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
    throw ($label + "包含不受支持的符号链接或目录联接：" + $targetPath)
  }
  if ($requireContainer) {
    if (-not (Test-Path -LiteralPath $targetPath -PathType Container)) {
      throw ($label + "不是有效目录：" + $targetPath)
    }
  } elseif (-not (Test-Path -LiteralPath $targetPath -PathType Leaf)) {
    throw ($label + "不是有效文件：" + $targetPath)
  }
}

function Read-MiniAppConfig {
  $url = ""
  $title = "互动影游"
  $rootTrim = [System.IO.Path]::GetFullPath($root).TrimEnd([char[]]@("\", "/"))
  $rootCheck = if ($rootTrim -match '^[A-Za-z]:$') { $rootTrim + [System.IO.Path]::DirectorySeparatorChar } else { $rootTrim }
  Assert-NoReparsePoint $rootCheck "工作目录" $true
  Assert-NoReparsePoint $miniapp "miniapp 目录" $true
  $cfgPath = Join-Path $miniapp "config.js"
  if (-not (Test-Path -LiteralPath $cfgPath -PathType Leaf)) {
    return @{ error = "缺少 miniapp/config.js，无法判断作品网址状态；请重新导出或在抖音开发者工具手动导入 miniapp。" }
  }
  if (([System.IO.File]::GetAttributes($cfgPath) -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
    return @{ error = "miniapp/config.js 不能是符号链接。" }
  }
  $raw = Get-Content -LiteralPath $cfgPath -Raw -Encoding UTF8
  if ($null -eq $raw) {
    return @{ error = "miniapp/config.js 为空，请核对配置或直接在抖音开发者工具手动导入 miniapp。" }
  }
  $cleanCfg = $raw.TrimStart([char]0xFEFF).Trim()
  if ([string]::IsNullOrWhiteSpace($cleanCfg)) {
    return @{ error = "miniapp/config.js 为空，请核对配置或直接在抖音开发者工具手动导入 miniapp。" }
  }
  if ($cleanCfg -match '^module\.exports\s*=\s*([\s\S]+?);?\s*$') {
    $body = ($Matches[1].Trim() -replace ',\s*\}', '}')
    try {
      $parsed = $body | ConvertFrom-Json
      if ($null -eq $parsed) {
        return @{ error = "miniapp/config.js 内容无效，请在抖音开发者工具手动导入 miniapp。" }
      }
      if ($parsed.playerUrl) { $url = [string]$parsed.playerUrl }
    } catch {
      return @{ error = '无法解析 miniapp/config.js，请使用标准 JSON 对象（如 module.exports = {"playerUrl":"https://..."};），或在抖音开发者工具手动导入 miniapp。' }
    }
  } else {
    return @{ error = "miniapp/config.js 格式无法识别，请检查该文件或直接在抖音开发者工具手动导入 miniapp。" }
  }
  $projPath = Join-Path $miniapp "project.config.json"
  Assert-NoReparsePoint $projPath "miniapp/project.config.json" $false
  try {
    $proj = Get-Content -LiteralPath $projPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($proj.projectname) { $title = [string]$proj.projectname }
  } catch {}
  return @{ playerUrl = $url.Trim(); title = $title }
}

function Assert-SafeCmdArg([string]$value, [string]$label) {
  if ([string]::IsNullOrEmpty($value) -or $value -match '["%\r\n!\^&\|<>]') {
    throw ($label + "包含不受支持的字符（如 & % ^ ! | < > 引号或换行）。请把工程解压到普通路径后重试，或直接在抖音开发者工具手动导入 miniapp。")
  }
}

function Find-DouyinIdeShim {
  $cmd = Get-Command "douyinide.cmd" -ErrorAction SilentlyContinue
  if ($cmd -and (Test-Path -LiteralPath $cmd.Source)) { return $cmd.Source }
  $local = Join-Path $env:LOCALAPPDATA "Microsoft\WindowsApps\douyinide.cmd"
  if (Test-Path -LiteralPath $local) { return $local }
  return $null
}

function Invoke-DouyinIde([string]$shim, [string[]]$cliArgs, [int]$timeoutMs = 65000) {
  Assert-SafeCmdArg $shim "抖音工具路径"
  $parts = @('"' + $shim + '"', '"' + $cliArgs[0] + '"', '"-c"', '"HudongWorkbench"')
  for ($i = 1; $i -lt $cliArgs.Length; $i++) {
    Assert-SafeCmdArg $cliArgs[$i] "命令行参数"
    $parts += ('"' + $cliArgs[$i] + '"')
  }
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = Join-Path $env:SystemRoot "System32\cmd.exe"
  $psi.Arguments = '/d /v:off /s /c "' + ($parts -join ' ') + '"'
  $psi.WorkingDirectory = $env:SystemRoot
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.StandardOutputEncoding = [System.Text.UTF8Encoding]::new($false)
  $psi.StandardErrorEncoding = [System.Text.UTF8Encoding]::new($false)
  $proc = New-Object System.Diagnostics.Process
  $proc.StartInfo = $psi
  try {
    $null = $proc.Start()
    $stdoutTask = $proc.StandardOutput.ReadToEndAsync()
    $stderrTask = $proc.StandardError.ReadToEndAsync()
    if (-not $proc.WaitForExit($timeoutMs)) {
      try { & (Join-Path $env:SystemRoot "System32\taskkill.exe") /T /F /PID $proc.Id 2>$null | Out-Null } catch {}
      try { $proc.Kill() } catch {}
      return @{ ok = $false; timedOut = $true; detail = "等待抖音开发者工具超时。请查看工具中是否有「客户端授权」、项目信任或登录提示。" }
    }
    $null = [System.Threading.Tasks.Task]::WaitAll([System.Threading.Tasks.Task[]]@($stdoutTask, $stderrTask), 2000)
    $out = if ($stdoutTask.IsCompleted -and -not $stdoutTask.IsFaulted -and -not $stdoutTask.IsCanceled) { [string]$stdoutTask.Result } else { "" }
    $errText = if ($stderrTask.IsCompleted -and -not $stderrTask.IsFaulted -and -not $stderrTask.IsCanceled) { [string]$stderrTask.Result } else { "" }
    if (-not $stdoutTask.IsCompleted) { try { $proc.StandardOutput.Close() } catch {} }
    if (-not $stderrTask.IsCompleted) { try { $proc.StandardError.Close() } catch {} }
    $exitCode = $proc.ExitCode
  } finally {
    try { $proc.Dispose() } catch {}
  }
  $combined = ($out + [Environment]::NewLine + $errText).Trim()
  $clean = $out.TrimStart([char]0xFEFF).Trim()
  $parsed = $null
  if ($clean) {
    try { $parsed = $clean | ConvertFrom-Json } catch {}
  }
  if ($null -ne $parsed) {
    $errCode = ""
    if ($null -ne $parsed.error) { $errCode += [string]$parsed.error + " " }
    if ($null -ne $parsed.code) { $errCode += [string]$parsed.code + " " }
    if ($null -ne $parsed.message) { $errCode += [string]$parsed.message }
    $errLower = $errCode.ToLowerInvariant()
    if ($errLower.Contains("authoriz") -or $errCode.Contains("客户端授权")) {
      throw "请在抖音开发者工具弹出的「客户端授权」中允许 HudongWorkbench 后重试。"
    }
    if ($errLower.Contains("login") -or $errLower.Contains("not_logged_in") -or $errLower.Contains("not logged in") -or $errCode.Contains("未登录")) {
      throw "请先在抖音开发者工具完成登录，再重试。"
    }
    if ($exitCode -ne 0 -or ($null -ne $parsed.ok -and -not $parsed.ok) -or $null -ne $parsed.error) {
      return @{ ok = $false; detail = $errCode.Trim() }
    }
    return $parsed
  }
  $lower = $combined.ToLowerInvariant()
  if ($lower.Contains("authoriz") -or $combined.Contains("客户端授权")) {
    throw "请在抖音开发者工具弹出的「客户端授权」中允许 HudongWorkbench 后重试。"
  }
  if ($lower.Contains("login") -or $lower.Contains("not_logged_in") -or $lower.Contains("not logged in") -or $combined.Contains("未登录")) {
    throw "请先在抖音开发者工具完成登录，再重试。"
  }
  if ($exitCode -ne 0) {
    return @{ ok = $false; detail = $combined }
  }
  if (-not $clean) { return @{ ok = $false; empty = $true; detail = "Douyin CLI returned empty output." } }
  return @{ ok = $false; detail = $clean }
}

function Normalize-CandidatePath([string]$rawPath) {
  if ([string]::IsNullOrWhiteSpace($rawPath)) { return $null }
  $trimmed = $rawPath.Trim()
  if ($trimmed -match '^file://') {
    try {
      $u = [System.Uri]$trimmed
      if ($u.IsFile) { $trimmed = $u.LocalPath }
    } catch {}
  }
  if ($trimmed.StartsWith("\\?\UNC\", [System.StringComparison]::OrdinalIgnoreCase)) {
    $trimmed = "\\" + $trimmed.Substring(8)
  } elseif ($trimmed.StartsWith("\\?\")) {
    $trimmed = $trimmed.Substring(4)
  }
  if ($trimmed -match '^/[A-Za-z]:/') {
    $trimmed = $trimmed.Substring(1)
  }
  return [System.IO.Path]::GetFullPath($trimmed).TrimEnd([char[]]@("\", "/"))
}

function Find-WindowId([object]$info, [string]$targetPath) {
  if ($null -eq $info) { return $null }
  $rows = $info.codeWindows
  if ($null -eq $rows -and $null -ne $info.data) { $rows = $info.data.codeWindows }
  if ($null -eq $rows) { return $null }
  $cleanTarget = [System.IO.Path]::GetFullPath($targetPath).TrimEnd([char[]]@("\", "/"))
  $matchedIds = New-Object System.Collections.Generic.List[string]
  foreach ($row in $rows) {
    $candidates = @()
    if ($null -ne $row.uri) {
      $candidates += @($row.uri.fsPath, $row.uri.path)
    }
    $candidates += @($row.fsPath, $row.projectPath, $row.projectDir, $row.rootPath, $row.projectRoot, $row.path)
    foreach ($nestedName in @("project", "projectInfo", "info", "openInfo")) {
      $nested = $row.$nestedName
      if ($null -ne $nested) {
        if ($null -ne $nested.uri) {
          $candidates += @($nested.uri.fsPath, $nested.uri.path)
        }
        $candidates += @($nested.fsPath, $nested.projectPath, $nested.projectDir, $nested.rootPath, $nested.projectRoot, $nested.path)
      }
    }
    $hit = $false
    foreach ($cand in $candidates) {
      if ($cand -is [string] -and $cand.Trim()) {
        try {
          $norm = Normalize-CandidatePath $cand
          if ($norm -and [string]::Equals($norm, $cleanTarget, [System.StringComparison]::OrdinalIgnoreCase)) {
            $hit = $true
            break
          }
        } catch {}
      }
    }
    if ($hit -and $null -ne $row.id) {
      $id = [string]$row.id
      if ($id -match '^[A-Za-z0-9_-]{1,90}$' -and -not $matchedIds.Contains($id)) {
        $matchedIds.Add($id)
      }
    }
  }
  if ($matchedIds.Count -gt 1) {
    throw "同一个工程打开了多个抖音开发者工具窗口，请保留一个后重试。"
  }
  if ($matchedIds.Count -eq 1) { return $matchedIds[0] }
  return $null
}

function Open-And-Compile([string]$targetPath) {
  $shim = Find-DouyinIdeShim
  if ($shim) {
    $windowId = $null
    $preInfo = Invoke-DouyinIde $shim @("get-project-windows-info") 20000
    if ($preInfo) {
      $windowId = Find-WindowId $preInfo $targetPath
    }
    if (-not $windowId) {
      $openRes = Invoke-DouyinIde $shim @("open-project-window", "--path", $targetPath, "--type", "app", "--mode", "full") 90000
      if (($openRes.ok -is [bool]) -and (-not $openRes.ok) -and (-not $openRes.empty)) {
        if ($openRes.timedOut) {
          $recInfo = Invoke-DouyinIde $shim @("get-project-windows-info") 20000
          $windowId = Find-WindowId $recInfo $targetPath
        }
        if (-not $windowId) {
          Write-Warning ("抖音工具未接受打开请求：" + $openRes.detail)
          return $false
        }
      }
    }
    for ($i = 0; (-not $windowId) -and ($i -lt 20); $i++) {
      $info = Invoke-DouyinIde $shim @("get-project-windows-info") 20000
      $windowId = Find-WindowId $info $targetPath
      if ($windowId) { break }
      Start-Sleep -Milliseconds 750
    }
    if ($windowId) {
      Write-Host "已打开抖音开发者工具窗口 $windowId，正在触发编译…"
      for ($attempt = 0; $attempt -lt 2; $attempt++) {
        $compiled = Invoke-DouyinIde $shim @("simulator-compile", "--window-id", $windowId) 65000
        if ($compiled -and ($compiled.ok -is [bool]) -and $compiled.ok) {
          Write-Host "已触发自动编译。首次打开工程若提示「是否信任此项目」，请选择信任。"
          return $true
        }
        Start-Sleep -Milliseconds 650
      }
      Write-Warning "工程窗口已打开，但自动编译未完成，请在抖音开发者工具左上角点一次「编译」。"
      return $false
    }
    Write-Warning "已向抖音开发者工具发送打开请求，但未确认到工程窗口（如有信任或登录提示请先在工具中完成）。"
    return $false
  }
  if (Get-Command "node.exe" -ErrorAction SilentlyContinue) {
    Write-Host "未找到新版抖音 IDE CLI，尝试使用旧版 douyin-cli 启动（可能无法自动切换到完整模式或触发编译）。"
    & node.exe (Join-Path $root "douyin.cjs") "open" $targetPath
    if ($LASTEXITCODE -eq 0) { return $true }
  }
  Write-Host "未检测到可用的抖音开发者工具 CLI。"
  Write-Host "请打开抖音开发者工具，退出 Lite 模式后选择「项目 -> 导入项目」，选择：$targetPath"
  return $false
}

function Write-Utf8NoBom([string]$path, [string]$text) {
  $rootFull = [System.IO.Path]::GetFullPath($root)
  $rootTrim = $rootFull.TrimEnd([char[]]@("\", "/"))
  $rootCheck = if ($rootTrim -match '^[A-Za-z]:$') { $rootTrim + [System.IO.Path]::DirectorySeparatorChar } else { $rootTrim }
  $rootPrefix = if ($rootCheck.EndsWith([System.IO.Path]::DirectorySeparatorChar)) { $rootCheck } else { $rootCheck + [System.IO.Path]::DirectorySeparatorChar }
  $full = [System.IO.Path]::GetFullPath($path)
  if (-not $full.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "调试文件路径超出允许目录。"
  }
  if (Test-Path -LiteralPath $rootCheck) {
    if (([System.IO.File]::GetAttributes($rootCheck) -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
      throw "工作目录包含不受支持的符号链接或挂载点：$rootCheck"
    }
  }
  $cur = $rootPrefix
  $segments = @($full.Substring($rootPrefix.Length) -split '[\\/]+') | Where-Object { $_ }
  for ($idx = 0; $idx -lt $segments.Count; $idx++) {
    $seg = $segments[$idx]
    $isLast = ($idx -eq ($segments.Count - 1))
    $cur = [System.IO.Path]::Combine($cur, $seg)
    if (Test-Path -LiteralPath $cur) {
      if (([System.IO.File]::GetAttributes($cur) -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "调试路径包含不受支持的符号链接或挂载点：$cur"
      }
      if ($isLast) {
        if (Test-Path -LiteralPath $cur -PathType Container) {
          throw "目标调试文件与现有目录冲突：$cur"
        }
      } elseif (-not (Test-Path -LiteralPath $cur -PathType Container)) {
        throw "调试父路径不是目录：$cur"
      }
    } elseif (-not $isLast) {
      New-Item -ItemType Directory -Path $cur -Force | Out-Null
    }
  }
  $dir = [System.IO.Path]::GetDirectoryName($full)
  $tmp = [System.IO.Path]::Combine($dir, ".hudong-tmp-" + [Guid]::NewGuid().ToString("N"))
  try {
    [System.IO.File]::WriteAllText($tmp, $text, [System.Text.UTF8Encoding]::new($false))
    if (Test-Path -LiteralPath $full) {
      [System.IO.File]::Replace($tmp, $full, [System.Management.Automation.Language.NullString]::Value)
    } else {
      [System.IO.File]::Move($tmp, $full)
    }
  } finally {
    if (Test-Path -LiteralPath $tmp) {
      Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
    }
  }
}

function Acquire-DebugSlot {
  $rootTrim = [System.IO.Path]::GetFullPath($root).TrimEnd([char[]]@("\", "/"))
  $rootCheck = if ($rootTrim -match '^[A-Za-z]:$') { $rootTrim + [System.IO.Path]::DirectorySeparatorChar } else { $rootTrim }
  if (Test-Path -LiteralPath $rootCheck) {
    if (([System.IO.File]::GetAttributes($rootCheck) -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
      throw "工作目录包含不受支持的符号链接或挂载点：$rootCheck"
    }
  }
  $debugBase = Join-Path $root ".hudong-debug"
  if (Test-Path -LiteralPath $debugBase) {
    if (([System.IO.File]::GetAttributes($debugBase) -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
      throw "调试路径包含不受支持的符号链接或挂载点：$debugBase"
    }
    if (-not (Test-Path -LiteralPath $debugBase -PathType Container)) {
      throw "调试父路径不是目录：$debugBase"
    }
  } else {
    New-Item -ItemType Directory -Path $debugBase -Force | Out-Null
  }
  for ($slotIdx = 1; $slotIdx -le 16; $slotIdx++) {
    $lockPath = Join-Path $debugBase ("slot-" + $slotIdx + ".lock")
    if (Test-Path -LiteralPath $lockPath) {
      if (([System.IO.File]::GetAttributes($lockPath) -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        continue
      }
      if (Test-Path -LiteralPath $lockPath -PathType Container) {
        continue
      }
    }
    try {
      $lockStream = [System.IO.File]::Open($lockPath, [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
      $debugMini = if ($slotIdx -eq 1) { Join-Path $debugBase "miniapp" } else { Join-Path $debugBase ("slot-" + $slotIdx + "\miniapp") }
      return @{ lock = $lockStream; debugMini = $debugMini }
    } catch {}
  }
  throw "同一个导出目录同时打开了过多调试窗口，请关闭不再使用的窗口后重试。"
}

function Prepare-DebugShell([string]$title, [string]$previewUrl, [string]$debugMini) {
  $playDir = Join-Path $debugMini "pages\play"
  $debugTitle = "$title · 本机调试"
  Write-Utf8NoBom (Join-Path $debugMini "project.config.json") (@{
    projectname = $debugTitle
    appid = "testappId"
    miniprogramRoot = "./"
    compileType = "miniprogram"
    douyinProjectType = "native"
    setting = @{ es6 = $true; urlCheck = $false }
  } | ConvertTo-Json -Depth 5)
  Write-Utf8NoBom (Join-Path $debugMini "app.json") (@{
    pages = @("pages/play/index")
    window = @{ navigationBarTitleText = $debugTitle }
  } | ConvertTo-Json -Depth 5)
  Write-Utf8NoBom (Join-Path $debugMini "app.js") ("App({});" + [Environment]::NewLine)
  Write-Utf8NoBom (Join-Path $debugMini "config.js") ("module.exports = " + (@{ playerUrl = $previewUrl; title = $title } | ConvertTo-Json -Compress) + ";" + [Environment]::NewLine)
  Write-Utf8NoBom (Join-Path $playDir "index.js") @"
const config = require("../../config.js");
Page({
  data: { title: config.title, playerUrl: config.playerUrl, failed: false },
  retry() { this.setData({ failed: false }); },
  onPlayerError() { this.setData({ failed: true }); },
});
"@
  Write-Utf8NoBom (Join-Path $playDir "index.ttml") @"
<web-view tt:if="{{playerUrl && !failed}}" src="{{playerUrl}}" binderror="onPlayerError" />
<view tt:else class="panel">
  <text class="caption">互动影游 · 本机调试</text>
  <text class="title">{{title}}</text>
  <text tt:if="{{failed}}">模拟器无法连接本机播放器。请保持打开的本地服务窗口运行后点重试。</text>
  <text tt:else>尚未配置本机调试地址。</text>
  <button tt:if="{{playerUrl}}" bindtap="retry">重试</button>
</view>
"@
  Write-Utf8NoBom (Join-Path $playDir "index.ttss") (".panel { padding: 100rpx 48rpx; } text { display: block; line-height: 1.6; } .caption { color: #9ecfc5; font-size: 26rpx; } .title { font-size: 48rpx; margin: 24rpx 0; } button { margin: 48rpx 0; background: #a2e5cb; color: #142720; }" + [Environment]::NewLine)
  return $debugMini
}

function Start-LocalWebServer {
  for ($candidate = 17891; $candidate -le 17990; $candidate++) {
    $tryListener = New-Object System.Net.HttpListener
    $tryListener.Prefixes.Add("http://127.0.0.1:$candidate/")
    try {
      $tryListener.Start()
      return @{ listener = $tryListener; port = $candidate }
    } catch [System.Net.HttpListenerException] {
      $code = $_.Exception.ErrorCode
      $tryListener.Close()
      if ($code -ne 183 -and $code -ne 10048) {
        throw
      }
    } catch {
      $tryListener.Close()
      throw
    }
  }
  throw "无法在 127.0.0.1:17891-17990 找到可用端口启动本地播放服务。"
}

$cfg = Read-MiniAppConfig
if ($cfg.error) {
  throw [string]$cfg.error
}
if ($cfg.playerUrl) {
  if (-not (Open-And-Compile $miniapp)) {
    exit 1
  }
  exit 0
}

$webDir = Join-Path $root "web"
if (-not (Test-Path -LiteralPath (Join-Path $webDir "index.html"))) {
  throw "未填写作品网址，且同级缺少 web\index.html，无法启动本机调试播放器。"
}

$webFull = [System.IO.Path]::GetFullPath($webDir)
if (([System.IO.File]::GetAttributes($webFull) -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
  throw "web 目录不能是符号链接或挂载点。"
}
$webPrefix = $webFull.TrimEnd([char[]]@("\", "/")) + [System.IO.Path]::DirectorySeparatorChar
$srv = $null
$listener = $null
$slot = $null
$pool = $null
$workers = New-Object System.Collections.Generic.List[object]
try {
  $srv = Start-LocalWebServer
  $listener = $srv.listener
  $port = $srv.port
  $mediaToken = [Guid]::NewGuid().ToString("N")
  $slot = Acquire-DebugSlot
  $debugMini = Prepare-DebugShell $cfg.title "http://127.0.0.1:$port/$mediaToken/index.html" $slot.debugMini

$contentTypes = @{
  ".css" = "text/css; charset=utf-8"
  ".html" = "text/html; charset=utf-8"
  ".js" = "text/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".m4a" = "audio/mp4"
  ".mp3" = "audio/mpeg"
  ".mp4" = "video/mp4"
  ".mov" = "video/quicktime"
  ".ogg" = "audio/ogg"
  ".png" = "image/png"
  ".svg" = "image/svg+xml"
  ".webm" = "video/webm"
  ".webp" = "image/webp"
  ".woff" = "font/woff"
  ".woff2" = "font/woff2"
  ".glb" = "model/gltf-binary"
  ".ttf" = "font/ttf"
  ".gif" = "image/gif"
  ".jpg" = "image/jpeg"
  ".jpeg" = "image/jpeg"
  ".avif" = "image/avif"
  ".wav" = "audio/wav"
  ".aac" = "audio/aac"
}

$workerScript = {
  param($listener, $webFull, $webPrefix, $mediaToken, $contentTypes)
  function Test-SafePathSegments([string]$baseDir, [string]$targetFile) {
    $rel = $targetFile.Substring($webPrefix.Length)
    $cur = $baseDir
    foreach ($seg in ($rel -split '[\\/]+')) {
      if (-not $seg) { continue }
      if ($seg.StartsWith(".")) { return $false }
      $cur = [System.IO.Path]::Combine($cur, $seg)
      if (Test-Path -LiteralPath $cur) {
        if (([System.IO.File]::GetAttributes($cur) -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
          return $false
        }
      }
    }
    return $true
  }
  $tokenPrefix = "/$mediaToken/"
  while ($listener.IsListening) {
    $context = $null
    try {
      $context = $listener.GetContext()
    } catch {
      break
    }
    $response = $context.Response
    try {
      if ($context.Request.HttpMethod -ne "GET" -and $context.Request.HttpMethod -ne "HEAD") {
        $response.StatusCode = 405
        continue
      }
      $absPath = $context.Request.Url.AbsolutePath
      if (-not $absPath.StartsWith($tokenPrefix, [System.StringComparison]::Ordinal)) {
        $response.StatusCode = 404
        continue
      }
      $rawRel = $absPath.Substring($tokenPrefix.Length)
      $relative = [Uri]::UnescapeDataString($rawRel).Replace("/", [System.IO.Path]::DirectorySeparatorChar)
      if ([string]::IsNullOrEmpty($relative)) { $relative = "index.html" }
      if ($relative.Contains("..") -or $relative.Contains(":") -or [System.IO.Path]::IsPathRooted($relative)) {
        $response.StatusCode = 403
        continue
      }
      $filePath = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($webFull, $relative))
      if (-not $filePath.StartsWith($webPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        $response.StatusCode = 403
        continue
      }
      if (Test-Path -LiteralPath $filePath -PathType Container) {
        $filePath = [System.IO.Path]::Combine($filePath, "index.html")
      }
      if (-not (Test-SafePathSegments $webFull $filePath)) {
        $response.StatusCode = 403
        continue
      }
      if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) {
        $response.StatusCode = 404
        continue
      }
      $ext = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
      $response.ContentType = if ($contentTypes.ContainsKey($ext)) { $contentTypes[$ext] } else { "application/octet-stream" }
      $response.Headers["Cache-Control"] = "no-store"
      $response.Headers["X-Content-Type-Options"] = "nosniff"
      $response.Headers["Accept-Ranges"] = "bytes"
      $stream = [System.IO.File]::Open($filePath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
      try {
        $total = $stream.Length
        $rangeHeader = $context.Request.Headers["Range"]
        $start = 0L
        $end = $total - 1L
        $partial = $false
        $rangeValid = $true
        if ($rangeHeader) {
          if ($rangeHeader -match '^bytes=(\d*)-(\d*)$') {
            $from = $Matches[1]
            $to = $Matches[2]
            if (-not $from -and -not $to) {
              $rangeValid = $false
            } elseif (-not $from) {
              $len = 0L
              if (-not [int64]::TryParse($to, [ref]$len) -or $len -le 0 -or $total -eq 0) {
                $rangeValid = $false
              } else {
                $start = [Math]::Max(0L, $total - $len)
                $end = $total - 1L
                $partial = $true
              }
            } else {
              $parsedStart = 0L
              if (-not [int64]::TryParse($from, [ref]$parsedStart)) {
                $rangeValid = $false
              } else {
                $start = $parsedStart
                if ($to) {
                  $parsedEnd = 0L
                  if (-not [int64]::TryParse($to, [ref]$parsedEnd)) {
                    $rangeValid = $false
                  } else {
                    $end = [Math]::Min($parsedEnd, $total - 1L)
                  }
                } else {
                  $end = $total - 1L
                }
                if ($rangeValid) {
                  if ($total -eq 0 -or $start -ge $total -or $start -gt $end) {
                    $rangeValid = $false
                  } else {
                    $partial = $true
                  }
                }
              }
            }
          }
        }
        if (-not $rangeValid) {
          $response.StatusCode = 416
          $response.Headers["Content-Range"] = "bytes */$total"
          continue
        }
        $count = if ($total -eq 0) { 0L } else { $end - $start + 1L }
        $response.StatusCode = if ($partial) { 206 } else { 200 }
        if ($partial) {
          $response.Headers["Content-Range"] = "bytes $start-$end/$total"
        }
        $response.ContentLength64 = $count
        if ($context.Request.HttpMethod -ne "HEAD" -and $count -gt 0) {
          $stream.Position = $start
          $buf = New-Object byte[] 65536
          $left = $count
          while ($left -gt 0) {
            $read = $stream.Read($buf, 0, [int][Math]::Min([int64]$buf.Length, $left))
            if ($read -le 0) { break }
            $response.OutputStream.Write($buf, 0, $read)
            $left -= $read
          }
        }
      } finally {
        $stream.Dispose()
      }
    } catch {
      try { $response.StatusCode = 500 } catch {}
    } finally {
      try { $response.Close() } catch {}
    }
  }
}

$pool = [System.Management.Automation.Runspaces.RunspaceFactory]::CreateRunspacePool(1, 4)
$pool.Open()
for ($w = 0; $w -lt 4; $w++) {
  $ps = [System.Management.Automation.PowerShell]::Create()
  $ps.RunspacePool = $pool
  $null = $ps.AddScript($workerScript).AddArgument($listener).AddArgument($webFull).AddArgument($webPrefix).AddArgument($mediaToken).AddArgument($contentTypes)
  $handle = $ps.BeginInvoke()
  $workers.Add(@{ ps = $ps; handle = $handle })
}

Write-Host "本机调试播放器已启动：http://127.0.0.1:$port/$mediaToken/index.html"
$opened = $false
try {
  $opened = Open-And-Compile $debugMini
} catch {
  Write-Warning $_.Exception.Message
  Write-Host "可直接在抖音开发者工具导入调试目录：$debugMini"
}
if (-not $opened) {
  Write-Host "如需手动导入，请打开抖音开发者工具并选择：$debugMini"
}
Write-Host "在抖音开发者工具试玩期间请保持本窗口打开；试玩结束后直接关闭本窗口即可。"
while ($listener.IsListening) {
  Start-Sleep -Milliseconds 500
}
} finally {
  if ($null -ne $listener) {
    try { $listener.Stop() } catch {}
    try { $listener.Close() } catch {}
  }
  foreach ($w in $workers) {
    try { $w.ps.Stop() } catch {}
    try { $w.ps.Dispose() } catch {}
  }
  if ($null -ne $pool) {
    try { $pool.Close() } catch {}
    try { $pool.Dispose() } catch {}
  }
  if ($null -ne $slot -and $null -ne $slot.lock) {
    try { $slot.lock.Dispose() } catch {}
  }
}
`.replaceAll("\n", "\r\n");

export function douyinWindowsTool(previewOnly: boolean): string {
  return String.raw`const fs = require("node:fs/promises");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const project = { path: path.join(__dirname, "miniapp") };
const normPath = (value) => (path.sep === "\\" ? String(value).toLowerCase() : String(value));
const dirPrefix = (dir) => {
  const n = normPath(dir);
  return n.endsWith(path.sep) ? n : n + path.sep;
};

async function assertRealSubdir(relParts) {
  const realRoot = await fs.realpath(__dirname);
  let cur = __dirname;
  for (const seg of relParts) {
    cur = path.join(cur, seg);
    const st = await fs.lstat(cur);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw new Error("导出工程目录包含不受支持的符号链接或目录联接。");
    }
  }
  const realTarget = await fs.realpath(cur);
  if (!normPath(realTarget).startsWith(dirPrefix(realRoot))) {
    throw new Error("只允许访问当前导出包内的 miniapp 或调试工程目录。");
  }
  return realTarget;
}

async function resolveOpenPath(target) {
  if (!target) return assertRealSubdir(["miniapp"]);
  const resolved = normPath(path.resolve(__dirname, String(target)));
  if (resolved === normPath(project.path)) return assertRealSubdir(["miniapp"]);
  const debugSingle = normPath(path.join(__dirname, ".hudong-debug", "miniapp"));
  if (resolved === debugSingle) return assertRealSubdir([".hudong-debug", "miniapp"]);
  const debugRoot = path.join(__dirname, ".hudong-debug");
  if (resolved.startsWith(dirPrefix(debugRoot))) {
    const rel = path.relative(normPath(debugRoot), resolved);
    const m = /^slot-([2-9]|1[0-6])[\\/]miniapp$/i.exec(rel);
    if (m) return assertRealSubdir([".hudong-debug", "slot-" + m[1], "miniapp"]);
  }
  throw new Error("只允许打开当前导出包内的 miniapp 或调试工程目录。");
}

async function readSafeProjectConfig(dir) {
  const cfgPath = path.join(dir, "project.config.json");
  const st = await fs.lstat(cfgPath);
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error("project.config.json 不能是符号链接或目录。");
  }
  return JSON.parse(await fs.readFile(cfgPath, "utf8"));
}

async function assertSafePlayerConfigFile(dir) {
  const cfgPath = path.join(dir, "config.js");
  const st = await fs.lstat(cfgPath);
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error("config.js 不能是符号链接或目录。");
  }
  return cfgPath;
}

async function readSafePlayerConfig(dir) {
  const cfgPath = await assertSafePlayerConfigFile(dir);
  const raw = (await fs.readFile(cfgPath, "utf8")).replace(/^\ufeff/, "").trim();
  const match = /^module\.exports\s*=\s*([\s\S]+?);?\s*$/.exec(raw);
  if (!match) {
    throw new Error("请先部署 web/ 并在 miniapp/config.js 填写已验证业务域名下的 HTTPS 作品网址。");
  }
  try {
    return JSON.parse(match[1].trim().replace(/,\s*\}$/, "}"));
  } catch {
    throw new Error("请先部署 web/ 并在 miniapp/config.js 填写已验证业务域名下的 HTTPS 作品网址。");
  }
}

async function run(action, changeLog, tma) {
  if (!["open", "size", "preview", "upload"].includes(action)) {
    throw new Error("用法：node douyin.cjs open | size | preview | upload \"更新说明\"");
  }
  const openPath = action === "open" ? await resolveOpenPath(changeLog) : await assertRealSubdir(["miniapp"]);
  const config = await readSafeProjectConfig(openPath);
  await assertSafePlayerConfigFile(openPath);
  if (action === "open") return tma.open({ project: { path: openPath, mode: "full" } });
  if (action === "upload") {
    if (${previewOnly}) throw new Error("这是保留未连接出口的预览工程。请先补好连线，再重新导出正式工程。");
    if (!/^tt[A-Za-z0-9]{2,64}$/.test(config.appid)) throw new Error("请先在 miniapp/project.config.json 填写自己的抖音小程序 AppID。");
    if (!changeLog?.trim()) throw new Error('请填写本次更新说明，例如：node douyin.cjs upload "调整难度曲线"');
  }
  if (action !== "size") {
    const { playerUrl } = await readSafePlayerConfig(openPath);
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
