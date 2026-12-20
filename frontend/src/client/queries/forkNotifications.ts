// Fork: ntfy settings and per-project notification rules.
import {queryOptions, useMutation} from '@tanstack/vue-query'
import {
	notificationRulesEvents,
	projectNotificationRulesRead,
	projectNotificationRulesUpdate,
	userNtfyRead,
	userNtfyTest,
	userNtfyUpdate,
} from '@/client/generated'
import type {
	NtfySettingsWritable,
	ProjectNotificationSettingsWritable,
} from '@/client/generated'
import {contextMutationOptions} from './contextMutation'
import {i18n} from '@/i18n'

export const forkNotificationKeys = {
	ntfy: ['fork', 'ntfy'] as const,
	events: ['fork', 'notification-rules', 'events'] as const,
	project: (projectId: number) => ['fork', 'notification-rules', 'project', projectId] as const,
}

export function ntfySettingsQuery() {
	return queryOptions({
		queryKey: forkNotificationKeys.ntfy,
		queryFn: async ({signal}) => (await userNtfyRead({signal})).data,
	})
}

export function notificationRuleEventsQuery() {
	return queryOptions({
		queryKey: forkNotificationKeys.events,
		queryFn: async ({signal}) => (await notificationRulesEvents({signal})).data ?? [],
		staleTime: Infinity,
	})
}

export function projectNotificationRulesQuery(projectId: number) {
	return queryOptions({
		queryKey: forkNotificationKeys.project(projectId),
		queryFn: async ({signal}) => (await projectNotificationRulesRead({path: {project: projectId}, signal})).data,
	})
}

export function useSaveNtfySettingsMutation() {
	return useMutation(contextMutationOptions({
		mutationFn: async (body: NtfySettingsWritable) => (await userNtfyUpdate({body})).data,
		onSuccess: (data, _input, client) => client.setQueryData(forkNotificationKeys.ntfy, data),
		onSettled: (_input, client) => client.invalidateQueries({queryKey: forkNotificationKeys.ntfy}),
		successMessage: () => i18n.global.t('fork.notifications.ntfy.saved'),
	}))
}

export function useTestNtfyMutation() {
	return useMutation(contextMutationOptions({
		mutationFn: async () => { await userNtfyTest() },
		successMessage: () => i18n.global.t('fork.notifications.ntfy.testSent'),
	}))
}

export function useSaveProjectNotificationRulesMutation() {
	return useMutation(contextMutationOptions({
		mutationFn: async ({projectId, body}: {projectId: number, body: ProjectNotificationSettingsWritable}) =>
			(await projectNotificationRulesUpdate({path: {project: projectId}, body})).data,
		onSuccess: (data, {projectId}, client) => client.setQueryData(forkNotificationKeys.project(projectId), data),
		onSettled: ({projectId}, client) => client.invalidateQueries({queryKey: forkNotificationKeys.project(projectId)}),
		successMessage: () => i18n.global.t('fork.notifications.project.saved'),
	}))
}
