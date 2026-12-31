import {describe, expect, it} from 'vitest'

import {createTaskDraft} from '@/helpers/task'
import {hasUnsavedFields, isTaskChange} from './forkTaskSave'

const saved = {
	id: 1,
	title: 'Task',
	due_date: '2026-12-31T10:00:00Z',
	end_date: '0001-01-01T00:00:00Z',
	hex_color: 'AABBCC',
}

describe('hasUnsavedFields', () => {
	it('sees nothing to save on a freshly loaded task', () => {
		expect(hasUnsavedFields(createTaskDraft(saved), '#aabbcc', saved)).toBe(false)
		expect(hasUnsavedFields({...saved, due_date: '2026-12-31T10:00:00.000Z', end_date: ''}, 'aabbcc', saved)).toBe(false)
	})

	it.each([
		['priority', {priority: 3}],
		['due date', {due_date: ''}],
		['reminders', {reminders: [{reminder: '2026-12-31T09:00:00Z'}]}],
	])('sees a changed %s', (_name, change) => {
		expect(hasUnsavedFields({...saved, ...change}, 'aabbcc', saved)).toBe(true)
	})

	it('sees a changed color', () => {
		expect(hasUnsavedFields(createTaskDraft(saved), '#000000', saved)).toBe(true)
	})

	it('ignores a task that is not loaded yet', () => {
		expect(hasUnsavedFields({id: 2, priority: 3}, '', saved)).toBe(false)
		expect(hasUnsavedFields({id: 1, priority: 3}, '', undefined)).toBe(false)
	})
})

describe('isTaskChange', () => {
	it('recognises every way a write names its task', () => {
		expect([{id: 1}, {taskId: 1}, {task: 1}, {task: {id: 1}}].every(input => isTaskChange(input, 1))).toBe(true)
	})

	it('ignores other tasks and marking as read', () => {
		expect([{id: 2}, {taskId: 2}, 1, null, undefined].some(input => isTaskChange(input, 1))).toBe(false)
	})
})
