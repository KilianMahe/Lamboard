import {computed} from 'vue'
import {useQuery} from '@tanstack/vue-query'

import {templatesQuery} from '@/client/queries/forkTemplates'
import type {TemplateKind} from '@/helpers/forkTemplates'
import {useAuthStore} from '@/stores/auth'

/** Fork: the user's task and project templates. */
export function useForkTemplates() {
	const authStore = useAuthStore()
	const query = useQuery(computed(() => ({
		...templatesQuery(),
		enabled: authStore.authenticated && !authStore.isLinkShareAuth,
	})))
	const templates = computed(() => query.data.value ?? [])

	return {
		templates,
		ofKind: (kind: TemplateKind) => templates.value.filter(template => template.kind === kind),
		isPending: query.isPending,
		isError: query.isError,
	}
}
