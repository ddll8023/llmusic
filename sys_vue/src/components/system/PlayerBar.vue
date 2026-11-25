<!-- 底部固定播放栏：主内容区宽度（歌词页整宽），含封面与歌曲信息、收藏/更多、播放模式、播放控制、进度、音量、歌词/桌面歌词/播放列表入口 -->
<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch, computed } from 'vue';
import { usePlayerStore, PlayMode } from '../../store/player';
import { useMediaStore } from '../../store/media';
import { useLyricsStore } from '../../store/lyrics';
import { useDesktopLyricsStore } from '../../store/desktopLyrics';
import { useUiStore } from '../../store/ui';
import { usePlaylistStore } from '../../store/playlist';
import { audioEngine } from '../../core/audio/engine';
import defaultCoverImage from '../../assets/default_img.jpg';
import { formatTime } from '../../utils/timeUtils';
import { useAlbumColors } from '../../composables/useAlbumColors';
import ContextMenu from '../common/ContextMenu.vue';

const playerStore = usePlayerStore();
const mediaStore = useMediaStore();
const uiStore = useUiStore();
const desktopLyricsStore = useDesktopLyricsStore();
const playlistStore = usePlaylistStore();

// ── 音量弹层 ──
const timelineRef = ref<HTMLElement | null>(null);
const volumeRef = ref<HTMLElement | null>(null);
const volumeTriggerRef = ref<HTMLElement | null>(null);
const isVolumePopupVisible = ref(false);
const volumePopupPos = ref({ top: 0, left: 0 });
let volumePopupTimer: ReturnType<typeof setTimeout> | null = null;

const showVolumePopup = () => {
  if (volumePopupTimer) clearTimeout(volumePopupTimer);
  if (!volumeTriggerRef.value) return;
  const rect = volumeTriggerRef.value.getBoundingClientRect();
  volumePopupPos.value = {
    top: rect.top - 8,
    left: rect.left + rect.width / 2
  };
  isVolumePopupVisible.value = true;
};
const hideVolumePopup = () => {
  if (volumePopupTimer) clearTimeout(volumePopupTimer);
  volumePopupTimer = setTimeout(() => { isVolumePopupVisible.value = false; }, 150);
};

// ── 封面 ──
const coverImage = ref<string | null>(null);
const isLoadingCover = ref(false);
const coverLoadError = ref(false);
const isDraggingVolume = ref(false);
const { colors, extractFromImage, defaultGlow } = useAlbumColors();

const progressPct = computed(() =>
  playerStore.duration > 0 ? Math.min(1, playerStore.currentTime / playerStore.duration) : 0
)

const hasValidSong = computed(() => {
  if (playerStore.isOnlineSong) return true;
  if (!playerStore.currentSong) return false;
  return mediaStore.songs.some((s) => s.id === playerStore.currentSong!.id)
});

const uiShowPlaylist = computed(() => uiStore.isPlaylistVisible);

// ── 媒体会话 ──
const initMediaSession = () => {
    if ('mediaSession' in navigator) {
        navigator.mediaSession.setActionHandler('play', () => {
            if (!playerStore.playing) { playerStore.setPlaying(true); }
        });
        navigator.mediaSession.setActionHandler('pause', () => {
            if (playerStore.playing) { playerStore.setPlaying(false); }
        });
        navigator.mediaSession.setActionHandler('previoustrack', () => { playerStore.playPrevious(); });
        navigator.mediaSession.setActionHandler('nexttrack', () => { playerStore.playNext(); });
        navigator.mediaSession.setActionHandler('seekto', (details) => {
            if (details.seekTime !== undefined) { playerStore.seek(details.seekTime); }
        });
        try {
            navigator.mediaSession.setActionHandler('seekbackward', (details) => {
                const skipTime = details.seekOffset || 10;
                playerStore.seek(Math.max(0, playerStore.currentTime - skipTime));
            });
            navigator.mediaSession.setActionHandler('seekforward', (details) => {
                const skipTime = details.seekOffset || 10;
                if (playerStore.duration > 0) {
                    playerStore.seek(Math.min(playerStore.duration, playerStore.currentTime + skipTime));
                }
            });
        } catch (error) { console.log('不支持的媒体会话处理程序:', error); }
    }
};

const updateMediaSessionMetadata = () => {
    if (!('mediaSession' in navigator)) return;
    if (!playerStore.currentSong && !playerStore.isOnlineSong) {
        navigator.mediaSession.metadata = null;
        return;
    }
    try {
        navigator.mediaSession.metadata = new MediaMetadata({
            title: displaySongTitle.value || '未知歌曲',
            artist: displaySongArtist.value || '未知艺术家',
            album: playerStore.currentSong?.album || '',
            artwork: [{ src: coverImage.value || defaultCoverImage, sizes: '512x512', type: 'image/jpeg' }]
        });
    } catch (error) { console.error('更新媒体会话元数据失败:', error); }
};

