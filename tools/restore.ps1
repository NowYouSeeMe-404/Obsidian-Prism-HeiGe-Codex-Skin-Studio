param([string]$NodePath='', [string]$CodexPath='', [int]$Port=9341)
& (Join-Path $PSScriptRoot 'stop.ps1') -NodePath $NodePath -CodexPath $CodexPath -Port $Port
