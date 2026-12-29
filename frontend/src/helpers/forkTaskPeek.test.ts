import {describe, expect, it} from 'vitest'

import {neighbourTaskId, peekDirection} from './forkTaskPeek'

const columns = [
	{
		id: 1,
		tasks: [{id: 10}, {id: 11}, {id: 12}],
	},
	{
		id: 2,
		tasks: [],
	},
	{
		id: 3,
		tasks: [{id: 30}, {id: 31}],
	},
]

describe('fork task peek', () => {
	it('moves inside a column and stops at its ends', () => {
		expect(neighbourTaskId(columns, 11, 'down')).toBe(12)
		expect(neighbourTaskId(columns, 11, 'up')).toBe(10)
		expect(neighbourTaskId(columns, 10, 'up')).toBeNull()
		expect(neighbourTaskId(columns, 12, 'down')).toBeNull()
	})

	it('keeps the row when changing column, skipping empty ones', () => {
		expect(neighbourTaskId(columns, 11, 'right')).toBe(31)
		expect(neighbourTaskId(columns, 12, 'right')).toBe(31)
		expect(neighbourTaskId(columns, 30, 'left')).toBe(10)
		expect(neighbourTaskId(columns, 30, 'right')).toBeNull()
	})

	it('goes nowhere from a task that left the board', () => {
		expect(neighbourTaskId(columns, 99, 'down')).toBeNull()
	})

	it('follows the lanes up and down, and stays in them left and right', () => {
		const lanes = [
			{
				id: 1,
				tasks: [{id: '5:10', lane: 5}, {id: '0:10', lane: 0}, {id: '0:11', lane: 0}],
			},
			{
				id: 2,
				tasks: [{id: '5:20', lane: 5}],
			},
			{
				id: 3,
				tasks: [{id: '0:30', lane: 0}],
			},
		]
		expect(neighbourTaskId(lanes, '5:10', 'down')).toBe('0:10')
		expect(neighbourTaskId(lanes, '0:10', 'up')).toBe('5:10')
		expect(neighbourTaskId(lanes, '0:11', 'right')).toBe('0:30')
		expect(neighbourTaskId(lanes, '5:20', 'right')).toBeNull()
	})

	it('mirrors the horizontal arrows in right-to-left languages', () => {
		expect(peekDirection('ArrowLeft')).toBe('left')
		expect(peekDirection('ArrowLeft', true)).toBe('right')
		expect(peekDirection('ArrowRight', true)).toBe('left')
		expect(peekDirection('ArrowDown', true)).toBe('down')
		expect(peekDirection('Enter')).toBeNull()
	})
})
