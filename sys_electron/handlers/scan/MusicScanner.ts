/**
 * 音乐扫描模块 - 负责扫描本地音乐文件并解析元数据
 */
import fssync from "fs"
import path from "path"
import { Worker } from "worker_threads"
import {
	addSongs,
	getLibraryById,
	getSongsByLibrary,
	removeSongsByPaths,
	waitForStartupSongValidation,
} from "../data/Database"
import type { ProgressCallback, ScanProgress } from "../../types"

/** 扫描失败文件记录（由 worker 收集并透传） */
export interface FailedFile {
	path: string
	reason: string
}

/**
 * 扫描状态管理
 * generation：每次扫描自增，延迟 timer 回调必须校验 generation 匹配，防止误杀后续新扫描的 worker
 */
const scanState = {
	cancelRequested: false,
	currentWorker: null as Worker | null,
	timeoutTimer: null as ReturnType<typeof setTimeout> | null,
	generation: 0,
	SCAN_TIMEOUT: 3600000,

	reset(): void {
		this.cancelRequested = false
		this.currentWorker = null
		this.clearTimeoutTimer()
	},

	setTimeoutTimer(onTimeout: () => void): void {
		this.clearTimeoutTimer()
		this.timeoutTimer = setTimeout(() => {
			console.warn("扫描操作超时，自动取消")
			onTimeout()
		}, this.SCAN_TIMEOUT)
	},

	clearTimeoutTimer(): void {
		if (this.timeoutTimer) {
			clearTimeout(this.timeoutTimer)
			this.timeoutTimer = null
		}
	},
}

/**
 * 安全终止工作线程：先发取消消息，等待宽限期后强制 terminate
 * 只 terminate 传入的实例，绝不通过 scanState.currentWorker 间接取（宽限期内可能已是新 worker）
 */
async function safeTerminateWorker(worker: Worker | null, timeout = 1000): Promise<void> {
	if (!worker) return

	try {
		worker.postMessage({ type: "cancel" })

		await new Promise((resolve) => setTimeout(resolve, timeout))

		await worker.terminate()
	} catch (error) {
		console.error("终止工作线程时出错:", error)
	}
}

interface WorkerMessage {
	type: string
	data?: Record<string, unknown>
}

/**
 * 扫描音乐文件
 */
async function scanMusic(
	libraryId: string,
	forceReparse = false,
	progressCallback: ProgressCallback = () => {}
): Promise<{
	success: boolean
	canceled?: boolean
	count?: number
	failedCount?: number
	removedCount?: number
	error?: string
}> {
	if (!libraryId || typeof libraryId !== "string") {
		throw new Error("必须提供有效的音乐库ID")
	}

	return new Promise(async (resolve, reject) => {
		try {
			const library = await getLibraryById(libraryId)
			if (!library) {
				return reject(new Error(`未找到ID为 ${libraryId} 的音乐库`))
			}

			const dirPath = library.path
			if (!dirPath || !fssync.existsSync(dirPath)) {
				return reject(new Error(`音乐库路径 "${dirPath}" 不存在或无法访问`))
			}

			// 启动文件校验完成前不允许开始扫描，避免校验快照覆盖扫描结果。
			await waitForStartupSongValidation()

			await cancelCurrentScan()

			scanState.reset()
			const generation = ++scanState.generation

			scanState.setTimeoutTimer(() => {
				if (scanState.generation !== generation) return
				cancelScan()
				reject(new Error("扫描操作超时"))
			})

			// 统一 upsert：始终把库中已有 {filePath → {id, modifiedAt}} 传给 worker。
			// 普通扫描跳过 mtime 未变化文件；forceReparse 强制重新解析，
			// 两种模式都不预先清空记录，扫描失败/取消时现有数据保持完整。
			// 磁盘上已消失的文件由 worker 上报 missingPaths，成功且完整扫描后差量清理。
			const existingSongs = await getSongsByLibrary(libraryId)
			const existingFiles: Record<string, { id: string; modifiedAt: number | null }> = {}
			for (const song of existingSongs) {
				if (song.filePath) {
					existingFiles[song.filePath] = {
						id: song.id,
						modifiedAt: song.modifiedAt ?? null,
					}
				}
			}

			progressCallback({
				phase: "prepare",
				message: "正在准备开始扫描...",
				processed: 0,
				total: 0,
			})

			scanState.currentWorker = new Worker(path.join(__dirname, "ScannerWorker.js"), {
				workerData: { existingFiles, forceReparse },
			})

			const worker = scanState.currentWorker

			worker.on("message", handleWorkerMessage(libraryId, forceReparse, generation, progressCallback, resolve, reject))

			worker.on("error", (error: Error) => {
				if (scanState.generation !== generation) return
				const errorMessage = `扫描工作线程发生严重错误: ${error.message}`
				progressCallback({
					phase: "error",
					message: errorMessage,
				})

				scanState.clearTimeoutTimer()
				scanState.currentWorker = null
				reject(error)
			})

			worker.on("exit", (code: number) => {
				if (scanState.generation !== generation) return
				if (code !== 0 && !scanState.cancelRequested) {
					const errorMessage = `工作线程以退出码 ${code} 异常退出`
					progressCallback({
						phase: "error",
						message: errorMessage,
					})

					scanState.clearTimeoutTimer()
					scanState.currentWorker = null
					reject(new Error(errorMessage))
				} else if (scanState.cancelRequested) {
					console.log("工作线程已成功取消并退出。")
					scanState.currentWorker = null
				}
			})

			worker.postMessage({
				type: "start",
				libraryId,
				dirPath,
			})

			progressCallback({
				phase: "start",
				message: `开始扫描音乐库: ${library.name || dirPath}`,
				processed: 0,
				total: 0,
			})
		} catch (error) {
			scanState.clearTimeoutTimer()
			scanState.currentWorker = null
			reject(error)
		}
	})
}

