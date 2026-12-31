<script setup lang="ts">
// Fork: save button of the task page, which also shows the automatic saves.
import {computed} from 'vue'
import {useI18n} from 'vue-i18n'

import BaseButton from '@/components/base/BaseButton.vue'
import type {TaskSaveState} from '@/composables/useForkTaskSave'

const props = defineProps<{
	state: TaskSaveState
}>()

const emit = defineEmits<{
	'save': []
}>()

const {t} = useI18n({useScope: 'global'})

const label = computed(() => {
	switch (props.state) {
		case 'saving': return t('misc.saving')
		case 'saved': return t('misc.saved')
		default: return t('misc.save')
	}
})
const hint = computed(() => {
	switch (props.state) {
		case 'unsaved': return t('fork.taskSave.unsaved')
		case 'idle': return t('fork.taskSave.upToDate')
		default: return ''
	}
})

</script>

<template>
	<BaseButton
		v-tooltip="hint"
		class="fork-task-save"
		:class="`is-${state}`"
		data-cy="forkTaskSave"
		:data-state="state"
		:aria-busy="state === 'saving'"
		@click="emit('save')"
	>
		<span
			v-if="state === 'saving'"
			class="fork-task-save__spinner"
			aria-hidden="true"
		/>
		<Icon
			v-else
			:icon="state === 'saved' ? 'check' : ['far', 'save']"
		/>
		{{ label }}
	</BaseButton>
</template>

<style lang="scss" scoped>
.fork-task-save {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: .5rem;
	// Its own row, so that the changing label moves nothing around it.
	flex: 1 1 100%;
	min-block-size: $button-height;
	padding-inline: .75rem;
	border: 1px solid var(--grey-300);
	border-radius: $radius;
	font-size: .85rem;
	font-weight: bold;
	color: var(--grey-600);
	background: var(--scheme-main);
	transition: color $transition, background-color $transition, border-color $transition;

	&:hover,
	&:focus-visible {
		color: var(--text);
		border-color: var(--grey-400);
	}

	&.is-unsaved {
		color: #ffffff;
		border-color: transparent;
		background: var(--primary);

		&:hover {
			background: color-mix(in srgb, var(--primary) 85%, black);
		}
	}

	&.is-saving {
		color: var(--text);
		cursor: progress;
	}

	&.is-saved {
		color: var(--success-text, var(--success));
		border-color: color-mix(in srgb, var(--success) 40%, transparent);
		background: color-mix(in srgb, var(--success) 10%, var(--scheme-main));
	}
}

.fork-task-save__spinner {
	inline-size: 1em;
	block-size: 1em;
	border: 2px solid var(--primary);
	border-block-start-color: transparent;
	border-inline-end-color: transparent;
	border-radius: 50%;
	animation: fork-task-save-spin 700ms infinite linear;

	@media (prefers-reduced-motion: reduce) {
		animation: none;
	}
}

@keyframes fork-task-save-spin {
	to {
		transform: rotate(360deg);
	}
}
</style>
