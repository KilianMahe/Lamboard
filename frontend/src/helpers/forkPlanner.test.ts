import {describe, expect, it} from 'vitest'
import {isOverdue, isImportedEvent, plannedMinutes, planDates, previousDates, takesTime} from './forkPlanner'

const at = (day: number, hours = 0, minutes = 0) => new Date(2026, 11, day, hours, minutes)
const iso = (day: number, hours = 0, minutes = 0) => at(day, hours, minutes).toISOString()
const NOON = 12 * 60

describe('isOverdue', () => {
	const today = at(28)

	it('goes by the due date, then by the end date', () => {
		expect(isOverdue({due_date: at(27, 23)}, today)).toBe(true)
		expect(isOverdue({end_date: at(27, 10), start_date: at(27, 9)}, today)).toBe(true)
		expect(isOverdue({end_date: at(20), due_date: at(30)}, today)).toBe(false)
	})

	it('leaves out today, done tasks and tasks that only have a start', () => {
		expect(isOverdue({due_date: at(28, 0)}, today)).toBe(false)
		expect(isOverdue({due_date: at(20), done: true}, today)).toBe(false)
		expect(isOverdue({start_date: at(20)}, today)).toBe(false)
		expect(isOverdue({due_date: '0001-01-01T00:00:00Z'}, today)).toBe(false)
	})
})

describe('isImportedEvent', () => {
	const event = {
		project_id: 3,
		start_date: at(20, 9),
		end_date: at(20, 10),
		due_date: at(20, 10),
	}

	it('needs both an import project and the dates of an event', () => {
		expect(isImportedEvent(event, new Set([3]))).toBe(true)
		expect(isImportedEvent(event, new Set([4]))).toBe(false)
		expect(isImportedEvent({...event, due_date: at(20, 18)}, new Set([3]))).toBe(false)
		expect(isImportedEvent({project_id: 3, due_date: at(20, 10)}, new Set([3]))).toBe(false)
	})
})

describe('planDates', () => {
	it('gives an undated task an hour on a slot, or a due date on a day', () => {
		expect(planDates({}, at(28), 14 * 60, NOON)).toEqual({
			start_date: iso(28, 14),
			end_date: iso(28, 15),
		})
		expect(planDates({}, at(28), null, 9 * 60 + 30)).toEqual({due_date: iso(28, 9, 30)})
	})

	it('gives an estimated task its estimate on a slot, unless it has a length', () => {
		expect(planDates({}, at(28), 14 * 60, NOON, 90).end_date).toBe(iso(28, 15, 30))
		expect(planDates({start_date: at(20, 9), end_date: at(20, 11)}, at(28), 15 * 60, NOON, 30).end_date)
			.toBe(iso(28, 17))
		expect(plannedMinutes({}, 90)).toBe(90)
		expect(plannedMinutes({start_date: at(20, 9), end_date: at(20, 11)}, 90)).toBe(120)
	})

	it('keeps a late slot inside its day', () => {
		expect(planDates({}, at(28), 23 * 60 + 30, NOON).end_date).toBe(iso(28, 23, 59))
	})

	it('moves a due date to the slot, or to the day at the same time', () => {
		expect(planDates({due_date: at(20, 17)}, at(28), 9 * 60, NOON)).toEqual({due_date: iso(28, 9)})
		expect(planDates({due_date: at(20)}, at(28), 9 * 60, NOON)).toEqual({due_date: iso(28, 9)})
		expect(planDates({due_date: at(20, 17)}, at(28), null, NOON)).toEqual({due_date: iso(28, 17)})
	})

	it('keeps the length of a timed task', () => {
		expect(planDates({start_date: at(20, 9), end_date: at(20, 11)}, at(28), 15 * 60, NOON)).toEqual({
			start_date: iso(28, 15),
			end_date: iso(28, 17),
		})
	})

	it('gives a whole-day task an hour on a slot', () => {
		expect(planDates({start_date: at(20), end_date: at(20, 23, 59)}, at(28), 15 * 60, NOON)).toEqual({
			start_date: iso(28, 15),
			end_date: iso(28, 16),
		})
	})

	it('only moves a task over several days by whole days', () => {
		expect(planDates({start_date: at(20, 9), end_date: at(22, 18)}, at(28), 15 * 60, NOON)).toEqual({
			start_date: iso(28, 9),
			end_date: iso(30, 18),
		})
	})

	it('never leaves the due date before the planned day', () => {
		const dates = planDates({due_date: at(18), start_date: at(20, 9), end_date: at(20, 11)}, at(28), null, NOON)
		expect(dates.due_date).toBe(iso(28, 11))
	})
})

describe('previousDates', () => {
	it('restores the changed dates and clears the ones that were not set', () => {
		const task = {due_date: at(20, 17), start_date: '0001-01-01T00:00:00Z'}
		expect(previousDates(task, {due_date: 'x', start_date: 'x'})).toEqual({
			due_date: iso(20, 17),
			start_date: '',
		})
		expect(previousDates(task, {due_date: 'x'})).not.toHaveProperty('start_date')
	})
})

describe('slot size', () => {
	it('uses the length of the task, or an hour', () => {
		expect(plannedMinutes({start_date: at(20, 9), end_date: at(20, 11)})).toBe(120)
		expect(plannedMinutes({due_date: at(20, 9)})).toBe(60)
		expect(plannedMinutes({})).toBe(60)
	})

	it('has none for a task over several days', () => {
		expect(takesTime({start_date: at(20, 9), end_date: at(22, 9)})).toBe(false)
		expect(takesTime({})).toBe(true)
	})
})
