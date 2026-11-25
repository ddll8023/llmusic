<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, nextTick, watch } from 'vue'
import { usePlayerStore } from '../../store/player'
import { usePlaylistStore } from '../../store/playlist'
import FAIcon from './FAIcon.vue'
import type { Song, Playlist } from '@/types'

const props = withDefaults(
	defineProps<{
		show: boolean
		x: number
		y: number
		song?: Song | null
		menuType?: string
	}>(),
	{
		song: null,
		menuType: 'main',
	}
)

const emit = defineEmits<{
	(e: 'close'): void
	(e: 'action', payload: { action: string; song: Song | null }): void
}>()

const playerStore = usePlayerStore()
const playlistStore = usePlaylistStore()

const showPlaylistSubmenu = ref(false)
const menuRef = ref<HTMLElement | null>(null)

// 菜单位置：在 show 后 nextTick 读取布局，避免渲染期 getBoundingClientRect
const stylePos = ref<{ left: string; top: string } | null>(null)
function recomputePos() {
	if (!props.show || !menuRef.value) {
		stylePos.value = null
		return
	}
	let x = props.x,
		y = props.y
	const rect = menuRef.value.getBoundingClientRect()
	const vw = window.innerWidth,
		vh = window.innerHeight,
		pb = 90,
		av = vh - pb
	if (x + rect.width > vw) x = vw - rect.width - 5
	if (y + rect.height > av) y = av - rect.height - 5
	stylePos.value = { left: `${x}px`, top: `${y}px` }
}

const isCurrentSongPlaying = computed(
	() =>
		playerStore.currentSong &&
		props.song &&
		playerStore.currentSong.id === props.song.id &&
		playerStore.playing
)

interface MenuItem {
	key: string
	label: string
	icon: string
	action: string
	hasSubmenu?: boolean
	class?: string
}

const availableMenuItems = computed<MenuItem[]>(() => {
	// 播放栏"更多"菜单只保留当前歌曲可直接执行的操作
	const base: MenuItem[] = props.menuType === 'player'
		? [
			{ key: 'add-to-playlist', label: '添加到播放列表', icon: 'plus-square-o', action: 'add-to-playlist' },
			{ key: 'show-lyrics', label: '显示歌词', icon: 'file-text-o', action: 'show-lyrics' },
			{ key: 'show-in-folder', label: '显示文件位置', icon: 'folder-open', action: 'show-in-folder' },
			{ key: 'copy-info', label: '复制歌曲信息', icon: 'copy', action: 'copy-info' },
		]
		: [
			{
				key: 'play-toggle',
				label: isCurrentSongPlaying.value ? '暂停' : '播放',
				icon: isCurrentSongPlaying.value ? 'pause' : 'play',
				action: 'play-toggle',
			},
			{ key: 'add-to-playlist', label: '添加到播放列表', icon: 'plus-square-o', action: 'add-to-playlist' },
			{ key: 'show-lyrics', label: '显示歌词', icon: 'file-text-o', action: 'show-lyrics' },
			{ key: 'song-info', label: '歌曲信息', icon: 'info-circle', action: 'song-info' },
			{ key: 'show-in-folder', label: '显示文件位置', icon: 'folder-open', action: 'show-in-folder' },
			{ key: 'copy-info', label: '复制歌曲信息', icon: 'copy', action: 'copy-info' },
		]

	const typeSpecific: Record<string, MenuItem[]> = {
		main: [
			{
				key: 'add-to-custom-playlist',
				label: '添加到歌单',
				icon: 'plus',
				action: 'add-to-custom-playlist',
				hasSubmenu: true,
			},
			{ key: 'edit-tags', label: '编辑标签', icon: 'edit', action: 'edit-tags' },
			{ key: 'remove-from-list', label: '从列表中删除', icon: 'trash', action: 'remove-from-list', class: 'delete' },
		],
		playlist: [
			{
				key: 'add-to-custom-playlist',
				label: '添加到歌单',
				icon: 'plus',
				action: 'add-to-custom-playlist',
				hasSubmenu: true,
			},
			{ key: 'remove-from-list', label: '从歌单移除', icon: 'trash', action: 'remove-from-list', class: 'delete' },
		],
		metadata: [
			{ key: 'edit-tags', label: '编辑标签', icon: 'edit', action: 'edit-tags' },
			{ key: 'remove-from-list', label: '从列表中删除', icon: 'trash', action: 'remove-from-list', class: 'delete' },
		],
	}

	return [...base, ...(typeSpecific[props.menuType] || [])]
})

