/**
 * 播放期间系统活动断言
 *
 * macOS 在窗口不可见时允许 App Nap 对整个应用降频，导致播放数据供给不足而出现卡顿；
 * 播放期间持有 prevent-app-suspension，暂停、停止或应用退出时释放。
 */
import { powerSaveBlocker } from "electron"
import { CHANNELS } from "../../constants/ipcChannels"
import type { IpcHandlerModule } from "../../types"

let blockerId: number | null = null

/**
 * 按播放状态持有或释放系统活动断言（幂等）
 */
function setPlaybackActive(active: boolean): void {
	if (active) {
		if (blockerId === null || !powerSaveBlocker.isStarted(blockerId)) {
			blockerId = powerSaveBlocker.start("prevent-app-suspension")
		}
		return
	}
	releaseBlocker()
}

/**
 * 释放系统活动断言
 */
function releaseBlocker(): void {
	if (blockerId !== null && powerSaveBlocker.isStarted(blockerId)) {
		powerSaveBlocker.stop(blockerId)
	}
	blockerId = null
}

function createPlaybackPowerHandlers(): IpcHandlerModule {
	return {
		handlers: [
			{
				channel: CHANNELS.PLAYBACK_SET_ACTIVE,
				handler: async (_event: Electron.IpcMainInvokeEvent, active: boolean) => {
					setPlaybackActive(!!active)
					return { success: true }
				},
			},
		],
		cleanup: releaseBlocker,
	}
}

export { createPlaybackPowerHandlers }
