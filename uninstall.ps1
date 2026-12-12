# GitHub Copilot 桌面版 · 简体中文汉化 —— 卸载
# 做的事：停注入器 → 删 WebView2 调试端口策略 → 删桌面快捷方式
# 不动 GitHub Copilot 原程序一个字节

$ErrorActionPreference = 'Continue'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "==> 停止后台注入器" -ForegroundColor Cyan
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -match 'injector\.mjs' } |
  ForEach-Object { Write-Host "    kill $($_.ProcessId)"; Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# 策略里的值名是 exe 文件名，按 config.json 来（默认 github.exe）
$exeName = 'github.exe'
$configPath = Join-Path $here 'config.json'
if (Test-Path $configPath) {
  try {
    $cfg = Get-Content $configPath -Raw | ConvertFrom-Json
    if ($cfg.appPath) { $exeName = Split-Path $cfg.appPath -Leaf }
  } catch { }
}

Write-Host "==> 删除 WebView2 调试端口策略（$exeName）" -ForegroundColor Cyan
$key = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
if (Test-Path $key) {
  Remove-ItemProperty -Path $key -Name $exeName -ErrorAction SilentlyContinue
  Remove-ItemProperty -Path $key -Name 'github.exe' -ErrorAction SilentlyContinue
  Remove-ItemProperty -Path $key -Name 'default' -ErrorAction SilentlyContinue
  $left = (Get-Item $key).Property.Count
  if ($left -eq 0) {
    Remove-Item -Path $key -Force -ErrorAction SilentlyContinue
    Remove-Item -Path (Split-Path $key) -Force -ErrorAction SilentlyContinue
  }
  Write-Host "    已清理" -ForegroundColor Green
} else {
  Write-Host "    策略键本来就不存在"
}

Write-Host "==> 删除桌面快捷方式" -ForegroundColor Cyan
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'GitHub Copilot 中文版.lnk'
if (Test-Path $lnk) { Remove-Item $lnk -Force; Write-Host "    已删除" -ForegroundColor Green }

Write-Host "`n完成。之后启动 Copilot 就是纯英文原版了。" -ForegroundColor Green
Write-Host "本目录可整个删掉（node.exe 约 90 MB）。" -ForegroundColor DarkGray
