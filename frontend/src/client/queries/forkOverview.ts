// Fork: small counters for the overview page, computed by the API from task filters.
import {queryOptions} from '@tanstack/vue-query'
import {tasksQuery, getDefaultTaskFilterParams} from './tasks'

export const OVERVIEW_FILTERS = {
	overdue: 'done = false && due_date < now/d',
	today: 'done = false && due_date >= now/d && due_date < now/d+1d',
	doneToday: 'done = true && done_at >= now/d',
} as const

export function taskCountQuery(filter: string, timezone: string) {
	const base = tasksQuery({
		params: {
			...getDefaultTaskFilterParams(),
			// Sorting by position needs a view; ids are enough for a count.
			sort_by: ['id'],
			order_by: ['desc'],
			expand: [],
			filter,
			filter_timezone: timezone,
			per_page: 1,
		},
	})
	return queryOptions({
		...base,
		select: data => data.total,
	})
}

export function projectProgressQuery(projectId: number) {
	const params = {...getDefaultTaskFilterParams(), sort_by: ['id'], order_by: ['desc'], expand: [], per_page: 1}
	const all = tasksQuery({params: {...params, filter: `project = ${projectId}`}})
	const done = tasksQuery({params: {...params, filter: `project = ${projectId} && done = true`}})
	return {all: queryOptions({...all, select: d => d.total}), done: queryOptions({...done, select: d => d.total})}
}
