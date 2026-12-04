@echo off
chcp 65001 >nul
setlocal
set "ROOT=%~dp0"

set "NODE=%ROOT%bin\node\node.exe"
if not exist "%NODE%" (
  for /f "delims=" %%i in ('where node 2^>nul') do (
    set "NODE=%%i"
    goto :gotNode
  )
)
:gotNode
if not exist "%NODE%" (
  echo [错误] 没找到 node.exe，请先安装 Node.js 22+ 或运行 package-system.cmd 打包。
  pause
  exit /b 1
)

set "EGO=C:\Program Files\Citro Labs\ego lite\Application\Current\ego-browser.exe"
if not exist "%EGO%" (
  echo [错误] 没找到 ego lite：%EGO%
  echo 请先安装 https://lite.ego.app/ ，打开并完成首次引导后再运行本脚本。
  pause
  exit /b 1
)

echo [1/2] 用 ego lite 打开游戏中心网页版并读取当前会话凭据...
"%EGO%" nodejs < "%ROOT%work\capture-credentials.mjs"
if errorlevel 1 (
  echo [失败] 读取凭据时出错。
  pause
  exit /b 1
)

echo.
echo [2/2] 写入账号凭据（DPAPI 加密）...
"%NODE%" "%ROOT%work\apply-captured-credentials.mjs"

echo.
echo 完成。请回到控制台点「验证账号」确认。
pause
