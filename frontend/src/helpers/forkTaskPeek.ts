// Fork: keyboard moves of the quick look on the kanban board (ticket #80).
export type PeekDirection = 'up' | 'down' | 'left' | 'right'

type CardId = number | string

export type PeekColumn<T extends CardId = number> = {
	id: number,
	/** With lanes (ticket #81), the horizontal arrows stay in the card's lane. */
	tasks: {id: T, lane?: number}[],
}

const ARROWS: Record<string, PeekDirection> = {
	ArrowUp: 'up',
	ArrowDown: 'down',
	ArrowLeft: 'left',
	ArrowRight: 'right',
}

export function peekDirection(key: string, isRtl = false): PeekDirection | null {
	const direction = ARROWS[key] ?? null
	if (!isRtl) return direction
	if (direction === 'left') return 'right'
	return direction === 'right' ? 'left' : direction
}

/** The task to show after an arrow key, or null at the edge of the board. Empty columns are skipped. */
export function neighbourTaskId<T extends CardId>(
	columns: PeekColumn<T>[],
	taskId: T,
	direction: PeekDirection,
): T | null {
	const columnIndex = columns.findIndex(column => column.tasks.some(task => task.id === taskId))
	if (columnIndex === -1) return null
	const column = columns[columnIndex].tasks

	if (direction === 'up' || direction === 'down') {
		const index = column.findIndex(task => task.id === taskId)
		return column[index + (direction === 'down' ? 1 : -1)]?.id ?? null
	}

	const lane = column.find(task => task.id === taskId)?.lane
	const row = column.filter(task => task.lane === lane).findIndex(task => task.id === taskId)
	const step = direction === 'right' ? 1 : -1
	for (let i = columnIndex + step; i >= 0 && i < columns.length; i += step) {
		const tasks = columns[i].tasks.filter(task => task.lane === lane)
		if (tasks.length > 0) return tasks[Math.min(row, tasks.length - 1)].id
	}
	return null
}
