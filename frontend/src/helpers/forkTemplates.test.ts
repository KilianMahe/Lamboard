import {describe, expect, it} from 'vitest'

import {
	addDays,
	addTemplateTask,
	normalizeTemplate,
	removeTemplateTask,
	templateRows,
	templateTaskDate,
	withDueDay,
	type TemplateTask,
} from './forkTemplates'

const task = (id: number, parent = 0, others: Partial<TemplateTask> = {}) => ({
	...addTemplateTask([], parent).tasks[0],
	id,
	title: `Task ${id}`,
	...others,
}) as TemplateTask

describe('forkTemplates', () => {
	it('lists each task followed by its subtasks', () => {
		const rows = templateRows([task(1), task(2), task(3, 1), task(4, 3), task(5, 1)])
		expect(rows.map(({task: {id}, depth}) => [id, depth])).toEqual([[1, 0], [3, 1], [4, 2], [5, 1], [2, 0]])
	})

	it('fills in the lists the server leaves out', () => {
		expect(normalizeTemplate({id: 1}).tasks).toEqual([])
		expect(normalizeTemplate({tasks: [{
			id: 1,
			label_ids: null,
			relations: null,
		}]}).tasks[0]).toMatchObject({
			label_ids: [],
			relations: [],
		})
	})

	it('adds a task with an unused id', () => {
		const {tasks, id} = addTemplateTask([task(4), task(2)], 4)
		expect(id).toBe(5)
		expect(tasks[2]).toMatchObject({
			id: 5,
			parent: 4,
		})
		expect(addTemplateTask([], 0).id).toBe(1)
	})

	it('removes a task with everything below it and the relations to it', () => {
		const left = removeTemplateTask([
			task(1, 0, {relations: [{kind: 'blocking', task: 3}, {kind: 'related', task: 4}]}),
			task(2),
			task(3, 2),
			task(4),
		], 2)
		expect(left.map(({id}) => id)).toEqual([1, 4])
		expect(left[0].relations).toEqual([{kind: 'related', task: 4}])
	})

	it('changes the due day and keeps the time', () => {
		const due = task(1, 0, {due_date: {day: 1, time: '18:00:00'}})
		expect(withDueDay(due, 4, '12:00').due_date).toEqual({
			day: 4,
			time: '18:00:00',
		})
		expect(withDueDay(task(1), 0, '12:00').due_date).toEqual({
			day: 0,
			time: '12:00',
		})
		expect(withDueDay(due, null, '12:00')).not.toHaveProperty('due_date')
	})

	it('picks the date to show', () => {
		const start = {
			day: 0,
			time: '09:00:00',
		}
		expect(templateTaskDate(task(1))).toBeNull()
		expect(templateTaskDate(task(1, 0, {start_date: start}))).toEqual(start)
		expect(addDays(new Date(2026, 11, 30), 3)).toEqual(new Date(2027, 0, 2))
	})
})
