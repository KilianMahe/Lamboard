import {describe, expect, it} from 'vitest'
import {
	calendarFilter,
	calendarPeriod,
	diffDays,
	fromDayParam,
	hiddenPerDay,
	layoutWeek,
	shiftAnchor,
	shiftTaskDates,
	taskSpan,
	toDayParam,
	isAllDay,
	layoutDay,
	snapMinutes,
	atMinutes,
	shiftTaskDatesBy,
	fromTimeParam,
	toTimeParam,
} from './forkCalendar'

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h, 0, 0)

describe('taskSpan', () => {
	it('covers start to end when the task has both', () => {
		const span = taskSpan({start_date: at(2026, 12, 21, 9), end_date: at(2026, 12, 23, 18), due_date: at(2026, 12, 30)})
		expect(span?.kind).toBe('range')
		expect(span?.start).toEqual(new Date(2026, 11, 21))
		expect(span?.end).toEqual(new Date(2026, 11, 23))
	})

	it('falls back to the due date, then to the single start or end date', () => {
		expect(taskSpan({due_date: at(2026, 12, 24)})).toMatchObject({kind: 'due', start: new Date(2026, 11, 24)})
		expect(taskSpan({start_date: at(2026, 12, 24)})).toMatchObject({kind: 'start'})
		expect(taskSpan({end_date: at(2026, 12, 24)})).toMatchObject({kind: 'end'})
	})

	it('ignores missing dates and the API "no date" value', () => {
		expect(taskSpan({})).toBeNull()
		expect(taskSpan({due_date: '0001-01-01T00:00:00Z'})).toBeNull()
	})

	it('swaps an end before the start', () => {
		const span = taskSpan({start_date: at(2026, 12, 25), end_date: at(2026, 12, 22)})
		expect(span?.start).toEqual(new Date(2026, 11, 22))
		expect(span?.end).toEqual(new Date(2026, 11, 25))
	})
})

describe('calendarPeriod', () => {
	it('shows 6 full weeks for a month, starting on the configured weekday', () => {
		const period = calendarPeriod('month', at(2026, 12, 15), 1)
		expect(period.days).toHaveLength(42)
		expect(period.days[0]).toEqual(new Date(2026, 10, 30)) // Monday 30 November
		expect(period.to).toEqual(new Date(2027, 0, 11))
	})

	it('shows the 7 days of the week of the anchor', () => {
		const period = calendarPeriod('week', at(2026, 12, 23), 1)
		expect(period.days[0]).toEqual(new Date(2026, 11, 21))
		expect(period.days[6]).toEqual(new Date(2026, 11, 27))
		expect(calendarPeriod('week', at(2026, 12, 23), 0).days[0]).toEqual(new Date(2026, 11, 20))
	})

	it('moves by a month or a week', () => {
		expect(shiftAnchor('month', at(2026, 12, 31), 1)).toEqual(new Date(2027, 0, 1))
		expect(shiftAnchor('week', at(2026, 12, 23), -1)).toEqual(at(2026, 12, 16))
	})
})

