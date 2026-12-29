// Fork: live updates. The server announces which project changed, never what changed in it;
// the open views refetch through the regular queries.
import type {Query, QueryClient, QueryKey} from '@tanstack/vue-query'
import {bucketKeys, kanbanKeys} from './kanban'
import {commentKeys} from './comments'
import {forkTaskEstimateKeys} from './forkTaskEstimates'
import {taskKeys, type TaskFilterParams} from './tasks'
import {taskQueryKeys} from './taskCache'
import {getCachedProject, projectKeys} from './projects'

export const PROJECT_CHANGED_EVENT = 'project.changed'

export type ProjectChange = {
	projectId: number
	taskIds: number[]
	// The project itself, its columns or its views changed.
	layout: boolean
}

export function parseProjectChange(data: unknown): ProjectChange | null {
	if (typeof data !== 'object' || data === null) return null
	const {project_id, task_ids, layout} = data as Record<string, unknown>
	if (typeof project_id !== 'number' || project_id === 0) return null
	return {
		projectId: project_id,
		taskIds: Array.isArray(task_ids) ? task_ids.filter(id => typeof id === 'number') : [],
		layout: layout === true,
	}
}

type CollectionScope = {
	project: number | null | undefined
	view: number | undefined
	params: TaskFilterParams | undefined
}

function mayShowProject(client: QueryClient, {project, view, params}: CollectionScope, changed: ReadonlySet<number>) {
	// Overviews, favorites and saved filters span projects, and only the server knows which tasks match.
	if (project === null || project === undefined || project < 0) return true
	if (changed.has(project)) return true
	return params?.include_subprojects === true
		|| getCachedProject(project, client)?.views
			?.find(item => item.id === view)?.filter?.include_subprojects === true
}

function collectionScope(key: QueryKey): CollectionScope | undefined {
	if (key[0] === kanbanKeys.all[0]) {
		return {
			project: kanbanKeys.projectOf(key),
			view: kanbanKeys.viewOf(key),
			params: kanbanKeys.paramsOf(key),
		}
	}
	if (key[0] === taskKeys.all[0] && key[1] !== taskKeys.details[1]) {
		return {
			project: taskKeys.projectOf(key),
			view: taskKeys.viewOf(key),
			params: taskKeys.paramsOf(key),
		}
	}
	return undefined
}

// Refetches what is on screen and marks the rest stale for its next visit.
export async function refreshChangedProjects(client: QueryClient, changes: readonly ProjectChange[]) {
	const projects = new Set(changes.map(change => change.projectId))
	const tasks = new Set(changes.flatMap(change => change.taskIds))
	const layouts = new Set(changes.filter(change => change.layout).map(change => change.projectId))
	// Related tasks are nested in other tasks, possibly of other projects.
	const holders = new Set([...tasks].flatMap(id => taskQueryKeys(client, id)))

	const isAffected = ({queryKey}: Query) => {
		const scope = collectionScope(queryKey)
		if (holders.has(queryKey) || (scope && mayShowProject(client, scope, projects))) return true
		if (queryKey[0] === taskKeys.all[0]) return tasks.has(queryKey[2] as number)
		if (queryKey[0] === commentKeys.all[0]) return tasks.has(queryKey[1] as number)
		return queryKey[0] === bucketKeys.all[0] && layouts.has(queryKey[1] as number)
	}
	await Promise.all([
		client.invalidateQueries({predicate: isAffected}),
		client.invalidateQueries({queryKey: forkTaskEstimateKeys.all}),
		// Titles, sharing and views, which hold the default and done columns, all come with the project.
		...(layouts.size > 0 ? [client.invalidateQueries({queryKey: projectKeys.all})] : []),
	])
}
