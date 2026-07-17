@echo off
title xjskp-sync-multi-next automation console
setlocal
set "BASE_DIR=%~dp0"
set "PORTABLE_MARKER=%BASE_DIR%PORTABLE-RUNTIME.txt"
if exist "%PORTABLE_MARKER%" goto runLocal

set "RELEASE_CMD=%BASE_DIR%release\xjskp-sync-multi-next\start-system.cmd"
if exist "%RELEASE_CMD%" (
  echo Redirecting to portable package:
  echo %RELEASE_CMD%
  call "%RELEASE_CMD%" %*
  exit /b %ERRORLEVEL%
)

echo Portable package not found:
echo %BASE_DIR%release\xjskp-sync-multi-next
echo Create the portable package first, then start from that package.
echo.
pause
exit /b 1

:runLocal
cd /d "%BASE_DIR%"
powershell -NoProfile -ExecutionPolicy Bypass -File "%BASE_DIR%work\start-system.ps1" %*
set "exitCode=%ERRORLEVEL%"
if not "%exitCode%"=="0" (
  echo.
  echo System start failed with exit code %exitCode%.
  echo.
  pause
)
exit /b %exitCode%
