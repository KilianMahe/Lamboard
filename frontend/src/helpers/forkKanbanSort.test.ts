import {afterEach, describe, expect, it} from 'vitest'

import {kanbanSortParams, readKanbanSort, writeKanbanSort} from './forkKanbanSort'

describe('fork kanban sort', () => {
	afterEach(() => localStorage.clear())

	it('sends no sort for the manual order', () => {
		expect(kanbanSortParams('position')).toEqual({})
	})

	it('maps a sort to the API parameters', () => {
		expect(kanbanSortParams('dueDate')).toEqual({sort_by: ['due_date'], order_by: ['asc']})
		expect(kanbanSortParams('priority')).toEqual({sort_by: ['priority'], order_by: ['desc']})
		expect(kanbanSortParams('oldest')).toEqual({sort_by: ['created'], order_by: ['asc']})
	})

	it('remembers the choice per view', () => {
		writeKanbanSort(28, 'title')
		expect(readKanbanSort(28)).toBe('title')
		expect(readKanbanSort(29)).toBe('position')
		writeKanbanSort(28, 'position')
		expect(localStorage.getItem('fork-kanban-sort-28')).toBeNull()
	})

	it('ignores an unknown stored value', () => {
		localStorage.setItem('fork-kanban-sort-28', 'bogus')
		expect(readKanbanSort(28)).toBe('position')
	})
})
