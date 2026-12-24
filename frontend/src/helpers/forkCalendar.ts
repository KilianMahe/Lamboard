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

// Week view with hours (feedback on ticket #47): tasks with a time of day are placed on an hour
// grid; tasks over several days, or without a time, stay in the all-day band above it.

/** Shortest block drawn on the hour grid, in minutes. */
export const MIN_BLOCK_MINUTES = 30

function isMidnight(date: Date): boolean {
	return date.getHours() === 0 && date.getMinutes() === 0
}

function isEndOfDay(date: Date): boolean {
	return date.getHours() === 23 && date.getMinutes() >= 59
}

/**
 * Whether a task belongs to the all-day band rather than the hour grid: it covers several days,
 * runs from midnight to the end of the day, or has a single date at midnight.
 */
export function isAllDay(task: CalendarTask): boolean {
	const span = taskSpan(task)
	if (!span) return false
	if (diffDays(span.end, span.start) > 0) return true
	const start = parseTaskDate(task.start_date)
	const end = parseTaskDate(task.end_date)
	if (span.kind === 'range' && start && end) {
		const [first, last] = start <= end ? [start, end] : [end, start]
		return isMidnight(first) && (isEndOfDay(last) || last.getTime() === first.getTime())
	}
	const single = parseTaskDate(span.kind === 'due' ? task.due_date : span.kind === 'start' ? task.start_date : task.end_date)
	return single !== null && isMidnight(single)
}

export interface TimedBlock<T extends CalendarTask = CalendarTask> {
	task: T
	/** The real start of the task (start date, or its single date). */
	start: Date
	/** Minutes from midnight where the block is drawn, 0 to 1440. */
	top: number
	/** Minutes from midnight where the block ends, after top. */
	bottom: number
	/** Column inside a group of overlapping blocks, and the number of columns of that group. */
	col: number
	cols: number
	/** The task has a start and an end; otherwise it is a single point in time. */
	isRange: boolean
}

/** The time a task takes on its day, or null when it belongs to the all-day band. */
export function timedRange(task: CalendarTask): {start: Date, end: Date, isRange: boolean} | null {
	if (isAllDay(task)) return null
	const span = taskSpan(task)
	if (!span) return null
	if (span.kind === 'range') {
		const a = parseTaskDate(task.start_date)!
		const b = parseTaskDate(task.end_date)!
		const [start, end] = a <= b ? [a, b] : [b, a]
		return {start, end, isRange: true}
	}
	const single = parseTaskDate(span.kind === 'due' ? task.due_date : span.kind === 'start' ? task.start_date : task.end_date)!
	return {start: single, end: single, isRange: false}
}

function minutesOfDay(date: Date): number {
	return date.getHours() * 60 + date.getMinutes()
}

/**
 * The timed tasks of one day as blocks on the hour grid. Overlapping blocks share the width of
 * the day: each group of blocks that overlap gets as many columns as it needs.
 */
export function layoutDay<T extends CalendarTask>(tasks: readonly T[], day: Date): TimedBlock<T>[] {
	const blocks: Omit<TimedBlock<T>, 'col' | 'cols'>[] = []
	for (const task of tasks) {
		const range = timedRange(task)
		if (!range || !isSameLocalDay(range.start, day)) continue
		const top = minutesOfDay(range.start)
		const end = isSameLocalDay(range.end, day) ? minutesOfDay(range.end) : 24 * 60
		const bottom = Math.min(24 * 60, Math.max(end, top + MIN_BLOCK_MINUTES))
		blocks.push({task, start: range.start, top: Math.min(top, 24 * 60 - MIN_BLOCK_MINUTES), bottom, isRange: range.isRange})
	}
	blocks.sort((a, b) => a.top - b.top
		|| b.bottom - a.bottom
		|| (a.task.title ?? '').localeCompare(b.task.title ?? '')
		|| (a.task.id ?? 0) - (b.task.id ?? 0))

	const result: TimedBlock<T>[] = []
	let group: TimedBlock<T>[] = []
	let groupEnd = -1
	let columnEnds: number[] = []
	const closeGroup = () => {
		for (const block of group) block.cols = columnEnds.length
		group = []
		columnEnds = []
	}
	for (const block of blocks) {
		if (block.top >= groupEnd) {
			closeGroup()
		}
		let col = columnEnds.findIndex(end => end <= block.top)
		if (col === -1) col = columnEnds.length
		columnEnds[col] = block.bottom
		const placed = {...block, col, cols: 1}
		group.push(placed)
		result.push(placed)
		groupEnd = Math.max(groupEnd, block.bottom)
	}
	closeGroup()
	return result
}

function isSameLocalDay(a: Date, b: Date): boolean {
	return diffDays(a, b) === 0
}

/** Rounds minutes to the nearest step, within the day. */
export function snapMinutes(minutes: number, step = 15): number {
	return Math.min(24 * 60 - step, Math.max(0, Math.round(minutes / step) * step))
}

/** The given day at a number of minutes after midnight. */
export function atMinutes(day: Date, minutes: number): Date {
	const date = startOfDay(day)
	date.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0)
	return date
}

/** How a task is moved: by whole days (keeping its time of day), or by an exact amount of time. */
export type CalendarShift = {days: number} | {ms: number}

/** Every date of a task moved by the same number of milliseconds (keeps its length). */
export function shiftTaskDatesBy(task: CalendarTask, ms: number): Partial<Record<'due_date' | 'start_date' | 'end_date', string>> {
	const shifted: Partial<Record<'due_date' | 'start_date' | 'end_date', string>> = {}
	for (const key of ['due_date', 'start_date', 'end_date'] as const) {
		const date = parseTaskDate(task[key])
		if (date) {
			shifted[key] = new Date(date.getTime() + ms).toISOString()
		}
	}
	return shifted
}

/** HH:MM in local time, for URLs. */
export function toTimeParam(date: Date): string {
	return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** Reads an HH:MM URL value as minutes after midnight, or null. */
export function fromTimeParam(value: unknown): number | null {
	if (typeof value !== 'string' || !/^\d{2}:\d{2}$/.test(value)) return null
	const [hours, minutes] = value.split(':').map(Number)
	return hours < 24 && minutes < 60 ? hours * 60 + minutes : null
}
