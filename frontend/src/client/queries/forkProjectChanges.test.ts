import {QueryClient, type QueryKey} from '@tanstack/vue-query'
import {expect, it} from 'vitest'
import {parseProjectChange, refreshChangedProjects} from './forkProjectChanges'
import {bucketKeys, kanbanKeys, normalizeBucket} from './kanban'
import {commentKeys} from './comments'
import {normalizeTask, taskKeys} from './tasks'

const change = {
	projectId: 1,
	taskIds: [5],
	layout: false,
}

function seeded() {
	const client = new QueryClient()
	const list = (...ids: number[]) => ({
		items: ids.map(id => normalizeTask({id})),
		total: ids.length,
		page: 1,
		per_page: 50,
		total_pages: 1,
	})
	const keys = {
		ownList: taskKeys.list({project: 1, view: 1}),
		ownBoard: kanbanKeys.board(1, 4),
		ownBuckets: bucketKeys.list(1, 4),
		overview: taskKeys.list({}),
		savedFilter: kanbanKeys.board(-2, 9),
		withSubprojects: taskKeys.list({project: 2, view: 5, params: {include_subprojects: true}}),
		task: taskKeys.detail(5),
		comments: commentKeys.page(5, 'asc', 1),
		relatedTask: taskKeys.detail(8),
		otherList: taskKeys.list({project: 3, view: 6}),
		otherBoard: kanbanKeys.board(3, 7),
		otherTask: taskKeys.detail(6),
		otherComments: commentKeys.page(6, 'asc', 1),
	} satisfies Record<string, QueryKey>
	client.setQueryData(keys.ownList, list(5))
	client.setQueryData(keys.ownBoard, {buckets: []})
	client.setQueryData(keys.ownBuckets, [])
	client.setQueryData(keys.overview, list())
	client.setQueryData(keys.savedFilter, {buckets: []})
	client.setQueryData(keys.withSubprojects, list())
	client.setQueryData(keys.task, normalizeTask({id: 5}))
	client.setQueryData(keys.comments, {items: []})
	client.setQueryData(keys.relatedTask, normalizeTask({
		id: 8,
		related_tasks: {related: [{id: 5}]},
	}))
	client.setQueryData(keys.otherList, list(6))
	client.setQueryData(keys.otherBoard, {buckets: [normalizeBucket({id: 1, tasks: [{id: 6}]})]})
	client.setQueryData(keys.otherTask, normalizeTask({id: 6}))
	client.setQueryData(keys.otherComments, {items: []})
	const invalidated = () => Object.entries(keys)
		.filter(([, key]) => client.getQueryState(key)?.isInvalidated)
		.map(([name]) => name)
	return {client, invalidated}
}

it('refreshes everything which may show the changed task and nothing else', async () => {
	const {client, invalidated} = seeded()
	await refreshChangedProjects(client, [change])
	expect(invalidated()).toEqual([
		'ownList',
		'ownBoard',
		'overview',
		'savedFilter',
		'withSubprojects',
		'task',
		'comments',
		'relatedTask',
	])
})

it('refreshes the column list when the layout changed', async () => {
	const {client, invalidated} = seeded()
	await refreshChangedProjects(client, [{
		projectId: 1,
		taskIds: [],
		layout: true,
	}])
	expect(invalidated()).toContain('ownBoard')
	expect(invalidated()).toContain('ownBuckets')
	expect(invalidated()).not.toContain('otherBoard')
})

it('ignores malformed payloads', () => {
	expect(parseProjectChange(null)).toBeNull()
	expect(parseProjectChange({task_ids: [1]})).toBeNull()
	expect(parseProjectChange({project_id: 1, task_ids: null})).toEqual({
		projectId: 1,
		taskIds: [],
		layout: false,
	})
})