const updateMediaSessionPlaybackState = () => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = playerStore.playing ? 'playing' : 'paused';
};

const updateMediaSessionPosition = () => {
    if (!('mediaSession' in navigator) || playerStore.duration <= 0) return;
    try {
        if ('setPositionState' in navigator.mediaSession) {
            navigator.mediaSession.setPositionState({
                duration: playerStore.duration,
                position: Math.min(playerStore.currentTime || 0, playerStore.duration),
                playbackRate: 1.0
            });
        }
    } catch (error) { console.error('更新媒体会话播放位置失败:', error); }
};

// ── 展示字段 ──
const displaySongTitle = computed(() =>
    playerStore.isOnlineSong ? playerStore.onlineSongName : (playerStore.currentSong?.title || '')
);
const displaySongArtist = computed(() =>
    playerStore.isOnlineSong ? playerStore.onlineSinger : (playerStore.currentSong?.artist || '')
);
const displayDuration = computed(() => formatTime(playerStore.duration));

const progressPercentage = computed(() => {
    if (progressPct.value <= 0) return '2%'
    return `${Math.round(progressPct.value * 100)}%`
});

const volumePercentage = computed(() => `${playerStore.volume * 100}%`);
const volumeDisplayText = computed(() => {
  if (playerStore.muted) return '静音'
  return `${Math.round(playerStore.volume * 100)}%`
})

// ── 交互 ──
const setPlayTime = (event: MouseEvent) => {
    if (!timelineRef.value || playerStore.duration <= 0) return;
    const rect = timelineRef.value.getBoundingClientRect();
    const percent = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    playerStore.seek(percent * playerStore.duration);
};

const toggleMute = () => { playerStore.setMuted(!playerStore.muted); };

const startVolumeChange = (event: MouseEvent) => {
    isDraggingVolume.value = true;
    updateVolume(event);
    document.addEventListener('mousemove', updateVolume);
    document.addEventListener('mouseup', endVolumeChange);
};

function calcVolumeFromEvent(event: MouseEvent): number {
    const target = volumeRef.value
    if (!target) return playerStore.volume
    const rect = target.getBoundingClientRect()
    if (rect.height <= 0) return playerStore.volume
    // 垂直：底部=100%，顶部=0%
    return Math.max(0, Math.min(1, 1 - (event.clientY - rect.top) / rect.height))
}

const updateVolume = (event: MouseEvent) => {
    playerStore.setVolume(calcVolumeFromEvent(event))
};

const endVolumeChange = () => {
    isDraggingVolume.value = false;
    document.removeEventListener('mousemove', updateVolume);
    document.removeEventListener('mouseup', endVolumeChange);
};

const togglePlayPause = () => {
    if (!playerStore.currentSong && !playerStore.isOnlineSong) return;
    playerStore.togglePlay();
};

const togglePlayMode = () => {
    const modes = [PlayMode.SEQUENCE, PlayMode.RANDOM, PlayMode.REPEAT_ONE];
    const currentIndex = modes.indexOf(playerStore.playMode);
    const nextIndex = (currentIndex + 1) % modes.length;
    playerStore.setPlayMode(modes[nextIndex]);
};

const playModeIconName = computed(() => {
    switch (playerStore.playMode) {
        case PlayMode.RANDOM: return 'random';
        case PlayMode.REPEAT_ONE: return 'repeat';
        case PlayMode.SEQUENCE: default: return 'list';
    }
});

/** 音质标签：本地歌曲按实际格式/码率生成，在线歌曲无可信信息时不展示 */
const qualityBadge = computed(() => {
    if (playerStore.isOnlineSong || !playerStore.currentSong) return '';
    const { format, bitrate } = playerStore.currentSong;
    const parts: string[] = [];
    if (format) parts.push(format.toUpperCase());
    if (typeof bitrate === 'number' && bitrate > 0) parts.push(`${Math.round(bitrate / 1000)}kbps`);
    return parts.join(' · ');
});

const loadSongCover = async (songId: string) => {
    if (!songId) { coverImage.value = null; coverLoadError.value = false; return; }
    isLoadingCover.value = true;
    coverLoadError.value = false;
    try {
        const result = await window.electronAPI.getSongCover(songId);
        if (result.success && result.cover) {
            coverImage.value = `data:${result.format};base64,${result.cover}`;
        } else { coverImage.value = null; coverLoadError.value = true; }
    } catch (error) {
        console.error("加载封面时发生异常:", error);
        coverImage.value = null;
        coverLoadError.value = true;
    } finally { isLoadingCover.value = false; }
};

