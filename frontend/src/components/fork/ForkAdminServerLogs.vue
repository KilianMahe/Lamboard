<script setup lang="ts">
// Fork: the last log records of the server, refreshed while the first page is shown.
import {computed, ref} from 'vue'
import {useInfiniteQuery, useQueryClient} from '@tanstack/vue-query'
import {refDebounced, useIntervalFn} from '@vueuse/core'
import {useI18n} from 'vue-i18n'

import ForkLogList from '@/components/fork/ForkLogList.vue'
import ForkLogPeriod from '@/components/fork/ForkLogPeriod.vue'
import FormCheckbox from '@/components/input/FormCheckbox.vue'
import FormSelect from '@/components/input/FormSelect.vue'
import TimeDisplay from '@/components/misc/TimeDisplay.vue'

import type {MemoryEntry} from '@/client/generated'
import {serverLogsQuery, useDownloadServerLogsMutation, type ServerLogFilters} from '@/client/queries/forkAdminLogs'
import {
	LOG_COMPONENTS,
	LOG_LEVELS,
	logSummary,
	type LogComponent,
	type LogLevel,
	type LogRange,
} from '@/helpers/forkLogs'

const REFRESH_INTERVAL = 5_000

const {t} = useI18n({useScope: 'global'})
const client = useQueryClient()

const search = ref('')
const debouncedSearch = refDebounced(search, 300)
const level = ref<LogLevel | ''>('')
const component = ref<LogComponent | ''>('')
const range = ref<LogRange>({})
const live = ref(true)

const levelOptions = computed(() => [
	{
		value: '',
		label: t('fork.logs.allLevels'),
	},
	...LOG_LEVELS.filter(value => value !== 'debug').map(value => ({
		value,
		label: value === 'error' ? t('fork.logs.levels.error') : t('fork.logs.levelAndAbove', {level: t(`fork.logs.levels.${value}`)}),
	})),
])
const componentOptions = computed(() => [
	{
		value: '',
		label: t('fork.logs.allSources'),
	},
	...LOG_COMPONENTS.map(value => ({
		value,
		label: t(`fork.logs.sources.${value}`),
	})),
])

const filters = computed<ServerLogFilters>(() => ({
	q: debouncedSearch.value.trim() || undefined,
	level: level.value || undefined,
	component: component.value || undefined,
	...range.value,
}))
const options = computed(() => serverLogsQuery(filters.value))
const logs = useInfiniteQuery(options)
const pages = computed(() => logs.data.value?.pages ?? [])
const items = computed(() => pages.value
	.flatMap(page => page.items ?? [])
	.filter((entry): entry is MemoryEntry & {id: number} => entry.id !== undefined))
// New records would push the older pages being read away.
const paused = computed(() => live.value && pages.value.length > 1)
useIntervalFn(() => {
	if (!live.value || paused.value || logs.isFetching.value || document.hidden) return
	void logs.refetch()
}, REFRESH_INTERVAL)

function backToLive() {
	client.setQueryData(options.value.queryKey, data => data && {
		pages: data.pages.slice(0, 1),
		pageParams: data.pageParams.slice(0, 1),
	})
	void logs.refetch()
}

const download = useDownloadServerLogsMutation()
</script>

<template>
	<ForkLogList
		v-model:search="search"
		:items="items"
		:loading="logs.isPending.value || logs.isPlaceholderData.value"
		:error="logs.isError.value"
		:has-more="logs.hasNextPage.value"
		:loading-more="logs.isFetchingNextPage.value"
		:downloading="download.isPending.value"
		@loadMore="logs.fetchNextPage()"
		@download="download.mutate(filters)"
	>
		<template #filters>
			<FormSelect
				v-model="level"
				:options="levelOptions"
				:aria-label="$t('fork.logs.level')"
			/>
			<FormSelect
				v-model="component"
				:options="componentOptions"
				:aria-label="$t('fork.logs.source')"
			/>
			<ForkLogPeriod @change="range = $event" />
		</template>
		<template #status>
			<FormCheckbox
				v-model="live"
				:label="$t('fork.logs.live')"
			/>
			<template v-if="paused">
				<span>{{ $t('fork.logs.livePaused') }}</span>
				<XButton
					variant="tertiary"
					@click="backToLive"
				>
					{{ $t('fork.logs.backToLive') }}
				</XButton>
			</template>
			<i18n-t
				v-else-if="pages[0]?.started_at"
				keypath="fork.logs.since"
				tag="span"
				scope="global"
			>
				<template #date>
					<TimeDisplay :date="pages[0].started_at" />
				</template>
			</i18n-t>
		</template>
		<template #summary="{item}">
			<span
				class="tag"
				:class="{'is-danger': item.level === 'error', 'is-warning': item.level === 'warning'}"
			>{{ $t(`fork.logs.levels.${item.level}`) }}</span>
			<span class="fork-server-log__source">{{ $t(`fork.logs.sources.${item.component}`) }}</span>
			<span class="fork-server-log__message">{{ logSummary(item) }}</span>
		</template>
		<template #details="{item}">
			<template v-if="item.message">
				<dt>{{ $t('fork.logs.message') }}</dt>
				<dd>{{ item.message }}</dd>
			</template>
			<template
				v-for="(value, key) in item.attributes"
				:key="key"
			>
				<dt>{{ key }}</dt>
				<dd>{{ value }}</dd>
			</template>
		</template>
	</ForkLogList>
</template>

<style lang="scss" scoped>
.tag {
	flex-shrink: 0;

	&:not(.is-danger, .is-warning) {
		background: var(--grey-100);
		color: var(--grey-700);
	}
}

.fork-server-log__source {
	flex-shrink: 0;
	color: var(--grey-600);
}

.fork-server-log__message {
	flex: 1 1 18rem;
	font-family: monospace;
	font-size: .85rem;
}
</style>
