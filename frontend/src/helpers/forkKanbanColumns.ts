// Fork (ticket #32): default kanban columns, stored in frontend_settings.fork_kanban_default_buckets
// and read by the backend (pkg/models/fork_kanban_buckets.go) when a kanban view is created.

export interface ForkKanbanColumn {
	title: string
	// Column new tasks go to.
	default: boolean
	// Column that marks tasks as done.
	done: boolean
}

export const FORK_MAX_KANBAN_COLUMNS = 20

export const FORK_DEFAULT_KANBAN_COLUMNS: ForkKanbanColumn[] = [
	{title: 'To-Do', default: true, done: false},
	{title: 'Doing', default: false, done: false},
	{title: 'Done', default: false, done: true},
]
