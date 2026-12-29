<script setup lang="ts" generic="T extends CalendarTask">
// Fork: what is left to do on a day of the calendar. Nothing while no task of the day has an estimate.
import {computed} from 'vue'
import {useI18n} from 'vue-i18n'

import {useForkDuration, useForkEstimates} from '@/composables/useForkEstimates'
import type {CalendarTask} from '@/helpers/forkCalendar'
import {dayLoad} from '@/helpers/forkEstimate'

const props = defineProps<{
	tasks: readonly T[]
	day: Date
	/** Only the duration, where there is no room for the number of tasks. */
	short?: boolean
}>()

const {t} = useI18n({useScope: 'global'})
const {estimates} = useForkEstimates()
const duration = useForkDuration()

const load = computed(() => dayLoad(props.tasks.filter(task => !task.done), estimates.value, props.day))
const summary = computed(() => t('fork.estimate.day.summary', {
	count: load.value.tasks,
	duration: duration(load.value.minutes),
}, load.value.tasks))
const title = computed(() => load.value.missing > 0
	? `${summary.value} (${t('fork.estimate.day.missing', {count: load.value.missing}, load.value.missing)})`
	: summary.value)
</script>

<template>
	<span
		v-if="load.minutes > 0"
		class="fork-calendar-day-load"
		:title
		data-cy="forkCalendarDayLoad"
	>{{ short ? duration(load.minutes) : summary }}</span>
</template>

<style lang="scss" scoped>
.fork-calendar-day-load {
	overflow: hidden;
	color: var(--grey-500);
	font-size: .7rem;
	font-weight: 500;
	white-space: nowrap;
	text-overflow: ellipsis;
}
</style>