const onCoverImageError = () => {
    coverLoadError.value = true;
    if (coverImage.value !== defaultCoverImage) {
        coverImage.value = defaultCoverImage;
        updateMediaSessionMetadata();
    }
};

// 节奏脉冲状态
const isPulsing = ref(false);
let pulseTimer: ReturnType<typeof setInterval> | null = null;

// 更新专辑封面背景光晕
function updateAlbumGlow(src: string | null) {
  if (!src || src === defaultCoverImage) {
    document.documentElement.style.setProperty('--album-glow', defaultGlow);
    return;
  }
  extractFromImage(src);
}

// 取色完成后把渐变写入全局 CSS 变量（base.css 消费 --album-glow）
watch(() => colors.value.gradient, (gradient) => {
  document.documentElement.style.setProperty('--album-glow', gradient || defaultGlow);
});

const toggleDesktopLyrics = async () => {
    await desktopLyricsStore.setEnabled(!desktopLyricsStore.enabled);
};

const showLyrics = async () => {
    if (!playerStore.isOnlineSong && !playerStore.currentSong) return;
    try {
        const lyricsStore = useLyricsStore()
        if (playerStore.isOnlineSong) {
            if (!lyricsStore.hasLyrics && playerStore.onlineSongMid) {
                await lyricsStore.loadOnlineLyricsByMid(playerStore.onlineSongMid)
            }
        } else if (!lyricsStore.hasLyrics && playerStore.currentSong) {
            await lyricsStore.loadLyrics(playerStore.currentSong.id);
        }
        playerStore.showLyricsDisplay();
    } catch (err) { console.error('显示歌词时出错:', err); }
};

// ── 收藏（本地"我喜欢"歌单）与更多菜单 ──
const FAVORITE_PLAYLIST_NAME = '我喜欢'
const canManageSong = computed(() => !!playerStore.currentSong && !playerStore.isOnlineSong)
const favoritePlaylist = computed(
  () => playlistStore.playlists.find((p) => p.name === FAVORITE_PLAYLIST_NAME) || null
)
const isFavorite = computed(() => {
  const song = playerStore.currentSong
  if (!song || !canManageSong.value) return false
  return favoritePlaylist.value?.songs.includes(song.id) ?? false
})
const favoriteBusy = ref(false)

/** 收藏 / 取消收藏：首次点击时自动创建"我喜欢"歌单 */
const toggleFavorite = async () => {
  const song = playerStore.currentSong
  if (!song || !canManageSong.value || favoriteBusy.value) return
  favoriteBusy.value = true
  try {
    const playlist = favoritePlaylist.value
    if (!playlist) {
      const created = await playlistStore.createPlaylist({ name: FAVORITE_PLAYLIST_NAME })
      if (created.success) {
        await playlistStore.addSongsToPlaylist(created.playlist.id, [song.id])
      }
    } else if (playlist.songs.includes(song.id)) {
      await playlistStore.removeSongsFromPlaylist(playlist.id, [song.id])
    } else {
      await playlistStore.addSongsToPlaylist(playlist.id, [song.id])
    }
  } finally {
    favoriteBusy.value = false
  }
}

// ── 更多菜单 ──
const moreMenu = ref({ show: false, x: 0, y: 0 })
const moreButtonRef = ref<HTMLElement | null>(null)

const toggleMoreMenu = () => {
  if (moreMenu.value.show) {
    moreMenu.value.show = false
    return
  }
  const el = moreButtonRef.value
  if (!el || !canManageSong.value) return
  const rect = el.getBoundingClientRect()
  moreMenu.value = { show: true, x: rect.left, y: rect.top }
}
const closeMoreMenu = () => { moreMenu.value.show = false }

/** 处理"更多"菜单动作，只覆盖当前歌曲可执行的操作 */
const handleMoreAction = async ({ action }: { action: string; song: unknown }) => {
  const song = playerStore.currentSong
  if (!song) return
  switch (action) {
    case 'add-to-playlist':
      playerStore.addToPlaylist(song.id)
      break
    case 'show-lyrics':
      await showLyrics()
      break
    case 'show-in-folder':
      if (song.filePath) await window.electronAPI.showItemInFolder(song.filePath)
      break
    case 'copy-info':
      await window.electronAPI.copyToClipboard(
        `${song.title || '未知歌曲'} - ${song.artist || '未知艺术家'} - ${song.album || '未知专辑'}`
      )
      break
  }
}

