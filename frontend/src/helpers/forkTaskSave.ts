// Fork: tells what the task page still has to save.
import isEqual from 'fast-deep-equal'

import type {Task} from '@/client/generated'
import {parseDateOrNull} from '@/helpers/parseDateOrNull'

const NUMBERS = ['priority', 'percent_done', 'repeat_after', 'repeat_mode'] as const
const DATES = ['due_date', 'start_date', 'end_date'] as const

const time = (date?: string | null) => parseDateOrNull(date)?.getTime()
const color = (hex?: string) => (hex ?? '').replace('#', '').toLowerCase()

/** Whether a field of the side panel differs from the saved task. Title and description save themselves. */
export function hasUnsavedFields(draft: Task, draftColor: string, saved: Task | null | undefined) {
	if (!saved || saved.id !== draft.id) return false
	return NUMBERS.some(field => (draft[field] ?? 0) !== (saved[field] ?? 0))
		|| DATES.some(field => time(draft[field]) !== time(saved[field]))
		|| !isEqual(draft.reminders ?? [], saved.reminders ?? [])
		|| color(draftColor) !== color(saved.hex_color)
}

/** Whether the input of a mutation is a change to the given task. */
export function isTaskChange(input: unknown, taskId: number) {
	if (typeof input !== 'object' || input === null) return false
	const {id, taskId: target, task} = input as {id?: unknown, taskId?: unknown, task?: unknown}
	return id === taskId
		|| target === taskId
		|| task === taskId
		|| (typeof task === 'object' && task !== null && (task as Task).id === taskId)
}
