$AppRoot = Join-Path $env:LOCALAPPDATA 'Programs\JIMI DEX'
$Shortcut = Join-Path ([Environment]::GetFolderPath('Desktop')) 'JIMI DEX.lnk'
$ServerPath = Join-Path $AppRoot 'server.cjs'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like ('*' + $ServerPath + '*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
if (Test-Path $Shortcut) { Remove-Item $Shortcut -Force }
if (Test-Path $AppRoot) { Remove-Item $AppRoot -Recurse -Force }
[Environment]::SetEnvironmentVariable('JIMI_ADMIN_PASSWORD', $null, 'User')
[Environment]::SetEnvironmentVariable('JIMI_ENABLE_SWAPS', 'false', 'User')
Write-Host 'JIMI DEX application files, server process, desktop shortcut and local admin and swap-execution environment settings removed.'
