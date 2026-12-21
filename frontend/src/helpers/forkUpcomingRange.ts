import {parseDateMath} from '@/helpers/time/parseDateMath'

// Fork: the Upcoming page shows a task when its due date, start date or end date falls in the
// period, or when it starts before the period and ends after it.

export type UpcomingDateKind = 'due' | 'start' | 'end'

export interface UpcomingDate {
	kind: UpcomingDateKind
	date: Date
}

interface DatedTask {
	due_date?: string | Date | null
	start_date?: string | Date | null
	end_date?: string | Date | null
}

function toIso(date: Date | string): string {
	return date instanceof Date ? date.toISOString() : date
}

// Period bounds can be dates, ISO strings or datemath such as 'now/d+1d'.
function resolveBound(bound: Date | string): Date {
	if (bound instanceof Date) {
		return bound
	}
	return parseDateMath(bound) ?? new Date(bound)
}

function parse(value: string | Date | null | undefined): Date | null {
	if (!value) {
		return null
	}
	const date = value instanceof Date ? value : new Date(value)
	// The API sends year 1 for "no date".
	return Number.isNaN(date.getTime()) || date.getFullYear() <= 1 ? null : date
}

/**
 * The filter expression selecting tasks in the period. With showOverdue, a due date before
 * the period counts too (overdue tasks), as it did before.
 */
export function upcomingDateFilter(from: Date | string, to: Date | string, showOverdue: boolean): string {
	const f = toIso(from)
	const t = toIso(to)
	const due = showOverdue
		? `due_date < '${t}'`
		: `due_date > '${f}' && due_date < '${t}'`
	return `(${due}) || (start_date >= '${f}' && start_date <= '${t}') || (end_date >= '${f}' && end_date <= '${t}') || (start_date <= '${f}' && end_date >= '${t}')`
}

export function hasAnyDate(task: DatedTask): boolean {
	return parse(task.due_date) !== null || parse(task.start_date) !== null || parse(task.end_date) !== null
}

/**
 * The date that puts the task in the period, or null when it is not in it.
 * The due date wins; otherwise the earliest of start and end in the period;
 * a task spanning the whole period reports its end date.
 */
export function upcomingDate(task: DatedTask, from: Date | string, to: Date | string, showOverdue: boolean): UpcomingDate | null {
	const f = resolveBound(from)
	const t = resolveBound(to)
	const inRange = (d: Date | null) => d !== null && d >= f && d <= t

	const due = parse(task.due_date)
	if (due !== null && due <= t && (showOverdue || due >= f)) {
		return {kind: 'due', date: due}
	}

	const start = parse(task.start_date)
	const end = parse(task.end_date)
	const candidates: UpcomingDate[] = []
	if (inRange(start)) candidates.push({kind: 'start', date: start!})
	if (inRange(end)) candidates.push({kind: 'end', date: end!})
	if (candidates.length > 0) {
		return candidates.sort((a, b) => a.date.getTime() - b.date.getTime())[0]
	}
	if (start !== null && end !== null && start <= f && end >= t) {
		return {kind: 'end', date: end}
	}
	return null
}
