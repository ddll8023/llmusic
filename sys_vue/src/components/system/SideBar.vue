<script setup lang="ts">
/**
 * 侧边栏组件
 * 包含：在线音乐 → 平台导航（动态） → 本地音乐 → 底部功能项
 */
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { useUiStore } from '../../store/ui';
import { useQqmusicStore } from '../../store/qqmusic';
import { usePlaylistStore } from '../../store/playlist';
import { useMediaStore } from '../../store/media';
import { useAuthStore } from '../../store/auth';
import { usePlayerStore } from '../../store/player';
import { useNotificationStore } from '../../store/notification';
import { musicPlatforms, PLATFORM_VISIBILITY_PREFIX } from '../../config/platforms';
import FAIcon from '../common/FAIcon.vue';
import CustomButton from '../custom/CustomButton.vue';

const uiStore = useUiStore();
const qqmusicStore = useQqmusicStore();
const playlistStore = usePlaylistStore();
const mediaStore = useMediaStore();
const authStore = useAuthStore();
const playerStore = usePlayerStore();
const notification = useNotificationStore();

const isCollapsed = computed(() => uiStore.isSidebarCollapsed);
const collapseIcon = computed(() => isCollapsed.value ? 'chevron-right' : 'chevron-left');

// 平台可见性（从 localStorage 读取）
const platformVisibility = ref<Record<string, boolean>>({});

function loadPlatformVisibility() {
  const map: Record<string, boolean> = {};
  for (const platform of musicPlatforms) {
    const stored = localStorage.getItem(`${PLATFORM_VISIBILITY_PREFIX}${platform.id}`);
    // 默认可见（未设置时视为 true）
    map[platform.id] = stored === null ? true : stored === 'true';
  }
  platformVisibility.value = map;
}

// 仅选中可见的平台
const visiblePlatforms = computed(() =>
  musicPlatforms.filter((p) => platformVisibility.value[p.id])
);

onMounted(async () => {
  // 初始化加载失败仅提示一次（onMounted 只执行一次）
  await playlistStore.loadPlaylists();
  if (playlistStore.error) {
    notification.error(`加载歌单失败: ${playlistStore.error}`);
  }

  const librariesResult = await mediaStore.loadLibraries();
  if (!librariesResult.success) {
    notification.error(`加载音乐库失败: ${librariesResult.error || '未知错误'}`);
  }

  await authStore.initAuth();
  loadPlatformVisibility();

  // 监听平台可见性变化
  window.addEventListener('platform-visibility-change', loadPlatformVisibility);

  // 加载 QQ 音乐歌单
  if (authStore.isLoggedIn) {
    qqmusicStore.loadUserPlaylists();
  }
});

onUnmounted(() => {
  // 清理事件监听器，避免泄漏
  window.removeEventListener('platform-visibility-change', loadPlatformVisibility);
});

const handleSetLibrary = (libraryId: any) => {
  // 规范化 libraryId：null / undefined 统一转为 'all'
  const targetLibraryId = libraryId || 'all'

  // 同库只切换视图，不重复触发 setActiveLibrary
  if (mediaStore.activeLibraryId === targetLibraryId) {
    uiStore.setView('main');
    return
  }

  mediaStore.setActiveLibrary(targetLibraryId);
  uiStore.setView('main');
};

const handlePlatformNav = (view: string) => {
  uiStore.setView(view);
};
</script>

