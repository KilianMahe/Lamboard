import {QueryClient} from '@tanstack/vue-query'
import {
	beforeEach,
	expect,
	it,
	vi,
} from 'vitest'
import type {Bucket, Task} from '@/client/generated'
import {kanbanQuery, normalizeBucket, type BoardData} from './kanban'

const sdk = vi.hoisted(() => ({
	bucketsList: vi.fn(),
	projectViewBucketsTasksList: vi.fn(),
	projectViewTasksList: vi.fn(),
}))
vi.mock('@/client/generated', () => sdk)

const tasks = (from: number, to: number): Task[] =>
	Array.from({length: to - from + 1}, (_, index) => ({id: from + index}))
const ids = (board: BoardData) => board.buckets.map(bucket => bucket.tasks.map(task => task.id))

function answerBoard(...buckets: Bucket[]) {
	sdk.projectViewBucketsTasksList.mockResolvedValue({data: {items: buckets}})
}

beforeEach(() => vi.resetAllMocks())

it('loads only the first page of a board nobody scrolled yet', async () => {
	answerBoard({
		id: 1,
		count: 60,
		tasks: tasks(1, 25),
	})
	const board = await new QueryClient().fetchQuery(kanbanQuery(1, 4))
	expect(ids(board)).toEqual([tasks(1, 25).map(task => task.id)])
	expect(sdk.projectViewTasksList).not.toHaveBeenCalled()
})

it('refetches the pages which were already scrolled into view', async () => {
	const client = new QueryClient()
	const query = kanbanQuery(1, 4)
	client.setQueryData(query.queryKey, {buckets: [
		normalizeBucket({
			id: 1,
			count: 80,
			tasks: tasks(1, 50),
		}),
		normalizeBucket({
			id: 2,
			count: 40,
			tasks: tasks(101, 125),
		}),
	]})
	// Task 1 moved to the other bucket.
	answerBoard(
		{
			id: 1,
			count: 79,
			tasks: tasks(2, 26),
		},
		{
			id: 2,
			count: 41,
			tasks: [{id: 1}, ...tasks(101, 124)],
		},
	)
	sdk.projectViewTasksList.mockResolvedValue({data: {items: tasks(27, 51)}})

	const board = await client.fetchQuery(query)

	expect(ids(board)).toEqual([
		tasks(2, 51).map(task => task.id),
		[1, ...tasks(101, 124).map(task => task.id)],
	])
	expect(sdk.projectViewTasksList).toHaveBeenCalledOnce()
	expect(sdk.projectViewTasksList.mock.calls[0][0].query).toMatchObject({
		page: 2,
		filter: 'bucket_id = 1',
	})
})

it('stops when the server has no further tasks for a bucket', async () => {
	const client = new QueryClient()
	const query = kanbanQuery(1, 4)
	client.setQueryData(query.queryKey, {buckets: [normalizeBucket({
		id: 1,
		count: 50,
		tasks: tasks(1, 50),
	})]})
	answerBoard({
		id: 1,
		count: 50,
		tasks: tasks(1, 25),
	})
	sdk.projectViewTasksList.mockResolvedValue({data: {items: []}})

	expect(ids(await client.fetchQuery(query))[0]).toHaveLength(25)
	expect(sdk.projectViewTasksList).toHaveBeenCalledOnce()
})
