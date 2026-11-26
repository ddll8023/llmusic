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

/** 切歌入场/离场阶段：leaving 先淡出，enter 播放新歌入场动画 */
const animState = ref<'idle' | 'leaving' | 'enter'>('idle')
/** 收藏成功后的心形弹跳反馈 */
const savedPulse = ref(false)

interface PlaylistOption {
	id: number
	tid: number
	title: string
}

interface CoverLayer {
	src: string
	loaded: boolean
}

interface SpectrumBar {
	index: number
	duration: string
	delay: string
}

interface BurstDot {
	id: number
	angle: number
	distance: number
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

/** 双层封面：切换歌曲时先加载备用层，加载完成后交叉淡化 */
const coverLayers = ref<CoverLayer[]>([
	{ src: '', loaded: false },
	{ src: '', loaded: false },
])
const activeCover = ref(0)
const activeCoverSrc = computed(() => coverLayers.value[activeCover.value]?.src || '')
const titleChars = computed(() => [...songName.value].map((ch) => (ch === ' ' ? '\u00a0' : ch)))

/** 频谱参数只生成一次，避免每次渲染重新随机导致抖动 */
const spectrumBars: SpectrumBar[] = Array.from({ length: 36 }, (_, index) => ({
	index,
	duration: `${(0.7 + Math.random() * 0.6).toFixed(2)}s`,
	delay: `${(Math.random() * 0.9).toFixed(2)}s`,
}))

const burstDots = ref<BurstDot[]>([])
let burstSeq = 0

const coverStageRef = ref<HTMLElement | null>(null)
const coverWrapRef = ref<HTMLElement | null>(null)
const sheenRef = ref<HTMLElement | null>(null)

let enterTimer: ReturnType<typeof setTimeout> | null = null
let leaveTimer: ReturnType<typeof setTimeout> | null = null
let savedTimer: ReturnType<typeof setTimeout> | null = null
let burstTimer: ReturnType<typeof setTimeout> | null = null
let rafId: number | null = null

let targetRX = 0
let targetRY = 0
let curRX = 0
let curRY = 0
let targetMX = 50
let targetMY = 50
let curMX = 50
let curMY = 50

/** 系统级减弱动效偏好或性能模式时，不启用指针视差 */
function motionAllowed(): boolean {
	return !uiStore.performanceMode && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function spectrumBarStyle(bar: SpectrumBar): string {
	return `--i:${bar.index};--dur:${bar.duration};--delay:${bar.delay}`
}

function burstDotStyle(dot: BurstDot): string {
	return `--a:${dot.angle}deg;--d:${dot.distance}px`
}

/** 指针视差：用 rAF 线性插值跟随，松手后回正 */
function tickTilt() {
	curRX += (targetRX - curRX) * 0.12
	curRY += (targetRY - curRY) * 0.12
	curMX += (targetMX - curMX) * 0.16
	curMY += (targetMY - curMY) * 0.16

	coverWrapRef.value?.style.setProperty('--rx', `${curRX.toFixed(3)}deg`)
	coverWrapRef.value?.style.setProperty('--ry', `${curRY.toFixed(3)}deg`)
	sheenRef.value?.style.setProperty('--mx', `${curMX.toFixed(2)}%`)
	sheenRef.value?.style.setProperty('--my', `${curMY.toFixed(2)}%`)

	const settled = Math.abs(targetRX - curRX) < 0.01
		&& Math.abs(targetRY - curRY) < 0.01
		&& Math.abs(targetMX - curMX) < 0.05
		&& Math.abs(targetMY - curMY) < 0.05
	if (settled) {
		rafId = null
		return
	}
	rafId = requestAnimationFrame(tickTilt)
}

function kickTilt() {
	if (rafId === null) rafId = requestAnimationFrame(tickTilt)
}

function resetTilt() {
	targetRX = 0
	targetRY = 0
	targetMX = 50
	targetMY = 50
	kickTilt()
}

function handleCoverPointerMove(event: PointerEvent) {
	if (!motionAllowed() || !coverStageRef.value) return
	const rect = coverStageRef.value.getBoundingClientRect()
	const x = (event.clientX - rect.left) / rect.width
	const y = (event.clientY - rect.top) / rect.height
	targetRY = (x - 0.5) * 12
	targetRX = -(y - 0.5) * 12
	targetMX = x * 100
	targetMY = y * 100
	kickTilt()
}

function handleCoverPointerLeave() {
	resetTilt()
}

/** 播放入场动画并在结束后复位 */
function beginEnter() {
	animState.value = 'enter'
	if (enterTimer) clearTimeout(enterTimer)
	enterTimer = setTimeout(() => {
		animState.value = 'idle'
		enterTimer = null
	}, 760)
}

/** 新歌入场：重复触发时先复位一帧，保证动画可以重播且不从离场态闪回 */
function playEnter() {
	if (animState.value === 'enter') {
		animState.value = 'idle'
		window.requestAnimationFrame(beginEnter)
		return
	}
	beginEnter()
}

/** 点击切歌时先让当前卡片离场；若切歌失败则由兜底定时器复位 */
function markLeaving() {
	if (enterTimer) {
		clearTimeout(enterTimer)
		enterTimer = null
	}
	animState.value = 'leaving'
	if (leaveTimer) clearTimeout(leaveTimer)
	leaveTimer = setTimeout(() => {
		if (animState.value === 'leaving') animState.value = 'idle'
		leaveTimer = null
	}, 1200)
}

function handleCoverLoaded(index: number) {
	const layer = coverLayers.value[index]
	layer.loaded = true
	if (index !== activeCover.value) {
		coverLayers.value[activeCover.value].loaded = false
		activeCover.value = index
	}
}

/** 新封面加载失败时保留当前可见封面，避免切歌后变成破图 */
function handleCoverError(index: number) {
	if (coverLayers.value[activeCover.value]?.loaded) return
	handleCoverLoaded(index)
}

function spawnBurst() {
	if (!motionAllowed()) return
	burstDots.value = Array.from({ length: 10 }, (_, i) => ({
		id: burstSeq++,
		angle: Math.round(i * 36 + Math.random() * 12),
		distance: 16 + Math.round(Math.random() * 12),
	}))
	if (burstTimer) clearTimeout(burstTimer)
	burstTimer = setTimeout(() => {
		burstDots.value = []
		burstTimer = null
	}, 640)
}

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
		savedPulse.value = true
		spawnBurst()
		if (savedTimer) clearTimeout(savedTimer)
		savedTimer = setTimeout(() => {
			savedPulse.value = false
			savedTimer = null
		}, 600)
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
	markLeaving()
	try {
		await fmStore.dislikeCurrent()
	} catch (e) {
		notification.notifyError(e)
	}
}

function handleNext() {
	markLeaving()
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
	if (rafId !== null) cancelAnimationFrame(rafId)
	if (enterTimer) clearTimeout(enterTimer)
	if (leaveTimer) clearTimeout(leaveTimer)
	if (savedTimer) clearTimeout(savedTimer)
	if (burstTimer) clearTimeout(burstTimer)
	burstDots.value = []
})

