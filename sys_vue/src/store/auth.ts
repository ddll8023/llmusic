import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getLoginStatus, createQRCode, checkQRCode, logout as logoutApi } from '@/api/qqmusic'
import type { UserInfo, QRStatus } from '@/types'

export const useAuthStore = defineStore('auth', () => {
	const isLoggedIn = ref(false)
	const userInfo = ref<UserInfo>({
		music_id: 0,
		encrypt_uin: '',
		login_type: 0,
	})
	const isExpired = ref(false)

	const qrCodeBase64 = ref('')
	const sessionId = ref('')
	const loginType = ref('qq')
	const qrStatus = ref<QRStatus>('')
	const qrMessage = ref('')

	let pollTimer: ReturnType<typeof setInterval> | null = null
	// 并发去重：启动期多处同时 initAuth 只发一次请求
	let initAuthPromise: Promise<void> | null = null

	function initAuth() {
		if (initAuthPromise) return initAuthPromise
		initAuthPromise = (async () => {
			try {
				const res = await getLoginStatus()
				const data = res.data
				isLoggedIn.value = data.is_logged_in
				isExpired.value = data.is_expired || false
				if (data.is_logged_in) {
					userInfo.value = {
						music_id: data.music_id,
						encrypt_uin: data.encrypt_uin,
						login_type: data.login_type,
					}
				}
			} catch {
				isLoggedIn.value = false
				isExpired.value = false
			} finally {
				initAuthPromise = null
			}
		})()
		return initAuthPromise
	}

	async function startQRLogin(type = 'qq') {
		stopPolling()
		loginType.value = type
		qrStatus.value = 'loading'
		qrMessage.value = ''
		qrCodeBase64.value = ''

		try {
			const res = await createQRCode(type)
			sessionId.value = res.data.session_id
			qrCodeBase64.value = res.data.qrcode_base64
			qrStatus.value = 'waiting'
			startPolling()
		} catch (e) {
			qrStatus.value = 'error'
			qrMessage.value = e instanceof Error ? e.message : '获取二维码失败'
		}
	}

	function startPolling() {
		stopPolling()
		pollTimer = setInterval(async () => {
			try {
				const res = await checkQRCode(sessionId.value)
				const data = res.data
				qrStatus.value = data.status as QRStatus
				qrMessage.value = data.message || ''

				if (['done', 'expired', 'error'].includes(data.status)) {
					stopPolling()
				}

				if (data.status === 'done') {
					await initAuth()

					// 登录成功后自动加载 QQ 音乐歌单
					const { useQqmusicStore } = await import('./qqmusic')
					const qqmusicStore = useQqmusicStore()
					qqmusicStore.loadUserPlaylists()
				}
			} catch (e) {
				qrStatus.value = 'error'
				qrMessage.value = e instanceof Error && e.message ? e.message : '查询登录状态失败'
				stopPolling()
			}
		}, 1500)
	}

	function stopPolling() {
		if (pollTimer) {
			clearInterval(pollTimer)
			pollTimer = null
		}
	}

	async function logout() {
		stopPolling()
		// 先记录当前账号，供清空在线歌单缓存使用（后面会重置 userInfo）
		const userKey = String(userInfo.value.music_id || userInfo.value.encrypt_uin || 'anonymous')
		try {
			await logoutApi()
		} catch (e) {
			console.warn('退出登录失败:', e)
		}
		isLoggedIn.value = false
		isExpired.value = false
		userInfo.value = { music_id: 0, encrypt_uin: '', login_type: 0 }
		qrCodeBase64.value = ''
		sessionId.value = ''
		qrStatus.value = ''
		qrMessage.value = ''

		const { useQqmusicStore } = await import('./qqmusic')
		const qqmusicStore = useQqmusicStore()
		qqmusicStore.clearAllCache(userKey)

		const { clearOnlineSongUrlCache } = await import('@/composables/useOnlineSongUrl')
		clearOnlineSongUrlCache()

		const { usePlayerStore } = await import('./player')
		const playerStore = usePlayerStore()
		playerStore.stop()
		playerStore.isOnlineSong = false
		playerStore.onlineSongName = ''
		playerStore.onlineSinger = ''
		playerStore.onlineSongMid = ''

		const { useDiscoverStore } = await import('./discover')
		const discoverStore = useDiscoverStore()
		discoverStore.searchResults = []
		discoverStore.keyword = ''
		discoverStore.searchUrl = ''
		discoverStore.errorMsg = ''
		discoverStore.loading = false

		localStorage.removeItem('playerState')
	}

	function resetQRState() {
		stopPolling()
		qrCodeBase64.value = ''
		sessionId.value = ''
		qrStatus.value = ''
		qrMessage.value = ''
	}

	return {
		isLoggedIn,
		userInfo,
		isExpired,
		qrCodeBase64,
		qrStatus,
		qrMessage,
		loginType,
		initAuth,
		startQRLogin,
		logout,
		resetQRState,
	}
})
