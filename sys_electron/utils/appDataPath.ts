import fs from "fs"
import os from "os"
import path from "path"

const APP_DATA_DIR_NAME = "LLMusic"

// 首次切换到便携目录时需要搬运的用户数据，不含 Chromium 缓存
const LEGACY_ENTRIES = [
	"credential",
	"logs",
	"llmusic.db",
	"llmusic.db-shm",
	"llmusic.db-wal",
	".updaterId",
]

type ResolveAppDataOptions = {
	isPackaged: boolean
	repoRoot: string
	exePath: string
}

/**
 * 系统默认数据目录，仅作为旧数据来源与不可写时的回退位置。
 */
function getSystemDataPath(
	platform: NodeJS.Platform = process.platform,
	env: NodeJS.ProcessEnv = process.env,
	homeDir: string = os.homedir()
): string {
	if (platform === "darwin") {
		return path.join(homeDir, "Library", "Application Support", APP_DATA_DIR_NAME)
	}

	if (platform === "win32") {
		return path.join(env.APPDATA || path.join(homeDir, "AppData", "Roaming"), APP_DATA_DIR_NAME)
	}

	return path.join(env.XDG_CONFIG_HOME || path.join(homeDir, ".config"), APP_DATA_DIR_NAME)
}

/**
 * 打包态数据目录：程序目录下的 data/；macOS 取 .app 同级目录。
 */
function getPortableDataPath(platform: NodeJS.Platform, exePath: string): string {
	const exeDir = path.dirname(exePath)
	const programDir = platform === "darwin" ? path.resolve(exeDir, "..", "..", "..") : exeDir
	return path.join(programDir, "data")
}

/**
 * 确保目录存在且可写：创建后试写并删除探针文件。
 */
function isWritableDirectory(dir: string): boolean {
	try {
		fs.mkdirSync(dir, { recursive: true })
		const probe = path.join(dir, `.write-probe-${process.pid}`)
		fs.writeFileSync(probe, "")
		fs.unlinkSync(probe)
		return true
	} catch {
		return false
	}
}

/**
 * 把旧系统目录中的用户数据复制到新目录，已存在的项不覆盖，旧目录保留。
 */
function migrateLegacyData(from: string, to: string): void {
	try {
		if (!fs.existsSync(from)) return
		for (const entry of LEGACY_ENTRIES) {
			const source = path.join(from, entry)
			if (!fs.existsSync(source)) continue
			fs.cpSync(source, path.join(to, entry), { recursive: true, force: false, errorOnExist: false })
		}
	} catch (error) {
		console.warn(`[AppData] 旧数据迁移失败: ${error instanceof Error ? error.message : String(error)}`)
	}
}

/**
 * 解析运行数据目录：
 * - 开发态：仓库根 .dev-data
 * - 打包态：程序目录 data/（macOS 为 .app 同级）
 * 目录不可写时回退系统默认目录；新目录首次创建时复制一次旧数据。
 */
function resolveAppDataPath({ isPackaged, repoRoot, exePath }: ResolveAppDataOptions): string {
	const target = isPackaged ? getPortableDataPath(process.platform, exePath) : path.join(repoRoot, ".dev-data")
	const targetExisted = fs.existsSync(target)

	if (isWritableDirectory(target)) {
		if (!targetExisted) {
			migrateLegacyData(getSystemDataPath(), target)
		}
		return target
	}

	const fallback = getSystemDataPath()
	console.warn(`[AppData] 数据目录不可写，回退系统目录: ${fallback}`)
	isWritableDirectory(fallback)
	return fallback
}

export { APP_DATA_DIR_NAME, getSystemDataPath, getPortableDataPath, resolveAppDataPath }
