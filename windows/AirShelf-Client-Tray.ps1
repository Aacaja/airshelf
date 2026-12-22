# AirShelf Windows Client Mode (Connect directly to Mac mini / NAS AirShelf Server!)
# Zero local server overhead — puts an AirShelf icon in Windows Tray, opens a clean
# frameless app window pointed at your Mac mini server, AND supports right-click SendTo!
param(
    [string]$ServerUrl = ""
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName Microsoft.VisualBasic

$cfgDir = Join-Path $env:APPDATA "AirShelf"
$cfgFile = Join-Path $cfgDir "client.json"
if (-not (Test-Path $cfgDir)) { New-Item -ItemType Directory -Path $cfgDir -Force | Out-Null }

function Normalize-Url([string]$raw) {
    $u = ($raw ?? "").Trim()
    if (-not $u) { return "" }
    if ($u -notmatch '^https?://') { $u = "http://$u" }
    $noProto = $u -replace '^https?://', ''
    if ($noProto -notmatch ':\d+(/|$)') { $u = ($u.TrimEnd('/')) + ":3721" }
    return $u.TrimEnd('/')
}

if (-not $ServerUrl -and (Test-Path $cfgFile)) {
    try {
        $saved = Get-Content $cfgFile -Raw | ConvertFrom-Json
        $ServerUrl = $saved.serverUrl
    } catch {}
}

if (-not $ServerUrl) {
    $input = [Microsoft.VisualBasic.Interaction]::InputBox(
        "请输入家里 Mac mini / 局域网 AirShelf 服务端地址：`n（例如：192.168.31.243:3721）",
        "连接 AirShelf 局域网服务端",
        "192.168.31.243:3721"
    )
    $ServerUrl = Normalize-Url $input
    if (-not $ServerUrl) { exit 0 }
} else {
    $ServerUrl = Normalize-Url $ServerUrl
}

@{ serverUrl = $ServerUrl } | ConvertTo-Json | Set-Content -Path $cfgFile -Encoding UTF8

# Also create Desktop shortcut & Explorer Right-Click SendTo -> Mac mini!
$winDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$wsh = New-Object -ComObject WScript.Shell
try {
    $desktopLnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "AirShelf 文件窗 (连Mac).lnk"
    $sc = $wsh.CreateShortcut($desktopLnk)
    $sc.TargetPath = "powershell.exe"
    $sc.Arguments = "-WindowStyle Hidden -ExecutionPolicy Bypass -File `"$($MyInvocation.MyCommand.Path)`""
    $sc.WorkingDirectory = $winDir
    $sc.Description = "连接局域网 AirShelf 服务端 ($ServerUrl)"
    $sc.Save()

    $sendScript = Join-Path $winDir "Send-To-Server.ps1"
    if (Test-Path $sendScript) {
        $sendToLnk = Join-Path (Join-Path $env:APPDATA "Microsoft\Windows\SendTo") "AirShelf (秒传到Mac).lnk"
        $sc2 = $wsh.CreateShortcut($sendToLnk)
        $sc2.TargetPath = "powershell.exe"
        $sc2.Arguments = "-WindowStyle Hidden -ExecutionPolicy Bypass -File `"$sendScript`""
        $sc2.WorkingDirectory = $winDir
        $sc2.Description = "右键直接上传文件到 AirShelf 服务端"
        $sc2.Save()
    }
} catch {}

function Open-ClientWindow([string]$Url) {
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

Open-ClientWindow $ServerUrl

# Crisp dark obsidian tray icon
$bmp = New-Object System.Drawing.Bitmap(32, 32)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 22, 23, 26))
$g.FillEllipse($bgBrush, 1, 1, 30, 30)
$pen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, 2.5)
$pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$g.DrawLine($pen, 16, 22, 16, 10)
$g.DrawLine($pen, 10, 15, 16, 9)
$g.DrawLine($pen, 22, 15, 16, 9)
$g.Dispose()

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
$tray.Text = "AirShelf 客户端 ($ServerUrl)"
$tray.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip

$itemOpen = $menu.Items.Add("打开 AirShelf 文件窗")
$itemOpen.Font = New-Object System.Drawing.Font($itemOpen.Font, [System.Drawing.FontStyle]::Bold)
$itemOpen.Add_Click({ Open-ClientWindow $script:ServerUrl })

$itemChange = $menu.Items.Add("修改服务端地址...")
$itemChange.Add_Click({
    $next = [Microsoft.VisualBasic.Interaction]::InputBox(
        "输入新的 AirShelf 服务端地址（如 192.168.31.243:3721）：",
        "修改服务端地址",
        $script:ServerUrl
    )
    $norm = Normalize-Url $next
    if ($norm) {
        $script:ServerUrl = $norm
        @{ serverUrl = $norm } | ConvertTo-Json | Set-Content -Path $cfgFile -Encoding UTF8
        $tray.Text = "AirShelf 客户端 ($norm)"
        Open-ClientWindow $norm
    }
})

$menu.Items.Add("-") | Out-Null

$itemExit = $menu.Items.Add("退出托盘")
$itemExit.Add_Click({
    $tray.Visible = $false
    $tray.Dispose()
    [System.Windows.Forms.Application]::Exit()
})

$tray.ContextMenuStrip = $menu
$tray.Add_DoubleClick({ Open-ClientWindow $script:ServerUrl })
$tray.ShowBalloonTip(2500, "AirShelf 客户端已连接", "已连上 $ServerUrl（双击托盘随时唤出文件窗）", [System.Windows.Forms.ToolTipIcon]::Info)

[System.Windows.Forms.Application]::Run()