// ── Watchers ──
// 切歌（本地）：加载封面；音频装载由 playerStore.playSong 内的引擎调用完成
watch(() => playerStore.currentSong?.id, (newId, oldId) => {
    if (playerStore.isOnlineSong) return;
    if (newId && newId !== oldId) {
        loadSongCover(newId);
        updateMediaSessionMetadata();
    } else if (!newId) {
        coverImage.value = null;
        updateMediaSessionMetadata();
    }
});

// 在线歌曲：封面来自 store 的 onlineCoverUrl
watch(() => [playerStore.isOnlineSong, playerStore.onlineCoverUrl, playerStore.onlineSongName], () => {
    if (playerStore.isOnlineSong) {
        coverImage.value = playerStore.onlineCoverUrl || null;
        updateMediaSessionMetadata();
    }
});

watch(() => playerStore.playing, () => { updateMediaSessionPlaybackState(); });

// 切到单曲循环时若已接近结尾，立即回到开头避免瞬间切歌
watch(() => playerStore.playMode, (newMode) => {
    if (newMode === PlayMode.REPEAT_ONE && playerStore.duration > 0
        && (playerStore.duration - playerStore.currentTime) < 0.5) {
        playerStore.seek(0);
    }
});

watch(() => coverImage.value, () => {
  updateMediaSessionMetadata();
  if (coverImage.value) updateAlbumGlow(coverImage.value);
});
watch(() => playerStore.currentTime, () => { updateMediaSessionPosition(); });

/** 判断焦点是否位于输入类或控件内，避免全局快捷键抢占其按键 */
const isInteractiveTarget = (target: EventTarget | null): boolean => {
    const el = target as HTMLElement | null;
    if (!el || typeof el.closest !== 'function') return false;
    return !!el.closest('input, textarea, select, [contenteditable="true"], [role="slider"], [role="menu"], [role="dialog"]');
};

const handleKeydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || isInteractiveTarget(event.target)) return;
    if (event.key === ' ') {
        event.preventDefault();
        playerStore.togglePlay();
    } else if (event.key === 'ArrowLeft') {
        playerStore.seek(Math.max(0, playerStore.currentTime - 5));
    } else if (event.key === 'ArrowRight') {
        if (playerStore.duration > 0) {
            playerStore.seek(Math.min(playerStore.duration, playerStore.currentTime + 5));
        }
    }
};

onMounted(() => {
    window.addEventListener('keydown', handleKeydown);

    // 引擎接线 → 恢复上次会话 → 恢复音源（暂停态）
    playerStore.attachEngine();
    playerStore.loadPlayerState();
    playerStore.restorePlayback();

    initMediaSession();
    if (playerStore.currentSong) {
        loadSongCover(playerStore.currentSong.id);
        updateMediaSessionMetadata();
        updateMediaSessionPlaybackState();
        updateMediaSessionPosition();
    }

    // 启动节奏脉冲
    pulseTimer = setInterval(() => {
      if (playerStore.playing) {
        isPulsing.value = true;
        setTimeout(() => { isPulsing.value = false; }, 600);
      }
    }, 2400);

    onUnmounted(() => {
        window.removeEventListener('keydown', handleKeydown);
        if (isDraggingVolume.value) {
            document.removeEventListener('mousemove', updateVolume);
            document.removeEventListener('mouseup', endVolumeChange);
        }
        if (pulseTimer) clearInterval(pulseTimer);
        if (volumePopupTimer) clearTimeout(volumePopupTimer);
        if ('mediaSession' in navigator) {
            try {
                navigator.mediaSession.setActionHandler('play', null);
                navigator.mediaSession.setActionHandler('pause', null);
                navigator.mediaSession.setActionHandler('previoustrack', null);
                navigator.mediaSession.setActionHandler('nexttrack', null);
                navigator.mediaSession.setActionHandler('seekto', null);
                navigator.mediaSession.setActionHandler('seekbackward', null);
                navigator.mediaSession.setActionHandler('seekforward', null);
                navigator.mediaSession.metadata = null;
            } catch (error) { console.error('清理媒体会话处理程序失败:', error); }
        }
        audioEngine.dispose();
    });
});
</script>

