@echo off
chcp 65001 >nul
setlocal

echo ========================================
echo LLMusic Windows 便携包构建
echo ========================================
echo.

echo 构建前端、后端、Electron 并产出免安装 zip...
call npm run package:win
if %errorlevel% neq 0 (
    echo.
    echo 错误: Windows 便携包构建失败!
    exit /b 1
)

echo.
echo ========================================
echo Windows 便携包构建完成!
echo 产物目录: %CD%\release
echo 解压 zip 即可运行，应用数据保存在程序目录的 data\ 下。
echo ========================================
endlocal
