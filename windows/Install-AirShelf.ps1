# AirShelf Windows One-Click Setup
# 1) Adds Windows Firewall rule for LAN access (TCP 3721 & UDP 5353 mDNS)
# 2) Creates Desktop Shortcut for AirShelf Tray App
# 3) Adds "AirShelf 局域网文件窗" to Windows Explorer right-click -> SendTo menu
param(
    [int]$Port = 3721,
    [string]$ShareDir = (Join-Path $env:USERPROFILE "AirShelf")
)

$ErrorActionPreference = "SilentlyContinue"
$winDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$trayScript = Join-Path $winDir "AirShelf-Tray.ps1"

Write-Host ""
Write-Host "  ✦ AirShelf Windows 原生环境配置" -ForegroundColor Cyan
Write-Host ""

if (-not (Test-Path $ShareDir)) {
    New-Item -ItemType Directory -Path $ShareDir -Force | Out-Null
}

# 1. Firewall rule (requires Administrator; falls back with clear guidance if non-admin)
$isAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($isAdmin) {
    Remove-NetFirewallRule -DisplayName "AirShelf LAN File Window (TCP)" -ErrorAction SilentlyContinue
    Remove-NetFirewallRule -DisplayName "AirShelf LAN mDNS (UDP)" -ErrorAction SilentlyContinue
    New-NetFirewallRule -DisplayName "AirShelf LAN File Window (TCP)" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Private,Domain | Out-Null
    New-NetFirewallRule -DisplayName "AirShelf LAN mDNS (UDP)" -Direction Inbound -Protocol UDP -LocalPort 5353 -Action Allow -Profile Private,Domain | Out-Null
    Write-Host "  [✓] 已自动放行 Windows 局域网防火墙 (端口 $Port / mDNS)" -ForegroundColor Green
} else {
    Write-Host "  [!] 提示：如需 iPhone/Mac 访问本机，请右键以管理员身份再运行一次以自动放行防火墙端口 $Port" -ForegroundColor Yellow
}

# 2. Create Desktop Shortcut
$wsh = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath("Desktop")
$lnkPath = Join-Path $desktop "AirShelf 局域网文件窗.lnk"
$sc = $wsh.CreateShortcut($lnkPath)
$sc.TargetPath = "powershell.exe"
$sc.Arguments = "-WindowStyle Hidden -ExecutionPolicy Bypass -File `"$trayScript`" -Port $Port -ShareDir `"$ShareDir`""
$sc.WorkingDirectory = $winDir
$sc.Description = "AirShelf 跨平台局域网文件窗"
$sc.Save()
Write-Host "  [✓] 已创建桌面快捷方式：AirShelf 局域网文件窗" -ForegroundColor Green

# 3. Create Windows Explorer Right-Click -> SendTo -> AirShelf shortcut
$sendTo = Join-Path $env:APPDATA "Microsoft\Windows\SendTo"
$sendToLnk = Join-Path $sendTo "AirShelf 局域网共享窗.lnk"
$sc2 = $wsh.CreateShortcut($sendToLnk)
$sc2.TargetPath = $ShareDir
$sc2.Description = "将文件直接发送到 AirShelf 局域网共享窗口"
$sc2.Save()
Write-Host "  [✓] 已添加资源管理器右键「发送到 → AirShelf 局域网共享窗」" -ForegroundColor Green

Write-Host ""
Write-Host "  配置完成！现在双击桌面的「AirShelf 局域网文件窗」即可优雅使用。" -ForegroundColor Cyan
Write-Host ""
