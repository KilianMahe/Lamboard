import {computed} from 'vue'
import {useQuery} from '@tanstack/vue-query'

import {projectPreferencesQuery} from '@/client/queries/forkProjectPreferences'
import {useProjects} from '@/composables/useProjects'
import {useAuthStore} from '@/stores/auth'
import {withDescendants} from '@/helpers/forkProjectPreferences'

// Fork: personal display choices per project (feedback on ticket #47).
export function useForkProjectPreferences() {
	const authStore = useAuthStore()
	const projectList = useProjects()
	const query = useQuery(computed(() => ({
		...projectPreferencesQuery(),
		enabled: authStore.authenticated && !authStore.isLinkShareAuth,
	})))

	const preferences = computed(() => query.data.value ?? [])

	function forProject(projectId: number) {
		const found = preferences.value.find(item => item.project_id === projectId)
		return {
			hide_calendar: found?.hide_calendar ?? false,
			hide_from_overview: found?.hide_from_overview ?? false,
		}
	}

	/** Projects left out of the overview, with their sub-projects. */
	const overviewExcludedIds = computed(() => withDescendants(
		preferences.value.filter(item => item.hide_from_overview).map(item => item.project_id ?? 0),
		Object.values(projectList.projects),
	))

	return {
		preferences,
		forProject,
		overviewExcludedIds,
		/** The choices are known: link shares have none, and a failed load uses the defaults. */
		ready: computed(() => !query.isPending.value || query.isError.value || authStore.isLinkShareAuth),
	}
}
