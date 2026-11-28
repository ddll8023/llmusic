#!/bin/bash
#
# LLMusic 便携包构建脚本（macOS）。
#
# 双击运行（macOS 会在终端中执行），也可在终端执行 ./scripts/package-mac.command。
# 只做前置检查，不安装依赖、不下载 Electron：缺什么就拦下并提示获取方式。
# 只产出本机架构的免安装 zip；x64 包需在 x64 主机上执行。

set -u

cd "$(dirname "$0")/.." || exit 1

echo ""
echo "=== LLMusic 便携包（macOS） ==="
echo ""

abort() {
  echo "[错误] $1" >&2
  if [ -n "${2:-}" ]; then
    echo "       $2" >&2
  fi
  read -rsp $'按回车键退出...\n'
  exit 1
}

command -v node >/dev/null 2>&1 || abort "未找到 node 命令，请先安装 Node.js。"
command -v npm >/dev/null 2>&1 || abort "未找到 npm 命令。"
[ -f "sys_electron/node_modules/electron-builder/package.json" ] || \
  abort "缺少打包依赖，请先在项目根目录执行 npm --prefix sys_electron install。"
command -v uv >/dev/null 2>&1 || abort "未找到 uv 命令，后端打包需要它。" "安装方式见 https://docs.astral.sh/uv/"

npm run package:mac || abort "便携包构建失败，请查看上方输出。"

echo ""
echo "产物目录: $(pwd)/release"
echo "解压 zip 后即可运行，应用数据保存在 .app 同级的 data/ 目录。"
read -rsp $'按回车键退出...\n'
