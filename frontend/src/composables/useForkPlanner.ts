import {computed, reactive, ref, toValue, type MaybeRefOrGetter} from 'vue'
import {useI18n} from 'vue-i18n'
import {keepPreviousData, useQuery, useQueryClient} from '@tanstack/vue-query'
import {refDebounced, useIntervalFn, useNow} from '@vueuse/core'

import {calendarSourcesQuery} from '@/client/queries/forkCalendarImport'
import {allTasksQuery, taskKeys, tasksQuery, type TaskFilterParams, type TaskResponse} from '@/client/queries/tasks'
import {useUpdateTaskMutation} from '@/client/queries/taskMutations'
import {PERMISSIONS} from '@/constants/permissions'
import {
	deadline,
	isImportedEvent,
	isOverdue,
	overdueFilter,
	planDates,
	previousDates,
	UNDATED_FILTER,
	type TaskDates,
} from '@/helpers/forkPlanner'
import {hasAnyDate} from '@/helpers/forkUpcomingRange'
import {startOfDay} from '@/helpers/time/dateMath'
import {getUserDefaultTimeParts} from '@/helpers/time/getDateWithTime'
import {success} from '@/message'
import {useAuthStore} from '@/stores/auth'
import {useForkEstimates} from '@/composables/useForkEstimates'
import {useProjects} from '@/composables/useProjects'

type Change = {id: number, dates: TaskDates, previous: TaskDates}

// Fork: tasks waiting for a day next to the calendar (ticket #75): the overdue ones and the ones
// without any date.
export function useForkPlanner(options: {
	/** null for every project (global calendar). */
	projectId: MaybeRefOrGetter<number | null>
	/** Off when the user turned the panel off in their settings: nothing is loaded. */
	enabled: MaybeRefOrGetter<boolean>
	/** The panel is on screen. The number of overdue tasks is loaded either way. */
	open: MaybeRefOrGetter<boolean>
}) {
	const authStore = useAuthStore()
	const client = useQueryClient()
	const projectList = useProjects()
	const {estimates} = useForkEstimates()
	const {t} = useI18n({useScope: 'global'})

	const now = useNow({scheduler: cb => useIntervalFn(cb, 60_000)})
	const todayTime = computed(() => startOfDay(now.value).getTime())
	const today = computed(() => new Date(todayTime.value))

	const search = ref('')
	const debouncedSearch = refDebounced(search, 250)

	function scope(params: TaskFilterParams) {
		const project = toValue(options.projectId)
		return {
			project,
			params: {
				filter_timezone: authStore.settings.timezone,
				...params,
				...(project !== null ? {include_subprojects: true} : {}),
			},
		}
	}

	const enabled = computed(() => authStore.authenticated && toValue(options.enabled))

	const overdueQuery = useQuery(computed(() => ({
		...allTasksQuery(scope({
			filter: overdueFilter(today.value),
			sort_by: ['due_date', 'id'],
			order_by: ['asc', 'asc'],
		})),
		enabled: enabled.value,
	})))
	// One page only: a backlog can be long, and the search finds the rest.
	const undatedQuery = useQuery(computed(() => ({
		...tasksQuery(scope({
			filter: UNDATED_FILTER,
			filter_include_nulls: true,
			q: debouncedSearch.value.trim(),
			sort_by: ['priority', 'id'],
			order_by: ['desc', 'desc'],
		})),
		enabled: enabled.value && toValue(options.open),
		placeholderData: keepPreviousData,
	})))
	const sourcesQuery = useQuery(computed(() => ({
		...calendarSourcesQuery(),
		enabled: enabled.value,
	})))
	// Unknown until loaded: meanwhile past events would pass for overdue tasks.
	const importProjects = computed(() => sourcesQuery.data.value
		&& new Set(sourcesQuery.data.value.flatMap(source => source.project_id ?? [])))

	function canWrite(task: TaskResponse) {
		const project = projectList.projects[task.project_id]
		return !project || (project.max_permission ?? 0) >= PERMISSIONS.READ_WRITE
	}

	// Filtered again here, so that a planned task leaves the panel before the lists are reloaded.
	const overdue = computed(() => {
		const imports = importProjects.value
		if (!imports) return []
		return (overdueQuery.data.value ?? [])
			.filter(task => isOverdue(task, today.value) && canWrite(task) && !isImportedEvent(task, imports))
			.sort((a, b) => deadline(a)!.getTime() - deadline(b)!.getTime())
	})
	const undated = computed(() => (undatedQuery.data.value?.items ?? [])
		.filter(task => !task.done && !hasAnyDate(task) && canWrite(task)))
	const undatedHidden = computed(() =>
		Math.max(0, (undatedQuery.data.value?.total ?? 0) - (undatedQuery.data.value?.items.length ?? 0)))

	const update = useUpdateTaskMutation(true)
	const isSaving = ref(false)

	/** Reloads the calendar and the panel: a planned task goes from one to the other. */
	async function refresh() {
		await Promise.all([
			client.invalidateQueries({queryKey: taskKeys.allLists}),
			client.invalidateQueries({queryKey: taskKeys.lists}),
		])
	}

	// One request after the other: SQLite locks up when they run in parallel. Returns what was
	// saved; the mutation already reports each failure.
	async function save(changes: Change[]): Promise<Change[]> {
		const saved: Change[] = []
		isSaving.value = true
		try {
			for (const change of changes) {
				try {
					// Only the dates: the rest of the task may have changed elsewhere in the meantime.
					await update.mutateAsync({
						...change.dates,
						id: change.id,
					})
					saved.push(change)
				} catch {
					continue
				}
			}
			await refresh()
		} finally {
			isSaving.value = false
		}
		return saved
	}

	async function undo(changes: Change[]) {
		await save(changes.map(({id, dates, previous}) => ({
			id,
			dates: previous,
			previous: dates,
		})))
	}

	async function plan(tasks: TaskResponse[], day: Date, minutes: number | null, message: (count: number) => string) {
		if (isSaving.value || tasks.length === 0) return
		const due = getUserDefaultTimeParts() ?? {
			hours: 12,
			minutes: 0,
		}
		const saved = await save(tasks.map(task => {
			const dates = planDates(task, day, minutes, due.hours * 60 + due.minutes, estimates.value[task.id])
			return {
				id: task.id,
				dates,
				previous: previousDates(task, dates),
			}
		}))
		if (saved.length === 0) return
		success({message: message(saved.length)}, [{
			title: t('task.undo'),
			callback: () => void undo(saved),
		}])
	}

	/** Plans a task on a day; minutes: at that time after midnight, or null for the day only. */
	function planTask(task: TaskResponse, day: Date, minutes: number | null) {
		return plan([task], day, minutes, () => t('fork.planner.planned', {title: task.title}))
	}

	function postponeAll() {
		return plan(overdue.value, today.value, null, count => t('fork.planner.postponed', {count}, count))
	}

	function setSearch(value: string) {
		search.value = value
	}

	return {
		refresh,
		planner: reactive({
			today,
			overdue,
			undated,
			undatedHidden,
			search,
			setSearch,
			isLoading: computed(() => undatedQuery.isLoading.value || overdueQuery.isLoading.value),
			isSaving,
			planTask,
			postponeAll,
		}),
	}
}

export type ForkPlanner = ReturnType<typeof useForkPlanner>['planner']
