#!/bin/bash
#
# LLMusic 开发模式启动脚本（macOS）。
#
# 双击运行（macOS 会在终端中执行），也可在终端执行 ./scripts/start-dev.command。
# 只做前置环境检查与端口释放，不安装依赖、不下载 Electron：缺什么就拦下并提示获取方式，
# 避免启动过程在后台改写 node_modules 或 backend/.venv。

set -u

cd "$(dirname "$0")/.." || exit 1

echo ""
echo "=== LLMusic 开发模式 ==="
echo ""

# 缺依赖时停下等回车，正常退出则直接结束，让终端随退出关闭。
abort() {
  echo "[错误] $1" >&2
  if [ -n "${2:-}" ]; then
    echo "       $2" >&2
  fi
  read -rsp $'按回车键退出...\n'
  exit 1
}

# 检测端口占用并释放
release_port() {
  local PORT=$1
  local PID
  PID=$(lsof -ti tcp:"$PORT" 2>/dev/null)
  if [ -n "$PID" ]; then
    echo "[端口] 端口 $PORT 已被 PID=$PID 占用，正在停止..."
    kill -9 "$PID" 2>/dev/null
    sleep 1
    if lsof -ti tcp:"$PORT" >/dev/null 2>&1; then
      echo "[端口] 警告: 端口 $PORT 释放失败，请手动检查"
    else
      echo "[端口] 端口 $PORT 已释放"
    fi
  fi
}

echo "[端口] 检查端口占用..."
release_port 9752
release_port 9753
echo ""

command -v node >/dev/null 2>&1 \
  || abort "未找到 Node.js，请先安装 Node.js 18 或更高版本。"
command -v npm >/dev/null 2>&1 \
  || abort "未找到 npm，请检查 Node.js 安装。"
command -v uv >/dev/null 2>&1 \
  || abort "未找到 uv，请先安装 uv。" "安装说明: https://docs.astral.sh/uv/getting-started/installation/"

[ -f "sys_electron/node_modules/electron/package.json" ] && [ -x "sys_electron/node_modules/.bin/tsc" ] \
  || abort "Electron 主进程依赖未安装。" "请在项目根目录运行: npm --prefix sys_electron install"

[ -d "sys_electron/node_modules/electron/dist" ] \
  || abort "Electron 二进制缺失，无法启动桌面外壳。" "请运行: node sys_electron/node_modules/electron/install.js"

[ -f "sys_electron/node_modules/better-sqlite3/build/Release/better_sqlite3.node" ] \
  || abort "better-sqlite3 原生模块未构建。" "请在项目根目录运行: npm --prefix sys_electron run postinstall"

[ -x "sys_electron/node_modules/ffmpeg-static/ffmpeg" ] \
  || abort "ffmpeg 随包二进制缺失。" "请在项目根目录运行: npm --prefix sys_electron install"

case "$(uname -m)" in
  arm64) FFPROBE_ARCH="arm64" ;;
  x86_64) FFPROBE_ARCH="x64" ;;
  *) FFPROBE_ARCH="" ;;
esac

if [ -z "$FFPROBE_ARCH" ]; then
  echo "[提示] 未识别的 CPU 架构，跳过 ffprobe 二进制检查。"
else
  [ -x "sys_electron/node_modules/ffprobe-static/bin/darwin/${FFPROBE_ARCH}/ffprobe" ] \
    || abort "ffprobe 随包二进制缺失。" "请在项目根目录运行: npm --prefix sys_electron install"
fi

[ -x "sys_vue/node_modules/.bin/vite" ] \
  || abort "前端依赖未安装。" "请在项目根目录运行: npm --prefix sys_vue install"

[ -x "backend/.venv/bin/python" ] \
  || abort "后端 Python 环境未创建。" "请在项目根目录运行: uv sync --directory backend"

echo "[提示] 修改后端代码后需关闭终端重新启动。"
echo "[启动] 正在启动 后端 + 前端 + Electron ..."
echo ""

npm run dev
exit $?
