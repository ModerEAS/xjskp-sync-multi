param(
  [switch]$Confirm,
  [string]$ResumeOperationId = ""
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::OutputEncoding
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = (Resolve-Path (Join-Path $ScriptDir "..")).Path
$CliScript = Join-Path $ScriptDir "system\account-reset-cli.mjs"
$BundledNode = Join-Path $RootDir "bin\node\node.exe"
$NodeExe = $BundledNode
if (!(Test-Path -LiteralPath $NodeExe)) {
  $node = @(Get-Command node -CommandType Application -ErrorAction SilentlyContinue) | Select-Object -First 1
  if ($node) {
    $NodeExe = [string]$node.Path
    if (!$NodeExe) { $NodeExe = [string]$node.Source }
    if (!$NodeExe) { $NodeExe = [string]$node.Definition }
  }
}
if (!$NodeExe -or !(Test-Path -LiteralPath $NodeExe)) {
  $fallbackRoot = Join-Path -Path $env:USERPROFILE -ChildPath ".workbuddy\binaries\node\versions"
  if (Test-Path -LiteralPath $fallbackRoot) {
    $NodeExe = Get-ChildItem -LiteralPath $fallbackRoot -Directory -ErrorAction SilentlyContinue |
      Sort-Object Name -Descending |
      ForEach-Object { Join-Path -Path $_.FullName -ChildPath "node.exe" } |
      Where-Object { Test-Path -LiteralPath $_ } |
      Select-Object -First 1
  }
}
if (!$NodeExe -or !(Test-Path -LiteralPath $NodeExe)) {
  throw "Cannot find node.exe. Install Node.js 22+ or add node.exe to PATH."
}

if (!(Test-Path -LiteralPath $CliScript)) {
  throw "Account reset CLI not found: $CliScript"
}

$CliArgs = @($CliScript, "--root=$RootDir")
if ($Confirm) {
  $CliArgs += "--confirm=RESET-CREDENTIALS"
}
if ($ResumeOperationId) {
  $CliArgs += "--resume=$ResumeOperationId"
}

& $NodeExe @CliArgs
if ($LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}