// 切歌后检查队列余量，必要时拉取下一批
watch(
	() => playerStore.onlinePlayIndex,
	() => { void fmStore.ensureBuffer() }
)

// 封面变化：写入备用层，等加载完成后再交叉淡化
watch(
	coverUrl,
	(url) => {
		if (!url) {
			coverLayers.value = [
				{ src: '', loaded: false },
				{ src: '', loaded: false },
			]
			activeCover.value = 0
			return
		}
		if (coverLayers.value[activeCover.value]?.src === url) return
		const nextIndex = 1 - activeCover.value
		coverLayers.value[nextIndex] = { src: url, loaded: false }
	},
	{ immediate: true }
)

// 歌曲变化：触发入场动画
watch(
	() => fmStore.currentSong?.songMid,
	(mid) => {
		if (mid) playEnter()
	},
	{ immediate: true }
)

// 切到性能模式时立即回正视差
watch(
	() => uiStore.performanceMode,
	(perf) => {
		if (perf) resetTilt()
	}
)
</script>

<template>
	<div class="h-full flex flex-col relative bg-surface-base text-content-base overflow-hidden"
		:class="['fm-page', { 'fm-page--playing': playerStore.playing, 'fm-page--perf': uiStore.performanceMode }]">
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
		<div v-else class="relative flex-1 min-h-0 flex items-center justify-center px-6 pb-10 overflow-hidden">
			<!-- 底部氛围光：跟随全局封面取色 -->
			<div class="fm-ambient" aria-hidden="true"></div>

			<div class="fm-stage flex flex-col items-center gap-8"
				:class="{ 'fm-stage--leaving': animState === 'leaving', 'fm-stage--enter': animState === 'enter' }">
				<div ref="coverStageRef" class="fm-cover-stage" @pointermove="handleCoverPointerMove"
					@pointerleave="handleCoverPointerLeave">
					<div class="fm-disc" aria-hidden="true"></div>
					<div class="fm-mirror" aria-hidden="true">
						<img v-if="activeCoverSrc" :src="activeCoverSrc" alt="" />
					</div>
					<div class="fm-halo" aria-hidden="true"></div>
					<div class="fm-spectrum" aria-hidden="true">
						<span v-for="bar in spectrumBars" :key="bar.index" class="fm-spectrum__bar"
							:style="spectrumBarStyle(bar)"><i></i></span>
					</div>

					<div ref="coverWrapRef" class="fm-cover-wrap">
						<div class="fm-cover">
							<template v-for="(layer, index) in coverLayers" :key="index">
								<img v-if="layer.src" :src="layer.src" class="fm-cover__img"
									:class="{ 'is-loaded': layer.loaded }"
									:alt="index === activeCover ? `${songName} 封面` : ''"
									:aria-hidden="index !== activeCover"
									@load="handleCoverLoaded(index)" @error="handleCoverError(index)" />
							</template>
							<div v-if="!coverUrl" class="fm-cover__empty">
								<FAIcon name="music" size="xl" color="secondary" />
							</div>
							<div ref="sheenRef" class="fm-sheen" aria-hidden="true"></div>
						</div>
					</div>
				</div>

				<div class="fm-info text-center">
					<h2 class="fm-title text-2xl font-semibold m-0" :aria-label="songName">
						<span v-for="(ch, index) in titleChars" :key="`${fmStore.currentSong?.songMid || 'fm'}-${index}`"
							class="fm-title__char" :style="`--ci:${index}`" aria-hidden="true">{{ ch }}</span>
					</h2>
					<p class="fm-meta mt-2 mb-0 text-sm text-content-secondary">{{ songMeta }}</p>
				</div>

				<div class="fm-controls flex items-center gap-4">
					<div ref="pickerRef" class="relative">
						<CustomButton type="icon-only" size="large" icon="heart"
							:custom-class="[pickerOpen || savedPulse ? 'text-accent-green' : '', savedPulse ? 'fm-heart-pop' : ''].filter(Boolean).join(' ')"
							aria-label="收藏到歌单" title="收藏到歌单"
							@click="togglePicker" />
						<span v-if="burstDots.length" class="fm-burst" aria-hidden="true">
							<span v-for="dot in burstDots" :key="dot.id" :style="burstDotStyle(dot)"></span>
						</span>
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
					<div class="fm-play-wrap">
						<CustomButton type="primary" size="large" circle
							:icon="playerStore.playing ? 'pause' : 'play'"
							:aria-label="playerStore.playing ? '暂停' : '播放'"
							:title="playerStore.playing ? '暂停' : '播放'"
							@click="handleTogglePlay" />
					</div>
					<CustomButton type="icon-only" size="large" icon="step-forward"
						aria-label="下一首" title="下一首" @click="handleNext" />
					<CustomButton type="icon-only" size="large" icon="thumbs-down"
						aria-label="不喜欢" title="不喜欢" @click="handleDislike" />
				</div>

				<p v-if="fmStore.loadingMore" class="fm-buffering m-0 text-xs text-content-secondary" role="status">
					正在准备下一首…
				</p>
			</div>
		</div>
	</div>
