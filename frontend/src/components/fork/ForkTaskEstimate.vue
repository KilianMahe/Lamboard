<script setup lang="ts">
// Fork: estimated duration on the task page, compared with the time tracked on the task.
import {computed} from 'vue'

import ForkEstimateInput from '@/components/fork/ForkEstimateInput.vue'
import ForkEstimateProgress from '@/components/fork/ForkEstimateProgress.vue'
import TaskPropertyRow from '@/components/tasks/partials/TaskPropertyRow.vue'

import {useForkDuration, useForkTracked} from '@/composables/useForkEstimates'

const props = defineProps<{
	taskId: number
	canWrite: boolean
}>()

const minutes = defineModel<number>({required: true})

const duration = useForkDuration()
const tracked = useForkTracked(() => `task_id = ${props.taskId}`, () => minutes.value > 0)
const over = computed(() => (tracked.value ?? 0) - minutes.value)
</script>

<template>
	<TaskPropertyRow
		name="estimate"
		icon="stopwatch"
		:label="$t('fork.estimate.title')"
		:is-set="minutes > 0"
		:can-write="canWrite"
	>
		<div class="fork-task-estimate">
			<ForkEstimateInput
				v-if="canWrite"
				v-model="minutes"
				class="fork-task-estimate__input"
				:class="{'is-set': minutes > 0}"
				labelledby="task-property-estimate-label"
			/>
			<span v-else>{{ duration(minutes) }}</span>
			<div
				v-if="minutes > 0 && tracked"
				class="fork-task-estimate__tracked"
				data-cy="forkEstimateTracked"
			>
				<ForkEstimateProgress
					:value="tracked"
					:total="minutes"
				/>
				<span>{{ $t('fork.estimate.tracked', {tracked: duration(tracked), estimate: duration(minutes)}) }}</span>
				<span
					v-if="over > 0"
					class="fork-task-estimate__over"
				>{{ $t('fork.estimate.over', {duration: duration(over)}) }}</span>
			</div>
		</div>
	</TaskPropertyRow>
</template>

<style lang="scss" scoped>
.fork-task-estimate {
	flex: 1;
}

.fork-task-estimate__input {
	:deep(.input) {
		block-size: 2rem;
		padding-inline: calc(.5rem - 1px);
		border-color: transparent;
		background: transparent;
		box-shadow: none;
		font-size: inherit;

		&:hover {
			background: var(--scheme-main);
		}

		&:focus {
			border-color: var(--primary);
			background: var(--scheme-main);
		}
	}

	// Offered while editing, so that the panel stays as compact as its other rows.
	&:not(:focus-within) :deep(.fork-estimate-input__presets) {
		display: none;
	}
}

.fork-task-estimate__tracked {
	display: flex;
	flex-direction: column;
	gap: .2rem;
	padding: .35rem .5rem .25rem;
	font-size: .8rem;
	color: var(--grey-600);
}

.fork-task-estimate__over {
	color: var(--danger-text);
	font-weight: 600;
}
</style>
