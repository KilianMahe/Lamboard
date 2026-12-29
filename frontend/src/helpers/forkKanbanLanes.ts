// Fork: horizontal lanes crossing the kanban columns (ticket #81).
import type {Label} from '@/client/generated'
import type {BucketResponse} from '@/client/queries/kanban'
import type {TaskResponse} from '@/client/queries/tasks'
import {PRIORITIES} from '@/constants/priorities'
import {calculateItemPosition} from '@/helpers/calculateItemPosition'

export const KANBAN_LANE_GROUPS = ['none', 'priority', 'label', 'project'] as const

export type KanbanLaneGroup = typeof KANBAN_LANE_GROUPS[number]
export type ActiveLaneGroup = Exclude<KanbanLaneGroup, 'none'>

export type KanbanLane = {
	/** Priority value, label id or project id. 0 means "none". */
	id: number,
	title: string,
	label?: Label,
}

/** Tasks loaded per column without asking: a lane only shows what is loaded. */
export const LANES_AUTOLOAD_TASKS = 100

const STORAGE_PREFIX = 'fork-kanban-lanes-'

export function readKanbanLanes(viewId: number): KanbanLaneGroup {
	try {
		const stored = localStorage.getItem(STORAGE_PREFIX + viewId)
		return KANBAN_LANE_GROUPS.find(group => group === stored) ?? 'none'
	} catch {
		return 'none'
	}
}

export function writeKanbanLanes(viewId: number, group: KanbanLaneGroup) {
	try {
		if (group === 'none') localStorage.removeItem(STORAGE_PREFIX + viewId)
		else localStorage.setItem(STORAGE_PREFIX + viewId, group)
	} catch {
		// Private mode: the choice just isn't remembered.
	}
}

/** A task with several labels sits in the lane of each of them. */
export function laneIdsOf(task: TaskResponse, group: ActiveLaneGroup): number[] {
	if (group === 'priority') return [task.priority ?? PRIORITIES.UNSET]
	if (group === 'project') return [task.project_id]
	const ids = task.labels.map(({id}) => id ?? 0)
	return ids.length > 0 ? ids : [0]
}

export function buildLanes(
	group: ActiveLaneGroup,
	tasks: readonly TaskResponse[],
	titleOf: (id: number) => string,
): KanbanLane[] {
	const byTitle = (a: KanbanLane, b: KanbanLane) => a.title.localeCompare(b.title) || a.id - b.id

	if (group === 'priority') {
		// Every priority is a drop target, even without tasks.
		const ids = new Set<number>([...Object.values(PRIORITIES), ...tasks.flatMap(task => laneIdsOf(task, group))])
		return [...ids].sort((a, b) => b - a).map(id => ({
			id,
			title: titleOf(id),
		}))
	}

	if (group === 'project') {
		return [...new Set(tasks.map(task => task.project_id))]
			.map(id => ({
				id,
				title: titleOf(id),
			}))
			.sort(byTitle)
	}

	const labels = new Map(tasks.flatMap(task => task.labels).map(label => [label.id ?? 0, label]))
	return [
		...[...labels].map(([id, label]) => ({
			id,
			title: label.title ?? '',
			label,
		})).sort(byTitle),
		{
			id: 0,
			title: titleOf(0),
		},
	]
}

export const cellKey = (laneId: number, bucketId: number) => `${laneId}:${bucketId}`
export const laneCardId = (laneId: number, taskId: number) => `${laneId}:${taskId}`

export type LaneCells = Record<string, TaskResponse[]>

export function buildCells(
	group: ActiveLaneGroup,
	lanes: readonly KanbanLane[],
	buckets: readonly BucketResponse[],
): LaneCells {
	const cells: LaneCells = {}
	for (const bucket of buckets) {
		for (const lane of lanes) cells[cellKey(lane.id, bucket.id)] = []
		for (const task of bucket.tasks) {
			for (const laneId of laneIdsOf(task, group)) cells[cellKey(laneId, bucket.id)]?.push(task)
		}
	}
	return cells
}

/**
 * Position of a card dropped at `index` of a cell. The order belongs to the whole column, so the card goes
 * right next to its neighbour in the cell. Returns null when the drop says nothing about the order.
 */
export function positionInCell(
	column: readonly TaskResponse[],
	cell: readonly TaskResponse[],
	index: number,
	changedColumn: boolean,
): number | null {
	const others = column.filter(task => task.id !== cell[index].id)
	const indexInColumn = (task: TaskResponse) => others.findIndex(({id}) => id === task.id)
	const before = cell[index - 1]
	const after = cell[index + 1]
	let next: number
	if (before) next = indexInColumn(before) + 1
	else if (after) next = indexInColumn(after)
	else if (changedColumn) next = 0
	else return null
	return calculateItemPosition(others[next - 1]?.position ?? null, others[next]?.position ?? null)
}
