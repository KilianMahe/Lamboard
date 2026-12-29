import {addDays, startOfDay} from '@/helpers/time/dateMath'
import {diffDays, taskSpan, type CalendarTask} from '@/helpers/forkCalendar'

// Fork: estimated duration of tasks and load of a day. Pure helpers.

/** The API refuses more: 1000 hours. */
export const MAX_ESTIMATE_MINUTES = 60_000

export const ESTIMATE_PRESETS = [15, 30, 60, 120, 240] as const

/** Minutes by task id; a task without an estimate has no entry. */
export type Estimates = Readonly<Record<number, number>>

/**
 * Reads a typed duration as minutes: "1h30", "1 h 30 min", "1:30", "1,5h", "45m", or "45" alone for
 * minutes. An empty text is 0 (no estimate), anything else unreadable is null.
 */
export function parseEstimate(text: string): number | null {
	const value = text.trim().toLowerCase().replace(',', '.')
	if (value === '') return 0

	const clock = value.match(/^(\d+):([0-5]\d)$/)
	const units = value.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|eures?|rs?)?)?\s*(?:(\d+)\s*(?:m(?:in(?:utes?)?)?)?)?$/)
	let minutes: number
	if (clock) {
		minutes = Number(clock[1]) * 60 + Number(clock[2])
	} else if (units) {
		minutes = Math.round(Number(units[1] ?? 0) * 60) + Number(units[2] ?? 0)
	} else {
		return null
	}
	return minutes <= MAX_ESTIMATE_MINUTES ? minutes : null
}

/** Hours and minutes as parameters of the fork.estimate.* texts. */
export function estimateParts(minutes: number): {key: 'hours' | 'minutes' | 'hoursMinutes', hours: number, minutes: string} {
	const total = Math.max(0, Math.round(minutes))
	const hours = Math.floor(total / 60)
	const rest = total % 60
	if (hours === 0) return {key: 'minutes', hours, minutes: String(rest)}
	if (rest === 0) return {key: 'hours', hours, minutes: ''}
	return {key: 'hoursMinutes', hours, minutes: String(rest).padStart(2, '0')}
}

export interface DayLoad {
	/** Tasks of the day, done or not. */
	tasks: number
	done: number
	/** Estimated minutes of all of them, and of the done ones. */
	minutes: number
	doneMinutes: number
	/** Open tasks without an estimate. */
	missing: number
}

/** The part of an estimate that falls on one day: a task over several days is spread evenly. */
function shareOf(task: CalendarTask, minutes: number): number {
	const span = taskSpan(task)
	return span ? minutes / (diffDays(span.end, span.start) + 1) : minutes
}

/** Adds up the tasks the calendar shows on a day. */
export function dayLoad(tasks: readonly CalendarTask[], estimates: Estimates, day: Date): DayLoad {
	const load: DayLoad = {
		tasks: 0,
		done: 0,
		minutes: 0,
		doneMinutes: 0,
		missing: 0,
	}
	for (const task of tasks) {
		const span = taskSpan(task)
		if (!span || diffDays(day, span.start) < 0 || diffDays(day, span.end) > 0) continue
		const estimate = shareOf(task, estimates[task.id ?? 0] ?? 0)
		load.tasks++
		load.minutes += estimate
		if (task.done) {
			load.done++
			load.doneMinutes += estimate
		} else if (estimate === 0) {
			load.missing++
		}
	}
	load.minutes = Math.round(load.minutes)
	load.doneMinutes = Math.round(load.doneMinutes)
	return load
}

export interface TrackedEntry {
	start_time?: string | null
	end_time?: string | null
}

/** Minutes tracked by the entries, a running one counting until now. */
export function trackedMinutes(entries: readonly TrackedEntry[], now: Date): number {
	const ms = entries.reduce((sum, {start_time, end_time}) => {
		if (!start_time) return sum
		const end = end_time ? new Date(end_time) : now
		return sum + Math.max(0, end.getTime() - new Date(start_time).getTime())
	}, 0)
	return Math.floor(ms / 60_000)
}

/** Tasks of a day, done or not: any of their dates in the day, or running through it. */
export function dayFilter(day: Date): string {
	const from = startOfDay(day).toISOString()
	const to = addDays(startOfDay(day), 1).toISOString()
	return ['due_date', 'start_date', 'end_date']
		.map(field => `(${field} >= '${from}' && ${field} < '${to}')`)
		.concat(`(start_date < '${from}' && end_date >= '${to}')`)
		.join(' || ')
}
