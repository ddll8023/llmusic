@echo off
rem LLMusic 开发模式启动脚本（Windows）。
rem
rem 只做前置环境检查与端口释放，不安装依赖、不下载 Electron：缺什么就拦下并提示获取方式，
rem 避免启动过程在后台改写 node_modules 或 backend\.venv。
rem 退出前恢复开始时的代码页，不把 65001 留给调用它的终端。

for /f "tokens=2 delims=:" %%c in ('chcp') do set "oldcp=%%c"
chcp 65001 >nul
setlocal
title LLMusic Dev
cd /d "%~dp0.."

echo.
echo === LLMusic 开发模式 ===
echo.

rem 清理残留占用端口的进程
echo [端口] 检查端口占用...
for %%P in (9752 9753) do (
    for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":%%P" ^| findstr "LISTENING"') do (
        taskkill /F /PID %%p >nul 2>&1
    )
)
echo.

where node >nul 2>&1 || goto :no_node
where npm >nul 2>&1 || goto :no_npm
where uv >nul 2>&1 || goto :no_uv

if not exist "sys_electron\node_modules\electron\package.json" goto :no_electron_deps
if not exist "sys_electron\node_modules\.bin\tsc.cmd" goto :no_electron_deps
if not exist "sys_electron\node_modules\electron\dist\electron.exe" goto :no_electron_bin
if not exist "sys_electron\node_modules\better-sqlite3\build\Release\better_sqlite3.node" goto :no_sqlite_native
if not exist "sys_electron\node_modules\ffmpeg-static\ffmpeg.exe" goto :no_bundled_bins

set "fparch=x64"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "fparch=arm64"
if not exist "sys_electron\node_modules\ffprobe-static\bin\win32\%fparch%\ffprobe.exe" goto :no_bundled_bins

if not exist "sys_vue\node_modules\.bin\vite.cmd" goto :no_frontend_deps
if not exist "backend\.venv\Scripts\python.exe" goto :no_backend_env

echo [提示] 修改后端代码后需关闭本窗口重新启动。
echo [启动] 正在启动 后端 + 前端 + Electron ...
echo.

call npm run dev
set "code=%errorlevel%"

if defined oldcp chcp %oldcp% >nul
endlocal & exit /b %code%

:no_node
echo [错误] 未找到 Node.js，请先安装 Node.js 18 或更高版本。
goto :halt

:no_npm
echo [错误] 未找到 npm，请检查 Node.js 安装。
goto :halt

:no_uv
echo [错误] 未找到 uv，请先安装 uv。
echo        安装说明: https://docs.astral.sh/uv/getting-started/installation/
goto :halt

:no_electron_deps
echo [错误] Electron 主进程依赖未安装。
echo        请在项目根目录运行: npm --prefix sys_electron install
goto :halt

:no_electron_bin
echo [错误] Electron 二进制缺失，无法启动桌面外壳。
echo        请运行: node sys_electron\node_modules\electron\install.js
goto :halt

:no_sqlite_native
echo [错误] better-sqlite3 原生模块未构建。
echo        请在项目根目录运行: npm --prefix sys_electron run postinstall
goto :halt

:no_bundled_bins
echo [错误] ffmpeg 或 ffprobe 随包二进制缺失。
echo        请在项目根目录运行: npm --prefix sys_electron install
goto :halt

:no_frontend_deps
echo [错误] 前端依赖未安装。
echo        请在项目根目录运行: npm --prefix sys_vue install
goto :halt

:no_backend_env
echo [错误] 后端 Python 环境未创建。
echo        请在项目根目录运行: uv sync --directory backend
goto :halt

:halt
echo.
pause
if defined oldcp chcp %oldcp% >nul
endlocal & exit /b 1
