param()

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = (Resolve-Path (Join-Path $ScriptDir "..")).Path
$AccountsDir = Join-Path $RootDir "runtime\accounts"

if (!(Test-Path -LiteralPath $AccountsDir)) {
  Write-Host "No account credential directory exists: $AccountsDir" -ForegroundColor Yellow
  exit 0
}

Get-ChildItem -LiteralPath $AccountsDir -Filter "*.json" -File | Remove-Item -Force
Write-Host "Account credentials reset: $AccountsDir" -ForegroundColor Green
