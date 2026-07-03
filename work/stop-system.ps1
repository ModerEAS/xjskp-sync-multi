param()

$ErrorActionPreference = "Stop"
try {
  $utf8NoBom = New-Object System.Text.UTF8Encoding $false
  [Console]::InputEncoding = $utf8NoBom
  [Console]::OutputEncoding = $utf8NoBom
  $OutputEncoding = $utf8NoBom
}
catch {
  Write-Warning "Unable to set console UTF-8 encoding: $($_.Exception.Message)"
}

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = (Resolve-Path (Join-Path $ScriptDir "..")).Path
$SystemDir = Join-Path $RootDir "runtime\system"
$LockPath = Join-Path $SystemDir "server.lock.json"
$ActiveTaskPath = Join-Path $SystemDir "active-task.json"

function Normalize-PathText([string]$Value) {
  return $Value.Replace("/", "\").ToLowerInvariant()
}

function Get-ServerLock {
  if (!(Test-Path -LiteralPath $LockPath)) {
    return $null
  }
  try {
    return (Get-Content -LiteralPath $LockPath -Raw -Encoding UTF8 | ConvertFrom-Json)
  }
  catch {
    return $null
  }
}

function Stop-ByApi {
  $lock = Get-ServerLock
  if (!$lock -or !$lock.port) {
    return $false
  }
  try {
    Invoke-RestMethod -Uri "http://127.0.0.1:$($lock.port)/api/system/stop" -Method Post -ContentType "application/json" -Body "{}" -TimeoutSec 3 | Out-Null
    Start-Sleep -Milliseconds 700
    return $true
  }
  catch {
    return $false
  }
}

function Stop-RelatedProcesses {
  $rootNeedle = Normalize-PathText([string]$RootDir)
  $allProcesses = @(Get-CimInstance Win32_Process)
  $targetIds = @{}

  foreach ($proc in $allProcesses) {
    $commandLine = Normalize-PathText([string]$proc.CommandLine)
    if (!$commandLine.Contains($rootNeedle)) {
      continue
    }
    $isRelated = (
      $commandLine.Contains("work\system\server.mjs") -or
      $commandLine.Contains("work\inspect-garden-dryrun.mjs") -or
      $commandLine.Contains("run-auto-plant.cmd") -or
      ($commandLine.Contains("work\run-auto-plant.ps1") -and $commandLine.Contains("-loop"))
    )
    if ($isRelated) {
      $targetIds[[int]$proc.ProcessId] = $true
    }
  }

  $changed = $true
  while ($changed) {
    $changed = $false
    foreach ($proc in $allProcesses) {
      $processId = [int]$proc.ProcessId
      $parentProcessId = [int]$proc.ParentProcessId
      if ($targetIds.ContainsKey($processId)) {
        continue
      }
      if ($targetIds.ContainsKey($parentProcessId)) {
        $targetIds[$processId] = $true
        $changed = $true
      }
    }
  }

  $processes = $allProcesses | Where-Object {
    $targetIds.ContainsKey([int]$_.ProcessId)
  } | Sort-Object ParentProcessId -Descending

  $stopped = 0
  foreach ($proc in $processes) {
    try {
      Stop-Process -Id $proc.ProcessId -Force -ErrorAction Stop
      $stopped += 1
    }
    catch {
      Write-Warning "Unable to stop PID $($proc.ProcessId): $($_.Exception.Message)"
    }
  }
  return $stopped
}

Write-Host "Stopping xjskp automation console..." -ForegroundColor Cyan
$apiStopped = Stop-ByApi
$fallbackStopped = Stop-RelatedProcesses

Remove-Item -LiteralPath $LockPath -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $ActiveTaskPath -Force -ErrorAction SilentlyContinue

if ($apiStopped -or $fallbackStopped -gt 0) {
  Write-Host "Stopped. API: $apiStopped, fallback processes: $fallbackStopped" -ForegroundColor Green
}
else {
  Write-Host "No running console or managed task was found." -ForegroundColor Yellow
}
