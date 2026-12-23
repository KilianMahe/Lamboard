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
