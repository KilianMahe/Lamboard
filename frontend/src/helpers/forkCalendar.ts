import {addDays, startOfDay} from '@/helpers/time/dateMath'
import {buildMonthGrid} from '@/helpers/time/calendarGrid'
import {upcomingDateFilter} from '@/helpers/forkUpcomingRange'

// Fork: calendar view (ticket #47). Pure helpers shared by the global calendar page and the
// per-project calendar: which days a task covers, the visible period, and how tasks stack into
// lanes inside one week row.

export type CalendarMode = 'month' | 'week'

export interface CalendarTask {
	id?: number
	title?: string
	done?: boolean
	due_date?: string | Date | null
	start_date?: string | Date | null
	end_date?: string | Date | null
}

export interface TaskSpan {
	/** First day covered, at 00:00 local time. */
	start: Date
	/** Last day covered, at 00:00 local time. Equal to start for a one-day task. */
	end: Date
	/** range: start and end date; otherwise the single date that places the task. */
	kind: 'range' | 'due' | 'start' | 'end'
}

const DAY_MS = 24 * 60 * 60 * 1000

export function parseTaskDate(value: string | Date | null | undefined): Date | null {
	if (!value) {
		return null
	}
	const date = value instanceof Date ? new Date(value) : new Date(value)
	// The API sends year 1 for "no date".
	return Number.isNaN(date.getTime()) || date.getFullYear() <= 1 ? null : date
}

/** Whole days from b to a, ignoring the time of day (and DST shifts). */
export function diffDays(a: Date, b: Date): number {
	return Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / DAY_MS)
}

/**
 * The days a task covers in the calendar: from its start to its end date when it has both,
 * otherwise the due date, or else whichever of start and end it has. Tasks without any date
 * are not in the calendar.
 */
export function taskSpan(task: CalendarTask): TaskSpan | null {
	const start = parseTaskDate(task.start_date)
	const end = parseTaskDate(task.end_date)
	if (start && end) {
		const [first, last] = start <= end ? [start, end] : [end, start]
		return {start: startOfDay(first), end: startOfDay(last), kind: 'range'}
	}
	const due = parseTaskDate(task.due_date)
	if (due) {
		return {start: startOfDay(due), end: startOfDay(due), kind: 'due'}
	}
	const single = start ?? end
	if (single) {
		const day = startOfDay(single)
		return {start: day, end: day, kind: start ? 'start' : 'end'}
	}
	return null
}

export interface CalendarPeriod {
	/** Every day shown, in order: 42 days for a month (6 full weeks), 7 for a week. */
	days: Date[]
	from: Date
	/** The end of the last day shown (exclusive). */
	to: Date
}

export function startOfWeek(date: Date, weekStart: number): Date {
	const day = startOfDay(date)
	return addDays(day, -((day.getDay() - weekStart + 7) % 7))
}

export function calendarPeriod(mode: CalendarMode, anchor: Date, weekStart: number): CalendarPeriod {
	const days = mode === 'month'
		? buildMonthGrid(anchor.getFullYear(), anchor.getMonth(), weekStart).map(cell => cell.date)
		: Array.from({length: 7}, (_, i) => addDays(startOfWeek(anchor, weekStart), i))
	return {days, from: days[0], to: addDays(days[days.length - 1], 1)}
}

/** The anchor of the previous (-1) or next (+1) period. */
export function shiftAnchor(mode: CalendarMode, anchor: Date, direction: -1 | 1): Date {
	if (mode === 'week') {
		return addDays(anchor, 7 * direction)
	}
	return new Date(anchor.getFullYear(), anchor.getMonth() + direction, 1)
}

/** Tasks with a due, start or end date in the period, or spanning all of it. */
export function calendarFilter(period: Pick<CalendarPeriod, 'from' | 'to'>, showDone: boolean): string {
	const dates = upcomingDateFilter(period.from, period.to, false)
	return showDone ? `(${dates})` : `done = false && (${dates})`
}

export interface WeekSegment<T extends CalendarTask = CalendarTask> {
	task: T
	/** Column of the first covered day in this week, 0 to 6. */
	startCol: number
	/** Number of days covered in this week, 1 to 7. */
	span: number
	/** Row inside the week, 0 at the top. */
	lane: number
	/** The task starts in an earlier week. */
	continuesBefore: boolean
	/** The task ends in a later week. */
	continuesAfter: boolean
}

/**
 * Places the tasks of one week into lanes so that bars never overlap: earlier tasks first, and
 * for the same start day the longer one on top.
 */
export function layoutWeek<T extends CalendarTask>(tasks: readonly T[], weekFirstDay: Date): WeekSegment<T>[] {
	const first = startOfDay(weekFirstDay)
	const candidates: Omit<WeekSegment<T>, 'lane'>[] = []
	for (const task of tasks) {
		const span = taskSpan(task)
		if (!span) continue
		const from = diffDays(span.start, first)
		const to = diffDays(span.end, first)
		if (to < 0 || from > 6) continue
		const startCol = Math.max(0, from)
		const endCol = Math.min(6, to)
		candidates.push({
			task,
			startCol,
			span: endCol - startCol + 1,
			continuesBefore: from < 0,
			continuesAfter: to > 6,
		})
	}
	candidates.sort((a, b) => a.startCol - b.startCol
		|| b.span - a.span
		|| (a.task.title ?? '').localeCompare(b.task.title ?? '')
		|| (a.task.id ?? 0) - (b.task.id ?? 0))

	const laneEnds: number[] = []
	return candidates.map(segment => {
		let lane = laneEnds.findIndex(end => end < segment.startCol)
		if (lane === -1) {
			lane = laneEnds.length
		}
		laneEnds[lane] = segment.startCol + segment.span - 1
		return {...segment, lane}
	})
}

/** For each column, how many segments sit in lanes at or below maxLanes (hidden in month view). */
export function hiddenPerDay(segments: readonly WeekSegment[], maxLanes: number): number[] {
	const hidden = Array.from({length: 7}, () => 0)
	for (const segment of segments) {
		if (segment.lane < maxLanes) continue
		for (let col = segment.startCol; col < segment.startCol + segment.span; col++) {
			hidden[col]++
		}
	}
	return hidden
}

/**
 * The dates of a task moved by a number of days. Every date it has moves by the same amount,
 * so a task with a start and an end keeps its length, and the time of day stays the same.
 */
export function shiftTaskDates(task: CalendarTask, days: number): Partial<Record<'due_date' | 'start_date' | 'end_date', string>> {
	const shifted: Partial<Record<'due_date' | 'start_date' | 'end_date', string>> = {}
	for (const key of ['due_date', 'start_date', 'end_date'] as const) {
		const date = parseTaskDate(task[key])
		if (date) {
			shifted[key] = addDays(date, days).toISOString()
		}
	}
	return shifted
}

/** YYYY-MM-DD in local time, for URLs. */
export function toDayParam(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0')
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Reads a YYYY-MM-DD URL value as a local date, or null. */
export function fromDayParam(value: unknown): Date | null {
	if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
		return null
	}
	const [year, month, day] = value.split('-').map(Number)
	const date = new Date(year, month - 1, day)
	return date.getMonth() === month - 1 ? date : null
}
