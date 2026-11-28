@echo off
rem LLMusic 便携包构建脚本（Windows）。
rem
rem 双击运行，也可在终端执行 scripts\package-win.cmd。
rem 只做前置检查，不安装依赖、不下载 Electron：缺什么就拦下并提示获取方式。
rem 退出前恢复开始时的代码页，不把 65001 留给调用它的终端。

for /f "tokens=2 delims=:" %%c in ('chcp') do set "oldcp=%%c"
chcp 65001 >nul
setlocal
title LLMusic Package
cd /d "%~dp0.."

echo.
echo === LLMusic 便携包（Windows） ===
echo.

where node >nul 2>&1
if errorlevel 1 (
    echo [错误] 未找到 node 命令，请先安装 Node.js。 >&2
    set "code=1"
    goto :done
)

where npm >nul 2>&1
if errorlevel 1 (
    echo [错误] 未找到 npm 命令。 >&2
    set "code=1"
    goto :done
)

if not exist "sys_electron\node_modules\electron-builder\package.json" (
    echo [错误] 缺少打包依赖，请先在项目根目录执行 npm --prefix sys_electron install。 >&2
    set "code=1"
    goto :done
)

where uv >nul 2>&1
if errorlevel 1 (
    echo [错误] 未找到 uv 命令，后端打包需要它。 >&2
    echo         安装方式见 https://docs.astral.sh/uv/ >&2
    set "code=1"
    goto :done
)

call npm run package:win
if errorlevel 1 (
    echo.
    echo [错误] 便携包构建失败，请查看上方输出。 >&2
    pause
    set "code=1"
    goto :done
)

echo.
echo 产物目录: %CD%\release
echo 解压 zip 即可运行，应用数据保存在程序目录的 data\ 下。
pause
set "code=0"

:done
if defined oldcp chcp %oldcp% >nul
endlocal & exit /b %code%