const handleMenuAction = (action: string) => {
	emit('action', { action, song: props.song ?? null })
	emit('close')
}

const handleAddToPlaylist = async (playlist: Playlist) => {
	if (props.song && playlist) {
		const songIds = Array.isArray(props.song.id) ? props.song.id : [props.song.id]
		await window.electronAPI.addSongsToPlaylist(playlist.id, songIds)
	}
	emit('close')
}

const handleDocumentClick = (event: MouseEvent) => {
	if (props.show && menuRef.value && !menuRef.value.contains(event.target as Node)) emit('close')
}

/** 当前可见的菜单项（含已展开的子菜单项） */
function getMenuItems(): HTMLElement[] {
	if (!menuRef.value) return []
	return Array.from(menuRef.value.querySelectorAll<HTMLElement>('[role="menuitem"]'))
}

function focusMenuItem(index: number): void {
	const items = getMenuItems()
	if (!items.length) return
	const target = items[Math.max(0, Math.min(index, items.length - 1))]
	target?.focus()
}

/** 菜单键盘导航：↑↓ 循环、Home/End 跳转、Esc 关闭 */
function handleKeydown(event: KeyboardEvent): void {
	const items = getMenuItems()
	if (!items.length) return
	const current = items.indexOf(document.activeElement as HTMLElement)
	switch (event.key) {
		case 'Escape':
			event.preventDefault()
			emit('close')
			break
		case 'ArrowDown':
			event.preventDefault()
			focusMenuItem(current < 0 ? 0 : (current + 1) % items.length)
			break
		case 'ArrowUp':
			event.preventDefault()
			focusMenuItem(current <= 0 ? items.length - 1 : current - 1)
			break
		case 'Home':
			event.preventDefault()
			focusMenuItem(0)
			break
		case 'End':
			event.preventDefault()
			focusMenuItem(items.length - 1)
			break
	}
}

let lastFocused: HTMLElement | null = null

watch(
	() => props.show,
	(v) => {
		if (!v) {
			showPlaylistSubmenu.value = false
			lastFocused?.focus?.()
			lastFocused = null
			return
		}
		lastFocused = document.activeElement as HTMLElement | null
		nextTick(async () => {
			recomputePos()
			// 等待定位样式生效后再聚焦，避免聚焦到 display:none 的菜单
			await nextTick()
			focusMenuItem(0)
		})
	}
)

onMounted(async () => {
	document.addEventListener('click', handleDocumentClick)
	if (props.show) {
		await nextTick()
		recomputePos()
		await nextTick()
		focusMenuItem(0)
	}
})
onUnmounted(() => {
	document.removeEventListener('click', handleDocumentClick)
})
</script>

