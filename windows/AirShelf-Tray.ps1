# AirShelf Windows Native System Tray App (Zero Dependencies, ~15MB RAM)
# Runs AirShelf silently in background with taskbar tray menu & frameless app window
param(
    [int]$Port = 3721,
    [string]$ShareDir = (Join-Path $env:USERPROFILE "AirShelf")
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent $scriptRoot
$exePath = Join-Path $scriptRoot "AirShelf-Windows-x64.exe"
if (-not (Test-Path $exePath)) {
    $exePath = Join-Path $repoRoot "AirShelf-Windows-x64.exe"
}

if (-not (Test-Path $ShareDir)) {
    New-Item -ItemType Directory -Path $ShareDir -Force | Out-Null
}

function Open-AirShelfWindow {
    param([string]$Url)
    $browsers = @(
        "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
        "${env:ProgramFiles}\Microsoft\Edge\Application\msedge.exe",
        "${env:ProgramFiles}\Google\Chrome\Application\chrome.exe",
        "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
        "${env:LOCALAPPDATA}\Google\Chrome\Application\chrome.exe"
    )
    foreach ($b in $browsers) {
        if (Test-Path $b) {
            Start-Process -FilePath $b -ArgumentList "--app=$Url", "--window-size=1140,780"
            return
        }
    }
    Start-Process $Url
}

function Get-PrimaryLanUrl {
    try {
        $ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
            $_.IPAddress -match '^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)' -and
            $_.InterfaceAlias -notmatch 'vEthernet|WSL|Docker|Loopback|Tailscale'
        } | Select-Object -First 1).IPAddress
        if ($ip) { return "http://${ip}:${Port}" }
    } catch {}
    return "http://127.0.0.1:${Port}"
}

# Start AirShelf backend silently (prefer standalone .exe, fallback to node)
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
if (Test-Path $exePath) {
    $psi.FileName = $exePath
    $psi.Arguments = "--port $Port --dir `"$ShareDir`" --no-open"
} else {
    $psi.FileName = "node"
    $psi.Arguments = "`"$(Join-Path $repoRoot 'bin\airshelf.mjs')`" --port $Port --dir `"$ShareDir`""
}
$serverProc = [System.Diagnostics.Process]::Start($psi)

Start-Sleep -Milliseconds 700
$localUrl = "http://127.0.0.1:${Port}"
$lanUrl = Get-PrimaryLanUrl
Open-AirShelfWindow -Url $localUrl

# Build crisp blue circular tray icon dynamically
$bmp = New-Object System.Drawing.Bitmap(32, 32)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 0, 113, 227))
$g.FillEllipse($brush, 2, 2, 28, 28)
$whitePen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, 2.8)
$whitePen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$whitePen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$g.DrawLine($whitePen, 16, 22, 16, 10)
$g.DrawLine($whitePen, 10, 15, 16, 9)
$g.DrawLine($whitePen, 22, 15, 16, 9)
$g.Dispose()

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
$tray.Text = "AirShelf 局域网文件窗 ($lanUrl)"
$tray.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip

$itemOpen = $menu.Items.Add("打开 AirShelf 文件窗")
$itemOpen.Font = New-Object System.Drawing.Font($itemOpen.Font, [System.Drawing.FontStyle]::Bold)
$itemOpen.Add_Click({ Open-AirShelfWindow -Url $localUrl })

$itemCopy = $menu.Items.Add("复制局域网地址 ($lanUrl)")
$itemCopy.Add_Click({
    [System.Windows.Forms.Clipboard]::SetText($lanUrl)
    $tray.ShowBalloonTip(2000, "AirShelf", "已复制局域网地址：$lanUrl", [System.Windows.Forms.ToolTipIcon]::Info)
})

$itemFolder = $menu.Items.Add("打开共享文件夹")
$itemFolder.Add_Click({ Start-Process explorer.exe $ShareDir })

$menu.Items.Add("-") | Out-Null

$itemExit = $menu.Items.Add("退出 AirShelf")
$itemExit.Add_Click({
    try { if ($serverProc -and -not $serverProc.HasExited) { $serverProc.Kill() } } catch {}
    $tray.Visible = $false
    $tray.Dispose()
    [System.Windows.Forms.Application]::Exit()
})

$tray.ContextMenuStrip = $menu
$tray.Add_DoubleClick({ Open-AirShelfWindow -Url $localUrl })
$tray.ShowBalloonTip(2500, "AirShelf 已在托盘运行", "局域网地址：$lanUrl（双击托盘图标随时打开窗口）", [System.Windows.Forms.ToolTipIcon]::Info)

[System.Windows.Forms.Application]::Run()