<template>
  <div class="ribbon-wrap" :class="{ 'is-lyrics-open': playerStore.showLyrics }" role="region" aria-label="播放控制栏">
    <div :class="['ribbon', { 'ribbon-pulse': isPulsing }]">

      <!-- 左侧：封面 / 歌曲信息 / 收藏与更多 -->
      <div class="pb-left">
        <!-- 封面（点击查看歌词） -->
        <button type="button" class="n-cover" @click="showLyrics" title="点击查看歌词" aria-label="查看歌词">
          <img :src="coverImage || defaultCoverImage"
            :class="['rcover-img', isLoadingCover ? 'animate-pulse' : '']"
            alt="专辑封面" @error="onCoverImageError" />
          <!-- 播放中迷你均衡器 -->
          <div class="n-eq" v-if="playerStore.playing && hasValidSong" aria-hidden="true">
            <span v-for="n in 3" :key="n"></span>
          </div>
        </button>

        <div class="pb-info" :title="displaySongTitle + ' - ' + displaySongArtist">
          <template v-if="hasValidSong">
            <div class="rt-name-line">
              <span class="rt-name">{{ displaySongTitle }}</span>
              <span v-if="qualityBadge" class="ribbon-badge">{{ qualityBadge }}</span>
            </div>
            <div class="rt-artist">{{ displaySongArtist }}</div>
          </template>
          <template v-else>
            <div class="rt-name" style="color:var(--color-content-disabled);letter-spacing:2px;font-weight:400">LLMusic</div>
          </template>

          <!-- 本地歌曲：收藏 / 更多 -->
          <div v-if="canManageSong" class="pb-song-actions">
            <button type="button" class="pb-mini-btn" :class="{ active: isFavorite }"
              :title="isFavorite ? '取消收藏' : '收藏'" :aria-label="isFavorite ? '取消收藏' : '收藏'"
              @click.stop="toggleFavorite">
              <i :class="['fa', isFavorite ? 'fa-heart' : 'fa-heart-o']" aria-hidden="true"></i>
            </button>
            <button type="button" ref="moreButtonRef" class="pb-mini-btn" title="更多" aria-label="更多操作"
              @click.stop="toggleMoreMenu">
              <i class="fa fa-ellipsis-h" aria-hidden="true"></i>
            </button>
          </div>
        </div>
      </div>

      <!-- 中部：模式 / 播放控制 / 音量 一行，进度在下 -->
      <div class="pb-center">
        <div class="pb-controls">
          <button class="rbtn" title="播放模式" aria-label="切换播放模式" :class="{ 'active': playerStore.playMode !== 'sequence' }" @click="togglePlayMode"><i class="fa" :class="'fa-' + playModeIconName" aria-hidden="true"></i></button>
          <button class="rbtn" title="上一首" aria-label="上一首" @click="playerStore.playPrevious"><i class="fa fa-step-backward" aria-hidden="true"></i></button>
          <button class="rbtn n-aux-play" title="播放/暂停" :aria-label="playerStore.playing ? '暂停' : '播放'"
            @click="togglePlayPause"><i :class="['fa', playerStore.playing ? 'fa-pause' : 'fa-play']" aria-hidden="true"></i></button>
          <button class="rbtn" title="下一首" aria-label="下一首" @click="playerStore.playNext()"><i class="fa fa-step-forward" aria-hidden="true"></i></button>

          <div class="rvol" title="音量">
            <div class="rvol-trigger"
              ref="volumeTriggerRef"
              @mouseenter="showVolumePopup"
              @mouseleave="hideVolumePopup">
              <button type="button" class="rvol-icon"
                :aria-label="playerStore.muted || playerStore.volume === 0 ? '取消静音' : '静音'"
                :title="playerStore.muted || playerStore.volume === 0 ? '取消静音' : '静音'"
                @keydown.up.prevent="playerStore.setVolume(Math.min(1, playerStore.volume + 0.05))"
                @keydown.down.prevent="playerStore.setVolume(Math.max(0, playerStore.volume - 0.05))"
                @keydown.home.prevent="playerStore.setVolume(0)"
                @keydown.end.prevent="playerStore.setVolume(1)"
                @click="toggleMute"><i :class="['fa', 'fa-fw', playerStore.muted || playerStore.volume === 0 ? 'fa-volume-off' : playerStore.volume < 0.5 ? 'fa-volume-down' : 'fa-volume-up']" aria-hidden="true"></i></button>
            </div>
          </div>
        </div>

        <div class="rprog">
          <span class="rprog-time" aria-hidden="true">{{ formatTime(playerStore.currentTime) }}</span>
          <div ref="timelineRef" class="rprog-track" role="slider" tabindex="0"
            aria-label="播放进度" aria-valuemin="0" :aria-valuemax="Math.round(playerStore.duration)"
            :aria-valuenow="Math.round(playerStore.currentTime)"
            @click="setPlayTime"
            @keydown.left.prevent="playerStore.seek(Math.max(0, playerStore.currentTime - 5))"
            @keydown.right.prevent="playerStore.seek(Math.min(playerStore.duration, playerStore.currentTime + 5))"
            @keydown.home.prevent="playerStore.seek(0)"
            @keydown.end.prevent="playerStore.seek(playerStore.duration)">
            <div class="rprog-rail">
              <div class="rprog-fill" :style="{ width: progressPercentage }"></div>
            </div>
          </div>
          <span class="rprog-time" aria-hidden="true">{{ displayDuration }}</span>
        </div>
      </div>

      <!-- 右侧：歌词 / 桌面歌词 / 播放列表 -->
      <div class="pb-right">
        <div class="rbtn-group">
          <button class="rbtn" title="歌词" aria-label="查看歌词" @click="showLyrics"><i class="fa fa-file-text-o" aria-hidden="true"></i></button>
          <button class="rbtn" title="桌面歌词" aria-label="桌面歌词" :class="{ 'active': desktopLyricsStore.enabled }" @click="toggleDesktopLyrics"><i class="fa fa-desktop" aria-hidden="true"></i></button>
          <button class="rbtn" title="播放列表" aria-label="播放列表" :class="{ 'active': uiShowPlaylist }" @click="uiStore.togglePlaylist()"><i class="fa fa-bars" aria-hidden="true"></i></button>
        </div>
      </div>
    </div>
  </div>

  <!-- 更多操作菜单（仅本地歌曲） -->
  <ContextMenu :show="moreMenu.show" :x="moreMenu.x" :y="moreMenu.y"
    :song="playerStore.currentSong" menu-type="player"
    @close="closeMoreMenu" @action="handleMoreAction" />

  <!-- Teleport 音量弹层到 body，避免 overflow 裁剪 -->
  <Teleport to="body">
    <div class="rvol-popup" :class="{ 'is-visible': isVolumePopupVisible }"
      :style="{ top: volumePopupPos.top + 'px', left: volumePopupPos.left + 'px' }"
      @mouseenter="showVolumePopup"
      @mouseleave="hideVolumePopup">
      <span ref="volumeRef" class="rvol-bar" role="slider" tabindex="0"
        aria-label="音量" aria-valuemin="0" aria-valuemax="100"
        :aria-valuenow="Math.round(playerStore.volume * 100)"
        @mousedown="startVolumeChange"
        @keydown.up.prevent="playerStore.setVolume(Math.min(1, playerStore.volume + 0.05))"
        @keydown.down.prevent="playerStore.setVolume(Math.max(0, playerStore.volume - 0.05))"
        @keydown.home.prevent="playerStore.setVolume(0)"
        @keydown.end.prevent="playerStore.setVolume(1)">
        <span class="rvol-fill" :style="{ height: volumePercentage }"></span>
        <span class="rvol-thumb" :style="{ top: (100 - playerStore.volume * 100) + '%' }"></span>
      </span>
      <span class="rvol-value">{{ volumeDisplayText }}</span>
    </div>
  </Teleport>