<template>
	<Transition name="context-menu">
		<div v-if="show" ref="menuRef" role="menu" tabindex="-1"
			class="fixed z-[250] min-w-[200px] max-w-[250px] bg-surface-overlay rounded shadow-custom-hover overflow-hidden select-none border border-surface-overlay max-md:min-w-[180px] max-md:max-w-[220px]"
			:style="stylePos || { display: 'none' }" @click.stop @keydown="handleKeydown">
		<div v-if="props.song" class="p-3 bg-surface-elevated border-b border-surface-overlay">
			<div class="overflow-hidden">
				<div class="font-medium text-sm text-content-base truncate">{{ props.song.title || '未知歌曲' }}</div>
				<div class="text-xs text-content-secondary mt-1 truncate">{{ props.song.artist || '未知艺术家' }}</div>
			</div>
		</div>

		<div class="py-1">
			<template v-for="item in availableMenuItems" :key="item.key">
				<div v-if="item.hasSubmenu" class="border-b-0">
					<button type="button" role="menuitem"
						class="flex items-center justify-between w-full px-4 py-3 cursor-pointer text-sm text-content-base transition-[background-color] duration-200 hover:bg-overlay-light active:bg-overlay-medium focus-visible:outline-none focus-visible:bg-overlay-light"
						@click="showPlaylistSubmenu = !showPlaylistSubmenu; if (showPlaylistSubmenu && playlistStore.playlists.length === 0) playlistStore.loadPlaylists()">
						<FAIcon :name="item.icon" size="medium" color="primary" class="mr-3 shrink-0" />
						<span class="flex-1 text-left">{{ item.label }}</span>
						<FAIcon :name="showPlaylistSubmenu ? 'chevron-up' : 'chevron-down'" size="small" color="secondary"
							class="ml-auto" />
					</button>

					<div v-if="showPlaylistSubmenu" role="group" class="bg-surface-base border-y border-surface-elevated">
						<div v-if="playlistStore.loading"
							class="px-4 py-2 pl-8 text-xs text-content-disabled italic cursor-default">加载中…</div>
						<div v-else-if="playlistStore.error"
							class="px-4 py-2 pl-8 text-xs text-accent-danger italic cursor-default">
							{{ playlistStore.error }}</div>
						<div v-else-if="playlistStore.playlists.length === 0"
							class="px-4 py-2 pl-8 text-xs text-content-disabled italic cursor-default">暂无歌单</div>
						<template v-else>
							<button v-for="pl in playlistStore.playlists" :key="pl.id" type="button" role="menuitem"
								class="block w-full px-4 py-2 pl-8 text-xs flex items-center cursor-pointer transition-colors duration-200 hover:bg-overlay-light focus-visible:outline-none focus-visible:bg-overlay-light"
								@click.stop="handleAddToPlaylist(pl)">
								<FAIcon name="music" size="small" color="primary" class="mr-2 shrink-0" />
								<span>{{ pl.name }}</span>
							</button>
						</template>
						<button type="button" role="menuitem"
							class="block w-full px-4 py-2 pl-8 text-xs flex items-center cursor-pointer border-t border-surface-overlay text-accent-green hover:bg-overlay-light focus-visible:outline-none focus-visible:bg-overlay-light"
							@click.stop="playlistStore.openCreatePlaylistDialog(); emit('close')">
							<FAIcon name="plus-circle" size="small" color="accent" class="mr-2 shrink-0" />
							<span>创建新歌单</span>
						</button>
					</div>
				</div>

				<button v-else type="button" role="menuitem" @click="handleMenuAction(item.action)"
					:class="[
						'flex items-center w-full px-4 py-3 cursor-pointer text-sm transition-[background-color,color] duration-200 text-left',
						item.class === 'delete' ? 'text-accent-danger border-t border-surface-overlay mt-1' : 'text-content-base',
						'hover:bg-overlay-light active:bg-overlay-medium focus-visible:outline-none focus-visible:bg-overlay-light',
					]">
					<FAIcon :name="item.icon" size="medium" :color="item.class === 'delete' ? 'danger' : 'primary'"
						class="mr-3 shrink-0" />
					<span>{{ item.label }}</span>
				</button>
			</template>
		</div>
	</div>
</Transition>
</template>

<style scoped>
.context-menu-enter-active,
.context-menu-leave-active {
  transition: opacity var(--duration-fast) cubic-bezier(.16,1,.3,1),
              transform var(--duration-fast) cubic-bezier(.16,1,.3,1);
}
.context-menu-enter-from,
.context-menu-leave-to {
  opacity: 0;
  transform: scale(0.95);
}
.context-menu-enter-to,
.context-menu-leave-from {
  opacity: 1;
  transform: scale(1);
}

.context-menu-enter-active > div,
.context-menu-leave-active > div {
  will-change: transform, opacity;
}
</style>
