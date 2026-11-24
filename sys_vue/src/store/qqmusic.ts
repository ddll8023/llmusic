import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getUserPlaylists, getUserLikedSongs, getPlaylistSongsAll, getPlaylistSongs, getSongUrls } from '@/api/qqmusic'
import { useDownloadManager } from '@/composables/useDownloadManager'
import { useAuthStore } from './auth'
import type { OnlineSong, QMPlaylistItem } from '@/types'

interface PlaylistCacheEntry {
  songs: OnlineSong[]
  total: number
}

const PLAYLIST_CACHE_VERSION = 1
const PLAYLIST_CACHE_TTL_MS = 10 * 60 * 1000
// 播放链接回填：每批 50 首（与上游可接受批次一致），最多 2 批并发
const SONG_URL_CHUNK_SIZE = 50
const SONG_URL_CONCURRENCY = 2

export const useQqmusicStore = defineStore('qqmusic', () => {
  // ========== 用户创建的歌单 ==========
  const userPlaylists = ref<QMPlaylistItem[]>([])
  const playlistsTotal = ref(0)
  const playlistsLoading = ref(false)
  const likedPlaylistId = ref<number | null>(null)

  // ========== 缓存层（内部，不导出） ==========
  const playlistCache = ref(new Map<number, PlaylistCacheEntry>())
  // 歌单加载代次，防止旧响应覆盖新歌单
  let loadSeq = 0
  // 播放链接回填代次，切换歌单或重新回填时作废旧批次
  let urlFetchSeq = 0

  function getCurrentUserKey(): string {
    const auth = useAuthStore()
    return String(auth.userInfo.music_id || auth.userInfo.encrypt_uin || 'anonymous')
  }

  function stripSongUrls(songs: OnlineSong[]): OnlineSong[] {
    return songs.map((s) => ({ ...s, songUrl: null }))
  }

  function applyUserPlaylists(list: QMPlaylistItem[], total?: number) {
    userPlaylists.value = list
    playlistsTotal.value = total ?? list.length

    // 识别"我喜欢的音乐"歌单 ID
    const liked = list.find((p) => p.title === '我喜欢的音乐') || list.find((p) => p.title.includes('喜欢'))
    likedPlaylistId.value = liked?.id ?? null
  }

  async function refreshUserPlaylistsRemote(userKey: string) {
    playlistsLoading.value = true

    try {
      const res = await getUserPlaylists()
      // 账号已切换/退出时丢弃本次结果，避免把旧账号数据写回缓存
      if (getCurrentUserKey() !== userKey) return
      const list = res.data.playlists || []
      applyUserPlaylists(list, res.data.total || 0)

      try {
        await window.electronAPI.saveQQUserPlaylistsCache({
          userKey,
          playlists: list,
          total: res.data.total || 0,
        })
      } catch (e) {
        console.error('保存 QQ 用户歌单列表缓存失败:', e)
      }
    } catch (e) {
      if (getCurrentUserKey() !== userKey) return
      // 若已有缓存展示，保留缓存；仅记录失败，避免后台刷新失败清空可见列表
      console.error('加载用户歌单失败:', e)
    } finally {
      if (getCurrentUserKey() === userKey) {
        playlistsLoading.value = false
      }
    }
  }

  // ========== Actions：用户歌单 ==========

  async function loadUserPlaylists() {
    const userKey = getCurrentUserKey()
    playlistsLoading.value = true

    // 优先读本地缓存，秒开侧边栏；随后后台刷新远端数据
    try {
      const cached = await window.electronAPI.getQQUserPlaylistsCache({ userKey })
      if (cached.success && cached.payload && cached.payload.version === PLAYLIST_CACHE_VERSION) {
        applyUserPlaylists(cached.payload.playlists, cached.payload.total)
        playlistsLoading.value = false
        void refreshUserPlaylistsRemote(userKey)
        return
      }
    } catch (e) {
      console.error('读取 QQ 用户歌单列表缓存失败:', e)
    }

    await refreshUserPlaylistsRemote(userKey)
  }

  // ========== 歌单详情（从缓存派生） ==========
  const currentPlaylistId = ref<number | null>(null)
  const currentPlaylistSongs = ref<OnlineSong[]>([])
  const currentPlaylistTotal = ref(0)
  const currentPlaylistLoading = ref(false)
  const isRefreshing = ref(false)
  const loadingError = ref('')
  // 下载逻辑复用共享 composable
  const { downloadingIds, batchProgress, downloadSong, batchDownload, retryFailed } = useDownloadManager()

  function setCurrentPlaylistId(id: number | null) {
    // 使仍在进行的播放链接回填失效，避免旧歌单结果写回
    urlFetchSeq++
    currentPlaylistId.value = id
    currentPlaylistSongs.value = []
    currentPlaylistTotal.value = 0
    loadingError.value = ''
  }

  /** 播放链接渐进回填：小批并发请求，每批返回即写入并刷新对应行 */
  async function refreshPlaylistUrls(playlistId: number, songs: OnlineSong[]) {
    const targets = songs.filter((s) => s.songMid && !s.songUrl?.url)
    if (targets.length === 0) return

    const seq = ++urlFetchSeq
    const chunks: OnlineSong[][] = []
    for (let i = 0; i < targets.length; i += SONG_URL_CHUNK_SIZE) {
      chunks.push(targets.slice(i, i + SONG_URL_CHUNK_SIZE))
    }

    let cursor = 0
    const worker = async () => {
      while (cursor < chunks.length) {
        const chunk = chunks[cursor++]
        if (seq !== urlFetchSeq || currentPlaylistId.value !== playlistId) return
        const mids = chunk.map((s) => s.songMid).filter((mid): mid is string => Boolean(mid))
        if (mids.length === 0) continue
        try {
          const urlRes = await getSongUrls(String(Date.now()), mids)
          // 等待期间可能已切换歌单或开始新一轮回填，丢弃过期结果
          if (seq !== urlFetchSeq || currentPlaylistId.value !== playlistId) return
          const urlList = urlRes.data.result || []
          chunk.forEach((song, idx) => {
            if (urlList[idx]?.url) {
              song.songUrl = { url: urlList[idx].url, urlType: urlList[idx].urlType || 'mp3' }
            }
          })
          // 重新赋值数组触发虚拟列表更新，让本批歌曲的播放/下载按钮立即可用
          currentPlaylistSongs.value = [...songs]
        } catch {
          // 单批失败不影响其他批次，未回填的行保持禁用
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(SONG_URL_CONCURRENCY, chunks.length) }, worker))
  }

  async function checkPlaylistRemoteConsistency(
    playlistId: number,
    userKey: string,
    cachedTotal: number,
    cachedSongs: OnlineSong[]
  ) {
    try {
      let remoteTotal = 0
      let remoteSongs: OnlineSong[] = []

      if (playlistId === likedPlaylistId.value) {
        const res = await getUserLikedSongs(1, 20)
        remoteTotal = res.data.total || 0
        remoteSongs = res.data.result || []
      } else {
        const res = await getPlaylistSongs(playlistId, 1, 20)
        remoteTotal = res.data.total || 0
        remoteSongs = res.data.result || []
      }

      if (getCurrentUserKey() !== userKey) return

      const remoteMids = new Set(remoteSongs.map((s) => s.songMid).filter(Boolean))
      const cachedMids = cachedSongs.slice(0, Math.max(remoteSongs.length, 1)).map((s) => s.songMid).filter(Boolean)
      const countChanged = remoteTotal !== cachedTotal
      const firstPageChanged =
        cachedMids.length > 0 &&
        (cachedMids.length !== remoteMids.size || cachedMids.some((mid) => !remoteMids.has(mid)))

      if (countChanged || firstPageChanged) {
        console.log(`QQ 歌单缓存与远端不一致，后台刷新: playlist=${playlistId}`)
        if (currentPlaylistId.value === playlistId) {
          await loadAllPlaylistSongs(playlistId, true)
        }
      }
    } catch (e) {
      // 一致性检查失败不打扰用户，保留本地缓存
      console.error('QQ 歌单一致性检查失败:', e)
    }
  }

  async function loadAllPlaylistSongs(playlistId: number, force = false) {
    const seq = ++loadSeq
    if (!force) {
      const cached = playlistCache.value.get(playlistId)
      if (cached) {
        currentPlaylistId.value = playlistId
        currentPlaylistSongs.value = cached.songs
        currentPlaylistTotal.value = cached.total
        // 上次回填可能因切换歌单中断，这里补齐剩余播放链接
        void refreshPlaylistUrls(playlistId, cached.songs)
        return
      }

      const userKey = getCurrentUserKey()

      // 优先读持久化缓存，秒开歌单；URL 在后台异步补齐
      try {
        const cachedRes = await window.electronAPI.getQQPlaylistCache({ userKey, playlistId })
        if (cachedRes.success && cachedRes.payload && cachedRes.payload.version === PLAYLIST_CACHE_VERSION) {
          if (seq !== loadSeq) return
          const songs = cachedRes.payload.songs || []
          playlistCache.value.set(playlistId, { songs, total: cachedRes.payload.total })
          currentPlaylistId.value = playlistId
          currentPlaylistSongs.value = songs
          currentPlaylistTotal.value = cachedRes.payload.total
          currentPlaylistLoading.value = false
          loadingError.value = ''
          void refreshPlaylistUrls(playlistId, songs)
          // 缓存超过 TTL 时做轻量一致性检查，不一致才后台刷新，不阻塞当前展示
          if (Date.now() - cachedRes.payload.cachedAt > PLAYLIST_CACHE_TTL_MS) {
            void checkPlaylistRemoteConsistency(playlistId, userKey, cachedRes.payload.total, songs)
          }
          return
        }
      } catch (e) {
        console.error('读取 QQ 歌单缓存失败:', e)
      }
    }

    const userKey = getCurrentUserKey()
    currentPlaylistLoading.value = true
    loadingError.value = ''

    try {
      let songs: OnlineSong[] = []
      let total = 0

      if (playlistId === likedPlaylistId.value) {
        const likedPageSize = 100
        const first = await getUserLikedSongs(1, likedPageSize)
        songs = first.data.result || []
        total = first.data.total || 0
        // “我喜欢”接口分页返回，按 total 持续拉取，避免大歌单只加载首批被截断
        const seenMids = new Set(songs.map((s) => s.songMid).filter((mid): mid is string => Boolean(mid)))
        const maxPage = Math.ceil(total / likedPageSize) + 1
        for (let page = 2; songs.length < total && page <= maxPage; page++) {
          if (seq !== loadSeq || getCurrentUserKey() !== userKey) return
          const next = await getUserLikedSongs(page, likedPageSize)
          const batch = next.data.result || []
          const fresh = batch.filter((s) => s.songMid && !seenMids.has(s.songMid))
          // 没有新歌曲说明分页已到尽头或接口重复返回，停止避免死循环
          if (fresh.length === 0) break
          fresh.forEach((s) => {
            if (s.songMid) seenMids.add(s.songMid)
          })
          songs.push(...fresh)
        }
      } else {
        const res = await getPlaylistSongsAll(playlistId)
        songs = res.data.result || []
        total = res.data.total || 0
      }

      if (seq !== loadSeq) return
      if (getCurrentUserKey() !== userKey) return

      // 先渲染歌单，播放链接随后异步补齐，不阻塞首屏
      currentPlaylistId.value = playlistId
      playlistCache.value.set(playlistId, { songs, total })
      currentPlaylistSongs.value = songs
      currentPlaylistTotal.value = total
      currentPlaylistLoading.value = false
      isRefreshing.value = false
      void refreshPlaylistUrls(playlistId, songs)

      // 持久化只存歌单元数据，不存易失效的播放 URL
      try {
        await window.electronAPI.saveQQPlaylistCache({
          userKey,
          playlistId,
          total,
          songs: stripSongUrls(songs),
        })
      } catch (e) {
        console.error('保存 QQ 歌单缓存失败:', e)
      }
    } catch (e) {
      if (seq !== loadSeq || getCurrentUserKey() !== userKey) return
      currentPlaylistSongs.value = []
      currentPlaylistTotal.value = 0
      loadingError.value = '加载失败'
      isRefreshing.value = false
      console.error('加载歌单全部歌曲失败:', e)
    } finally {
      if (seq === loadSeq) {
        currentPlaylistLoading.value = false
      }
    }
  }

  async function refreshPlaylistSongs(playlistId: number) {
    playlistCache.value.delete(playlistId)
    const userKey = getCurrentUserKey()
    try {
      await window.electronAPI.deleteQQPlaylistCache({ userKey, playlistId })
    } catch (e) {
      console.error('删除 QQ 歌单缓存失败:', e)
    }
    isRefreshing.value = true
    await loadAllPlaylistSongs(playlistId)
  }

  async function clearAllCache(userKey?: string) {
    playlistCache.value.clear()
    userPlaylists.value = []
    playlistsTotal.value = 0
    currentPlaylistSongs.value = []
    currentPlaylistTotal.value = 0
    currentPlaylistId.value = null
    likedPlaylistId.value = null

    const key = userKey || getCurrentUserKey()
    try {
      await window.electronAPI.clearQQOnlineCache({ userKey: key })
    } catch (e) {
      console.error('清空 QQ 在线歌单缓存失败:', e)
    }
  }

  function clearCurrentPlaylist() {
    currentPlaylistId.value = null
    currentPlaylistSongs.value = []
    currentPlaylistTotal.value = 0
    loadingError.value = ''
  }

  return {
    userPlaylists,
    playlistsTotal,
    playlistsLoading,
    likedPlaylistId,
    currentPlaylistId,
    currentPlaylistSongs,
    currentPlaylistTotal,
    currentPlaylistLoading,
    isRefreshing,
    loadingError,
    downloadingIds,
    batchProgress,
    loadUserPlaylists,
    setCurrentPlaylistId,
    loadAllPlaylistSongs,
    refreshPlaylistSongs,
    clearAllCache,
    downloadSong,
    batchDownload,
    retryFailed,
    clearCurrentPlaylist,
  }
})
