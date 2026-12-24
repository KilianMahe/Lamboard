// Fork: personal display choices per project (calendar tab, overview). Feedback on ticket #47.
import {queryOptions, useMutation} from '@tanstack/vue-query'
import {projectPreferencesList, projectPreferencesUpdate} from '@/client/generated'
import type {ProjectPreferences, ProjectPreferencesWritable} from '@/client/generated'
import {contextMutationOptions} from './contextMutation'
import {taskKeys} from './tasks'
import {i18n} from '@/i18n'

export const forkProjectPreferencesKeys = {
	all: ['fork', 'project-preferences'] as const,
}

export function projectPreferencesQuery() {
	return queryOptions({
		queryKey: forkProjectPreferencesKeys.all,
		queryFn: async ({signal}) => (await projectPreferencesList({signal})).data ?? [],
		staleTime: 5 * 60 * 1000,
	})
}

export function useSaveProjectPreferencesMutation({toast = true}: {toast?: boolean} = {}) {
	return useMutation(contextMutationOptions({
		mutationFn: async ({projectId, body}: {projectId: number, body: ProjectPreferencesWritable}) =>
			(await projectPreferencesUpdate({path: {project: projectId}, body})).data,
		onSuccess: (saved: ProjectPreferences | undefined, _input, client) => {
			if (!saved) return
			client.setQueryData<ProjectPreferences[]>(forkProjectPreferencesKeys.all, list => [
				...(list ?? []).filter(item => item.project_id !== saved.project_id),
				saved,
			])
		},
		onSettled: (_input, client) => Promise.all([
			client.invalidateQueries({queryKey: forkProjectPreferencesKeys.all}),
			client.invalidateQueries({queryKey: taskKeys.all}),
		]),
		successMessage: () => toast ? i18n.global.t('fork.projectPreferences.saved') : undefined,
	}))
}
