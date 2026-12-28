import {queryOptions, type QueryKey} from '@tanstack/vue-query'
import {
	bucketsList,
	projectViewBucketsTasksList,
	projectViewTasksList,
	type Bucket,
	type Task,
} from '@/client/generated'
import {normalizeTask, type TaskFilterParams, type TaskResponse} from './tasks'

export const TASKS_PER_BUCKET = 25
export const BUCKET_TASK_PARAMS = {
	per_page: TASKS_PER_BUCKET,
	expand: ['comment_count', 'is_unread'],
} satisfies TaskFilterParams

export type BucketResponse = Omit<Bucket,
	'id' |
	'title' |
	'count' |
	'limit' |
	'position' |
	'tasks'
> & {
	id: number
	title: string
	count: number
	limit: number
	position: number
	tasks: TaskResponse[]
}

export type BoardData = {buckets: BucketResponse[]}

export function normalizeBucket(bucket: Bucket): BucketResponse {
	if (typeof bucket.id !== 'number') {
		throw new Error('Bucket response is missing an id')
	}

	return {
		...bucket,
		id: bucket.id,
		title: bucket.title ?? '',
		count: bucket.count ?? 0,
		limit: bucket.limit ?? 0,
		position: bucket.position ?? 0,
		tasks: (bucket.tasks ?? []).map(normalizeTask),
	}
}

export function bucketHasMore(bucket: BucketResponse): boolean {
	return bucket.tasks.length < bucket.count
}

// Derived from the loaded tasks: moving tasks out of a bucket shifts the server's page offsets.
export function nextBucketPage(bucket: BucketResponse): number {
	return Math.floor(bucket.tasks.length / TASKS_PER_BUCKET) + 1
}

export type BucketPageRequest = {
	project: number,
	view: number,
	params: TaskFilterParams,
	bucket: number,
	page: number,
}

export async function fetchBucketPage({project, view, params, bucket, page}: BucketPageRequest, signal?: AbortSignal) {
	return (await projectViewTasksList({
		path: {project, view},
		query: {
			...params,
			...BUCKET_TASK_PARAMS,
			page,
			// Fork: the bucket's chosen sort, with the manual position as tie-breaker.
			sort_by: [...(params.sort_by ?? []), 'position'],
			order_by: [...(params.order_by ?? []), 'asc'],
			filter: `${params.filter ? `(${params.filter}) && ` : ''}bucket_id = ${bucket}`,
		},
		signal,
	})).data
}

// Pages overlap with loaded tasks after moves, so only the unseen ones are appended.
export function appendUnseenTasks(tasks: TaskResponse[], items: readonly Task[]): TaskResponse[] {
	const added = items
		.map(normalizeTask)
		.filter(task => !tasks.some(old => old.id === task.id))
	return added.length === 0 ? tasks : [...tasks, ...added]
}

export const kanbanKeys = {
	all: ['kanban'] as const,
	view: (project: number, view: number) => [...kanbanKeys.all, project, view] as const,
	board: (project: number, view: number, params: TaskFilterParams = {}) =>
		[...kanbanKeys.view(project, view), params] as const,
	projectOf: (key: QueryKey): number | undefined => key[1] as number | undefined,
	viewOf: (key: QueryKey): number | undefined => key[2] as number | undefined,
	paramsOf: (key: QueryKey): TaskFilterParams | undefined => key[3] as TaskFilterParams | undefined,
}

// Own key root: everything under kanbanKeys holds BoardData.
export const bucketKeys = {
	all: ['buckets'] as const,
	list: (project: number, view: number) => [...bucketKeys.all, project, view] as const,
}

export function bucketsQuery(project: number, view: number) {
	return queryOptions({
		queryKey: bucketKeys.list(project, view),
		queryFn: async ({signal}): Promise<Bucket[]> =>
			(await bucketsList({path: {project, view}, signal})).data.items ?? [],
		enabled: project !== 0 && view !== 0,
	})
}

// Fork: the board endpoint returns only the first page of each bucket. Reload the pages the user had
// scrolled to as well, or a refetch would drop those cards and jump the scroll position.
async function reloadLoadedPages(
	fresh: BucketResponse,
	loadedCount: () => number,
	request: Omit<BucketPageRequest, 'bucket' | 'page'>,
	signal: AbortSignal,
): Promise<BucketResponse> {
	let bucket = fresh
	while (bucketHasMore(bucket) && bucket.tasks.length < loadedCount()) {
		const page = await fetchBucketPage({
			...request,
			bucket: bucket.id,
			page: nextBucketPage(bucket),
		}, signal)
		const tasks = appendUnseenTasks(bucket.tasks, page.items ?? [])
		if (tasks === bucket.tasks) break
		bucket = {...bucket, tasks}
	}
	return bucket
}

export function kanbanQuery(project: number, view: number, params: TaskFilterParams = {}) {
	return queryOptions({
		queryKey: kanbanKeys.board(project, view, params),
		queryFn: async ({client, queryKey, signal}): Promise<BoardData> => {
			const {data} = await projectViewBucketsTasksList({
				path: {project, view},
				query: {...params, ...BUCKET_TASK_PARAMS},
				signal,
			})
			// Read on every step: the user may load another page while this runs.
			const loadedCount = (id: number) => client.getQueryData<BoardData>(queryKey)
				?.buckets.find(bucket => bucket.id === id)?.tasks.length ?? 0
			return {
				buckets: await Promise.all((data.items ?? []).map(normalizeBucket).map(bucket => reloadLoadedPages(
					bucket,
					() => loadedCount(bucket.id),
					{
						project,
						view,
						params,
					},
					signal,
				))),
			}
		},
		enabled: project !== 0 && view !== 0,
	})
}
