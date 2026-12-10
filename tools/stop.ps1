param([string]$NodePath='', [string]$CodexPath='', [int]$Port=9341)
$ErrorActionPreference='Stop'
$bundledCommon=Join-Path (Split-Path -Parent $PSScriptRoot) 'heige\scripts\windows\lib\common.ps1'
$common=Join-Path $env:USERPROFILE '.codex\heige-codex-skin-studio\scripts\windows\lib\common.ps1'
$app=$null
if (Test-Path $common) {. $common; $app=Resolve-CodexApp}
elseif (Test-Path $bundledCommon) {. $bundledCommon; $app=Resolve-CodexApp}
# Refuse direct restore against a different process that happens to own the port.
$listeners=@(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
if ($listeners.Count) {
  if ($app) {if (!(Test-Cdp -Port $Port -App $app)) {throw 'Codex debugging endpoint ownership could not be verified'}}
  else {
    if (!$CodexPath) {
      $package=Get-AppxPackage -Name '*Codex*' | Sort-Object Version -Descending | Select-Object -First 1
      if ($package) {foreach($name in @('ChatGPT.exe','Codex.exe')) {$candidate=Join-Path $package.InstallLocation "app\$name"; if(Test-Path $candidate){$CodexPath=$candidate;break}}}
    }
    if (!$CodexPath) {throw 'Pass -CodexPath to verify the installed Codex executable before restore'}
    foreach($listener in $listeners) {
      if ($listener.LocalAddress -notin @('127.0.0.1','::1')) {throw 'Debugging listener is not restricted to loopback'}
      $owner=Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction Stop
      if (!$owner.ExecutablePath -or ![string]::Equals([IO.Path]::GetFullPath($owner.ExecutablePath),[IO.Path]::GetFullPath($CodexPath),[StringComparison]::OrdinalIgnoreCase)) {throw 'Debugging endpoint is not owned by the selected Codex executable'}
    }
  }
}
if (!$NodePath) {
  $bundled=Join-Path $PSScriptRoot 'runtime\node.exe'
  if (Test-Path $bundled) {$NodePath=$bundled} elseif ($app) {$NodePath=(Get-NodeRuntime -App $app).Path} else {$NodePath=(Get-Command node -ErrorAction Stop).Source}
}
& $NodePath (Join-Path $PSScriptRoot 'run.mjs') restore --port $Port --state (Join-Path $env:LOCALAPPDATA 'CodexPrismFull')
if ($LASTEXITCODE -ne 0) {throw 'Prism restore failed'}
