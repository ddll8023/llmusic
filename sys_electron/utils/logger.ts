/**
 * 文件日志模块：劫持 console 输出落盘，补齐打包态下 Electron 侧无可查日志的缺口。
 * - 写入 <userData>/logs/electron-main.log，跨天滚动为 electron-main-<日期>.log
 * - 安装时与每日定时清理超过保留期的日志文件
 * - 写入与清理失败均静默降级为仅控制台输出，不影响应用运行
 */
import fs from "fs"
import path from "path"
import { app } from "electron"

// 日志保留天数上限
const LOG_RETENTION_DAYS = 7
// 清理间隔：24 小时
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000
// 当前日志文件名与滚动文件前缀
const CURRENT_LOG_NAME = "electron-main.log"
const ROTATED_LOG_PREFIX = "electron-main-"

// 原始 console 方法：劫持后转发用，只保存一次
const originalConsole = {
	log: console.log,
	info: console.info,
	warn: console.warn,
	error: console.error,
}

// 当前写入日期（YYYY-MM-DD），跨天首次写入时触发滚动改名
let currentLogDate = ""
let installed = false

/**
 * 解析日志目录：每次写入时实时取 userData，兼容打包态数据目录重定向。
 */
function getLogDir(): string {
	return path.join(app.getPath("userData"), "logs")
}

/**
 * 格式化日期为 YYYY-MM-DD。
 */
function formatDate(date: Date): string {
	const pad = (n: number): string => String(n).padStart(2, "0")
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * 格式化时间戳为 YYYY-MM-DD HH:mm:ss。
 */
function formatTimestamp(date: Date): string {
	const pad = (n: number): string => String(n).padStart(2, "0")
	return `${formatDate(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/**
 * 把参数序列化为单行文本：多参数空格拼接，Error 保留堆栈。
 */
function formatArgs(args: unknown[]): string {
	return args
		.map((arg) => {
			if (arg instanceof Error) {
				return arg.stack || `${arg.name}: ${arg.message}`
			}
			if (typeof arg === "string") {
				return arg
			}
			try {
				return JSON.stringify(arg) ?? String(arg)
			} catch {
				return String(arg)
			}
		})
		.join(" ")
}

/**
 * 跨天滚动：把当前文件改名带上前一日日期。
 */
function rotateIfNeeded(logDir: string, today: string): void {
	if (!currentLogDate || currentLogDate === today) {
		return
	}

	const currentPath = path.join(logDir, CURRENT_LOG_NAME)
	const rotatedPath = path.join(logDir, `${ROTATED_LOG_PREFIX}${currentLogDate}.log`)
	try {
		if (fs.existsSync(currentPath)) {
			// 同名滚动文件已存在时直接覆盖，避免改名失败阻塞后续写入
			fs.renameSync(currentPath, rotatedPath)
		}
	} catch {
		// 改名失败时新内容继续追加到当前文件，留待下次滚动
	}
	currentLogDate = today
}

/**
 * 清理超过保留期的日志文件：滚动文件按文件名日期判断，当前文件按修改时间兜底。
 */
function cleanupOldLogs(): void {
	const logDir = getLogDir()
	if (!fs.existsSync(logDir)) {
		return
	}

	const cutoff = Date.now() - LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000
	let entries: string[]
	try {
		entries = fs.readdirSync(logDir)
	} catch {
		return
	}

	for (const entry of entries) {
		const isRotated = entry.startsWith(ROTATED_LOG_PREFIX) && entry.endsWith(".log")
		const isCurrent = entry === CURRENT_LOG_NAME
		if (!isRotated && !isCurrent) {
			continue
		}

		try {
			const fullPath = path.join(logDir, entry)
			let expired = fs.statSync(fullPath).mtimeMs < cutoff

			// 滚动文件优先按文件名日期判断，文件名非法时沿用修改时间
			if (isRotated) {
				const dateText = entry.slice(ROTATED_LOG_PREFIX.length, -".log".length)
				if (/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
					expired = new Date(`${dateText}T00:00:00`).getTime() < cutoff
				}
			}

			if (expired) {
				fs.unlinkSync(fullPath)
			}
		} catch {
			// 单个文件读取或删除失败留待下次清理
		}
	}
}

/**
 * 追加一行日志；失败静默，不递归触发 console。
 */
function appendLogLine(level: string, args: unknown[]): void {
	try {
		const logDir = getLogDir()
		fs.mkdirSync(logDir, { recursive: true })

		const now = new Date()
		const today = formatDate(now)
		rotateIfNeeded(logDir, today)
		if (!currentLogDate) {
			currentLogDate = today
		}

		const line = `[${formatTimestamp(now)}] [${level}] ${formatArgs(args)}\n`
		fs.appendFileSync(path.join(logDir, CURRENT_LOG_NAME), line)
	} catch {
		// 写文件失败时仅保留控制台输出
	}
}

/**
 * 安装文件日志：劫持 console.log/info/warn/error，先落盘再转发原输出。
 * 须在主进程模块加载早期调用，保证全局异常兜底输出也落盘。
 */
function installFileLogger(): void {
	if (installed) {
		return
	}
	installed = true

	console.log = (...args: unknown[]) => {
		appendLogLine("INFO", args)
		originalConsole.log(...args)
	}
	console.info = (...args: unknown[]) => {
		appendLogLine("INFO", args)
		originalConsole.info(...args)
	}
	console.warn = (...args: unknown[]) => {
		appendLogLine("WARN", args)
		originalConsole.warn(...args)
	}
	console.error = (...args: unknown[]) => {
		appendLogLine("ERROR", args)
		originalConsole.error(...args)
	}

	cleanupOldLogs()
	// unref 保证清理定时器不阻止应用退出
	setInterval(cleanupOldLogs, CLEANUP_INTERVAL_MS).unref()
}

export { installFileLogger }
