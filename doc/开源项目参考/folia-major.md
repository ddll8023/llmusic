# Folia (folia-major)

返回 [开源项目参考](INDEX.md)。本文是外部项目的参考记录，不是本项目的模块文档。

## 基本信息

| 项 | 值 |
| --- | --- |
| 仓库 | `chthollyphile/folia-major` |
| 官网 | `https://folia-site.cielaniska.top/` |
| 文档 | `https://folia-site.cielaniska.top/guide/` |
| 定位 | 以全屏沉浸式歌词动画（文字 PV 级视觉效果）为核心的多平台音乐播放器 |
| 主语言（仓库统计） | TypeScript |
| 默认分支 | `main` |
| 最新 Release | `Realeco v0.7.25`（2025-05；附带 Limo Nightly 与 Cielo Canary 预发布通道） |
| Star / Fork | ~10,654 / ~1,181 |
| 未关闭 Issue | ~90 |
| 分发形态 | Electron 桌面安装包（Windows NSIS/免安装、macOS DMG/ZIP、Linux AUR/DEB/RPM/tar.gz/Flatpak）、Web 端（Vercel / Cloudflare Serverless）、Docker Compose 全栈部署 |

以上数值核实于 2025-05，仅为快照。

## 许可证

- **根许可证**：GNU Affero General Public License v3.0（AGPL-3.0），版权归属于 `chthollyphile` 及其项目贡献者。
- **例外声明**：仓库根目录未声明商业例外或许可豁免。外部模组系统（Folium）与部分平台伴随二进制（如 Linux 壁纸辅助工具 `windowtolayer`、Windows 壁纸挂载辅助程序）作为独立进程或资源打包分发。
- **条款要点**：
  - AGPL-3.0 具备极强的传染性。任何修改、派生、链接使用其源码的项目，在分发甚至通过网络提供服务时，必须以相同许可证公开全部对应源码。
- **代码复用结论**：
  - **严禁直接复制代码**：本项目（LLMusic）采用宽松开源许可，绝对不可直接复制、拼合 Folia 仓库中的任何源码，否则会使本项目面临 AGPL 传染风险。
  - **组件与生态借鉴**：Folia 依赖的独立第三方开源库（如 `@yakult-green-tea/qq-music-api`、`budoux`、`music-metadata` 等）具备其各自独立的宽松开源协议（MIT / Apache-2.0 / ISC），本项目可在其自身协议约束下独立引入。

## 技术栈

| 层 | 组成 | 承担职责与影响 |
| --- | --- | --- |
| **音频源与服务端** | `@yakult-green-tea/qq-music-api`<br>`@neteasecloudmusicapienhanced/api`<br>`kugoumusicapi`<br>`youtubei.js`<br>`@lox-audioserver/node-librespot` | 纯 Node.js / TypeScript 生态，统一处理 QQ 音乐、网易云、酷狗、YouTube 及 Spotify 音源；在桌面端由 Electron 主进程内嵌启动，在 Web 端走 Serverless 路由。 |
| **前端与渲染** | React 19 + Vite 8 + Zustand + Tailwind CSS v4 + Framer Motion | 核心用户界面、歌词时间轴驱动与状态管理。 |
| **视觉与着色器** | Three.js + React Three Fiber + Pixi.js (2D WebGL) + WebGPU / WGSL 着色器 | 驱动 8 款以上的全屏沉浸式动态歌词舞台（文字 PV 级排版、光晕、粒子与 3D 透视）。 |
| **文本排版与分词** | `@chenglou/pretext`<br>`budoux`<br>`opencc-js` / `pinyin-pro` / `wanakana` | CJK 自然语言换行折行（避免中日文生硬断词）、精确文本测量、拼音与罗马音转换。 |
| **音频算法与 AI** | 自研 MNN C++ 运行时 + WebGPU WGSL<br>`htdemucs-wgsl.bin`<br>`beat_this-wgsl.bin` | 本地端侧运行音频深度学习模型，实现实时人声伴奏分离与高精节拍/BPM 律动硬同步。 |
| **桌面与底层增强** | Electron 43 + Koffi (FFI) + 平台 Helper 二进制 | 提供深度系统桌面壁纸模式、Wayland 置顶窗口支持、本地 `:32109` HTTP 歌词广播服务与外部 Now Playing 协议接入。 |

## 能力清单

以下能力按 Folia 官方文档及功能模块原样归纳：

