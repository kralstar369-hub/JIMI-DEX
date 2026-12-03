$ErrorActionPreference = 'Stop'
$Secure = Read-Host 'Enter a new JIMI DEX local admin password' -AsSecureString
$Ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
try { $Plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($Ptr) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Ptr) }
if ([string]::IsNullOrWhiteSpace($Plain) -or $Plain.Length -lt 12) {
    Write-Error 'Use a password with at least 12 characters.'
    exit 1
}
[Environment]::SetEnvironmentVariable('JIMI_ADMIN_PASSWORD', $Plain, 'User')
$env:JIMI_ADMIN_PASSWORD = $Plain
$Plain = $null
$AppRoot = Split-Path -Parent $PSScriptRoot
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like ('*' + (Join-Path $AppRoot 'server.cjs') + '*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Write-Host 'Local admin password saved. The old JIMI DEX server was stopped; launch it again from the desktop shortcut.'
