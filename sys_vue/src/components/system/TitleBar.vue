<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';
import CustomButton from '../custom/CustomButton.vue';
import { useUiStore } from '../../store/ui';
import brandMarkUrl from '../../assets/llmusic-mark.svg';

const isMaximized = ref(false);
let removeListener: (() => void) | null = null;

onMounted(async () => {
  const result = await window.electronAPI.isWindowMaximized();
  isMaximized.value = !!result.maximized;
  removeListener = window.electronAPI.onWindowMaximizedChange((maximized) => { isMaximized.value = maximized; });
});

onUnmounted(() => { if (removeListener) removeListener(); });

const minimizeWindow = () => window.electronAPI.windowMinimize();
const maximizeRestoreWindow = () => isMaximized.value ? window.electronAPI.windowRestore() : window.electronAPI.windowMaximize();
const closeWindow = () => window.electronAPI.windowClose();

const uiStore = useUiStore();
</script>

<template>
  <div class="w-full h-[32px] bg-surface-base text-content-base flex flex-row items-center relative z-[200] border-b border-line-base select-none">
    <div class="w-full h-full flex justify-between items-center" style="-webkit-app-region: drag">
      <div class="flex items-center pl-3 gap-2 flex-1 min-w-0 max-md:pl-2 max-md:gap-1.5">
        <div class="flex items-center justify-center shrink-0">
          <img
            :src="brandMarkUrl"
            alt=""
            aria-hidden="true"
            draggable="false"
            class="pointer-events-none h-5 w-5 rounded-[5px] shadow-[0_0_12px_rgba(167,242,110,0.2)]"
          />
        </div>
        <span class="text-xs font-medium leading-normal text-content-base truncate transition-colors duration-200 max-md:text-2xs">LLMusic</span>
        <div style="-webkit-app-region: no-drag">
          <CustomButton type="icon-only" size="small" icon="cog" icon-size="small"
            customClass="title-bar__button" @click="uiStore.setView('settings')" title="设置" />
        </div>
      </div>

      <div class="flex shrink-0" style="-webkit-app-region: no-drag">
        <CustomButton v-if="!uiStore.isSidebarVisible" type="icon-only" size="small" icon="bars" icon-size="small"
          customClass="title-bar__button"
          @click="uiStore.showSidebar()" title="显示侧边栏" />
        <CustomButton type="icon-only" size="small" icon="minus" icon-size="small"
          customClass="title-bar__button" @click="minimizeWindow" title="最小化" aria-label="最小化" />
        <CustomButton type="icon-only" size="small" :icon="isMaximized ? 'window-restore' : 'square-o'"
          icon-size="small" customClass="title-bar__button" @click="maximizeRestoreWindow"
          :title="isMaximized ? '还原' : '最大化'" :aria-label="isMaximized ? '还原' : '最大化'" />
        <CustomButton type="icon-only" size="small" icon="times" icon-size="small"
          customClass="hover:!bg-accent-danger hover:!text-content-base" @click="closeWindow" title="关闭" aria-label="关闭" />
      </div>
    </div>
  </div>
</template>

