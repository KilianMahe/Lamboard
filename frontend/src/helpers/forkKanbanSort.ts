// Fork: sort of the tasks inside the kanban buckets.
import type {TaskFilterParams} from '@/client/queries/tasks'

export const KANBAN_SORT_OPTIONS = [
	{key: 'position', sortBy: [], orderBy: []},
	{key: 'dueDate', sortBy: ['due_date'], orderBy: ['asc']},
	{key: 'priority', sortBy: ['priority'], orderBy: ['desc']},
	{key: 'title', sortBy: ['title'], orderBy: ['asc']},
	{key: 'created', sortBy: ['created'], orderBy: ['desc']},
	{key: 'oldest', sortBy: ['created'], orderBy: ['asc']},
	{key: 'updated', sortBy: ['updated'], orderBy: ['desc']},
] as const

export type KanbanSortKey = typeof KANBAN_SORT_OPTIONS[number]['key']

const STORAGE_PREFIX = 'fork-kanban-sort-'

function isSortKey(value: unknown): value is KanbanSortKey {
	return KANBAN_SORT_OPTIONS.some(option => option.key === value)
}

/** The manual order sends no sort, so the server keeps the drag-and-drop positions. */
export function kanbanSortParams(key: KanbanSortKey): Pick<TaskFilterParams, 'sort_by' | 'order_by'> {
	const option = KANBAN_SORT_OPTIONS.find(item => item.key === key)
	if (!option || option.sortBy.length === 0) return {}
	return {sort_by: [...option.sortBy], order_by: [...option.orderBy]}
}

export function readKanbanSort(viewId: number): KanbanSortKey {
	try {
		const stored = localStorage.getItem(STORAGE_PREFIX + viewId)
		return isSortKey(stored) ? stored : 'position'
	} catch {
		return 'position'
	}
}

export function writeKanbanSort(viewId: number, key: KanbanSortKey) {
	try {
		if (key === 'position') localStorage.removeItem(STORAGE_PREFIX + viewId)
		else localStorage.setItem(STORAGE_PREFIX + viewId, key)
	} catch {
		// Private mode: the choice just isn't remembered.
	}
}
