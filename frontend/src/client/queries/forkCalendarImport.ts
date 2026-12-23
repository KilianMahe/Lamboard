// Fork: imported iCal calendars, e.g. Google Calendar (ticket #48).
import {queryOptions, useMutation} from '@tanstack/vue-query'
import {
	calendarSourcesCreate,
	calendarSourcesDelete,
	calendarSourcesList,
	calendarSourcesSync,
	calendarSourcesUpdate,
} from '@/client/generated'
import type {CalendarSourceWritable} from '@/client/generated'
import {contextMutationOptions} from './contextMutation'
import {taskKeys} from './tasks'
import {kanbanKeys} from './kanban'
import {i18n} from '@/i18n'

export const forkCalendarImportKeys = {
	all: ['fork', 'calendar-sources'] as const,
}

export function calendarSourcesQuery() {
	return queryOptions({
		queryKey: forkCalendarImportKeys.all,
		queryFn: async ({signal}) => (await calendarSourcesList({signal})).data ?? [],
	})
}

export function useSaveCalendarSourceMutation() {
	return useMutation(contextMutationOptions({
		mutationFn: async ({id, body}: {id?: number, body: CalendarSourceWritable}) => id
			? (await calendarSourcesUpdate({path: {source: id}, body})).data
			: (await calendarSourcesCreate({body})).data,
		onSettled: (_input, client) => Promise.all([
			client.invalidateQueries({queryKey: forkCalendarImportKeys.all}),
			// The first synchronisation of a new calendar creates tasks.
			client.invalidateQueries({queryKey: taskKeys.all}),
			client.invalidateQueries({queryKey: kanbanKeys.all}),
		]),
		successMessage: () => i18n.global.t('fork.calendarImport.saved'),
	}))
}

export function useSyncCalendarSourceMutation() {
	return useMutation(contextMutationOptions({
		mutationFn: async (id: number) => (await calendarSourcesSync({path: {source: id}})).data,
		onSettled: (_input, client) => Promise.all([
			client.invalidateQueries({queryKey: forkCalendarImportKeys.all}),
			client.invalidateQueries({queryKey: taskKeys.all}),
			client.invalidateQueries({queryKey: kanbanKeys.all}),
		]),
	}))
}

export function useDeleteCalendarSourceMutation() {
	return useMutation(contextMutationOptions({
		mutationFn: async (id: number) => { await calendarSourcesDelete({path: {source: id}}) },
		onSettled: (_input, client) => client.invalidateQueries({queryKey: forkCalendarImportKeys.all}),
		successMessage: () => i18n.global.t('fork.calendarImport.deleted'),
	}))
}
