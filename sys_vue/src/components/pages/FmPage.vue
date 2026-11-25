<!--
  私人FM 页面
  职责：展示当前推荐歌曲，提供收藏到歌单、不喜欢、下一首与播放控制，并在队列不足时自动续流。
  依赖：ContentHeader、LoadingSpinner、CustomButton、FAIcon
-->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useFmStore, FAVORITE_DIRID } from '../../store/fm'
import { usePlayerStore } from '../../store/player'
import { useAuthStore } from '../../store/auth'
import { useQqmusicStore } from '../../store/qqmusic'
import { useUiStore } from '../../store/ui'
import { useNotificationStore } from '../../store/notification'
import ContentHeader from '../common/ContentHeader.vue'
import CustomButton from '../custom/CustomButton.vue'
import FAIcon from '../common/FAIcon.vue'
import LoadingSpinner from '../custom/LoadingSpinner.vue'

const fmStore = useFmStore()
const playerStore = usePlayerStore()
const authStore = useAuthStore()
const qqmusicStore = useQqmusicStore()
const uiStore = useUiStore()
const notification = useNotificationStore()

const pickerOpen = ref(false)
const pickerRef = ref<HTMLElement | null>(null)
const savingPlaylistId = ref<number | null>(null)

interface PlaylistOption {
	id: number
	tid: number
	title: string
}

/** 收藏目标：我喜欢的音乐 + 账号创建的歌单 */
const playlistOptions = computed<PlaylistOption[]>(() => {
	const created = qqmusicStore.userPlaylists
		.filter((p) => p.dirid && p.dirid !== FAVORITE_DIRID)
		.map((p) => ({ id: p.dirid, tid: p.id, title: p.title }))
	return [{ id: FAVORITE_DIRID, tid: 0, title: '我喜欢的音乐' }, ...created]
})

const coverUrl = computed(() => fmStore.currentSong?.album?.albumCoverUrl || '')
const songName = computed(() => fmStore.currentSong?.songName || '私人FM')
const songMeta = computed(() => {
	const song = fmStore.currentSong
	if (!song) return ''
	const album = song.album?.albumName
	return album ? `${song.singer} · ${album}` : song.singer
})

async function handleStart() {
	const ok = await fmStore.startSession()
	if (!ok && fmStore.errorMsg) notification.warning(fmStore.errorMsg)
}

async function togglePicker() {
	if (pickerOpen.value) {
		pickerOpen.value = false
		return
	}
	pickerOpen.value = true
	if (qqmusicStore.userPlaylists.length === 0) {
		void qqmusicStore.loadUserPlaylists()
	}
}

async function handleSaveToPlaylist(option: PlaylistOption) {
	if (savingPlaylistId.value !== null) return
	savingPlaylistId.value = option.id
	try {
		await fmStore.saveCurrentToPlaylist(option.id, option.tid)
		notification.success(`已收藏到 ${option.title}`)
		pickerOpen.value = false
	} catch (e) {
		notification.notifyError(e)
	} finally {
		savingPlaylistId.value = null
	}
}

/** 点击浮层外部或按 Escape 关闭歌单选择 */
function handleDocumentPointerDown(event: PointerEvent) {
	if (!pickerOpen.value) return
	const el = pickerRef.value
	if (el && !el.contains(event.target as Node)) pickerOpen.value = false
}

function handleDocumentKeydown(event: KeyboardEvent) {
	if (event.key === 'Escape') pickerOpen.value = false
}

async function handleDislike() {
	try {
		await fmStore.dislikeCurrent()
	} catch (e) {
		notification.notifyError(e)
	}
}

function handleNext() {
	void playerStore.playNext()
}

function handleTogglePlay() {
	playerStore.togglePlay()
}

onMounted(() => {
	if (authStore.isLoggedIn && !fmStore.currentSong) void handleStart()
	document.addEventListener('pointerdown', handleDocumentPointerDown)
	document.addEventListener('keydown', handleDocumentKeydown)
})

onUnmounted(() => {
	document.removeEventListener('pointerdown', handleDocumentPointerDown)
	document.removeEventListener('keydown', handleDocumentKeydown)
})

// 切歌后检查队列余量，必要时拉取下一批
watch(
	() => playerStore.onlinePlayIndex,
	() => { void fmStore.ensureBuffer() }
)
</script>

