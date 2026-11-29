/**
 * 私人FM Store
 * 职责：维护私人FM 会话（歌曲档案、最近去重、取流页码），按批拉取雷达推荐并追加到播放队列。
 * 边界：播放状态归 player store，本 store 不直接操作 Toast 或 DOM。
 */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { getFmTracks, addSongToPlaylist, dislikeFmSong, type FmSong } from '@/api/qqmusic'
import { useAuthStore } from './auth'
import { usePlayerStore, type OnlineSongInfo } from './player'
import { useQqmusicStore } from './qqmusic'

/** “我喜欢的音乐”固定目录 ID */
export const FAVORITE_DIRID = 201
/** 最近出现过的歌曲去重窗口（首） */
const RECENT_LIMIT = 30
/** 队列剩余不足该数量时触发续流 */
const BUFFER_THRESHOLD = 2

export const useFmStore = defineStore('fm', () => {
	/** 本次会话内出现过的歌曲档案，供收藏/不喜欢取 songId 与 songType */
	const sessionSongs = ref(new Map<string, FmSong>())
	/** 最近出现过的歌曲 MID，用于跨批次去重 */
	const recentMids = ref<string[]>([])
	/** 当前取流页码，随续流递增；雷达流耗尽时回绕到第 1 页重新生成 */
	const nextPage = ref(1)
	const starting = ref(false)
	const loadingMore = ref(false)
	const errorMsg = ref('')
	/** 是否已由私人FM 拉过流，用于判断进入页面时是否复用当前播放 */
	const started = ref(false)

	const currentSong = computed<FmSong | null>(() => {
		const player = usePlayerStore()
		return sessionSongs.value.get(player.onlineSongMid) || null
	})

	function toQueueItem(song: FmSong): OnlineSongInfo {
		return {
			songMid: song.songMid,
			songName: song.songName,
			singer: song.singer,
			coverUrl: song.album?.albumCoverUrl || '',
		}
	}

	function remember(mids: string[]) {
		recentMids.value = [...recentMids.value, ...mids].slice(-RECENT_LIMIT)
	}

	/** 取流成功后推进页码；雷达流耗尽时回绕到第 1 页，服务端不缓存批次，回绕后内容重新生成 */
	function advanceCursor(hasMore: boolean) {
		nextPage.value = hasMore ? nextPage.value + 1 : 1
	}

	/** 过滤最近出现过的歌曲与批次内重复项 */
	function takeFresh(songs: FmSong[]): FmSong[] {
		const seen = new Set(recentMids.value)
		const fresh: FmSong[] = []
		for (const song of songs) {
			if (!song.songMid || seen.has(song.songMid)) continue
			seen.add(song.songMid)
			fresh.push(song)
		}
		return fresh
	}

	/** 开始或重新开始私人FM：拉首批并整体替换在线队列 */
	async function startSession(): Promise<boolean> {
		if (starting.value) return false

		const auth = useAuthStore()
		if (!auth.isLoggedIn) {
			errorMsg.value = '请先登录 QQ 音乐'
			return false
		}

		starting.value = true
		errorMsg.value = ''

		try {
			const res = await getFmTracks(1)
			advanceCursor(res.data.hasMore)
			const fresh = takeFresh(res.data.result || [])
			if (fresh.length === 0) {
				errorMsg.value = '暂无推荐歌曲，请稍后重试'
				return false
			}

			const player = usePlayerStore()
			const queue = fresh.map(toQueueItem)
			const played = await player.playOnlineSong(queue[0], { queue, startIndex: 0 })
			if (!played) {
				errorMsg.value = player.playbackError || '播放失败'
				return false
			}

			sessionSongs.value = new Map(fresh.map((song) => [song.songMid, song]))
			started.value = true
			remember(fresh.map((song) => song.songMid))
			return true
		} catch (e) {
			errorMsg.value = e instanceof Error ? e.message : '获取推荐失败'
			return false
		} finally {
			starting.value = false
		}
	}

	/** 队列剩余不足时拉取下一批并追加；当前播放不属于 FM 会话时跳过 */
	async function ensureBuffer() {
		if (!started.value || loadingMore.value) return

		const player = usePlayerStore()
		if (!player.isOnlineSong || !sessionSongs.value.has(player.onlineSongMid)) return

		const remaining = player.onlinePlayQueue.length - player.onlinePlayIndex - 1
		if (remaining > BUFFER_THRESHOLD) return

		loadingMore.value = true
		try {
			const res = await getFmTracks(nextPage.value)
			advanceCursor(res.data.hasMore)
			const fresh = takeFresh(res.data.result || [])
			if (fresh.length === 0) return

			fresh.forEach((song) => sessionSongs.value.set(song.songMid, song))
			player.appendOnlineQueue(fresh.map(toQueueItem))
			remember(fresh.map((song) => song.songMid))
		} catch (e) {
			console.error('私人FM 续流失败:', e)
		} finally {
			loadingMore.value = false
		}
	}

	/** 收藏当前歌曲到指定歌单；“我喜欢的音乐”传 playlistId=201、tid=0 */
	async function saveCurrentToPlaylist(playlistId: number, tid: number): Promise<void> {
		const song = currentSong.value
		if (!song) return

		await addSongToPlaylist(playlistId, tid, song.songId, song.songType)

		// 收藏写入远端后使目标歌单缓存失效，避免继续展示旧曲目
		const qqmusicStore = useQqmusicStore()
		const cachePlaylistId = playlistId === FAVORITE_DIRID ? qqmusicStore.likedPlaylistId : tid
		if (cachePlaylistId) await qqmusicStore.invalidatePlaylistCache(cachePlaylistId)
	}

	async function dislikeCurrent(): Promise<void> {
		const song = currentSong.value
		if (!song) return

		await dislikeFmSong(song.songId)
		await usePlayerStore().playNext()
	}

	return {
		sessionSongs,
		recentMids,
		starting,
		loadingMore,
		errorMsg,
		started,
		currentSong,
		startSession,
		ensureBuffer,
		saveCurrentToPlaylist,
		dislikeCurrent,
	}
})
