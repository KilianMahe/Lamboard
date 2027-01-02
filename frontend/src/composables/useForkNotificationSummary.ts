// Fork: loads what the notification summary of a project needs, its parents included.
import {computed, toValue, type MaybeRefOrGetter} from 'vue'
import {useQueries, useQuery} from '@tanstack/vue-query'

import {ntfySettingsQuery, projectNotificationRulesQuery} from '@/client/queries/forkNotifications'
import type {ProjectResponse} from '@/client/queries/projects'
import {webhooksQuery} from '@/client/queries/webhooks'
import {useProjects} from '@/composables/useProjects'
import {PERMISSIONS} from '@/constants/permissions'
import {summarizeNotifications} from '@/helpers/forkNotificationSummary'
import {useConfigStore} from '@/stores/config'

export function useForkNotificationSummary(project: MaybeRefOrGetter<ProjectResponse>) {
	const configStore = useConfigStore()
	const projectList = useProjects()

	// From the project itself to its farthest parent
	const chain = computed(() => projectList.getAncestors(toValue(project)).reverse())
	// Only members who can write may list the webhooks of a project.
	const webhookProjects = computed(() => configStore.webhooks_enabled
		? chain.value.filter(({max_permission}) => (max_permission ?? 0) >= PERMISSIONS.READ_WRITE)
		: [])

	const ntfy = useQuery(ntfySettingsQuery())
	const userWebhooks = useQuery(computed(() => ({
		...webhooksQuery({kind: 'user'}, 1),
		enabled: configStore.webhooks_enabled,
	})))
	const rules = useQueries({
		queries: computed(() => chain.value.map(({id}) => projectNotificationRulesQuery(id))),
	})
	const projectWebhooks = useQueries({
		queries: computed(() => webhookProjects.value.map(({id}) => ({
			...webhooksQuery({
				kind: 'project',
				projectId: id,
			}, 1),
			placeholderData: undefined,
		}))),
	})

	const queries = computed(() => [ntfy, userWebhooks].map(({isLoading, isError}) => ({
		isLoading: isLoading.value,
		isError: isError.value,
	})).concat(rules.value, projectWebhooks.value))
	const isLoading = computed(() => queries.value.some(query => query.isLoading))
	const isError = computed(() => queries.value.some(query => query.isError))

	const channels = computed(() => summarizeNotifications({
		chain: chain.value.map(({id}, index) => ({
			projectId: id,
			settings: rules.value[index]?.data,
			webhooks: projectWebhooks.value[webhookProjects.value.findIndex(candidate => candidate.id === id)]?.data?.items,
		})),
		ntfy: ntfy.data.value,
		userWebhooks: configStore.webhooks_enabled ? userWebhooks.data.value?.items : [],
		subscription: toValue(project).subscription,
	}))

	return {
		channels,
		isLoading,
		isError,
	}
}
