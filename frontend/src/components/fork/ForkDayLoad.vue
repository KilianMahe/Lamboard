<script setup lang="ts">
// Fork: load of today on the overview: planned, done and tracked time.
import {computed} from 'vue'
import {useQuery} from '@tanstack/vue-query'

import ForkEstimateProgress from '@/components/fork/ForkEstimateProgress.vue'

import {allTasksQuery} from '@/client/queries/tasks'
import {useForkDuration, useForkEstimates, useForkTracked} from '@/composables/useForkEstimates'
import {useForkProjectPreferences} from '@/composables/useForkProjectPreferences'
import {useGlobalNow} from '@/composables/useGlobalNow'
import {dayFilter, dayLoad} from '@/helpers/forkEstimate'
import {andFilters, excludeProjectsFilter} from '@/helpers/forkProjectPreferences'
import {startOfDay} from '@/helpers/time/dateMath'
import {useAuthStore} from '@/stores/auth'

const authStore = useAuthStore()
const {now} = useGlobalNow()
const {estimates} = useForkEstimates()
const duration = useForkDuration()
const {ready, overviewExcludedIds} = useForkProjectPreferences()

const dayTime = computed(() => startOfDay(now.value).getTime())
const hasEstimates = computed(() => Object.keys(estimates.value).length > 0)

const query = useQuery(computed(() => ({
	...allTasksQuery({
		project: null,
		params: {
			filter: andFilters(`(${dayFilter(new Date(dayTime.value))})`, excludeProjectsFilter(overviewExcludedIds.value)),
			filter_timezone: authStore.settings.timezone,
			sort_by: ['id'],
			order_by: ['asc'],
		},
	}),
	enabled: authStore.authenticated && ready.value && hasEstimates.value,
})))

const load = computed(() => dayLoad(query.data.value ?? [], estimates.value, new Date(dayTime.value)))
const visible = computed(() => load.value.minutes > 0)
const tracked = useForkTracked(
	() => `user_id = ${authStore.info?.id ?? 0} && start_time >= now/d`,
	() => visible.value && Boolean(authStore.info?.id),
)
</script>

<template>
	<section
		v-if="visible"
		class="fork-day-load"
		aria-labelledby="fork-day-load-title"
		data-cy="forkDayLoad"
	>
		<div class="fork-day-load__summary">
			<h2
				id="fork-day-load-title"
				class="fork-day-load__title"
			>
				{{ $t('fork.estimate.day.title') }}
			</h2>
			<strong class="fork-day-load__total">
				{{ $t('fork.estimate.day.summary', {count: load.tasks, duration: duration(load.minutes)}, load.tasks) }}
			</strong>
			<span
				v-if="load.missing > 0"
				class="fork-day-load__missing"
			>{{ $t('fork.estimate.day.missing', {count: load.missing}, load.missing) }}</span>
		</div>
		<dl class="fork-day-load__rows">
			<div class="fork-day-load__row">
				<dt>{{ $t('fork.estimate.day.done') }}</dt>
				<dd>
					<ForkEstimateProgress
						:value="load.doneMinutes"
						:total="load.minutes"
					/>
					<span class="fork-day-load__value">{{ duration(load.doneMinutes) }}</span>
				</dd>
			</div>
			<div
				v-if="tracked !== null"
				class="fork-day-load__row"
			>
				<dt>{{ $t('fork.estimate.day.tracked') }}</dt>
				<dd>
					<ForkEstimateProgress
						:value="tracked"
						:total="load.minutes"
					/>
					<span class="fork-day-load__value">{{ duration(tracked) }}</span>
				</dd>
			</div>
		</dl>
	</section>
</template>

<style lang="scss" scoped>
.fork-day-load {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: .75rem 2rem;
	margin-block-end: 1.5rem;
	padding: .85rem 1.1rem;
	border-radius: var(--fork-radius-card, 12px);
	background: var(--white);
	box-shadow: var(--fork-card-shadow);
	text-align: start;
}

.fork-day-load__summary {
	display: flex;
	flex-direction: column;
}

.fork-day-load__title {
	margin: 0;
	color: var(--grey-500);
	font-size: .8rem;
	font-weight: 400;
}

.fork-day-load__total {
	color: var(--text-strong);
	font-size: 1.1rem;
}

.fork-day-load__missing {
	color: var(--grey-500);
	font-size: .8rem;
}

.fork-day-load__rows {
	flex: 1 1 18rem;
	display: flex;
	flex-direction: column;
	gap: .35rem;
	margin: 0;
}

.fork-day-load__row {
	display: flex;
	align-items: center;
	gap: .75rem;
	font-size: .8rem;

	dt {
		inline-size: 4rem;
		color: var(--grey-500);
	}

	dd {
		flex: 1;
		display: flex;
		align-items: center;
		gap: .75rem;
		margin: 0;
	}

	.fork-estimate-progress {
		flex: 1;
	}
}

.fork-day-load__value {
	min-inline-size: 4rem;
	text-align: end;
}
</style>
