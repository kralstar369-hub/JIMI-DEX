$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$Root = Split-Path -Parent $PSScriptRoot
$Port = 4173
$SavedAdminPassword = [Environment]::GetEnvironmentVariable('JIMI_ADMIN_PASSWORD', 'User')
if ($SavedAdminPassword) { $env:JIMI_ADMIN_PASSWORD = $SavedAdminPassword }
# Owner explicitly requested private mainnet transaction testing.
# This enables transaction preparation/execution; every transaction still requires wallet approval.
$env:JIMI_ENABLE_SWAPS = 'true'
$SavedRpcUrl = [Environment]::GetEnvironmentVariable('BSC_RPC_URL', 'User')
if ($SavedRpcUrl) { $env:BSC_RPC_URL = $SavedRpcUrl }
$SavedClientId = [Environment]::GetEnvironmentVariable('JIMI_DEX_CLIENT_ID', 'User')
if ($SavedClientId) { $env:JIMI_DEX_CLIENT_ID = $SavedClientId }
$Url = "http://127.0.0.1:$Port"

try {
    $health = Invoke-RestMethod -Uri "$Url/api/health" -TimeoutSec 2
    if ($health.app -ne 'JIMI DEX') { throw 'Port 4173 is already used by another application.' }
    $runtimeConfig = Invoke-RestMethod -Uri "$Url/api/config" -TimeoutSec 2
    $expectedSwaps = $env:JIMI_ENABLE_SWAPS -eq 'true'
    $expectedAdmin = [bool]($env:JIMI_ADMIN_PASSWORD -and $env:JIMI_ADMIN_PASSWORD.Length -ge 12)
    if ($runtimeConfig.swapsEnabled -ne $expectedSwaps -or $runtimeConfig.adminEnabled -ne $expectedAdmin) {
        $listeners = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
        foreach ($listener in ($listeners | Select-Object -ExpandProperty OwningProcess -Unique)) {
            $process = Get-Process -Id $listener -ErrorAction SilentlyContinue
            if ($process -and $process.ProcessName -eq 'node') { Stop-Process -Id $listener -Force -ErrorAction SilentlyContinue }
        }
        Start-Sleep -Milliseconds 500
        throw 'Restarting JIMI DEX to apply changed settings.'
    }
} catch {
    $node = Get-Command node.exe -ErrorAction SilentlyContinue
    if (-not $node) {
        [System.Windows.Forms.MessageBox]::Show('Node.js 22.13 or newer is required. Install Node.js, then run JIMI DEX again.', 'JIMI DEX') | Out-Null
        exit 1
    }
    $nodeVersionText = (& $node.Source --version) -replace '^v', ''
    if ([version]$nodeVersionText -lt [version]'22.13.0') {
        [System.Windows.Forms.MessageBox]::Show("Detected Node.js $nodeVersionText. Install Node.js 22.13 or newer, then run JIMI DEX again.", 'JIMI DEX') | Out-Null
        exit 1
    }
    $env:HOST = '127.0.0.1'
    $env:PORT = "$Port"
    Start-Process -FilePath $node.Source -ArgumentList "`"$Root\server.cjs`"" -WorkingDirectory $Root -WindowStyle Hidden
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 500
        try {
            $health = Invoke-RestMethod -Uri "$Url/api/health" -TimeoutSec 2
            if ($health.app -eq 'JIMI DEX') { $ready = $true; break }
        } catch { }
    }
    if (-not $ready) {
        [System.Windows.Forms.MessageBox]::Show('JIMI DEX server did not start. Check that Node.js 22.13+ is installed and port 4173 is free.', 'JIMI DEX') | Out-Null
        exit 1
    }
}
Start-Process $Url