| 分组 | 能力 |
| --- | --- |
| **在线搜索与播放** | 多平台曲库统一搜索、在线播放、封面与歌词动态加载、账号二维码扫码登录与持久化 |
| **本地音乐库管理** | 本地音频目录扫描与元数据提取（music-metadata）、基于 Dexie (IndexedDB) 的本地索引安全保存 |
| **歌词匹配与格式解析** | 自动/手动在线匹配；支持 `.lrc`, `.vtt`, `.ttml`, `.qrc`, `.yrc`, `.krc` 多格式解析；支持 LDDC 增强型逐字歌词 |
| **全屏歌词舞台动画** | 浮名、流光、心象、云阶、群唱、倾诉、镜台、时计等多种沉浸式视觉模式，支持参数调节与响应式自适应 |
| **AI 主题与情绪配色** | 基于歌曲情绪与歌词内容通过 AI 生成流光背景与视觉配色方案 |
| **Now Playing 接入** | 支持接入外部播放器（如 Apple Music、Spotify 客户端）的时间轴与歌词，作为外部渲染舞台 |
| **模组系统（Folium v1.x）** | 桌面端支持安装官方认证与社区沙箱模组，扩展动画模式、控制台面板、图层与本地能力 |
| **外部生态集成** | 提供回环地址本地歌词广播接口（`GET http://127.0.0.1:32109/v1/lyric`），支持状态栏插件（Quickshell）联动 |

## 与本项目的对照

LLMusic 目前主要专注于「本地音乐管理 + QQ 音乐在线播放下载 + 沉浸式歌词页」。两者的重合主要集中在播放器基础设施与 QQ 音乐处理链路，但在视觉复杂度、音频算法与生态扩展性上存在明显分化。

### 实质重合

| 本项目能力 | 对方对应 | 关键差异（机制级） |
| --- | --- | --- |
| **本地音频元数据提取与存储** | 本地音乐支持 | **事实差异**：两者均采用 `music-metadata` 提取音频元数据。LLMusic 使用 SQLite（`better-sqlite3`）通过主进程管理关系型数据表，支持复杂的本地查询和离线持久化；Folia 使用浏览器的 IndexedDB（基于 `Dexie`），便于在 Web 端和 Electron 桌面端无缝复用存储代码。 |
| **QQ 音乐服务调用** | QQ 音乐音源接入 | **事实差异**：LLMusic 采用独立进程运行 Python FastAPI 后端，打包需携带 Python 运行时与 PyInstaller，存在跨语言调用开销与打包体积包袱；Folia 在 Electron 主进程中直接内嵌 npm 原生包 `@yakult-green-tea/qq-music-api`，全链路基于 TypeScript/Node.js 实现，无多进程协调负担。 |

### 部分重合

| 本项目能力 | 对方对应 | 差异分析 |
| --- | --- | --- |
| **歌词解析与展示** | 本地与在线歌词识别 | **事实差异**：LLMusic 仅支持常规行级 LRC 及音频内嵌文本（USLT / VorbisComment），歌词滚动以行为粒度；Folia 扩展支持 `.ttml`, `.qrc`, `.krc` 等逐字歌词格式，并在前端实现了逐字动画渲染与基于 `budoux` 的 CJK 语义断句折行。 |
| **全屏歌词沉浸页** | 全屏歌词视觉动画 | **事实差异**：LLMusic 采用 Vue 3 + CSS 3D/动画（4 种样式）+ Canvas 2D 频谱 + 黑胶唱盘；Folia 引入 Three.js、WebGPU、WGSL 自定义着色器，将歌词舞台拓展为 8 款具备深度光影参数调节的文字 PV 视觉系统，渲染复杂度不在同一量级。 |

### 无对应

LLMusic 现有的核心业务能力均已被 Folia 覆盖，但 LLMusic 保留了轻量级离线播放器无需重型 GPU 依赖的简洁特性。

### 对方独有

| 类别 | 具体能力 |
| --- | --- |
| **音源生态** | 网易云、酷狗、波点、汽水、Navidrome、YouTube Music、Spotify 聚合支持 |
| **音频与端侧 AI** | MNN 与 WebGPU 驱动的 `htdemucs` 人声分离与 `beat_this` 节拍律动同步 |
| **系统级桌面挂载** | Windows 桌面壁纸底层挂载、Linux Wayland / Hyprland 遥控浮窗规则 |
| **开放接口与集成** | 本地 `:32109` 歌词 HTTP 广播 API、Quickshell 状态栏插件、Now Playing 外部数据接入 |
| **插件化扩展** | Folium 模组系统（沙箱隔离、代码签名、在线应用市场） |

### 架构与运行形态对比

| 维度 | LLMusic 当前实现 | Folia (folia-major) 实现 |
| --- | --- | --- |
| **桌面外壳** | Electron | Electron 43 |
| **前端架构** | Vue 3 + Vite + Pinia + Tailwind CSS v4 + TS | React 19 + Vite 8 + Zustand + Tailwind CSS v4 + TS |
| **后端架构** | Python 3 + FastAPI + Uvicorn（独立子进程） | 纯 Node.js 内嵌 / Serverless（无外部语言进程） |
| **数据持久化** | SQLite (`better-sqlite3`) | IndexedDB (`Dexie`) + `electron-store` |
| **打包分发依赖** | Vite + PyInstaller + Electron Builder | Vite + Electron Builder |