</template>

<style scoped>
/* ===== 氛围层 ===== */
.fm-ambient {
	position: absolute;
	left: 0;
	right: 0;
	bottom: 0;
	height: 72%;
	pointer-events: none;
	opacity: .9;
	background: var(--album-glow, radial-gradient(ellipse 70% 50% at 50% 100%, rgba(76, 175, 80, .2), rgba(18, 18, 18, .06), transparent 65%));
	animation: fmAmbientDrift 20s ease-in-out infinite alternate;
}

@keyframes fmAmbientDrift {
	from { transform: translate3d(-2%, 1%, 0) scale(1); }
	to { transform: translate3d(2%, -1%, 0) scale(1.05); }
}

/* ===== 舞台入场/离场 ===== */
.fm-stage {
	position: relative;
	z-index: 1;
}

.fm-cover-stage {
	position: relative;
	width: 288px;
	height: 288px;
	transition: opacity .26s var(--ease-out-expo), transform .26s var(--ease-out-expo), filter .26s var(--ease-out-expo);
	will-change: opacity, transform;
}

.fm-stage--leaving .fm-cover-stage {
	opacity: 0;
	transform: translateY(-12px) scale(.955);
	filter: blur(5px);
}

.fm-stage--enter .fm-cover-stage {
	animation: fmCoverIn .6s cubic-bezier(.22, 1, .36, 1) both;
}

