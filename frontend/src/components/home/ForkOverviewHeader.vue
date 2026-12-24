<script setup lang="ts">
// Fork: overview header — date, greeting and three counters (overdue, due today, done today).
import {computed} from 'vue'
import {useQuery} from '@tanstack/vue-query'
import {useI18n} from 'vue-i18n'

import {useAuthStore} from '@/stores/auth'
import {OVERVIEW_FILTERS, taskCountQuery} from '@/client/queries/forkOverview'
import {useForkProjectPreferences} from '@/composables/useForkProjectPreferences'
import {andFilters, excludeProjectsFilter} from '@/helpers/forkProjectPreferences'

defineProps<{salutation?: string}>()

const {locale} = useI18n({useScope: 'global'})
const authStore = useAuthStore()
const timezone = computed(() => authStore.settings.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone)

const today = computed(() => new Intl.DateTimeFormat(locale.value, {
	weekday: 'long',
	day: 'numeric',
	month: 'long',
}).format(new Date()))

// Fork: projects the user left out of the overview are not counted.
const projectPreferences = useForkProjectPreferences()
function countQuery(filter: string) {
	return computed(() => ({
		...taskCountQuery(andFilters(filter, excludeProjectsFilter(projectPreferences.overviewExcludedIds.value)), timezone.value),
		enabled: projectPreferences.ready.value,
	}))
}
const {data: overdue} = useQuery(countQuery(OVERVIEW_FILTERS.overdue))
const {data: dueToday} = useQuery(countQuery(OVERVIEW_FILTERS.today))
const {data: doneToday} = useQuery(countQuery(OVERVIEW_FILTERS.doneToday))

const stats = computed(() => [
	{key: 'overdue', value: overdue.value, tone: 'danger'},
	{key: 'today', value: dueToday.value, tone: 'primary'},
	{key: 'doneToday', value: doneToday.value, tone: 'success'},
])
</script>

<template>
	<header class="fork-overview-header">
		<div>
			<p class="fork-overview-header__date">
				{{ today }}
			</p>
			<h1
				v-if="salutation"
				class="fork-overview-header__title"
			>
				{{ salutation }}
			</h1>
		</div>
		<ul class="fork-overview-stats">
			<li
				v-for="stat in stats"
				:key="stat.key"
				class="fork-overview-stat"
				:class="`is-${stat.tone}`"
			>
				<span class="fork-overview-stat__value">{{ stat.value ?? '–' }}</span>
				<span class="fork-overview-stat__label">{{ $t(`fork.overview.stats.${stat.key}`) }}</span>
			</li>
		</ul>
	</header>
</template>

<style lang="scss" scoped>
.fork-overview-header {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-end;
	justify-content: space-between;
	gap: 1rem;
	margin-block-end: 1.5rem;
	text-align: start;

	&__date {
		margin: 0;
		color: var(--grey-500);
		font-size: .9rem;
		text-transform: capitalize;
	}

	&__title {
		margin: .25rem 0 0;
	}
}

.fork-overview-stats {
	display: flex;
	gap: .75rem;
	margin: 0;
	padding: 0;
	list-style: none;
}

.fork-overview-stat {
	display: flex;
	flex-direction: column;
	min-inline-size: 7rem;
	padding: .6rem 1rem;
	border-radius: var(--fork-radius-card, 12px);
	background: var(--white);
	box-shadow: var(--fork-card-shadow);
	margin: 0;

	&__value {
		font-size: 1.5rem;
		font-weight: 700;
		line-height: 1.2;
	}

	&__label {
		color: var(--grey-500);
		font-size: .8rem;
	}

	&.is-danger .fork-overview-stat__value { color: var(--danger); }
	&.is-primary .fork-overview-stat__value { color: var(--primary); }
	&.is-success .fork-overview-stat__value { color: var(--success); }
}
</style>
