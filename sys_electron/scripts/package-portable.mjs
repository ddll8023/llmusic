/**
 * 便携出包入口：按当前主机产出一份免安装 zip（Windows 解压即程序文件夹，macOS 顶层为 .app）。
 *
 * 只做参数解析、前置校验、环境准备与进程转发，不改变打包内容；镜像只在同名环境变量为空时兜底，
 * 已显式设置的值（换镜像站或复用离线缓存）不被覆盖。
 * 平台与架构在这里校验，与主机不一致时直接失败，不产出一个看似成功却不可用的包：
 * 后端是 PyInstaller 产物、better-sqlite3 也没有跨平台的预构建，跨平台出包拿不到可用的二进制。
 * Windows 只有 x64；macOS 由 PyInstaller 与 better-sqlite3 按主机架构编译，因此两种架构各自出包。
 * 注意：@electron/rebuild 的 Electron 头文件地址是固定默认值（electronjs.org），
 * 不读 ELECTRON_MIRROR，因此下面的镜像兜底不会影响原生模块的源码编译。
 */
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const repoRoot = resolve(packageDir, "..")
const releaseDir = resolve(repoRoot, "release")

/**
 * 各平台的出包参数与可出架构。
 * Windows 只有 x64；macOS 的 arm64 与 x64 各自对应一台同架构主机，由 host 决定本次出哪一份。
 */
const platforms = {
	win32: { argument: "--win", name: "Windows", archs: ["x64"] },
	darwin: { argument: "--mac", name: "macOS", archs: ["arm64", "x64"] }
}

/** 前置产物校验：缺任何一项都停下，不打出缺后端或空前端的包。 */
function assertPreflightArtifacts(platform, arch) {
	const backendBinary = resolve(repoRoot, "backend", "dist", "backend", platform.argument === "--win" ? "backend.exe" : "backend")
	if (!existsSync(backendBinary) || statSync(backendBinary).size === 0) {
		throw new Error(`缺少后端可执行文件：${backendBinary}；请先运行 npm run build:backend。`)
	}

	const frontendIndex = resolve(repoRoot, "sys_vue", "dist", "index.html")
	if (!existsSync(frontendIndex)) {
		throw new Error(`缺少前端构建产物：${frontendIndex}；请先运行 npm run build。`)
	}

	const sqliteModule = resolve(packageDir, "node_modules", "better-sqlite3", "build", "Release", "better_sqlite3.node")
	if (!existsSync(sqliteModule)) {
		throw new Error(
			`未找到编译好的 better_sqlite3.node（${arch}）；请先在 ${platform.name} 主机上运行 npm --prefix sys_electron install。`
		)
	}

	const icon = resolve(packageDir, "build", platform.argument === "--win" ? "icon.ico" : "icon.icns")
	if (!existsSync(icon)) {
		throw new Error(`缺少应用图标：${icon}`)
	}
}

/** 入口由 electron-builder 自身声明，不假定 bin 目录结构与平台后缀 */
function resolveBuilderEntry() {
	const manifestFile = resolve(packageDir, "node_modules", "electron-builder", "package.json")
	let manifest
	try {
		manifest = JSON.parse(readFileSync(manifestFile, "utf8"))
	} catch {
		throw new Error("未安装 electron-builder；请先在项目根目录执行 npm install。")
	}
	const declared = typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.["electron-builder"]
	if (typeof declared !== "string") throw new Error("electron-builder 未声明可执行入口。")
	return resolve(packageDir, "node_modules", "electron-builder", declared)
}

/** 平台参数缺省取当前主机；显式指定时必须是本机能出的平台 */
function resolvePlatform() {
	const requested = process.argv.slice(2).filter((value) => value === "--win" || value === "--mac")
	if (requested.length > 1) throw new Error("一次只能指定一个平台参数：--win 或 --mac。")

	const host = platforms[process.platform]
	if (requested.length === 0) {
		if (!host) throw new Error(`当前平台 ${process.platform} 不在支持的出包平台内。`)
		return host
	}

	const target = Object.values(platforms).find((platform) => platform.argument === requested[0])
	if (!host || target.argument !== host.argument) {
		throw new Error(`只能在本机产出本机平台的包：请在 ${target.name} 主机上执行 ${requested[0]}。`)
	}
	return target
}

const platform = resolvePlatform()
if (!platform.archs.includes(process.arch)) {
	throw new Error(
		`${platform.name} 包只能在 ${platform.archs.join(" / ")} 主机上产出，当前主机架构为 ${process.arch}。`
	)
}
const arch = process.arch

assertPreflightArtifacts(platform, arch)

// 只清理上次的构建产物，避免旧的安装器或其它架构包混进 release/ 一起分发；
// data/ 是便携数据目录（含数据库、凭证、日志），与其余未知文件一并原位保留，不随出包删除。
const buildOutputNames = ["mac", "mac-arm64", "mac-universal", "win-unpacked", "win-ia32-unpacked", "builder-debug.yml", "builder-effective-config.yaml"]
for (const name of readdirSync(releaseDir)) {
	if (buildOutputNames.includes(name) || name.endsWith(".zip") || name.endsWith(".blockmap")) {
		rmSync(resolve(releaseDir, name), { recursive: true, force: true })
	}
}

const env = { ...process.env }

// sys_electron/.npmrc 的 electron_mirror 只适用于 Electron 下载；
// electron-builder 还会下载 zip 工具链等通用工具，不能复用该镜像地址。
for (const key of [
	"npm_config_electron_mirror",
	"NPM_CONFIG_ELECTRON_MIRROR",
	"npm_package_config_electron_mirror",
	"npm_package_config_electronMirror",
	"ELECTRON_MIRROR"
]) {
	delete env[key]
}

// 镜像只作兜底：electron-builder 自身的工具链下载在空值时走镜像站。
const builderMirror = "https://npmmirror.com/mirrors/electron-builder-binaries/"
if (!env.ELECTRON_BUILDER_BINARIES_MIRROR) env.ELECTRON_BUILDER_BINARIES_MIRROR = builderMirror
if (!env.npm_config_electron_builder_binaries_mirror) {
	env.npm_config_electron_builder_binaries_mirror = builderMirror
}

const result = spawnSync(
	process.execPath,
	[resolveBuilderEntry(), platform.argument, `--${arch}`, "--publish", "never"],
	{ cwd: packageDir, env, stdio: "inherit" }
)
if (result.error) throw result.error
if (result.status !== 0) process.exit(result.status ?? 1)

// macOS 的 zip target 会固定生成差分更新元数据（*.zip.blockmap），与应用内是否启用自动更新无关；
// 自动更新已下线，出包后清掉，避免无用资产随 release/ 一起分发。
for (const name of readdirSync(releaseDir)) {
	if (name.endsWith(".blockmap")) rmSync(resolve(releaseDir, name), { force: true })
}

console.log(`便携产物已生成：${releaseDir}`)