</template>

<style scoped>
/* ===== 外层容器（底部固定，只占主内容区） ===== */
.ribbon-wrap {
  position: fixed;
  bottom: 0;
  left: var(--playerbar-left, 0px);
  right: 0;
  z-index: 210;
}
/* 歌词页覆盖侧边栏，播放栏改为整窗宽度贴底 */
.ribbon-wrap.is-lyrics-open {
  left: 0;
}

/* ===== Ribbon 主体（底部播放栏） ===== */
.ribbon {
  display: flex;
  align-items: center;
  gap: 16px;
  height: var(--playerbar-height, 75px);
  padding: 0 16px;
  border-top: 1px solid rgba(255,255,255,.06);
  background: var(--glass-playerbar-bg);
  backdrop-filter: saturate(1.4) brightness(1.05) blur(10px);
  -webkit-backdrop-filter: saturate(1.4) brightness(1.05) blur(10px);
  box-shadow: 0 -4px 16px rgba(0, 0, 0, .25);
  position: relative;
}

/* ===== 左 / 中 / 右三块 ===== */
.pb-left {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1 1 0;
  min-width: 0;
}
.pb-center {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: center;
  gap: 2px;
  flex: 0 1 460px;
  min-width: 0;
}
.pb-right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  flex: 1 1 0;
  min-width: 0;
}
/* 中间控制行：上一首 / 播放 / 下一首 */
.pb-controls {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  height: 30px;
}

/* ===== 封面 ===== */
.n-cover {
  flex-shrink: 0;
  width: 46px;
  height: 46px;
  border-radius: 8px;
  overflow: hidden;
  cursor: pointer;
  position: relative;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}
.n-cover::after {
  content: '';
  position: absolute; inset: 0;
  background: linear-gradient(135deg, rgba(255,255,255,.06), transparent);
  border-radius: inherit;
  pointer-events: none;
}
.n-cover:hover {
  transform: scale(1.04);
  box-shadow: 0 0 20px rgba(255,255,255,.06);
}
.rcover-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

