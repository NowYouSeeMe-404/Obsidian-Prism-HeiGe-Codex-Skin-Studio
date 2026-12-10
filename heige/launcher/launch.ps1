param([switch]$Restore, [int]$Port = 9341)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $root 'scripts\windows\lib\common.ps1')
$app = Resolve-CodexApp
$ready = Test-Cdp -Port $Port -App $app
if ($Restore -and !$ready) { Write-Host 'No active theme session found.'; exit 0 }
if (!$Restore -and !$ready) { Start-CodexWithCdp -AppInfo $app -Port $Port }
if (!(Test-Cdp -Port $Port -App $app)) { throw 'Codex debugging endpoint ownership verification failed.' }
$runtime = Get-NodeRuntime -App $app
$nodeArgs = @((Join-Path $PSScriptRoot 'theme.mjs'), '--port', $Port)
if ($Restore) { $nodeArgs += '--restore' }
& $runtime.Path @nodeArgs
if ($LASTEXITCODE -ne 0) { throw 'Theme operation failed.' }