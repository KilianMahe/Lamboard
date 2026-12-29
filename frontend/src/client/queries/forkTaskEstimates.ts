// Fork: estimated duration of tasks. One list holds the estimates of every open task, so that lists,
// boards and the calendar read them without a request per task.
import {queryOptions, useMutation} from '@tanstack/vue-query'
import {
	taskEstimatesList,
	taskEstimatesRead,
	taskEstimatesUpdate,
	timeEntriesList,
} from '@/client/generated'
import type {Estimates} from '@/helpers/forkEstimate'
import {contextMutationOptions} from './contextMutation'
import {fetchAllPages} from './fetchAllPages'
import {timeEntryKeys} from './timeEntries'

export const forkTaskEstimateKeys = {
	all: ['fork', 'task-estimates'] as const,
	list: ['fork', 'task-estimates', 'list'] as const,
	detail: (taskId: number) => ['fork', 'task-estimates', 'detail', taskId] as const,
}

export function taskEstimatesQuery() {
	return queryOptions({
		queryKey: forkTaskEstimateKeys.list,
		queryFn: async ({signal}): Promise<Estimates> => {
			const {data} = await taskEstimatesList({signal})
			return Object.fromEntries((data ?? []).map(item => [item.task_id ?? 0, item.minutes ?? 0]))
		},
	})
}

/** The list leaves out tasks done long ago, so the task page asks for its own. */
export function taskEstimateQuery(taskId: number) {
	return queryOptions({
		queryKey: forkTaskEstimateKeys.detail(taskId),
		queryFn: async ({signal}) => (await taskEstimatesRead({
			path: {task: taskId},
			signal,
		})).data.minutes ?? 0,
	})
}

/** Every time entry matching the filter. Under the time entry keys, so that tracking refreshes it. */
export function trackedEntriesQuery(filter: string, timezone: string) {
	return queryOptions({
		queryKey: [...timeEntryKeys.all, 'fork-tracked', filter, timezone] as const,
		queryFn: ({signal}) => fetchAllPages(async page => (await timeEntriesList({
			query: {
				filter,
				filter_timezone: timezone,
				page,
			},
			signal,
		})).data),
	})
}

export function saveTaskEstimateMutationOptions() {
	return contextMutationOptions({
		mutationFn: async ({taskId, minutes}: {taskId: number, minutes: number}) =>
			(await taskEstimatesUpdate({
				path: {task: taskId},
				body: {minutes},
			})).data.minutes ?? 0,
		onSuccess: (minutes, {taskId}, client) => {
			client.setQueryData<number>(forkTaskEstimateKeys.detail(taskId), current =>
				current === undefined ? current : minutes)
			client.setQueryData<Estimates>(forkTaskEstimateKeys.list, current => {
				if (!current) return current
				const {[taskId]: _, ...others} = current
				return minutes > 0 ? {...others, [taskId]: minutes} : others
			})
		},
		onSettled: (_input, client) => client.invalidateQueries({queryKey: forkTaskEstimateKeys.all}),
	})
}

export function useSaveTaskEstimateMutation() {
	return useMutation(saveTaskEstimateMutationOptions())
}
