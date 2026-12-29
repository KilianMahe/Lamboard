import {describe, expect, it} from 'vitest'

import {
	isHorizontalSwipe,
	postponeDates,
	rowOffset,
	startsAtScreenEdge,
	swipeSide,
	triggerDistance,
} from './forkSwipe'

const at = (day: number, hours: number) => new Date(2026, 5, day, hours, 30)

describe('forkSwipe', () => {
	it('tells a swipe from a scroll once the finger has moved enough', () => {
		expect(isHorizontalSwipe(6, 2)).toBeNull()
		expect(isHorizontalSwipe(-20, 5)).toBe(true)
		expect(isHorizontalSwipe(5, 20)).toBe(false)
		expect(isHorizontalSwipe(20, 19)).toBe(false)
	})

	it('leaves the edges of the screen to the back gesture', () => {
		expect(startsAtScreenEdge(5, 400)).toBe(true)
		expect(startsAtScreenEdge(395, 400)).toBe(true)
		expect(startsAtScreenEdge(200, 400)).toBe(false)
	})

	it('mirrors the sides in right-to-left languages', () => {
		expect(swipeSide(30, false)).toBe('done')
		expect(swipeSide(-30, false)).toBe('postpone')
		expect(swipeSide(30, true)).toBe('postpone')
		expect(swipeSide(-30, true)).toBe('done')
	})

	it('triggers after a third of a narrow row and resists beyond', () => {
		expect(triggerDistance(300)).toBe(90)
		expect(triggerDistance(1000)).toBe(110)
		expect(rowOffset(-60, 90)).toBe(-60)
		expect(rowOffset(-190, 90)).toBe(-130)
	})

	describe('postponeDates', () => {
		it('moves an overdue task to the day itself and keeps its time', () => {
			expect(postponeDates({due_date: at(3, 17).toISOString()}, at(10, 0), 720))
				.toEqual({due_date: at(10, 17).toISOString()})
		})

		it('moves the start along with the due date', () => {
			expect(postponeDates({
				start_date: at(1, 9).toISOString(),
				due_date: at(3, 17).toISOString(),
			}, at(5, 0), 720)).toEqual({
				start_date: at(3, 9).toISOString(),
				due_date: at(5, 17).toISOString(),
			})
		})

		it('gives a due date to a task without any, at the default time', () => {
			expect(postponeDates({due_date: '0001-01-01T00:00:00Z'}, at(5, 0), 18 * 60))
				.toEqual({due_date: new Date(2026, 5, 5, 18, 0).toISOString()})
		})
	})
})
