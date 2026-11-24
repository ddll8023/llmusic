/**
 * 在线歌曲播放链接按需解析
 * 链接有效期较短，内存缓存 10 分钟；同一首歌并发请求只发一次
 */
import { getSongUrls } from '@/api/qqmusic'

export interface OnlineSongUrl {
	url: string
	urlType: string
}

const URL_CACHE_TTL_MS = 10 * 60 * 1000

const urlCache = new Map<string, OnlineSongUrl & { expiresAt: number }>()
const inflight = new Map<string, Promise<OnlineSongUrl | null>>()

function readCache(songMid: string): OnlineSongUrl | null {
	const cached = urlCache.get(songMid)
	if (!cached) return null
	if (Date.now() > cached.expiresAt) {
		urlCache.delete(songMid)
		return null
	}
	return { url: cached.url, urlType: cached.urlType }
}

/** 读取尚未过期的缓存链接，未命中返回 null */
export function getCachedOnlineSongUrl(songMid: string): OnlineSongUrl | null {
	if (!songMid) return null
	return readCache(songMid)
}

/** 按需获取单首歌曲链接，失败返回 null */
export async function resolveOnlineSongUrl(songMid: string): Promise<OnlineSongUrl | null> {
	if (!songMid) return null

	const cached = readCache(songMid)
	if (cached) return cached

	const pending = inflight.get(songMid)
	if (pending) return pending

	const task = (async () => {
		try {
			const res = await getSongUrls(String(Date.now()), [songMid])
			const first = res.data.result?.[0]
			if (!first?.url) return null
			const resolved: OnlineSongUrl = { url: first.url, urlType: first.urlType || 'mp3' }
			urlCache.set(songMid, { ...resolved, expiresAt: Date.now() + URL_CACHE_TTL_MS })
			return resolved
		} catch {
			return null
		} finally {
			inflight.delete(songMid)
		}
	})()

	inflight.set(songMid, task)
	return task
}

/** 批量解析歌曲链接，返回 mid → 链接映射（不可用的歌曲不出现在结果中） */
export async function resolveOnlineSongUrls(songMids: string[]): Promise<Map<string, OnlineSongUrl>> {
	const uniqueMids = [...new Set(songMids.filter(Boolean))]
	const entries = await Promise.all(
		uniqueMids.map(async (mid) => [mid, await resolveOnlineSongUrl(mid)] as const)
	)

	const resolved = new Map<string, OnlineSongUrl>()
	for (const [mid, value] of entries) {
		if (value) resolved.set(mid, value)
	}
	return resolved
}

/** 使单首歌曲的缓存失效，下次播放重新获取 */
export function invalidateOnlineSongUrl(songMid: string): void {
	urlCache.delete(songMid)
}

/** 清空全部链接缓存（退出登录时调用） */
export function clearOnlineSongUrlCache(): void {
	urlCache.clear()
	inflight.clear()
}
