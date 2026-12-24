<script setup lang="ts">
import {computed, watch, watchEffect} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {useQuery} from '@tanstack/vue-query'

import {useBaseStore} from '@/stores/base'
import {useAuthStore} from '@/stores/auth'

import {getDefaultProjectView, saveProjectView} from '@/helpers/projectView'
import {projectQuery} from '@/client/queries/projects'
import {projectInTrashFromError} from '@/client/queries/trash'

import ProjectList from '@/components/project/views/ProjectList.vue'
import ProjectGantt from '@/components/project/views/ProjectGantt.vue'
import ProjectTable from '@/components/project/views/ProjectTable.vue'
import ProjectKanban from '@/components/project/views/ProjectKanban.vue'
import ProjectInTrashNotice from '@/components/project/ProjectInTrashNotice.vue'
import ForkProjectNoViews from '@/components/project/ForkProjectNoViews.vue'

import {saveProjectToHistory} from '@/modules/projectHistory'
import {useFocusAfterRemoval} from '@/composables/useFocusAfterRemoval'
import {useForkProjectPreferences} from '@/composables/useForkProjectPreferences'

const props = defineProps<{
	projectId: number,
	viewId: number,
}>()

const router = useRouter()
const route = useRoute()
const baseStore = useBaseStore()
const authStore = useAuthStore()
const project = useQuery(computed(() => projectQuery(props.projectId)))
const currentProject = computed(() => project.data.value)
const projectInTrash = computed(() => projectInTrashFromError(project.error.value))
useFocusAfterRemoval(() => projectInTrash.value !== null, () => document.getElementById('main-content'))

const currentView = computed(() => {
	return currentProject.value?.views.find(v => v.id === props.viewId)
})

const isLoadingProject = project.isPending

// Fork: every stored view can be deleted. The calendar is not a stored view, so it is what is
// left to open then, unless the user hid it. Saved filters and favorites have no calendar.
const projectPreferences = useForkProjectPreferences()
const hasNoViews = computed(() => currentProject.value?.views.length === 0 && projectPreferences.ready.value)
const opensCalendar = computed(() => hasNoViews.value
	&& props.projectId > 0
	&& !projectPreferences.forProject(props.projectId).hide_calendar)

watch(
	() => [currentProject.value, props.viewId] as const,
	([newCurrentProject, newViewId]) => {
		if (!newCurrentProject) {
			baseStore.setCurrentProject(null)
			return
		}
		
		baseStore.setCurrentProject(newCurrentProject, newViewId)
	}, {
		deep: true,
		immediate: true,
	},
)

function redirectToDefaultViewIfNecessary() {
	if (props.viewId === 0 || !currentView.value) {
		// Project views may arrive after the router resolves.
		const view = getDefaultProjectView(
			currentProject.value?.views ?? [],
			authStore.settings.frontend_settings.default_view,
		)

		if (view) {
			router.replace({
				name: 'project.view',
				params: {
					projectId: props.projectId,
					viewId: view.id,
				},
			})
		}
	}
}

watch(
	() => props.viewId,
	redirectToDefaultViewIfNecessary,
	{immediate: true},
)

watch(
	currentProject,
	redirectToDefaultViewIfNecessary,
)

watch(opensCalendar, opens => {
	if (opens) {
		router.replace({name: 'project.calendar', params: {projectId: props.projectId}})
	}
}, {immediate: true})

watchEffect(() => {
	// Don't save to history if the user is not authenticated (e.g., during logout)
	if (authStore.authenticated) {
		saveProjectToHistory({id: props.projectId})
	}
})
watchEffect(() => saveProjectView(props.projectId, props.viewId))

watchEffect(() => baseStore.setCurrentProjectViewId(props.viewId))
</script>

<template>
	<div
		v-if="projectInTrash"
		class="content is-max-width-desktop"
	>
		<ProjectInTrashNotice :in-trash="projectInTrash" />
	</div>
	<ProjectList
		v-else-if="currentView?.view_kind === 'list'"
		:project-id="projectId"
		:is-loading-project="isLoadingProject"
		:view-id
		:view="currentView"
	/>
	<ProjectGantt
		v-if="currentView?.view_kind === 'gantt'"
		:project-id="projectId"
		:route
		:is-loading-project="isLoadingProject"
		:view-id
		:view="currentView"
	/>
	<ProjectTable
		v-if="currentView?.view_kind === 'table'"
		:project-id="projectId"
		:is-loading-project="isLoadingProject"
		:view-id
		:view="currentView"
	/>
	<ProjectKanban
		v-if="currentView?.view_kind === 'kanban'"
		:project-id="projectId"
		:is-loading-project="isLoadingProject"
		:view-id
		:view="currentView"
	/>
	<!-- Fork: no stored view left and the calendar is hidden -->
	<ForkProjectNoViews
		v-if="hasNoViews && !opensCalendar && !projectInTrash"
		:project-id="projectId"
	/>
</template>