<template>
	<div class="h-full flex flex-col bg-surface-base text-content-base overflow-hidden">
		<ContentHeader title="私人FM" meta-text="根据你的口味持续推荐" />

		<!-- 未登录 -->
		<div v-if="!authStore.isLoggedIn"
			class="flex-1 flex flex-col items-center justify-center gap-3 text-content-secondary">
			<FAIcon name="headphones" size="xl" color="secondary" />
			<p class="m-0">请先在设置中登录 QQ 音乐</p>
			<CustomButton type="secondary" size="small" @click="uiStore.setView('settings')">前往设置</CustomButton>
		</div>

		<!-- 首次加载 -->
		<div v-else-if="fmStore.starting && !fmStore.currentSong"
			class="flex-1 flex items-center justify-center">
			<LoadingSpinner text="正在为你选歌…" />
		</div>

		<!-- 加载失败 -->
		<div v-else-if="fmStore.errorMsg && !fmStore.currentSong"
			class="flex-1 flex flex-col items-center justify-center gap-3 text-content-secondary">
			<FAIcon name="exclamation-circle" size="xl" color="danger" />
			<p class="m-0">{{ fmStore.errorMsg }}</p>
			<CustomButton type="secondary" size="small" @click="handleStart">重试</CustomButton>
		</div>

		<!-- 未开始 -->
		<div v-else-if="!fmStore.currentSong"
			class="flex-1 flex flex-col items-center justify-center gap-4 text-content-secondary">
			<FAIcon name="headphones" size="xl" color="secondary" />
			<p class="m-0">还没有正在播放的推荐</p>
			<CustomButton type="primary" size="medium" icon="play" @click="handleStart">开始私人FM</CustomButton>
		</div>

		<!-- 播放中 -->
		<div v-else class="flex-1 min-h-0 flex flex-col items-center justify-center gap-8 px-6 pb-10">
			<div class="w-72 h-72 rounded-lg overflow-hidden bg-surface-overlay shadow-custom">
				<img v-if="coverUrl" :src="coverUrl" :alt="`${songName} 封面`" class="w-full h-full object-cover" />
				<div v-else class="w-full h-full flex items-center justify-center text-content-secondary">
					<FAIcon name="music" size="xl" color="secondary" />
				</div>
			</div>

			<div class="text-center">
				<h2 class="text-2xl font-semibold m-0">{{ songName }}</h2>
				<p class="mt-2 mb-0 text-sm text-content-secondary">{{ songMeta }}</p>
			</div>

			<div class="flex items-center gap-4">
				<div ref="pickerRef" class="relative">
					<CustomButton type="icon-only" size="large" icon="heart"
						:custom-class="pickerOpen ? 'text-accent-green' : ''"
						aria-label="收藏到歌单" title="收藏到歌单"
						@click="togglePicker" />
					<div v-if="pickerOpen" role="menu" aria-label="选择歌单"
						class="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-56 max-h-64 overflow-y-auto bg-surface-overlay border border-line-base rounded shadow-lg py-1 z-[100]">
						<button v-for="option in playlistOptions" :key="option.id" type="button" role="menuitem"
							class="block w-full text-left px-3 py-2 text-sm text-content-secondary bg-transparent border-none cursor-pointer hover:bg-overlay-light hover:text-content-base transition-colors disabled:opacity-50 disabled:cursor-wait"
							:disabled="savingPlaylistId !== null"
							@click="handleSaveToPlaylist(option)">
							{{ savingPlaylistId === option.id ? '收藏中…' : option.title }}
						</button>
					</div>
				</div>
				<CustomButton type="primary" size="large" circle
					:icon="playerStore.playing ? 'pause' : 'play'"
					:aria-label="playerStore.playing ? '暂停' : '播放'"
					:title="playerStore.playing ? '暂停' : '播放'"
					@click="handleTogglePlay" />
				<CustomButton type="icon-only" size="large" icon="step-forward"
					aria-label="下一首" title="下一首" @click="handleNext" />
				<CustomButton type="icon-only" size="large" icon="thumbs-down"
					aria-label="不喜欢" title="不喜欢" @click="handleDislike" />
			</div>

			<p v-if="fmStore.loadingMore" class="m-0 text-xs text-content-secondary" role="status">
				正在准备下一首…
			</p>
		</div>
	</div>
</template>