@keyframes fmCoverIn {
	from { opacity: 0; transform: translateY(12px) scale(.955); }
	to { opacity: 1; transform: translateY(0) scale(1); }
}

/* ===== 黑胶唱片 ===== */
.fm-disc {
	position: absolute;
	top: 50%;
	right: -84px;
	width: 232px;
	height: 232px;
	border-radius: 50%;
	transform: translateY(-50%);
	background:
		radial-gradient(circle at 50% 50%, #2a2a2a 0 12%, transparent 12.5%),
		repeating-radial-gradient(circle at 50% 50%, #171717 0 1px, #0c0c0c 2px 4px);
	box-shadow: 0 12px 44px rgba(0, 0, 0, .65), inset 0 0 0 1px rgba(255, 255, 255, .04);
	z-index: 0;
	opacity: .9;
	animation: fmDiscSpin 26s linear infinite;
}

.fm-disc::after {
	content: '';
	position: absolute;
	top: 50%;
	left: 50%;
	width: 34px;
	height: 34px;
	margin: -17px 0 0 -17px;
	border-radius: 50%;
	background: radial-gradient(circle at 40% 35%, #3a3a3a, #1b1b1b 70%);
	box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .06);
}

@keyframes fmDiscSpin {
	from { transform: translateY(-50%) rotate(0deg); }
	to { transform: translateY(-50%) rotate(360deg); }
}

/* ===== 封面镜像与光晕 ===== */
.fm-mirror {
	position: absolute;
	inset: -10%;
	border-radius: 18px;
	overflow: hidden;
	filter: blur(28px) saturate(1.35);
	opacity: .45;
	z-index: 1;
	pointer-events: none;
}

.fm-mirror img {
	width: 100%;
	height: 100%;
	object-fit: cover;
	transform: scale(1.12);
}

.fm-mirror::after {
	content: '';
	position: absolute;
	inset: 0;
	background: radial-gradient(circle at 50% 45%, transparent 30%, rgba(18, 18, 18, .75) 78%);
}

.fm-halo {
	position: absolute;
	inset: -58px;
	border-radius: 50%;
	background: radial-gradient(circle, rgba(76, 175, 80, .3) 0%, transparent 68%);
	filter: blur(28px);
	opacity: .7;
	animation: fmHaloBreath 6s ease-in-out infinite;
	pointer-events: none;
	z-index: 1;
}

@keyframes fmHaloBreath {
	0%, 100% { opacity: .5; transform: scale(.98); }
	50% { opacity: .82; transform: scale(1.03); }
}

/* ===== 环形频谱 ===== */
.fm-spectrum {
	position: absolute;
	inset: -104px;
	z-index: 2;
	pointer-events: none;
}

.fm-spectrum__bar {
	position: absolute;
	left: 50%;
	top: 50%;
	width: 2px;
	height: 200px;
	transform-origin: 50% 0;
	transform: rotate(calc(var(--i) * 10deg));
}

.fm-spectrum__bar i {
	position: absolute;
	left: 0;
	bottom: 0;
	width: 2px;
	height: 15px;
	border-radius: 2px;
	background: linear-gradient(to top, rgba(76, 175, 80, 0), rgba(76, 175, 80, .8));
	transform-origin: 50% 100%;
	animation: fmSpecBounce var(--dur) ease-in-out infinite alternate;
	animation-delay: var(--delay);
}

@keyframes fmSpecBounce {
	from { transform: scaleY(.16); opacity: .25; }
	to { transform: scaleY(1); opacity: .9; }
}

/* ===== 封面主体与指针视差 ===== */
.fm-cover-wrap {
	position: relative;
	z-index: 3;
	width: 100%;
	height: 100%;
	transform: perspective(1000px) rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg));
	transform-style: preserve-3d;
	will-change: transform;
}

