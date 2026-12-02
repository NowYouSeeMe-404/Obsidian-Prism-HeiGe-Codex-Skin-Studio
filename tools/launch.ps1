param([string]$NodePath='', [string]$CodexPath='', [int]$Port=9341, [string]$Theme='', [switch]$Foreground)
$ErrorActionPreference='Stop'
$state=Join-Path $env:LOCALAPPDATA 'CodexPrismFull'
$runner=Join-Path $PSScriptRoot 'run.mjs'
if ($Port -lt 1024 -or $Port -gt 65535) {throw 'Invalid debugging port'}
# Do this before opening log files: a second launch must not truncate a live daemon's logs.
$lockPath=Join-Path $state 'daemon.lock'
if (Test-Path $lockPath) {
  $lock=$null
  try {$lock=Get-Content -Raw -LiteralPath $lockPath | ConvertFrom-Json} catch {}
  $existing=$null
  if ($lock -and $lock.pid) {$existing=Get-CimInstance Win32_Process -Filter "ProcessId=$([int]$lock.pid)" -ErrorAction SilentlyContinue}
  if ($existing -and $existing.CommandLine -like '*run.mjs*' -and $existing.CommandLine.Contains($state)) {Write-Host "Prism already running (PID $($lock.pid))."; exit 0}
  if (!$existing) {Remove-Item -LiteralPath $lockPath -Force -ErrorAction SilentlyContinue}
  else {throw 'Prism lock exists and belongs to another live process. Inspect the private state directory before removing it.'}
}
if ($Theme) {
  $stateFile=Join-Path $state 'state.json'
  if (Test-Path -LiteralPath $stateFile) {
    try {
      $cfgObj=Get-Content -Raw -LiteralPath $stateFile | ConvertFrom-Json
      if ($cfgObj.config) {
        $cfgObj.config.theme=$Theme
        if ($null -eq $cfgObj.config.glowIntensity -or $cfgObj.config.glowIntensity -lt 0.78) {$cfgObj.config.glowIntensity=0.78}
        if (!$cfgObj.config.mascotSpec -or $cfgObj.config.mascotSpec -eq 'crab') {$cfgObj.config.mascotSpec='quad'}
        [IO.File]::WriteAllText($stateFile, ($cfgObj | ConvertTo-Json -Depth 10), [Text.UTF8Encoding]::new($false))
      }
    } catch {}
  }
}
$common=Join-Path $env:USERPROFILE '.codex\heige-codex-skin-studio\scripts\windows\lib\common.ps1'
$app=$null
if (Test-Path $common) {. $common; $app=Resolve-CodexApp}
if (!$CodexPath -and !$app) {
  $package=Get-AppxPackage -Name '*Codex*' | Sort-Object Version -Descending | Select-Object -First 1
  if ($package) {
    foreach($name in @('ChatGPT.exe','Codex.exe')) {
      $candidate=Join-Path $package.InstallLocation "app\$name"
      if (Test-Path $candidate) {$CodexPath=$candidate; break}
    }
  }
}
function Test-PrismEndpoint {
  if ($app) {return (Test-Cdp -Port $Port -App $app)}
  if (!$CodexPath -or !(Test-Path -LiteralPath $CodexPath)) {return $false}
  # The CDP port is privileged: check listener ownership before reading any target inventory.
  $listeners=@(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
  if (!$listeners.Count) {return $false}
  foreach($listener in $listeners) {
    if ($listener.LocalAddress -notin @('127.0.0.1','::1')) {throw 'Debugging listener is not restricted to loopback'}
    $owner=Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction Stop
    if (!$owner.ExecutablePath -or ![string]::Equals([IO.Path]::GetFullPath($owner.ExecutablePath),[IO.Path]::GetFullPath($CodexPath),[StringComparison]::OrdinalIgnoreCase)) {throw 'Debugging endpoint is not owned by the selected Codex executable'}
  }
  try {
    $targets=Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/list" -TimeoutSec 2
    return @($targets | Where-Object {$_.url -eq 'app://-/index.html'}).Count -gt 0
  } catch {return $false}
}
if (!$NodePath) {
  $bundled=Join-Path $PSScriptRoot 'runtime\node.exe'
  if (Test-Path $bundled) {$NodePath=$bundled} elseif ($app) {$NodePath=(Get-NodeRuntime -App $app).Path} else {$NodePath=(Get-Command node -ErrorAction Stop).Source}
}
$major=& $NodePath -p "process.versions.node.split('.')[0]"
if ($LASTEXITCODE -ne 0 -or [int]$major -lt 22) {throw 'Node.js 22 or newer is required. Supply -NodePath.'}
New-Item -ItemType Directory -Force -Path $state | Out-Null
# Limit daemon state to the current user and LocalSystem. No credential files are read.
$userSid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $state /inheritance:r /grant:r "*$($userSid):(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) {throw 'Could not restrict Prism state directory ACL'}
$ready=Test-PrismEndpoint
if (!$ready) {
  # If Codex is already running without CDP, close it first so the relaunched instance binds the debugging port.
  if (Get-Process -Name 'ChatGPT' -ErrorAction SilentlyContinue) {
    Stop-Process -Name 'ChatGPT' -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
  }
  if ($app) {Start-CodexWithCdp -AppInfo $app -Port $Port}
  else {
    if (!$CodexPath -or !(Test-Path $CodexPath)) {throw 'Pass -CodexPath with the installed ChatGPT.exe or Codex.exe path.'}
    Start-Process -FilePath $CodexPath -ArgumentList @("--remote-debugging-port=$Port",'--remote-debugging-address=127.0.0.1')
    Start-Sleep -Seconds 3
  }
  for ($i=0; $i -lt 10 -and !$ready; $i++) {
    $ready=Test-PrismEndpoint
    if (!$ready) {Start-Sleep -Seconds 1}
  }
  if (!$ready) {throw 'Codex debugging endpoint unavailable. Exit Codex fully, then run this launcher again.'}
}
if ($Foreground) {& $NodePath $runner start --port $Port --state $state; exit $LASTEXITCODE}
$daemonArgs='"{0}" start --port {1} --state "{2}"' -f $runner,$Port,$state
$process=Start-Process -FilePath $NodePath -ArgumentList $daemonArgs -WindowStyle Hidden -RedirectStandardOutput (Join-Path $state 'daemon.out.log') -RedirectStandardError (Join-Path $state 'daemon.error.log') -PassThru
Start-Sleep -Seconds 2
if ($process.HasExited) {throw 'Prism daemon exited. Inspect the private state directory logs.'}
Write-Host "Prism started (PID $($process.Id)). Use tools\stop.ps1 to restore Codex."
