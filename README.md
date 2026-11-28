# LLMusic - 本地音乐播放器 🎵

一个基于 Electron + Vue 3 + FastAPI 的桌面音乐播放器，支持本地音乐管理与 QQ 音乐在线搜索下载。

## 技术栈

- **桌面端**：Electron
- **前端**：Vue 3、Vite、Pinia、Tailwind CSS v4、TypeScript
- **后端**：Python、FastAPI、Uvicorn、Pydantic
- **本地数据**：SQLite（better-sqlite3，存储在应用数据目录：开发态 `.dev-data`，打包态程序目录 `data/`）
- **在线音乐**：QQ Music SDK（搜索、获取链接、二维码登录）
- **音频处理**：music-metadata、fluent-ffmpeg、ffmpeg-static、ffprobe-static

## 功能特性

- 🎶 **本地音乐管理** — 扫描本地音乐文件，管理歌单，播放本地音频
- 🌐 **QQ 音乐在线资源** — 搜索、私人FM 推荐、在线播放、下载 QQ 音乐曲库
- 📃 **歌词提取与滚动** — 本地音乐文件歌词提取，沉浸式自动滚动展示
- 🎨 **沉浸式歌词页** — 全屏歌词舞台展示，走马灯式滚动
- 💾 **本地数据持久化** — 歌单、设置、QQ 音乐缓存等数据本地存储
- 📦 **一键打包分发** — 前端 Vite 构建 → 后端 PyInstaller 打包 → Electron Builder 分发

## 架构概述

项目由三端以多进程方式协同：

| 端侧             | 目录              | 职责                                                                                                          |
| ---------------- | ----------------- | ------------------------------------------------------------------------------------------------------------- |
| **后端**   | `backend/`      | FastAPI 服务，提供 QQ 音乐搜索、歌曲链接、封面、二维码登录等 API                                              |
| **前端**   | `sys_vue/`      | Vue 3 渲染进程，负责界面、播放器、歌单、本地音乐库、在线发现和歌词展示                                        |
| **主进程** | `sys_electron/` | Electron 主进程，负责窗口管理、IPC 桥接、本地文件扫描与音频解析、歌词提取、播放转码以及后端子进程生命周期管理 |

## 本地数据与开发/打包路径

开发模式和打包模式使用固定的应用数据目录（Electron `userData` 指向该目录）：开发态为仓库根 `.dev-data/`，打包态为程序目录 `data/`（macOS 为 `.app` 同级目录）：

```text
<数据目录>/
├── llmusic.db
├── credential/credential.json
├── logs/operation.log
├── logs/runtime.log
└── transcode-cache/
```

开发模式和打包模式均只使用上述统一数据目录，应用退出时仅关闭数据库连接，不自动删除用户数据。

## 项目结构

```text
llmusic/
├── backend/          # FastAPI 后端服务（QQ 音乐 API）
├── sys_vue/          # Vue 3 渲染进程（UI 界面）
├── sys_electron/     # Electron 主进程（窗口、IPC、本地处理）
├── 规范文档/         # 开发规范文档
├── doc/              # 项目说明文档
├── release/          # 打包产物输出（免安装 zip）
├── scripts/          # 开发启动与便携包构建脚本（start-dev / package-mac / package-win）
├── build.bat         # Windows 一键便携包构建
├── CLAUDE.md         # AI 开发指南
├── README.md
└── package.json      # 根调度脚本
```

## 启动方式

### 安装依赖

项目为多包结构，根目录仅做调度，实际依赖分布在 `sys_vue/`（前端）和 `sys_electron/`（Electron 主进程）中，需分别安装：

```bash
# 安装前端依赖
npm --prefix sys_vue install

# 安装 Electron 主进程依赖
npm --prefix sys_electron install

# （可选）安装 Python 后端依赖，不跑后端可跳过
uv sync --directory backend
```

> 如果遇到 Electron 下载慢的问题，可以设置镜像源：
>
> ```bash
> export ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
> ```

### 一键全栈开发（推荐）

```bash
# macOS（也可在 Finder 中双击 scripts/start-dev.command）
./scripts/start-dev.command

# Windows
scripts\start-dev.cmd
```

或

```bash
npm run dev
```

后端独立调试（开发 API 时使用）：

```bash
npm run dev:backend
```

仅前端 + Electron（后端已外部启动时使用）：

```bash
npm run dev:electron
```

## 端口约定

| 服务         | 端口 | 地址                      |
| ------------ | ---- | ------------------------- |
| Vite 前端    | 9753 | `http://127.0.0.1:9753` |
| FastAPI 后端 | 9752 | `http://127.0.0.1:9752` |

## 打包构建

先安装两端 Node 依赖和后端构建依赖：

```bash
npm ci --prefix sys_vue
npm ci --prefix sys_electron
uv sync --directory backend --group build
```

只产出免安装 zip：整份程序目录拷走即用，应用数据固定留在程序目录的 `data/` 下。
在目标平台执行原生构建，避免把错误架构的 PyInstaller 后端与 `better-sqlite3` 原生模块带进包：

```bash
# 当前主机对应的平台与架构
npm run package:portable

# 指定平台（必须是当前主机；Windows 只有 x64）
npm run package:win
npm run package:mac
```

双击入口：`scripts/package-mac.command`（macOS）与 `scripts/package-win.cmd`（Windows），`build.bat` 等价于 `npm run package:win`。macOS 的 arm64 与 x64 各自在对应架构主机上出包。

产物输出到 `release/`：

| 平台 | 架构 | 产物 |
|---|---|---|
| macOS | arm64 / x64 | `LLMusic-<version>-mac-<arch>.zip`（顶层为 `LLMusic.app`） |
| Windows | x64 | `LLMusic-<version>-win-x64.zip`（解压即得程序文件夹） |

`release/` 下同时保留未压缩的 `mac-arm64/`、`mac-x64/`、`win-unpacked/` 目录，可直接拷贝使用，zip 只用于传输。

打包不上传 Release，也不做开发者证书签名与公证。仓库提供 `.github/workflows/release.yml`，推送 `v*` 标签后由 macOS/Windows 原生 runner 分别构建并创建 GitHub Release；macOS 使用 ad-hoc 签名（`mac.identity: "-"`）。

### 已知限制

- macOS 包为 ad-hoc 签名、未公证：首次打开需右键「打开」，或执行 `xattr -dr com.apple.quarantine <App>.app`。
- 程序放在 `Program Files`、`/Applications` 等不可写目录时，数据目录回退到系统默认位置并给出提示；要便携就把程序放到有写权限的目录。
- Windows 免安装包不注册文件关联（无安装器写注册表），macOS 的文件关联写在 `Info.plist` 中、随 `.app` 生效。
- 应用内不再提供自动更新：升级即用新版本 zip 覆盖程序文件，`data/` 目录保留不动。

