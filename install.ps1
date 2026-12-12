# GitHub Copilot 桌面版 · 简体中文汉化 —— 一键安装
# 做的事：
#   1) 给 github.exe 加 WebView2 调试端口策略（这是注入的前提，需管理员）
#   2) 检查 node.exe（注入器要用）
#   3) 在桌面创建「GitHub Copilot 中文版」快捷方式
#
# 用法：右键 → 使用 PowerShell 运行；或在管理员 PowerShell 里 ./install.ps1

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = '9333'

function Fail($msg) { Write-Host "`n[X] $msg" -ForegroundColor Red; Read-Host "按回车退出"; exit 1 }

Write-Host "===== GitHub Copilot 中文版 · 安装 =====" -ForegroundColor Cyan

# ---------- 1. 管理员检查 ----------
$id = [Security.Principal.WindowsIdentity]::GetCurrent()
$pr = New-Object Security.Principal.WindowsPrincipal($id)
if (-not $pr.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host "需要管理员权限（要写 WebView2 组策略）。正在提权…" -ForegroundColor Yellow
  Start-Process powershell -Verb RunAs -ArgumentList "-NoExit","-ExecutionPolicy","Bypass","-File","`"$PSCommandPath`""
  exit
}

# ---------- 2. 找应用 ----------
$configPath = Join-Path $here 'config.json'
$app = $null
if (Test-Path $configPath) {
  try { $app = (Get-Content $configPath -Raw | ConvertFrom-Json).appPath } catch { }
}
if (-not $app) {
  $guesses = @(
    'D:\GITHUB\GitHub Copilot\github.exe',
    (Join-Path $env:LOCALAPPDATA 'Programs\GitHub Copilot\github.exe'),
    'C:\Program Files\GitHub Copilot\github.exe'
  )
  $app = $guesses | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $app -or -not (Test-Path $app)) {
  $app = Read-Host "没找到 GitHub Copilot 的 github.exe，请粘贴完整路径（含 github.exe）"
  $app = $app.Trim('"')
  if (-not (Test-Path $app)) { Fail "这个路径不存在：$app" }
}
Write-Host "[OK] 应用：$app" -ForegroundColor Green
@{ appPath = $app } | ConvertTo-Json | Set-Content $configPath -Encoding UTF8

# ---------- 3. 写 WebView2 调试端口策略 ----------
$key = "HKLM:\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
New-Item -Path $key -Force | Out-Null
$exeName = Split-Path $app -Leaf
$bargs = "--remote-debugging-port=$port --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion,UiaProvider,AccessibilityBlockFlowIterator"
Set-ItemProperty -Path $key -Name $exeName -Value $bargs -Type String -Force
Write-Host "[OK] 已写入 WebView2 策略（$exeName → 端口 $port）" -ForegroundColor Green

# ---------- 4. 检查 node ----------
$node = Join-Path $here 'node.exe'
if (-not (Test-Path $node)) {
  $sysNode = Get-Command node -ErrorAction SilentlyContinue
  if ($sysNode) {
    Copy-Item $sysNode.Source $node -Force
    Write-Host "[OK] 已从系统 PATH 复制 node.exe" -ForegroundColor Green
  } else {
    Write-Host "[!] 缺少 node.exe：请下载 Node.js（https://nodejs.org）后把 node.exe 放到本目录，" -ForegroundColor Yellow
    Write-Host "    或直接安装 Node.js 后重新运行本脚本（会自动复制）。" -ForegroundColor Yellow
  }
} else {
  Write-Host "[OK] node.exe 就绪" -ForegroundColor Green
}

# ---------- 5. 桌面快捷方式 ----------
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'GitHub Copilot 中文版.lnk'
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = Join-Path $here 'start-cn.vbs'
$s.WorkingDirectory = $here
$s.IconLocation = "$app,0"
$s.Description = '启动 GitHub Copilot（简体中文界面）'
$s.Save()
Write-Host "[OK] 桌面快捷方式：$lnk" -ForegroundColor Green

Write-Host "`n===== 完成，双击桌面的「GitHub Copilot 中文版」即可 =====" -ForegroundColor Cyan
Write-Host "首次启动约 10~20 秒出中文。想看日志：$here\zh.log" -ForegroundColor DarkGray
Read-Host "按回车关闭"