.fm-cover {
	position: relative;
	width: 100%;
	height: 100%;
	border-radius: 12px;
	overflow: hidden;
	background: linear-gradient(135deg, #1c2a26, #101815);
	box-shadow: var(--shadow-custom), 0 18px 50px rgba(0, 0, 0, .45);
	animation: fmCoverBreath 6s ease-in-out infinite;
	transform-origin: center;
}

@keyframes fmCoverBreath {
	0%, 100% { transform: scale(1); }
	50% { transform: scale(1.006); }
}

.fm-cover__img {
	position: absolute;
	inset: 0;
	width: 100%;
	height: 100%;
	object-fit: cover;
	opacity: 0;
	transition: opacity .5s ease;
}

.fm-cover__img.is-loaded {
	opacity: 1;
}

.fm-cover__empty {
	position: absolute;
	inset: 0;
	display: flex;
	align-items: center;
	justify-content: center;
	color: var(--color-content-secondary);
}

.fm-sheen {
	position: absolute;
	inset: 0;
	z-index: 4;
	pointer-events: none;
	opacity: 0;
	transition: opacity .3s ease;
	background: radial-gradient(circle at var(--mx, 50%) var(--my, 50%), rgba(255, 255, 255, .26), rgba(255, 255, 255, .06) 30%, transparent 58%);
	mix-blend-mode: screen;
}

.fm-cover-stage:hover .fm-sheen {
	opacity: 1;
}

/* ===== 标题逐字入场 ===== */
.fm-title {
	letter-spacing: .015em;
}

.fm-title__char {
	display: inline-block;
	animation: fmCharIn .55s cubic-bezier(.22, 1, .36, 1) both;
	animation-delay: calc(var(--ci) * 28ms);
}

@keyframes fmCharIn {
	from { opacity: 0; transform: translateY(14px); filter: blur(4px); }
	to { opacity: 1; transform: translateY(0); filter: blur(0); }
}

.fm-stage--leaving .fm-title__char {
	opacity: 0;
	transform: translateY(-14px);
	filter: blur(4px);
	transition: opacity .22s ease, transform .22s ease, filter .22s ease;
	animation: none;
}

.fm-stage--leaving .fm-meta,
.fm-stage--leaving .fm-controls {
	opacity: 0;
	transition: opacity .18s ease;
}

.fm-stage--enter .fm-meta {
	animation: fmFadeUp .5s cubic-bezier(.22, 1, .36, 1) .22s both;
}

.fm-stage--enter .fm-controls {
	animation: fmFadeUp .5s cubic-bezier(.22, 1, .36, 1) .3s both;
}

@keyframes fmFadeUp {
	from { opacity: 0; transform: translateY(8px); }
	to { opacity: 1; transform: translateY(0); }
}

/* ===== 按钮与收藏反馈 ===== */
.fm-play-wrap {
	position: relative;
	display: inline-flex;
}

.fm-play-wrap::before {
	content: '';
	position: absolute;
	inset: -4px;
	border-radius: 50%;
	background: conic-gradient(from 0deg, transparent, rgba(255, 255, 255, .45), transparent 40%);
	opacity: 0;
	transition: opacity .3s ease;
	animation: fmPlaySheen 2.6s linear infinite;
	z-index: 0;
}

.fm-play-wrap:hover::before {
	opacity: 1;
}

@keyframes fmPlaySheen {
	from { transform: rotate(0deg); }
	to { transform: rotate(360deg); }
}

.fm-heart-pop {
	animation: fmHeartPop .34s cubic-bezier(.22, 1, .36, 1);
}

@keyframes fmHeartPop {
	0% { transform: scale(1); }
	42% { transform: scale(1.3); }
	100% { transform: scale(1); }
}

.fm-burst {
	position: absolute;
	inset: 0;
	pointer-events: none;
}

.fm-burst span {
	position: absolute;
	left: 50%;
	top: 50%;
	width: 3px;
	height: 3px;
	margin: -1.5px 0 0 -1.5px;
	border-radius: 50%;
	background: var(--color-accent-green);
	animation: fmBurst .62s ease-out forwards;
	opacity: 0;
}

@keyframes fmBurst {
	0% { opacity: 1; transform: rotate(var(--a)) translateX(0) scale(1); }
	100% { opacity: 0; transform: rotate(var(--a)) translateX(var(--d)) scale(.35); }
}

/* ===== 续流提示 ===== */
.fm-buffering {
	animation: fmBufferPulse 1.4s ease-in-out infinite;
}

@keyframes fmBufferPulse {
	0%, 100% { opacity: .4; }
	50% { opacity: 1; }
}

/* ===== 暂停时冻结氛围动画 ===== */
.fm-page:not(.fm-page--playing) .fm-cover,
.fm-page:not(.fm-page--playing) .fm-halo,
.fm-page:not(.fm-page--playing) .fm-ambient,
.fm-page:not(.fm-page--playing) .fm-disc,
.fm-page:not(.fm-page--playing) .fm-spectrum__bar i {
	animation-play-state: paused;
}

/* ===== 性能模式 ===== */
.fm-page--perf .fm-disc,
.fm-page--perf .fm-mirror,
.fm-page--perf .fm-halo,
.fm-page--perf .fm-spectrum,
.fm-page--perf .fm-sheen {
	display: none;
}

.fm-page--perf .fm-ambient,
.fm-page--perf .fm-cover {
	animation: none;
}

/* ===== 响应式 ===== */
@media (max-width: 768px) {
	.fm-disc,
	.fm-spectrum {
		display: none;
	}
}

/* ===== 系统减弱动效 ===== */
@media (prefers-reduced-motion: reduce) {
	.fm-page .fm-disc,
	.fm-page .fm-spectrum,
	.fm-page .fm-burst {
		display: none;
	}

	.fm-page *,
	.fm-page *::before,
	.fm-page *::after {
		animation: none !important;
		transition: none !important;
	}
}
</style>