function handleWorkerMessage(
	libraryId: string,
	forceReparse: boolean,
	generation: number,
	progressCallback: ProgressCallback,
	resolve: (value: {
		success: boolean
		canceled?: boolean
		count?: number
		failedCount?: number
		removedCount?: number
	}) => void,
	reject: (reason: Error) => void
): (message: WorkerMessage) => Promise<void> {
	return async (message: WorkerMessage) => {
		// 旧 worker 的滞后消息一律忽略
		if (scanState.generation !== generation) return

		if (scanState.cancelRequested) {
			const worker = scanState.currentWorker
			if (worker) {
				await safeTerminateWorker(worker)
				if (scanState.generation === generation) {
					scanState.currentWorker = null
				}
			}
			scanState.clearTimeoutTimer()
			resolve({ success: false, canceled: true })
			return
		}

		switch (message.type) {
			case "progress":
				progressCallback(message.data as unknown as ScanProgress)
				break

			case "complete":
				await handleScanComplete(
					libraryId,
					forceReparse,
					message.data as {
						songs?: unknown[]
						failedFiles?: FailedFile[]
						skippedCount?: number
						missingPaths?: string[]
						scanIncomplete?: boolean
					},
					progressCallback,
					resolve,
					reject
				)
				break

			case "error": {
				const errorMessage = `扫描工作线程报告错误: ${(message.data as { message?: string })?.message}`
				progressCallback({
					phase: "error",
					message: errorMessage,
				})

				scanState.clearTimeoutTimer()
				scanState.currentWorker = null
				reject(new Error(errorMessage))
				break
			}

			default:
				console.warn(`收到未知类型的工作线程消息: ${message.type}`)
		}
	}
}