## 可借鉴方向

借鉴范围严格限定于**功能产品形态、交互逻辑与通用开源库选型**。不照搬任何带有 AGPL-3.0 传染的源码，技术选型均回到独立开源库的官方文档。

| 方向 | 可行性 | 说明与依赖代价 |
| --- | --- | --- |
| **1. 收敛 QQ 音乐后端为纯 Node.js 架构** | **高** | **评估**：LLMusic 的 Python 后端主要仅提供 QQ 音乐接口。若参考 Folia 在 Electron 主进程中直接集成 `@yakult-green-tea/qq-music-api`，可彻底移除 Python 虚拟环境与 PyInstaller 打包，大幅降低应用体积（预计减包 100MB+）并减少多进程崩溃风险。<br>**依赖代价**：低（仅需在 `sys_electron` 中增加 npm 依赖，重构 IPC 接口，可废弃 `backend/` 目录）。 |
| **2. CJK 歌词自然分词断句（Budoux）** | **高** | **评估**：当前歌词在窄屏或长句换行时容易将中日文字词在中途生硬切断。引入 Google 开源的 `budoux`（Apache-2.0 许可），可在歌词渲染前插入无宽空格或零宽断点，显著提升排版优雅度。<br>**依赖代价**：极低（轻量 JS 纯文本处理库，体积仅几十 KB，无运行时副作用）。 |
| **3. 引入逐字歌词高精渲染机制** | **中** | **评估**：目前 LLMusic 仅支持整行切换。可参考其对 TTML / QRC 逐字时间戳的解析模型，在前端歌词渲染器中引入行内平滑逐字推进动画。<br>**依赖代价**：中（需增加逐字时间轴状态机与对应样式，但不需重构底层播放架构）。 |
| **4. 开放回环 HTTP 歌词广播接口** | **高** | **评估**：在 Electron 主进程中以轻量 Node `http` 服务监听 `127.0.0.1:32109`（或配置端口），对外广播当前播放歌词 JSON，使第三方桌面插件（如任务栏、MenuBar 或其他小组件）能够轻松集成 LLMusic。<br>**依赖代价**：极低（直接使用 Node.js 内置 `http` 模块，无需引入任何外部 npm 包）。 |

### 不建议照搬的特性

1. **WebGPU / MNN 深度学习模型（人声分离与节拍检测）**：
   - 依赖特定的本地 C++ 原生运行库（MNN）与庞大的 `.bin` 权重文件，对用户显卡驱动和系统环境要求极其严苛，排障与跨平台打包成本极高，违背 LLMusic 定位轻巧本地播放器的初衷。
2. **Three.js / 3D WGSL 着色器管线**：
   - Folia 视觉动效高度依赖其定制着色器且受 AGPL 协议约束；LLMusic 的技术栈为 Vue 3，更适合在现有 CSS / Canvas 2D 基础上做微调与性能优化，盲目引入 3D 渲染会大幅增加发热与内存开销。

## 信息来源

- **官方文档站**：
  - [Folia Guide 官方使用指南](https://folia-site.cielaniska.top/guide/)
  - [技术与开发说明 (docs/technical.md)](https://github.com/chthollyphile/folia-major/blob/main/docs/technical.md)
  - [本地歌词接口说明 (docs/lyric-api.md)](https://github.com/chthollyphile/folia-major/blob/main/docs/lyric-api.md)
  - [模组系统 Folium 规范 (mods/README.md)](https://github.com/chthollyphile/folia-major/blob/main/mods/README.md)
- **代码仓库与许可证**：
  - 仓库地址：`https://github.com/chthollyphile/folia-major`
  - 许可证文件：`https://raw.githubusercontent.com/chthollyphile/folia-major/main/LICENSE`（AGPL-3.0）
  - 依赖配置：`https://raw.githubusercontent.com/chthollyphile/folia-major/main/package.json`
- **版本快照来源**：
  - GitHub Releases：`Realeco v0.7.25`（2025-05 核实）
- **本项目侧核对依据**：
  - 架构概述与包配置：`README.md`、`package.json`
  - 歌词解析与状态：`sys_vue/src/store/lyrics.ts`、`sys_electron/utils/lyrics.ts`
  - 歌词渲染界面：`sys_vue/src/components/pages/LyricPage.vue`
  - 本地存储与主进程架构：`sys_electron/main.ts`、`doc/项目结构文档.md`
