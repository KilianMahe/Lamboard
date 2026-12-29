import {computed, ref, toValue, type MaybeRefOrGetter} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {useI18n} from 'vue-i18n'
import {useQuery} from '@tanstack/vue-query'
import {useLocalStorage} from '@vueuse/core'

import {allTasksQuery, type TaskResponse} from '@/client/queries/tasks'
import {useUpdateTaskMutation} from '@/client/queries/taskMutations'
import {useAuthStore} from '@/stores/auth'
import {useForkPlanner} from '@/composables/useForkPlanner'
import {useIsMobile} from '@/composables/useIsMobile'
import {success} from '@/message'
import {
	calendarFilter,
	calendarPeriod,
	fromDayParam,
	shiftTaskDates,
	shiftTaskDatesBy,
	toDayParam,
	toTimeParam,
	type CalendarMode,
	type CalendarShift,
} from '@/helpers/forkCalendar'

// Fork: state and data of a calendar (ticket #47). The month or week shown, the anchor day and
// the "show done" switch live in the URL so that reloading or sharing keeps them.
export function useForkCalendar(options: {
	/** null for every project (global calendar). */
	projectId: MaybeRefOrGetter<number | null>
	/** Project to create tasks in when a day is clicked. */
	createProjectId: MaybeRefOrGetter<number | null>
}) {
	const route = useRoute()
	const router = useRouter()
	const authStore = useAuthStore()
	const {t} = useI18n({useScope: 'global'})

	function setQuery(changes: Record<string, string | undefined>) {
		router.replace({query: {...route.query, ...changes}})
	}

	const mode = computed<CalendarMode>({
		get: () => route.query.mode === 'week' ? 'week' : 'month',
		set: value => setQuery({mode: value === 'month' ? undefined : value}),
	})

	const anchor = computed<Date>({
		get: () => fromDayParam(route.query.date) ?? new Date(),
		set: value => setQuery({date: toDayParam(value)}),
	})

	const showDone = computed<boolean>({
		get: () => route.query.done === 'true',
		set: value => setQuery({done: value ? 'true' : undefined}),
	})

	const weekStart = computed(() => authStore.settings.week_start ?? 0)
	const period = computed(() => calendarPeriod(mode.value, anchor.value, weekStart.value))

	const query = useQuery(computed(() => {
		const projectId = toValue(options.projectId)
		return {
			...allTasksQuery({
				project: projectId,
				params: {
					filter: calendarFilter(period.value, showDone.value),
					filter_timezone: authStore.settings.timezone,
					sort_by: ['start_date', 'due_date', 'id'],
					order_by: ['asc', 'asc', 'asc'],
					...(projectId !== null ? {include_subprojects: true} : {}),
				},
			}),
			enabled: authStore.authenticated,
		}
	}))
	const tasks = computed<TaskResponse[]>(() => query.data.value ?? [])

	// Beside the calendar the panel stays as it was left; on a phone it would push it off screen.
	const isMobile = useIsMobile()
	const openOnDesktop = useLocalStorage('forkPlannerOpen', true)
	const openOnMobile = ref(false)
	const plannerOpen = computed<boolean>({
		get: () => isMobile.value ? openOnMobile.value : openOnDesktop.value,
		set: value => {
			if (isMobile.value) openOnMobile.value = value
			else openOnDesktop.value = value
		},
	})
	const plannerEnabled = computed(() => authStore.settings.frontend_settings.fork_show_calendar_planner !== false)
	const {planner, refresh} = useForkPlanner({
		projectId: options.projectId,
		enabled: plannerEnabled,
		open: plannerOpen,
	})

	const update = useUpdateTaskMutation(true)

	async function moveTask(task: TaskResponse, shift: CalendarShift) {
		const dates = 'days' in shift ? shiftTaskDates(task, shift.days) : shiftTaskDatesBy(task, shift.ms)
		// Only the dates: the rest of the dragged task may have changed elsewhere in the meantime.
		await update.mutateAsync({...dates, id: task.id})
		// The shared task cache drops subproject tasks from a parent project's list after an
		// update, and a task can leave the period or stop being overdue: reload the lists.
		await refresh()
		success({message: t('fork.calendar.moved')})
	}

	/** Opens the new task dialog on a day; timed: at the time of the clicked slot. */
	function createOn(day: Date, timed = false) {
		const projectId = toValue(options.createProjectId)
		if (!projectId) return
		router.push({
			name: 'project.task.new',
			params: {projectId},
			query: {date: toDayParam(day), ...(timed ? {time: toTimeParam(day)} : {})},
			state: {backdropView: route.fullPath},
		})
	}

	return {
		mode,
		anchor,
		showDone,
		weekStart,
		tasks,
		planner,
		plannerEnabled,
		plannerOpen,
		isLoading: computed(() => query.isFetching.value),
		moveTask,
		createOn,
	}
}