async function handleScanComplete(
	libraryId: string,
	forceReparse: boolean,
	data: {
		songs?: unknown[]
		failedFiles?: FailedFile[]
		skippedCount?: number
		missingPaths?: string[]
		scanIncomplete?: boolean
	},
	progressCallback: ProgressCallback,
	resolve: (value: { success: boolean; count?: number; failedCount?: number; removedCount?: number }) => void,
	reject: (reason: Error) => void
): Promise<void> {
	const songs = data?.songs
	const failedFiles = Array.isArray(data?.failedFiles) ? data.failedFiles : []
	const skippedCount = data?.skippedCount ?? 0
	const missingPaths = Array.isArray(data?.missingPaths)
		? (data!.missingPaths as string[]).filter((p): p is string => typeof p === "string")
		: []
	const scanIncomplete = data?.scanIncomplete === true

	if (!Array.isArray(songs)) {
		const errorMessage = "扫描结果无效: 未返回歌曲数组"
		progressCallback({ phase: "error", message: errorMessage })

		scanState.clearTimeoutTimer()
		scanState.currentWorker = null
		reject(new Error(errorMessage))
		return
	}

	progressCallback({
		phase: "saving_to_db",
		message: `正在保存 ${songs.length} 首歌曲到数据库...`,
		processed: 0,
		total: songs.length,
	})

	try {
		await addSongs(
			songs as Parameters<typeof addSongs>[0],
			({ processed, total }) => {
				progressCallback({
					phase: "saving_to_db",
					message: `正在保存到数据库... ${processed}/${total}`,
					processed,
					total,
				})
			},
			forceReparse
		)

		// 只有完整遍历目录后，missingPaths 才能作为删除依据。
		// 任一子目录读取失败都跳过清理，避免把不可访问文件误判为已删除。
		let removedCount = 0
		if (!scanIncomplete && missingPaths.length > 0) {
			try {
				removedCount = await removeSongsByPaths(libraryId, missingPaths)
			} catch (cleanupError) {
				console.error("清理消失文件记录失败（不影响本次扫描结果）:", cleanupError)
			}
		}

		progressCallback({
			phase: "complete",
			message:
				`扫描完成，新增/更新 ${songs.length} 首歌曲` +
				(skippedCount > 0 ? `，跳过 ${skippedCount} 个未变更文件` : "") +
				(failedFiles.length > 0 ? `，${failedFiles.length} 个文件失败` : "") +
				(removedCount > 0 ? `，移除 ${removedCount} 条失效记录` : "") +
				(scanIncomplete ? "，部分目录无法读取，未清理失效记录" : ""),
			processed: songs.length,
			total: songs.length,
			skippedCount,
			failedCount: failedFiles.length,
			failedFiles,
			removedCount,
		})

		scanState.clearTimeoutTimer()
		scanState.currentWorker = null
		resolve({
			success: true,
			count: songs.length,
			failedCount: failedFiles.length,
			removedCount,
		})
	} catch (error) {
		const err = error as Error
		const errorMessage = `添加歌曲到数据库时出错: ${err.message}`
		progressCallback({ phase: "error", message: errorMessage })

		scanState.clearTimeoutTimer()
		scanState.currentWorker = null
		reject(new Error(errorMessage))
	}
}

function cancelScan(): boolean {
	if (!scanState.currentWorker) {
		console.log("没有正在进行的扫描任务可以取消。")
		return false
	}

	console.log("请求取消扫描...")
	scanState.cancelRequested = true
	scanState.currentWorker.postMessage({ type: "cancel" })

	const generation = scanState.generation
	const workerAtCancel = scanState.currentWorker
	setTimeout(async () => {
		// generation 校验：若期间已启动新扫描，绝不能操作 scanState / 终止新 worker
		if (scanState.generation !== generation) return
		if (scanState.currentWorker && scanState.cancelRequested) {
			await safeTerminateWorker(workerAtCancel)
			if (scanState.generation === generation) {
				scanState.currentWorker = null
			}
			console.log("已强制终止扫描工作线程")
		}
	}, 3000)

	return true
}

async function cancelCurrentScan(): Promise<void> {
	if (scanState.currentWorker) {
		console.log("发现正在进行的扫描任务，正在取消...")
		cancelScan()
		await new Promise((resolve) => setTimeout(resolve, 1500))
	}
}

/**
 * 立即终止当前扫描 worker（应用退出/IPC 卸载时调用，幂等）
 */
async function terminateScan(): Promise<void> {
	scanState.clearTimeoutTimer()
	const worker = scanState.currentWorker
	if (!worker) return
	scanState.cancelRequested = true
	scanState.currentWorker = null
	try {
		await worker.terminate()
		console.log("扫描工作线程已终止（退出清理）")
	} catch (error) {
		console.error("退出清理时终止扫描工作线程失败:", error)
	}
}

export { scanMusic, cancelScan, terminateScan }
