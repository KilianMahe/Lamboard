<template>
	<div
		v-cy="'showTasks'"
		class="is-max-width-desktop has-text-start"
	>
		<h2 class="mbe-2 title">
			{{ pageTitle }}
		</h2>
		<Message
			v-if="filteredLabels.length > 0"
			class="label-filter-info mbe-2"
		>
			<i18n-t
				keypath="task.show.filterByLabel"
				tag="span"
				class="filter-label-text"
			>
				<template #label>
					<XLabel
						v-for="label in filteredLabels"
						:key="label.id"
						:label="label"
					/>
				</template>
			</i18n-t>
			<BaseButton
				v-tooltip="$t('task.show.clearLabelFilter')"
				class="clear-filter-button"
				:aria-label="$t('task.show.clearLabelFilter')"
				@click="clearLabelFilter"
			>
				<Icon icon="times" />
			</BaseButton>
		</Message>
		<Message
			v-if="savedFilterIgnored"
			class="mbe-2"
		>
			{{ $t('task.show.savedFilterIgnored') }}
		</Message>
		<p
			v-if="!showAll"
			class="show-tasks-options"
		>
			<DatepickerWithRange
				:model-value="{dateFrom: dateFrom ?? null, dateTo: dateTo ?? null}"
				@update:modelValue="setDate"
			>
				<template #trigger="{toggle}">
					<XButton
						variant="primary"
						:shadow="false"
						class="mbe-2"
						@click.prevent.stop="toggle()"
					>
						{{ $t('task.show.select') }}
					</XButton>
				</template>
			</DatepickerWithRange>
			<FancyCheckbox
				:model-value="showNulls"
				class="mie-2"
				@update:modelValue="setShowNulls"
			>
				{{ $t('task.show.noDates') }}
			</FancyCheckbox>
			<FancyCheckbox
				:model-value="showOverdue"
				@update:modelValue="setShowOverdue"
			>
				{{ $t('task.show.overdue') }}
			</FancyCheckbox>
		</p>
		<template v-if="!loading && (!visibleTasks || visibleTasks.length === 0) && showNothingToDo">
			<h3 class="has-text-centered mbs-6">
				{{ $t('task.show.noTasks') }}
			</h3>
			<LlamaCool class="llama-cool" />
		</template>

		<!-- Fork: on the overview, tasks are grouped by root project, then by child project (ticket #36) -->
		<template v-if="hasTasks && groupByProject">
			<Card
				v-for="group in projectGroups"
				:key="group.projectId"
				:padding="false"
				class="has-overflow fork-task-group"
				:has-content="false"
				:loading="loading"
				data-cy="forkTaskGroup"
			>
				<RouterLink
					:to="{name: 'project.index', params: {projectId: group.projectId}}"
					class="fork-task-group__header"
				>
					<ColorBubble
						v-if="group.color"
						:color="group.color"
					/>
					<span class="fork-task-group__title">{{ group.title }}</span>
					<span class="fork-task-group__count">{{ group.total }}</span>
				</RouterLink>
				<ul
					v-if="group.tasks.length > 0"
					class="p-2 tasks"
				>
					<li
						v-for="task in group.tasks"
						:key="task.id"
					>
						<SingleTaskInProject
							:show-project="false"
							hide-project
							:the-task="task"
							:can-mark-as-done="(projectList.projects[task.project_id]?.max_permission ?? 0) > PERMISSIONS.READ"
							@taskUpdated="updateTasks"
						/>
					</li>
				</ul>
				<section
					v-for="child in group.children"
					:key="child.projectId"
					class="fork-task-subgroup"
					data-cy="forkTaskSubgroup"
				>
					<RouterLink
						:to="{name: 'project.index', params: {projectId: child.projectId}}"
						class="fork-task-subgroup__header"
					>
						<ColorBubble
							v-if="child.color"
							:color="child.color"
						/>
						<span class="fork-task-subgroup__title">{{ child.title }}</span>
						<span class="fork-task-group__count">{{ child.tasks.length }}</span>
					</RouterLink>
					<ul class="p-2 tasks">
						<li
							v-for="task in child.tasks"
							:key="task.id"
						>
							<SingleTaskInProject
								:show-project="task.project_id !== child.projectId"
								:hide-project="task.project_id === child.projectId"
								:the-task="task"
								:can-mark-as-done="(projectList.projects[task.project_id]?.max_permission ?? 0) > PERMISSIONS.READ"
								@taskUpdated="updateTasks"
							/>
						</li>
					</ul>
				</section>
			</Card>
		</template>
		<Card
			v-else-if="hasTasks"
			:padding="false"
			class="has-overflow"
			:has-content="false"
			:loading="loading"
		>
			<ul class="p-2 tasks">
				<li
					v-for="task in visibleTasks"
					:key="task.id"
				>
					<SingleTaskInProject
						:show-project="true"
						:range-date="rangeDateHint(task.id)"
						:the-task="task"
						:can-mark-as-done="(projectList.projects[task.project_id]?.max_permission ?? 0) > PERMISSIONS.READ"
						@taskUpdated="updateTasks"
					/>
				</li>
			</ul>
		</Card>
		<div
			v-else
			:class="{ 'is-loading': showLoading}"
			class="spinner"
		/>
	</div>
</template>

<script setup lang="ts">
import {computed, ref, watch, watchEffect} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {useI18n} from 'vue-i18n'

import {formatDate} from '@/helpers/time/formatDate'
import {setTitle} from '@/helpers/setTitle'

import BaseButton from '@/components/base/BaseButton.vue'
import Icon from '@/components/misc/Icon'
import Message from '@/components/misc/Message.vue'
import FancyCheckbox from '@/components/input/FancyCheckbox.vue'
import SingleTaskInProject from '@/components/tasks/partials/SingleTaskInProject.vue'
import ColorBubble from '@/components/misc/ColorBubble.vue'
import {getProjectTitle} from '@/helpers/getProjectTitle'
import DatepickerWithRange from '@/components/date/DatepickerWithRange.vue'
import XLabel from '@/components/tasks/partials/Label.vue'
import {DATE_RANGES} from '@/components/date/dateRanges'
import LlamaCool from '@/assets/llama-cool.svg?component'
import {useAuthStore} from '@/stores/auth'
import {useProjects} from '@/composables/useProjects'
import {useLabels} from '@/composables/useLabels'
import type {TaskFilterParams} from '@/client/queries/tasks'
import {useTasks} from '@/composables/useTasks'
import {useDelayedLoading} from '@/composables/useDelayedLoading'
import type {TaskScope} from '@/client/queries/tasks'
import {PERMISSIONS} from '@/constants/permissions'
import {groupTasksByRootProject} from '@/helpers/forkOverviewGroups'
import {excludeProjectsFilter} from '@/helpers/forkProjectPreferences'
import {hasAnyDate, upcomingDate, upcomingDateFilter, type UpcomingDate} from '@/helpers/forkUpcomingRange'

const props = withDefaults(defineProps<{
	dateFrom?: Date | string,
	dateTo?: Date | string,
	showNulls?: boolean,
	showOverdue?: boolean,
	labelIds?: string[],
	groupByProject?: boolean,
	/** Fork: projects whose tasks are left out (the overview hides the ones the user chose). */
	excludeProjectIds?: number[],
}>(), {
	showNulls: false,
	showOverdue: false,
	dateFrom: undefined,
	dateTo: undefined,
	labelIds: undefined,
	groupByProject: false,
	excludeProjectIds: () => [],
})

const emit = defineEmits<{
	'tasksLoaded': [loaded: true],
	'clearLabelFilter': [],
}>()

const authStore = useAuthStore()
const projectList = useProjects()
const {getLabelById} = useLabels()

const route = useRoute()
const router = useRouter()
const {t} = useI18n({useScope: 'global'})

const taskScope = ref<TaskScope | null>(null)
const taskQuery = useTasks(
	() => taskScope.value ?? {},
	{enabled: () => authStore.authenticated && taskScope.value !== null},
)
const tasks = taskQuery.tasks
const showNothingToDo = ref<boolean>(false)


setTimeout(() => showNothingToDo.value = true, 100)

const showAll = computed(() => typeof props.dateFrom === 'undefined' || typeof props.dateTo === 'undefined')

const filteredLabels = computed(() => {
	if (!props.labelIds || props.labelIds.length === 0) {
		return []
	}
	return props.labelIds
		.map(id => getLabelById(Number(id)))
		.filter(label => label !== null && label !== undefined)
})

const savedFilterIgnored = computed(() => {
	return filteredLabels.value.length > 0
		&& filterIdUsedOnOverview.value
		&& typeof projectList.projects[filterIdUsedOnOverview.value] !== 'undefined'
})

const pageTitle = computed(() => {
	// We need to define "key" because it is the first parameter in the array and we need the second
	const predefinedRange = Object.entries(DATE_RANGES)
		.find(([, value]) => props.dateFrom === value[0] && props.dateTo === value[1])
		?.[0]
	if (typeof predefinedRange !== 'undefined') {
		return t(`input.datepickerRange.ranges.${predefinedRange}`)
	}

	return showAll.value
		? t('task.show.titleCurrent')
		: t('task.show.fromuntil', {
			from: formatDate(props.dateFrom, 'LL'),
			until: formatDate(props.dateTo, 'LL'),
		})
})
// Fork: on Upcoming, keep the tasks in the period (or without any date when asked), sorted by
// the date that puts them there. filter_include_nulls lets through tasks missing any one of the
// dates, so the period is checked again here.
const rangeDates = computed(() => {
	const dates = new Map<number, UpcomingDate>()
	if (showAll.value || props.dateFrom === undefined || props.dateTo === undefined) {
		return dates
	}
	for (const task of tasks.value ?? []) {
		const date = upcomingDate(task, props.dateFrom, props.dateTo, props.showOverdue)
		if (date) {
			dates.set(task.id, date)
		}
	}
	return dates
})
const visibleTasks = computed(() => {
	if (showAll.value) {
		return tasks.value
	}
	const inRange = (tasks.value ?? []).filter(task => rangeDates.value.has(task.id))
		.sort((a, b) => rangeDates.value.get(a.id)!.date.getTime() - rangeDates.value.get(b.id)!.date.getTime())
	const withoutDate = props.showNulls ? (tasks.value ?? []).filter(task => !hasAnyDate(task)) : []
	return [...inRange, ...withoutDate]
})
function rangeDateHint(taskId: number) {
	const date = rangeDates.value.get(taskId)
	return date && date.kind !== 'due' ? date : undefined
}
const hasTasks = computed(() => visibleTasks.value && visibleTasks.value.length > 0)

// Fork: groups by root project, then child project (helpers/forkOverviewGroups.ts).
const projectGroups = computed(() => groupTasksByRootProject(
	tasks.value ?? [],
	projectList.projects,
	getProjectTitle,
	authStore.settings.default_project_id,
))
const userAuthenticated = computed(() => authStore.authenticated)
const loading = taskQuery.isFetching
const showLoading = useDelayedLoading(loading)
const filterIdUsedOnOverview = computed(() => authStore.settings?.frontend_settings?.filter_id_used_on_overview)

interface dateStrings {
	dateFrom: Date | string | null,
	dateTo: Date | string | null,
}

function setDate(dates: dateStrings) {
	const from = dates.dateFrom ?? props.dateFrom
	const to = dates.dateTo ?? props.dateTo
	router.push({
		name: route.name as string,
		query: {
			from: from instanceof Date ? from.toISOString() : from,
			to: to instanceof Date ? to.toISOString() : to,
			showOverdue: props.showOverdue ? 'true' : 'false',
			showNulls: props.showNulls ? 'true' : 'false',
		},
	})
}

function setShowOverdue(show: boolean) {
	router.push({
		name: route.name as string,
		query: {
			...route.query,
			showOverdue: show ? 'true' : 'false',
		},
	})
}

function setShowNulls(show: boolean) {
	router.push({
		name: route.name as string,
		query: {
			...route.query,
			showNulls: show ? 'true' : 'false',
		},
	})
}

function clearLabelFilter() {
	emit('clearLabelFilter')
}

async function loadPendingTasks(from: Date|string|undefined, to: Date|string|undefined, filterId: number | null | undefined) {
	// FIXME: HACK! This should never happen.
	// Since this route is authentication only, users would get an error message if they access the page unauthenticated.
	// Since this component is mounted as the home page before unauthenticated users get redirected
	// to the login page, they will almost always see the error message.
	if (!userAuthenticated.value) {
		return
	}

	const params: TaskFilterParams = {
		// Fork: the overview lists the oldest tasks first; Upcoming keeps the due date order.
		...(props.groupByProject
			? {sort_by: ['created', 'id'], order_by: ['asc', 'asc']}
			: {sort_by: ['due_date', 'priority', 'id'], order_by: ['asc', 'desc', 'desc']}),
		filter: 'done = false',
		filter_include_nulls: props.showNulls,
		q: '',
		expand: ['comment_count', 'is_unread'],
	}

	if (!showAll.value && from !== undefined && to !== undefined) {
		// Fork: due, start or end date in the period (see helpers/forkUpcomingRange.ts).
		params.filter += ` && (${upcomingDateFilter(from, to, props.showOverdue)})`
	}

	// Add label filtering
	if (props.labelIds && props.labelIds.length > 0) {
		const labelFilter = `labels in ${props.labelIds.join(', ')}`
		params.filter += params.filter ? ` && ${labelFilter}` : labelFilter
	}

	const excluded = excludeProjectsFilter(props.excludeProjectIds)
	if (excluded) {
		params.filter += ` && ${excluded}`
	}

	let projectId = null
	if (showAll.value && filterId && typeof projectList.projects[filterId] !== 'undefined'
		&& (!props.labelIds || props.labelIds.length === 0)) {
		projectId = filterId
	}

	taskScope.value = {project: projectId, params: {...params, filter_timezone: authStore.settings.timezone}}
}

watch(taskQuery.data, data => { if (data) emit('tasksLoaded', true) })

function updateTasks() { return taskQuery.refetch() }

// Keep sidebar setting changes from reloading tasks.
watch(
	[
		() => props.dateFrom,
		() => props.dateTo,
		filterIdUsedOnOverview,
		() => props.showOverdue,
		() => props.showNulls,
		() => props.labelIds,
		() => props.excludeProjectIds.join(','),
	],
	([from, to, filterId]) => loadPendingTasks(from, to, filterId),
	{immediate: true},
)
watchEffect(() => setTitle(pageTitle.value))
</script>

<style lang="scss" scoped>
.tasks {
	list-style: none;
	margin: 0;
}

.fork-task-group + .fork-task-group {
	margin-block-start: 1rem;
}

.fork-task-group__header {
	display: flex;
	align-items: center;
	gap: .5rem;
	padding: .75rem 1rem .25rem;
	color: var(--text-strong);
	font-weight: 600;

	.color-bubble {
		block-size: 10px;
		inline-size: 10px;
		flex: 0 0 10px;
	}
}

.fork-task-subgroup {
	border-block-start: 1px solid var(--grey-100);
	margin-inline: .5rem;
}

.fork-task-subgroup__header {
	display: flex;
	align-items: center;
	gap: .5rem;
	padding: .6rem .5rem 0;
	color: var(--grey-600);
	font-size: .9rem;
	font-weight: 600;

	.color-bubble {
		block-size: 8px;
		inline-size: 8px;
		flex: 0 0 8px;
	}
}

.fork-task-group__count {
	margin-inline-start: auto;
	padding: 0 .5rem;
	border-radius: 999px;
	background: var(--grey-100);
	color: var(--grey-600);
	font-size: .8rem;
}

.show-tasks-options {
	display: flex;
	flex-direction: column;
}

.llama-cool {
	margin: 3rem auto 0;
	display: block;
}

.label-filter-info {
	margin-block-end: 1rem;
	
	.clear-filter-button {
		margin-inline-start: auto;
		padding: 0.25rem 0.5rem;
		
		&:hover {
			color: var(--danger);
		}
	}

	:deep(.message.info) {
		inline-size: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
	}
}
</style>
