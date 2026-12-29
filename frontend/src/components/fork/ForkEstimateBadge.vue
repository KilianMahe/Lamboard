<script setup lang="ts">
// Fork: estimated duration of an open task, in lists and on cards. Nothing without an estimate.
import {computed} from 'vue'

import Icon from '@/components/misc/Icon'

import {useForkDuration, useForkEstimates} from '@/composables/useForkEstimates'

const props = defineProps<{
	task: {id?: number, done?: boolean}
}>()

const {estimates} = useForkEstimates()
const duration = useForkDuration()
const minutes = computed(() => props.task.done ? 0 : estimates.value[props.task.id ?? 0] ?? 0)
</script>

<template>
	<span
		v-if="minutes > 0"
		v-tooltip="$t('fork.estimate.title')"
		class="fork-estimate-badge"
		data-cy="forkEstimateBadge"
	>
		<Icon icon="stopwatch" />
		<span class="is-sr-only">{{ $t('fork.estimate.title') }}</span>
		{{ duration(minutes) }}
	</span>
</template>

<style lang="scss" scoped>
.fork-estimate-badge {
	display: inline-flex;
	align-items: center;
	gap: .25rem;
	padding: 0 .4rem;
	border-radius: $radius;
	background: var(--grey-100);
	color: var(--grey-600);
	font-size: .75rem;
	line-height: 1.5;
	white-space: nowrap;

	svg {
		block-size: .65rem;
	}
}
</style>
