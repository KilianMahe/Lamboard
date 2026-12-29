import {
	atMinutes,
	diffDays,
	parseTaskDate,
	shiftTaskDates,
	shiftTaskDatesBy,
	taskSpan,
	timedRange,
	type CalendarTask,
} from '@/helpers/forkCalendar'

// Fork: planning panel of the calendar (ticket #75). Pure helpers: which tasks are waiting for
// a day, and which dates a task gets once it is dropped on the calendar.

/** Length of a task that has neither its own nor an estimate, in minutes. */
export const DEFAULT_PLAN_MINUTES = 60

const LAST_MINUTE = 24 * 60 - 1
const DATE_FIELDS = ['due_date', 'start_date', 'end_date'] as const

export type TaskDates = Partial<Record<typeof DATE_FIELDS[number], string>>

export function overdueFilter(today: Date): string {
	const day = today.toISOString()
	return `done = false && (due_date < '${day}' || end_date < '${day}')`
}

/** Needs filter_include_nulls: a missing date only matches a comparison through it. */
export const UNDATED_FILTER = 'done = false'
	+ ' && due_date < \'1970-01-01\''
	+ ' && start_date < \'1970-01-01\''
	+ ' && end_date < \'1970-01-01\''

/** The day a task should have been done by: its due date, or else its end date. */
export function deadline(task: CalendarTask): Date | null {
	return parseTaskDate(task.due_date) ?? parseTaskDate(task.end_date)
}

/** Late since at least yesterday; a task of today is already where it belongs. */
export function isOverdue(task: CalendarTask, today: Date): boolean {
	const date = deadline(task)
	return !task.done && date !== null && diffDays(date, today) < 0
}

/**
 * Whether a task looks like an event of an imported calendar, whose end and due dates are always
 * the same. The API does not tell, and past meetings are not work to catch up on.
 */
export function isImportedEvent(
	task: CalendarTask & {project_id?: number},
	importProjects: ReadonlySet<number>,
): boolean {
	const start = parseTaskDate(task.start_date)
	const end = parseTaskDate(task.end_date)
	const due = parseTaskDate(task.due_date)
	return task.project_id !== undefined
		&& importProjects.has(task.project_id)
		&& start !== null
		&& end !== null
		&& due !== null
		&& end.getTime() === due.getTime()
}

/** Whether dropping the task on a time gives it that time, rather than only the day. */
export function takesTime(task: CalendarTask): boolean {
	const span = taskSpan(task)
	return span === null || diffDays(span.end, span.start) === 0
}

/** Minutes the task takes on the hour grid once planned. */
export function plannedMinutes(task: CalendarTask, estimate = DEFAULT_PLAN_MINUTES): number {
	const range = timedRange(task)
	if (!range) return estimate
	const minutes = Math.round((range.end.getTime() - range.start.getTime()) / 60_000)
	return minutes > 0 ? minutes : DEFAULT_PLAN_MINUTES
}

function slot(day: Date, minutes: number, length: number): Required<Pick<TaskDates, 'start_date' | 'end_date'>> {
	return {
		start_date: atMinutes(day, minutes).toISOString(),
		// Past midnight the task would cover two days and leave the hour grid.
		end_date: atMinutes(day, Math.min(LAST_MINUTE, minutes + length)).toISOString(),
	}
}

function datesOn(
	task: CalendarTask,
	day: Date,
	minutes: number | null,
	defaultDueMinutes: number,
	estimate: number,
): TaskDates {
	const span = taskSpan(task)
	if (!span) {
		return minutes === null
			? {due_date: atMinutes(day, defaultDueMinutes).toISOString()}
			: slot(day, minutes, estimate)
	}
	const byDays = shiftTaskDates(task, diffDays(day, span.start))
	if (minutes === null || !takesTime(task)) return byDays

	const range = timedRange(task)
	if (range) return shiftTaskDatesBy(task, atMinutes(day, minutes).getTime() - range.start.getTime())
	if (span.kind === 'range') {
		return {
			...byDays,
			...slot(day, minutes, estimate),
		}
	}
	return {
		...byDays,
		[`${span.kind}_date`]: atMinutes(day, minutes).toISOString(),
	}
}

/**
 * The dates of a task planned on a day, at a time (minutes after midnight) or for the day only
 * when minutes is null. Its other dates move along, as when it is dragged inside the calendar.
 */
export function planDates(
	task: CalendarTask,
	day: Date,
	minutes: number | null,
	defaultDueMinutes: number,
	estimate = DEFAULT_PLAN_MINUTES,
): TaskDates {
	const dates = datesOn(task, day, minutes, defaultDueMinutes, estimate)
	const due = parseTaskDate(dates.due_date)
	// A due date before the task's own start would leave it late on the day it was just given.
	if (due && diffDays(due, day) < 0) {
		dates.due_date = dates.end_date ?? atMinutes(day, minutes ?? defaultDueMinutes).toISOString()
	}
	return dates
}

/** The values that put back the dates replaced by planDates; '' clears a date. */
export function previousDates(task: CalendarTask, changed: TaskDates): TaskDates {
	return Object.fromEntries(DATE_FIELDS
		.filter(field => field in changed)
		.map(field => [field, parseTaskDate(task[field])?.toISOString() ?? '']))
}
