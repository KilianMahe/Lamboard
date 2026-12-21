import {describe, it, expect} from 'vitest'

import {upcomingDate, upcomingDateFilter, hasAnyDate} from './forkUpcomingRange'

const FROM = '2026-12-21T00:00:00.000Z'
const TO = '2026-12-28T00:00:00.000Z'
const NO_DATE = '0001-01-01T00:00:00Z'

describe('upcomingDateFilter', () => {
	it('matches due, start and end dates and tasks spanning the period', () => {
		expect(upcomingDateFilter(FROM, TO, false)).toBe(
			`(due_date > '${FROM}' && due_date < '${TO}') || (start_date >= '${FROM}' && start_date <= '${TO}') || (end_date >= '${FROM}' && end_date <= '${TO}') || (start_date <= '${FROM}' && end_date >= '${TO}')`,
		)
	})

	it('keeps overdue tasks when asked', () => {
		expect(upcomingDateFilter(new Date(FROM), new Date(TO), true).startsWith(`(due_date < '${TO}') || `)).toBe(true)
	})
})

describe('upcomingDate', () => {
	it('uses the due date first', () => {
		expect(upcomingDate({due_date: '2026-12-22T10:00:00Z', end_date: '2026-12-23T10:00:00Z'}, FROM, TO, false))
			.toEqual({kind: 'due', date: new Date('2026-12-22T10:00:00Z')})
	})

	it('finds a task that only has an end date in the period', () => {
		expect(upcomingDate({due_date: NO_DATE, start_date: NO_DATE, end_date: '2026-12-23T17:00:00Z'}, FROM, TO, false))
			.toEqual({kind: 'end', date: new Date('2026-12-23T17:00:00Z')})
	})

	it('finds a task that only starts in the period', () => {
		expect(upcomingDate({start_date: '2026-12-24T08:00:00Z', end_date: '2027-02-01T00:00:00Z'}, FROM, TO, false))
			.toEqual({kind: 'start', date: new Date('2026-12-24T08:00:00Z')})
	})

	it('finds a task spanning the whole period', () => {
		expect(upcomingDate({start_date: '2026-12-01T00:00:00Z', end_date: '2027-01-10T00:00:00Z'}, FROM, TO, false))
			.toEqual({kind: 'end', date: new Date('2027-01-10T00:00:00Z')})
	})

	it('ignores tasks outside the period', () => {
		expect(upcomingDate({end_date: '2027-03-01T00:00:00Z'}, FROM, TO, false)).toBeNull()
		expect(upcomingDate({due_date: '2026-12-01T00:00:00Z'}, FROM, TO, false)).toBeNull()
	})

	it('counts overdue due dates only when asked', () => {
		expect(upcomingDate({due_date: '2026-12-01T00:00:00Z'}, FROM, TO, true)?.kind).toBe('due')
	})
})

describe('hasAnyDate', () => {
	it('treats the year 1 sentinel as no date', () => {
		expect(hasAnyDate({due_date: NO_DATE, start_date: null, end_date: undefined})).toBe(false)
		expect(hasAnyDate({end_date: '2026-12-23T17:00:00Z'})).toBe(true)
	})
})

describe('upcomingDate with datemath bounds', () => {
	it('resolves now/d style bounds', () => {
		const now = new Date()
		const later = new Date(now.getTime() + 60 * 60 * 1000)
		expect(upcomingDate({end_date: later.toISOString()}, 'now', 'now+1d', false)?.kind).toBe('end')
	})
})
