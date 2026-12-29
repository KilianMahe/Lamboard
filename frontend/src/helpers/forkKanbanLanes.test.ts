import {afterEach, describe, expect, it} from 'vitest'

import type {BucketResponse} from '@/client/queries/kanban'
import type {TaskResponse} from '@/client/queries/tasks'
import {
	buildCells,
	buildLanes,
	cellKey,
	positionInCell,
	readKanbanLanes,
	writeKanbanLanes,
} from './forkKanbanLanes'

const bug = {
	id: 7,
	title: 'Bug',
}
const design = {
	id: 3,
	title: 'Design',
}

function task(id: number, values: Partial<TaskResponse> = {}) {
	return {
		id,
		priority: 0,
		labels: [],
		project_id: 1,
		position: id * 100,
		...values,
	} as unknown as TaskResponse
}

const bucket = (id: number, tasks: TaskResponse[]) => ({
	id,
	tasks,
}) as unknown as BucketResponse

const titleOf = (id: number) => `#${id}`

describe('fork kanban lanes', () => {
	afterEach(() => localStorage.clear())

	it('remembers the choice per view and ignores unknown values', () => {
		writeKanbanLanes(28, 'label')
		expect(readKanbanLanes(28)).toBe('label')
		expect(readKanbanLanes(29)).toBe('none')
		writeKanbanLanes(28, 'none')
		expect(localStorage.getItem('fork-kanban-lanes-28')).toBeNull()
		localStorage.setItem('fork-kanban-lanes-28', 'bogus')
		expect(readKanbanLanes(28)).toBe('none')
	})

	it('shows every priority, highest first', () => {
		expect(buildLanes('priority', [task(1, {priority: 3})], titleOf).map(({id}) => id)).toEqual([5, 4, 3, 2, 1, 0])
	})

	it('shows the labels in use by name, then the tasks without label', () => {
		const tasks = [task(1, {labels: [design]}), task(2, {labels: [design, bug]})]
		expect(buildLanes('label', tasks, titleOf).map(({id}) => id)).toEqual([7, 3, 0])
	})

	it('puts a task in the lane of each of its labels', () => {
		const buckets = [
			bucket(1, [task(1, {labels: [design, bug]}), task(2)]),
			bucket(2, [task(3, {labels: [bug]})]),
		]
		const lanes = buildLanes('label', buckets.flatMap(({tasks}) => tasks), titleOf)
		const cells = buildCells('label', lanes, buckets)
		const ids = (lane: number, column: number) => cells[cellKey(lane, column)].map(({id}) => id)
		expect(ids(7, 1)).toEqual([1])
		expect(ids(3, 1)).toEqual([1])
		expect(ids(0, 1)).toEqual([2])
		expect(ids(7, 2)).toEqual([3])
		expect(ids(3, 2)).toEqual([])
	})

	describe('position of a dropped card', () => {
		const [a, b, c, moved] = [task(1), task(2), task(3), task(9)]

		it('stays next to its neighbour, between the cards of the other lanes', () => {
			// b sits in another lane.
			expect(positionInCell([a, b, c], [a, moved, c], 1, true)).toBe(150)
			expect(positionInCell([a, b, c], [moved, c], 0, true)).toBe(250)
		})

		it('ignores its own old place', () => {
			expect(positionInCell([a, b, c], [b, a], 1, false)).toBe(250)
		})

		it('goes to the top of a new column when its cell is empty', () => {
			expect(positionInCell([a, b], [moved], 0, true)).toBe(50)
			expect(positionInCell([], [moved], 0, true)).toBe(0)
		})

		it('keeps its place when only the lane changes and the cell is empty', () => {
			expect(positionInCell([a, b, moved], [moved], 0, false)).toBeNull()
		})
	})
})