describe('calendarFilter', () => {
	it('keeps done tasks out unless asked', () => {
		const period = {from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-08T00:00:00Z')}
		expect(calendarFilter(period, false)).toMatch(/^done = false && \(/)
		expect(calendarFilter(period, true)).not.toContain('done')
		expect(calendarFilter(period, true)).toContain("start_date <= '2026-12-01T00:00:00.000Z' && end_date >= '2026-12-08T00:00:00.000Z'")
	})
})

describe('layoutWeek', () => {
	const monday = new Date(2026, 11, 21)

	it('clips bars to the week and marks the parts outside it', () => {
		const [segment] = layoutWeek([{id: 1, start_date: at(2026, 12, 18), end_date: at(2026, 12, 29)}], monday)
		expect(segment).toMatchObject({startCol: 0, span: 7, continuesBefore: true, continuesAfter: true})
	})

	it('stacks overlapping tasks and reuses free lanes', () => {
		const segments = layoutWeek([
			{id: 1, title: 'short', due_date: at(2026, 12, 22)},
			{id: 2, title: 'long', start_date: at(2026, 12, 21), end_date: at(2026, 12, 23)},
			{id: 3, title: 'later', due_date: at(2026, 12, 25)},
			{id: 4, title: 'outside', due_date: at(2026, 12, 30)},
		], monday)
		const lane = (id: number) => segments.find(s => s.task.id === id)?.lane
		expect(segments).toHaveLength(3)
		expect(lane(2)).toBe(0)
		expect(lane(1)).toBe(1)
		expect(lane(3)).toBe(0)
	})

	it('counts the days of hidden lanes', () => {
		const segments = layoutWeek([
			{id: 1, due_date: at(2026, 12, 22)},
			{id: 2, start_date: at(2026, 12, 22), end_date: at(2026, 12, 23)},
		], monday)
		expect(hiddenPerDay(segments, 1)).toEqual([0, 1, 0, 0, 0, 0, 0])
	})
})

describe('shiftTaskDates', () => {
	it('moves every date by the same number of days and keeps the time', () => {
		const shifted = shiftTaskDates({start_date: at(2026, 12, 21, 9), end_date: at(2026, 12, 23, 18), due_date: null}, 2)
		expect(new Date(shifted.start_date as string)).toEqual(at(2026, 12, 23, 9))
		expect(new Date(shifted.end_date as string)).toEqual(at(2026, 12, 25, 18))
		expect(shifted).not.toHaveProperty('due_date')
	})
})

describe('helpers', () => {
	it('counts whole days', () => {
		expect(diffDays(at(2026, 12, 25, 1), at(2026, 12, 24, 23))).toBe(1)
	})

	it('reads and writes day parameters', () => {
		expect(toDayParam(new Date(2026, 0, 5))).toBe('2026-01-05')
		expect(fromDayParam('2026-01-05')).toEqual(new Date(2026, 0, 5))
		expect(fromDayParam('2026-02-31')).toBeNull()
		expect(fromDayParam(undefined)).toBeNull()
	})
})

describe('week with hours', () => {
	const t = (d: number, h: number, min = 0) => new Date(2026, 11, d, h, min)

	it('keeps multi-day, whole-day and midnight tasks in the all-day band', () => {
		expect(isAllDay({start_date: t(21, 9), end_date: t(23, 18)})).toBe(true)
		expect(isAllDay({start_date: t(21, 0), end_date: t(21, 23, 59)})).toBe(true)
		expect(isAllDay({due_date: t(21, 0)})).toBe(true)
		expect(isAllDay({due_date: t(21, 12)})).toBe(false)
		expect(isAllDay({start_date: t(21, 9), end_date: t(21, 10, 30)})).toBe(false)
		expect(isAllDay({})).toBe(false)
	})

	it('places timed tasks on the hour grid with a minimum height', () => {
		const blocks = layoutDay([
			{id: 1, title: 'Réunion', start_date: t(21, 9), end_date: t(21, 10, 30)},
			{id: 2, title: 'Rendu', due_date: t(21, 17)},
			{id: 3, title: 'Autre jour', due_date: t(22, 9)},
			{id: 4, title: 'Journée', due_date: t(21, 0)},
		], new Date(2026, 11, 21))
		expect(blocks.map(b => [b.task.id, b.top, b.bottom, b.isRange])).toEqual([
			[1, 540, 630, true],
			[2, 1020, 1050, false],
		])
		expect(blocks.every(b => b.cols === 1 && b.col === 0)).toBe(true)
	})

	it('splits overlapping tasks into columns', () => {
		const blocks = layoutDay([
			{id: 1, title: 'A', start_date: t(21, 9), end_date: t(21, 11)},
			{id: 2, title: 'B', start_date: t(21, 10), end_date: t(21, 12)},
			{id: 3, title: 'C', start_date: t(21, 11), end_date: t(21, 12)},
			{id: 4, title: 'D', start_date: t(21, 14), end_date: t(21, 15)},
		], new Date(2026, 11, 21))
		const byId = Object.fromEntries(blocks.map(b => [b.task.id, [b.col, b.cols]]))
		expect(byId).toEqual({1: [0, 2], 2: [1, 2], 3: [0, 2], 4: [0, 1]})
	})

	it('draws a task that ends the next morning until midnight', () => {
		// More than one day: all-day band.
		expect(layoutDay([{id: 1, start_date: t(21, 22), end_date: t(22, 2)}], new Date(2026, 11, 21))).toEqual([])
		// Late point in time: the block stays inside the day.
		const [late] = layoutDay([{id: 2, due_date: t(21, 23, 50)}], new Date(2026, 11, 21))
		expect(late.bottom).toBe(1440)
		expect(late.bottom - late.top).toBe(30)
	})

	it('snaps, builds and shifts times', () => {
		expect(snapMinutes(547)).toBe(540)
		expect(snapMinutes(553)).toBe(555)
		expect(snapMinutes(-20)).toBe(0)
		expect(snapMinutes(1500)).toBe(1425)
		expect(atMinutes(new Date(2026, 11, 21, 15), 570)).toEqual(t(21, 9, 30))
		const shifted = shiftTaskDatesBy({start_date: t(21, 9), end_date: t(21, 10), due_date: null}, 90 * 60 * 1000)
		expect(shifted).toEqual({start_date: t(21, 10, 30).toISOString(), end_date: t(21, 11, 30).toISOString()})
		expect(toTimeParam(t(21, 9, 5))).toBe('09:05')
		expect(fromTimeParam('09:05')).toBe(545)
		expect(fromTimeParam('25:00')).toBeNull()
		expect(fromTimeParam(undefined)).toBeNull()
	})
})
