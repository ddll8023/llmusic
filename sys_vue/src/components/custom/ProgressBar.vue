<script setup lang="ts">
import { computed } from 'vue'

export interface ProgressBarProps {
	value?: number
	max?: number
	height?: string
	color?: string
	showLabel?: boolean
	ariaLabel?: string
}

const props = withDefaults(defineProps<ProgressBarProps>(), {
	value: 0,
	max: 100,
	height: '8px',
	color: 'accent',
	showLabel: false,
	ariaLabel: '进度',
})

const colorMap: Record<string, string> = {
	accent: 'bg-accent-green',
	primary: 'bg-accent-green',
	secondary: 'bg-content-secondary',
	danger: 'bg-accent-danger',
	warning: 'bg-accent-warning',
}

const percent = computed(() =>
	props.max > 0 ? `${Math.min((props.value / props.max) * 100, 100)}%` : '0%'
)

const percentNumber = computed(() =>
	props.max > 0 ? Math.min(Math.round((props.value / props.max) * 100), 100) : 0
)

const barColor = computed(() => colorMap[props.color] || colorMap.accent)
</script>

<template>
	<div class="flex flex-col gap-1.5 w-full">
		<div v-if="showLabel" class="flex justify-between text-2xs text-content-secondary">
			<span>{{ value }} / {{ max }}</span>
			<span>{{ percent }}</span>
		</div>
		<div class="bg-surface-elevated rounded overflow-hidden" :style="{ height }"
			role="progressbar" :aria-label="ariaLabel" aria-valuemin="0" aria-valuemax="100"
			:aria-valuenow="percentNumber">
			<div class="h-full transition-[width] duration-200 rounded" :class="barColor" :style="{ width: percent }"></div>
		</div>
	</div>
</template>
