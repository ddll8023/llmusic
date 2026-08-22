<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue';
import { useId } from 'vue';
import FAIcon from '../common/FAIcon.vue';

interface SelectOption {
	value: string | number
	label: string
}

const props = withDefaults(defineProps<{
	modelValue?: string | number
	options?: SelectOption[]
	size?: 'small' | 'medium' | 'large'
	placeholder?: string
	disabled?: boolean
	customClass?: string
	placement?: 'top' | 'bottom'
	ariaLabel?: string
}>(), {
	modelValue: '',
	options: () => [],
	size: 'medium',
	placeholder: '请选择',
	disabled: false,
	customClass: '',
	placement: 'bottom',
	ariaLabel: '',
});

const emit = defineEmits<{
	(e: 'update:modelValue', value: string | number): void
	(e: 'change', value: string | number): void
}>();

const uid = useId();
const listboxId = `custom-select-listbox-${uid}`;

const isOpen = ref(false);
const selectRef = ref<any>(null);
const triggerRef = ref<HTMLButtonElement | null>(null);
const optionRefs = ref<(HTMLButtonElement | null)[]>([]);

const selectedOption = computed(() => props.options.find((opt: any) => opt.value === props.modelValue));

const sizeTriggerMap: Record<string, string> = {
	small: 'min-h-[32px] px-2 text-xs',
	medium: 'min-h-[40px] px-3 text-sm',
	large: 'min-h-[48px] px-4 text-base',
};

const sizeOptionsMap: Record<string, string> = {
	small: 'max-h-[160px]',
	medium: 'max-h-[200px]',
	large: 'max-h-[240px]',
};

const dropdownClasses = computed(() => {
	const base = 'absolute left-0 right-0 z-[300] bg-surface-elevated border border-line-base rounded shadow-lg overflow-y-auto';
	const size = sizeOptionsMap[props.size] || sizeOptionsMap.medium;
	const pos = props.placement === 'top' ? 'bottom-full mb-1' : 'top-full mt-1';
	return [base, size, pos].join(' ');
});

const triggerClasses = computed(() => {
	const base = 'w-full flex items-center justify-between border border-line-base rounded cursor-pointer transition-[border-color,background-color] duration-200 hover:border-accent-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-green/60';
	const size = sizeTriggerMap[props.size] || sizeTriggerMap.medium;
	const state = props.disabled ? 'opacity-50 cursor-not-allowed bg-surface-base' : 'bg-surface-elevated';
	return [base, size, state].join(' ');
});

const handleSelect = (option: any) => {
	if (props.disabled) return;
	emit('update:modelValue', option.value);
	emit('change', option.value);
	isOpen.value = false;
	triggerRef.value?.focus();
};

const openDropdown = async (focusIndex = 0) => {
	if (props.disabled || isOpen.value) return;
	isOpen.value = true;
	await nextTick();
	focusOption(focusIndex);
};

const focusOption = (index: number) => {
	if (props.disabled || !isOpen.value) return;
	const opts = optionRefs.value;
	if (opts.length === 0) return;
	const clamped = Math.max(0, Math.min(index, opts.length - 1));
	opts[clamped]?.focus();
};

const currentIndex = () => {
	const opts = optionRefs.value;
	for (let i = 0; i < opts.length; i++) {
		if (opts[i] === document.activeElement) return i;
	}
	return -1;
};

const handleToggle = () => {
	if (props.disabled) return;
	if (isOpen.value) {
		isOpen.value = false;
	} else {
		openDropdown(selectedOption.value ? Math.max(0, props.options.findIndex((o) => o.value === props.modelValue)) : 0);
	}
};

const handleTriggerKeydown = (event: KeyboardEvent) => {
	if (props.disabled) return;
	if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
		event.preventDefault();
		if (isOpen.value) {
			focusOption(event.key === 'ArrowDown' ? currentIndex() + 1 : currentIndex() - 1);
		} else {
			openDropdown(event.key === 'ArrowDown' ? 0 : props.options.length - 1);
		}
	} else if (event.key === 'Escape') {
		isOpen.value = false;
	}
};

const handleContainerKeydown = (event: KeyboardEvent) => {
	if (!isOpen.value) return;
	const idx = currentIndex();
	if (event.key === 'Escape') {
		event.preventDefault();
		isOpen.value = false;
		triggerRef.value?.focus();
	}
	if (event.key === 'ArrowDown') { event.preventDefault(); focusOption(idx + 1); }
	if (event.key === 'ArrowUp') { event.preventDefault(); focusOption(idx - 1); }
	if (event.key === 'Home') { event.preventDefault(); focusOption(0); }
	if (event.key === 'End') { event.preventDefault(); focusOption(props.options.length - 1); }
};

const handleClickOutside = (event: any) => {
	if (selectRef.value && !selectRef.value.contains(event.target)) {
		isOpen.value = false;
	}
};

onMounted(() => document.addEventListener('click', handleClickOutside));
onUnmounted(() => document.removeEventListener('click', handleClickOutside));
</script>

<template>
	<div ref="selectRef" class="relative" :class="customClass">
		<button ref="triggerRef" type="button" :disabled="disabled" :class="triggerClasses"
			role="combobox" :aria-label="ariaLabel || undefined" aria-haspopup="listbox"
			:aria-expanded="isOpen" :aria-controls="isOpen ? listboxId : undefined"
			@click="handleToggle" @keydown="handleTriggerKeydown">
			<span :class="selectedOption ? 'text-content-base' : 'text-content-disabled'">
				{{ selectedOption ? selectedOption.label : placeholder }}
			</span>
			<FAIcon :name="isOpen ? 'chevron-up' : 'chevron-down'" size="small" color="secondary" />
		</button>

		<Transition name="fade">
			<div v-if="isOpen && !disabled" :id="listboxId" role="listbox"
				:class="dropdownClasses" tabindex="-1"
				@keydown="handleContainerKeydown">
				<button v-for="(option, index) in options" :key="index" type="button"
					:ref="(el: any) => optionRefs[index] = el"
					role="option" :aria-selected="option.value === props.modelValue"
					class="block w-full text-left px-3 py-2 cursor-pointer text-sm transition-[background-color,color] duration-150 hover:bg-overlay-light focus-visible:outline-none focus-visible:bg-overlay-medium"
					:class="option.value === props.modelValue ? 'text-accent-green bg-overlay-light/50' : 'text-content-base'"
					@click="handleSelect(option)">
					{{ option.label }}
				</button>
			</div>
		</Transition>
	</div>
</template>