/* ===== 播放中迷你均衡器（封面右下角） ===== */
.n-eq {
  position: absolute;
  right: 4px;
  bottom: 4px;
  z-index: 2;
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 14px;
  padding: 2px 3px;
  border-radius: 7px;
  background: rgba(0,0,0,.5);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  pointer-events: none;
}
.n-eq span {
  width: 2.5px;
  border-radius: 2px;
  background: linear-gradient(to top, var(--color-accent-green), #a5d6a7);
  animation: eqBounce 0.9s ease-in-out infinite;
}
.n-eq span:nth-child(1) { animation-delay: 0s; }
.n-eq span:nth-child(2) { animation-delay: 0.22s; }
.n-eq span:nth-child(3) { animation-delay: 0.44s; }
@keyframes eqBounce {
  0%, 100% { height: 3px; }
  50% { height: 10px; }
}

/* ===== 歌曲信息与收藏 / 更多 ===== */
.pb-info {
  flex: 1 1 auto;
  min-width: 0;
  max-width: 220px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1px;
}
.rt-name-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.rt-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--color-content-base);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  flex: 0 1 auto;
}
.pb-song-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-top: 1px;
}
.pb-mini-btn {
  width: 20px;
  height: 18px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: rgba(255,255,255,.42);
  font-size: 12px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color .15s ease, color .15s ease;
}
.pb-mini-btn:hover {
  background: rgba(255,255,255,.08);
  color: var(--color-content-base);
}
.pb-mini-btn.active {
  color: var(--color-accent-green);
}
.rt-artist {
  font-size: 11px;
  color: var(--color-content-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ===== 音质标签 ===== */
.ribbon-badge {
  font-size: 10px;
  padding: 2px 8px;
  border-radius: 20px;
  background: rgba(255,255,255,.05);
  color: var(--color-content-tertiary);
  white-space: nowrap;
  flex-shrink: 0;
  letter-spacing: 0.3px;
  transition: background 0.3s ease, color 0.3s ease;
}
.ribbon:hover .ribbon-badge {
  background: rgba(76,175,80,.12);
  color: var(--color-accent-green);
}

/* ===== 按钮通用 ===== */
.rbtn-group {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}
.rbtn {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: rgba(255,255,255,.5);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  transition: background-color 0.2s ease, color 0.2s ease;
  flex-shrink: 0;
}
.rbtn:hover {
  background: rgba(255,255,255,.08);
  color: var(--color-content-base);
}
.rbtn.active {
  color: var(--color-accent-green);
}

/* 中部播放按钮 — 绿色实心圆 */
.n-aux-play {
  width: 30px;
  height: 30px;
  background: var(--color-accent-green);
  font-size: 13px;
  color: #fff;
  box-shadow: 0 0 12px rgba(76,175,80,.28);
}
.n-aux-play:hover {
  background: var(--color-accent-green-hover);
  color: #fff;
}

/* ===== 进度 ===== */
.rprog {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}
.rprog-time {
  font-size: 10px;
  color: var(--color-content-tertiary);
  font-variant-numeric: tabular-nums;
  min-width: 34px;
  text-align: center;
  transition: color 0.3s;
}
.ribbon:hover .rprog-time { color: var(--color-content-secondary); }
.rprog-track {
  flex: 1;
  height: 16px;
  display: flex;
  align-items: center;
  cursor: pointer;
}
.rprog-rail {
  flex: 1;
  height: 3px;
  background: rgba(255,255,255,.07);
  border-radius: 3px;
  position: relative;
  transition: height 0.25s ease;
}
.ribbon:hover .rprog-rail { height: 5px; }
.rprog-fill {
  height: 100%;
  background: linear-gradient(90deg, var(--color-content-base), rgba(255,255,255,.7));
  border-radius: 3px;
  position: relative;
  transition: width 0.3s ease;
}
.rprog-fill::after {
  content: '';
  position: absolute;
  right: -4px;
  top: 50%;
  transform: translateY(-50%);
  width: 7px;
  height: 7px;
  background: var(--color-content-base);
  border-radius: 50%;
  opacity: 0;
  transition: opacity 0.25s ease;
  box-shadow: 0 0 6px rgba(255,255,255,.3);
}
.ribbon:hover .rprog-fill::after { opacity: 1; }

/* ===== 音量 ===== */
.rvol {
  flex-shrink: 0;
  cursor: pointer;
  padding: 3px 8px;
  border-radius: 50px;
  transition: background 0.25s;
}
.rvol:hover { background: rgba(255,255,255,.04); }

/* 触发区 */
.rvol-trigger {
  display: flex;
  align-items: center;
}

/* Teleport 弹层 — 固定定位，从 body 渲染 */
.rvol-popup {
  position: fixed;
  z-index: 9999;
  transform: translate(-50%, -100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 10px 8px 8px;
  border-radius: 10px;
  background: rgba(0,0,0,.55);
  backdrop-filter: blur(16px) saturate(1.6) brightness(1.1);
  -webkit-backdrop-filter: blur(16px) saturate(1.6) brightness(1.1);
  box-shadow:
    inset 0 0 0 1px rgba(255,255,255,.06),
    0 4px 20px rgba(0,0,0,.5),
    0 8px 40px rgba(0,0,0,.3);
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition:
    opacity 0.2s ease,
    transform 0.25s cubic-bezier(.16,1,.3,1),
    visibility 0s linear 0.25s;
}
.rvol-popup.is-visible {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
  transform: translate(-50%, calc(-100% - 8px));
  transition:
    opacity 0.2s ease,
    transform 0.25s cubic-bezier(.16,1,.3,1),
    visibility 0s linear 0s;
}

/* 垂直轨道 */
.rvol-bar {
  width: 4px;
  height: 80px;
  border-radius: 2px;
  background: rgba(255,255,255,.10);
  position: relative;
  cursor: pointer;
  overflow: hidden;
  box-shadow: inset 0 0 0 1px rgba(255,255,255,.04);
}

/* 填充条（从底部向上） */
.rvol-fill {
  position: absolute;
  bottom: 0;
  width: 100%;
  border-radius: 2px;
  background: linear-gradient(to top,
    rgba(76,175,80,.55),
    rgba(76,175,80,.30) 50%,
    rgba(255,255,255,.75)
  );
  transition: height 0.15s cubic-bezier(.16,1,.3,1);
}

/* 填充玻璃高光 */
.rvol-fill::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: linear-gradient(-90deg,
    rgba(255,255,255,.12) 0%,
    transparent 60%
  );
  pointer-events: none;
}

/* 拖拽手柄 */
.rvol-thumb {
  position: absolute;
  left: 50%;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, rgba(255,255,255,.95), rgba(220,220,220,.8));
  transform: translate(-50%, -50%);
  box-shadow:
    0 0 4px rgba(255,255,255,.25),
    0 0 10px rgba(76,175,80,.12),
    inset 0 0 2px rgba(255,255,255,.6);
  pointer-events: none;
  z-index: 1;
  transition: box-shadow 0.2s ease;
}
.rvol-popup:hover .rvol-thumb {
  box-shadow:
    0 0 6px rgba(255,255,255,.35),
    0 0 18px rgba(76,175,80,.18),
    inset 0 0 2px rgba(255,255,255,.6);
}

/* 音量数值 */
.rvol-value {
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  color: var(--color-content-secondary);
  text-align: center;
  letter-spacing: 0.3px;
  white-space: nowrap;
}

/* 图标 */
.rvol-icon {
  font-size: 14px;
  color: rgba(255,255,255,.45);
  transition: color 0.25s;
  display: block;
  line-height: 1;
}
.rvol:hover .rvol-icon { color: rgba(255,255,255,.75); }

/* ===== 节奏脉冲动画 ===== */
@keyframes ribbonPulse {
  0%, 100% { opacity: 0.85; }
  50% { opacity: 1; }
}
.ribbon-pulse {
  animation: ribbonPulse 0.6s ease-out;
}

/* ===== 响应式 ===== */
@media (max-width: 1080px) {
  .pb-info { max-width: 160px; }
  .ribbon-badge { display: none; }
}
@media (max-width: 900px) {
  .pb-center { flex: 1 1 auto; max-width: 420px; }
  .pb-left { flex: 0 1 auto; }
  .pb-right { flex: 0 0 auto; }
  .pb-info { max-width: 140px; }
}
@media (max-width: 720px) {
  .ribbon { gap: 8px; padding: 0 10px; }
  .n-cover { width: 38px; height: 38px; border-radius: 6px; }
  .pb-info { max-width: 110px; }
  .rt-name { font-size: 12px; }
  .rt-artist { font-size: 10px; }
  .pb-controls { gap: 10px; }
  .rprog-time { min-width: 28px; }
  .rvol-bar { height: 60px; }
  .rvol-popup { padding: 8px 6px 6px; gap: 4px; }
  .rvol-value { font-size: 9px; }
}
@media (max-width: 600px) {
  .rbtn { width: 28px; height: 28px; font-size: 12px; }
  .n-aux-play { width: 28px; height: 28px; font-size: 12px; }
  .rprog-time { display: none; }
  .rvol { padding: 2px 4px; }
  .rvol-bar { height: 48px; }
  .rvol-popup { padding: 6px 5px 5px; gap: 3px; }
  .rvol-value { display: none; }
}
</style>