<template>
  <div
    :style="{ padding: '24px 20px' }"
    class="bg-surface-sidebar text-content-secondary flex flex-col overflow-hidden flex-1 box-border min-h-0 h-full z-[50] font-sans"
  >
    <!-- Logo 区域 -->
    <div class="flex items-center justify-between mb-6">
      <h1
        v-if="!isCollapsed"
        class="text-xl text-content-base font-bold m-0 leading-normal whitespace-nowrap overflow-hidden"
      >
        LLMusic
      </h1>
      <div class="flex items-center gap-1">
        <CustomButton
          type="icon-only" size="small" :icon="collapseIcon"
          :title="isCollapsed ? '展开侧边栏' : '收缩侧边栏'" circle
          @click="uiStore.toggleSidebarCollapse()"
        />
      </div>
    </div>

    <!-- 导航区（唯一滚动容器） -->
    <div class="flex-1 min-h-0 overflow-y-auto pr-1 -mr-1">

    <!-- 在线音乐 -->
    <div
      class="mb-3 text-2xs font-bold text-content-base uppercase tracking-wider leading-normal"
      :class="isCollapsed ? 'text-center mb-3 after:block after:w-6 after:h-0.5 after:mx-auto after:rounded after:bg-gradient-to-r after:from-transparent after:via-content-secondary after:to-transparent' : 'flex items-center justify-between pl-2'"
    >
      <span v-if="!isCollapsed">在线音乐</span>
    </div>

    <button
      v-for="item in [{ id: 'discover', label: '发现音乐', icon: 'compass', view: 'discover' }]"
      :key="item.id"
      type="button"
      @click="uiStore.setView(item.view)"
      :aria-current="uiStore.currentView === item.view ? 'page' : undefined"
      :class="[
        'flex items-center w-full rounded cursor-pointer whitespace-nowrap overflow-hidden text-sm leading-normal relative transition-[background-color,color] duration-150',
        isCollapsed ? 'justify-center px-1 py-2.5' : 'px-2 py-2.5',
        uiStore.currentView === item.view ? 'bg-surface-overlay text-content-base' : '',
        'hover:bg-surface-overlay hover:text-content-base'
      ]"
    >
      <FAIcon
        :name="item.icon" size="medium" color="primary" :clickable="true"
        :style="{ marginRight: isCollapsed ? '0' : '16px' }"
      />
      <span v-if="!isCollapsed">{{ item.label }}</span>
    </button>

    <!-- 平台导航区（动态渲染） -->
    <template v-for="platform in visiblePlatforms" :key="platform.id">
      <div
        class="mt-4 mb-3 text-2xs font-bold text-content-base uppercase tracking-wider leading-normal"
        :class="isCollapsed ? 'text-center mb-3' : 'flex items-center justify-between pl-2'"
      >
        <span v-if="!isCollapsed">{{ platform.name }}</span>
      </div>

      <button
        v-for="navItem in platform.navItems"
        :key="navItem.id"
        type="button"
        @click="handlePlatformNav(navItem.view)"
        :aria-current="uiStore.currentView === navItem.view ? 'page' : undefined"
        :class="[
          'flex items-center w-full rounded cursor-pointer whitespace-nowrap overflow-hidden text-sm leading-normal relative transition-[background-color,color] duration-150',
          isCollapsed ? 'justify-center px-1 py-2.5' : 'px-2 py-2.5',
          uiStore.currentView === navItem.view ? 'bg-surface-overlay text-content-base' : '',
          'hover:bg-surface-overlay hover:text-content-base'
        ]"
      >
        <FAIcon
          :name="navItem.icon" size="medium" color="primary" :clickable="true"
          :style="{ marginRight: isCollapsed ? '0' : '16px' }"
        />
        <span v-if="!isCollapsed">{{ navItem.label }}</span>
      </button>
    </template>

    <!-- QQ 音乐歌单列表 -->
    <template v-if="qqmusicStore.userPlaylists.length > 0">
        <button
          v-for="playlist in qqmusicStore.userPlaylists" :key="playlist.id"
          type="button"
          @click="qqmusicStore.setCurrentPlaylistId(playlist.id); uiStore.setView('qq-playlist-detail')"
          :aria-current="qqmusicStore.currentPlaylistId === playlist.id ? 'page' : undefined"
          class="group relative flex items-center w-full cursor-pointer whitespace-nowrap overflow-hidden text-sm leading-normal rounded transition-[background-color,color] duration-150 hover:bg-surface-overlay hover:text-content-base"
          :class="[
            isCollapsed ? 'justify-center px-1 py-2.5' : 'px-2 py-2.5',
            qqmusicStore.currentPlaylistId === playlist.id ? 'bg-surface-overlay text-content-base' : ''
          ]"
        >
          <FAIcon
            :name="playlist.id === qqmusicStore.likedPlaylistId ? 'heart' : 'list'" size="medium" color="primary" :clickable="true"
            :style="{ marginRight: isCollapsed ? '0' : '16px' }"
          />
          <span v-if="!isCollapsed" class="flex-1 truncate text-left" :title="playlist.title">{{ playlist.title }}</span>
          <span v-if="!isCollapsed" class="text-2xs text-content-tertiary shrink-0 ml-1">{{ playlist.songCount }}首</span>
        </button>
    </template>
    <div v-else-if="!authStore.isLoggedIn && !isCollapsed" class="text-xs text-content-tertiary pl-2 py-2">
      登录后展示歌单
    </div>
    <div v-else-if="qqmusicStore.playlistsLoading && !isCollapsed" class="text-xs italic text-content-tertiary pl-2 py-2">
      加载中…
    </div>

    <!-- 本地音乐 -->
    <div
      class="mt-4 mb-3 text-2xs font-bold text-content-base uppercase tracking-wider leading-normal"
      :class="isCollapsed ? 'text-center mb-3' : 'flex items-center justify-between pl-2'"
    >
      <span v-if="!isCollapsed">本地音乐</span>
    </div>

    <div
      role="button" tabindex="0"
      @click="handleSetLibrary(null)"
      @keydown.enter.prevent="handleSetLibrary(null)"
      @keydown.space.prevent="handleSetLibrary(null)"
      :aria-label="'所有音乐'"
      :class="[
        'flex items-center rounded cursor-pointer whitespace-nowrap overflow-hidden text-sm leading-normal relative transition-[background-color,color] duration-150',
        isCollapsed ? 'justify-center px-1 py-2.5' : 'px-2 py-2.5',
        uiStore.currentView === 'main' && mediaStore.activeLibraryId === 'all' ? 'bg-surface-overlay text-content-base' : '',
        'hover:bg-surface-overlay hover:text-content-base'
      ]"
    >
      <FAIcon
        name="folder" size="medium" color="primary" :clickable="true"
        :style="{ marginRight: isCollapsed ? '0' : '16px' }"
      />
      <span v-if="!isCollapsed">所有音乐</span>
    </div>

    <div
      v-for="lib in mediaStore.libraries" :key="lib.id"
      role="button" tabindex="0"
      @click="handleSetLibrary(lib.id)"
      @keydown.enter.prevent="handleSetLibrary(lib.id)"
      @keydown.space.prevent="handleSetLibrary(lib.id)"
      :aria-label="lib.name"
      :class="[
        'flex items-center rounded cursor-pointer whitespace-nowrap overflow-hidden text-sm leading-normal relative transition-[background-color,color] duration-150',
        isCollapsed ? 'justify-center px-1 py-2.5' : 'px-2 py-2.5',
        uiStore.currentView === 'main' && mediaStore.activeLibraryId === lib.id ? 'bg-surface-overlay text-content-base' : '',
        'hover:bg-surface-overlay hover:text-content-base'
      ]"
    >
      <FAIcon
        name="music" size="medium" color="primary" :clickable="true"
        :style="{ marginRight: isCollapsed ? '0' : '16px' }"
      />
      <span v-if="!isCollapsed">{{ lib.name }}</span>
    </div>

    <!-- 本地播放列表 -->
    <div
      v-if="!isCollapsed && playlistStore.playlists.length > 0"
      class="mt-3 mb-1 pl-2 text-2xs font-medium text-content-tertiary uppercase tracking-wider leading-normal"
    >
      播放列表
    </div>

    <template v-if="playlistStore.loading">
      <div class="text-xs text-center italic text-content-tertiary py-2">
        <span v-if="!isCollapsed">加载中…</span>
      </div>
    </template>

    <template v-else>
      <div
        v-for="playlist in playlistStore.playlists" :key="playlist.id"
        role="button" tabindex="0"
        @click="playlistStore.loadPlaylistById(playlist.id); uiStore.setView('playlist')"
        @keydown.enter.prevent="playlistStore.loadPlaylistById(playlist.id); uiStore.setView('playlist')"
        @keydown.space.prevent="playlistStore.loadPlaylistById(playlist.id); uiStore.setView('playlist')"
        :aria-label="playlist.name"
        class="group relative flex items-center cursor-pointer whitespace-nowrap overflow-hidden text-sm leading-normal rounded transition-[background-color,color] duration-150 hover:bg-surface-overlay hover:text-content-base"
        :class="[
          isCollapsed ? 'justify-center px-1 py-2.5' : 'px-2 py-2.5 pr-[30px]',
          playlistStore.currentPlaylistId === playlist.id ? 'bg-surface-overlay text-content-base' : ''
        ]"
      >
        <FAIcon
          name="list" size="medium" color="primary" :clickable="true"
          :style="{ marginRight: isCollapsed ? '0' : '16px' }"
        />
        <span v-if="!isCollapsed" class="flex-1 truncate" :title="playlist.name">{{ playlist.name }}</span>
        <div
          v-if="!isCollapsed"
          class="absolute right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-[opacity,transform] duration-150 translate-x-1 group-hover:translate-x-0"
          @click.stop
        >
          <CustomButton type="icon-only" size="small" icon="edit" title="编辑歌单" circle @click="playlistStore.openEditPlaylistDialog(playlist)" />
          <CustomButton type="icon-only" size="small" icon="play" title="播放歌单" circle @click="playlistStore.playPlaylist(playlist.id)" />
        </div>
      </div>
    </template>

    <template v-if="uiStore.developerMode">
      <div
        class="mt-4 mb-3 text-2xs font-bold text-content-base uppercase tracking-wider leading-normal"
        :class="isCollapsed ? 'text-center mb-3' : 'flex items-center justify-between pl-2'"
      >
        <span v-if="!isCollapsed">开发者</span>
      </div>

      <button
        type="button"
        @click="uiStore.setView('operation-log')"
        :aria-current="uiStore.currentView === 'operation-log' ? 'page' : undefined"
        :class="[
          'flex items-center w-full rounded cursor-pointer whitespace-nowrap overflow-hidden text-sm leading-normal relative transition-[background-color,color] duration-150',
          isCollapsed ? 'justify-center px-1 py-2.5' : 'px-2 py-2.5',
          uiStore.currentView === 'operation-log' ? 'bg-surface-overlay text-content-base' : '',
          'hover:bg-surface-overlay hover:text-content-base'
        ]"
      >
        <FAIcon
          name="bug" size="medium" color="primary" :clickable="true"
          :style="{ marginRight: isCollapsed ? '0' : '16px' }"
        />
        <span v-if="!isCollapsed">开发者日志</span>
      </button>
    </template>

    </div>

    <div v-if="!isCollapsed && !playerStore.showLyrics" class="text-2xs text-content-disabled text-center py-2 select-none leading-normal border-t border-line-base pt-3 mt-1">
      LLMusic
    </div>
  </div>
</template>
