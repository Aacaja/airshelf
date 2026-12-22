# Windows Explorer Right-Click -> SendTo -> AirShelf (Direct streaming upload to Mac mini!)
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$FilePaths
)

Add-Type -AssemblyName System.Windows.Forms

$cfgFile = Join-Path (Join-Path $env:APPDATA "AirShelf") "client.json"
$serverUrl = "http://192.168.31.243:3721"
if (Test-Path $cfgFile) {
    try {
        $saved = Get-Content $cfgFile -Raw | ConvertFrom-Json
        if ($saved.serverUrl) { $serverUrl = $saved.serverUrl.TrimEnd('/') }
    } catch {}
}

$senderName = [Uri]::EscapeDataString($env:COMPUTERNAME)
$uploaded = 0

foreach ($p in $FilePaths) {
    if (-not (Test-Path $p)) { continue }
    $item = Get-Item $p
    $files = if ($item.PSIsContainer) {
        Get-ChildItem -Path $item.FullName -File -Recurse
    } else {
        @($item)
    }

    foreach ($f in $files) {
        $rel = if ($item.PSIsContainer) {
            $item.Name + "/" + ($f.FullName.Substring($item.FullName.Length + 1) -replace '\\', '/')
        } else {
            ""
        }
        $headers = @{
            "X-File-Name"   = [Uri]::EscapeDataString($f.Name)
            "X-Sender-Name" = $senderName
            "X-Sender-Os"   = "windows"
        }
        if ($rel) { $headers["X-Relative-Path"] = [Uri]::EscapeDataString($rel) }
        try {
            Invoke-RestMethod -Uri "$serverUrl/api/upload" -Method Put -InFile $f.FullName -ContentType "application/octet-stream" -Headers $headers | Out-Null
            $uploaded++
        } catch {}
    }
}

if ($uploaded -gt 0) {
    $notify = New-Object System.Windows.Forms.NotifyIcon
    $notify.Icon = [System.Drawing.SystemIcons]::Information
    $notify.Visible = $true
    $notify.ShowBalloonTip(2500, "AirShelf 传送完成", "已秒传 $uploaded 个文件到 $serverUrl", [System.Windows.Forms.ToolTipIcon]::Info)
    Start-Sleep -Seconds 3
    $notify.Dispose()
}
