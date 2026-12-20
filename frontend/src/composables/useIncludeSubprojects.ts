import {computed, type ComputedGetter, type DeepReadonly} from 'vue'

import type {ProjectView} from '@/client/generated'
import {INCLUDE_SUBPROJECTS_QUERY_PARAM} from '@/constants/projectView'
import {useViewRouteQuery} from '@/composables/useViewRouteQuery'
import {useProjects} from '@/composables/useProjects'

// The view's own flag is only the default; toggling writes a query param instead.
export function useIncludeSubprojects(
	viewGetter: ComputedGetter<ProjectView | DeepReadonly<ProjectView> | undefined>,
) {
	// The api ors the view's own setting in, so the query param cannot turn it back off.
	const fromView = computed(() => viewGetter()?.filter?.include_subprojects ?? false)
	const param = useViewRouteQuery(INCLUDE_SUBPROJECTS_QUERY_PARAM)

	// Fork: a project with (non-archived) subprojects shows their tasks by default.
	// Kanban is left out: a subproject's task has no bucket in the parent's board.
	const projects = useProjects()
	const hasSubprojects = computed(() => {
		const view = viewGetter()
		if (!view?.project_id || view.view_kind === 'kanban') return false
		return projects.getChildProjects(view.project_id).some(project => !project.is_archived)
	})
	const defaultValue = computed(() => fromView.value || hasSubprojects.value)

	const includeSubprojects = computed({
		get: () => param.value === undefined ? defaultValue.value : param.value === 'true',
		set: (value: boolean) => {
			param.value = value === defaultValue.value ? undefined : String(value)
		},
	})

	// Only an explicit change from the default counts as an active filter.
	const overridesView = computed(() => includeSubprojects.value !== defaultValue.value)

	return {
		includeSubprojects,
		fromView,
		overridesView,
		queryParam: computed(() => param.value),
	}
}
