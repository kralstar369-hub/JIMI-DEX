$ErrorActionPreference = 'Stop'
$Source = Split-Path -Parent $PSScriptRoot
$Destination = Join-Path $env:LOCALAPPDATA 'Programs\JIMI DEX'
New-Item -ItemType Directory -Force -Path $Destination | Out-Null
$ConfigPath = Join-Path $Destination 'data\config.json'
$SavedConfig = $null
if (Test-Path $ConfigPath) { $SavedConfig = Get-Content -LiteralPath $ConfigPath -Raw }
Get-ChildItem -LiteralPath $Source -Force | Where-Object { $_.Name -notin @('.git','node_modules') } | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $Destination -Recurse -Force
}
if ($SavedConfig) {
    try {
        $old = $SavedConfig | ConvertFrom-Json
        $new = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
        if (-not $old.treasuryAddress) { $old.treasuryAddress = $new.treasuryAddress }
        if (-not $old.chainId) { $old.chainId = 56 }
        if (-not $old.protocolFeeBps) { $old.protocolFeeBps = 20 }
        $old | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $ConfigPath -Encoding ASCII
    } catch { Set-Content -LiteralPath $ConfigPath -Value $SavedConfig -Encoding ASCII }
}
$Wsh = New-Object -ComObject WScript.Shell
$Shortcut = $Wsh.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'JIMI DEX.lnk'))
$Shortcut.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
$Shortcut.Arguments = '"' + (Join-Path $Destination 'scripts\launch.vbs') + '"'
$Shortcut.WorkingDirectory = $Destination
$Shortcut.IconLocation = Join-Path $Destination 'assets\jimi.ico'
$Shortcut.Description = 'Launch JIMI DEX local application'
$Shortcut.Save()
Write-Host "JIMI DEX installed to $Destination"
Write-Host 'Desktop shortcut created. Node.js 22.13+ must be installed.'
