<script setup lang="ts">
// Fork: calendar of one project and its subprojects (ticket #47). It is not a stored project
// view (that would change /api/v1): every project gets it next to its own views.
import {computed, watch} from 'vue'
import {useQuery} from '@tanstack/vue-query'

import ProjectWrapper from '@/components/project/ProjectWrapper.vue'
import ForkCalendar from '@/components/fork/ForkCalendar.vue'
import {useForkCalendar} from '@/composables/useForkCalendar'
import {projectQuery} from '@/client/queries/projects'
import {useBaseStore} from '@/stores/base'
import {PERMISSIONS} from '@/constants/permissions'
import {saveProjectToHistory} from '@/modules/projectHistory'

const props = defineProps<{
	projectId: number
}>()

const baseStore = useBaseStore()
const project = useQuery(computed(() => projectQuery(props.projectId)))
const currentProject = computed(() => project.data.value)

watch(currentProject, value => {
	baseStore.setCurrentProject(value ?? null)
	if (value) saveProjectToHistory({id: value.id})
}, {immediate: true})

const canWrite = computed(() => (currentProject.value?.max_permission ?? 0) >= PERMISSIONS.READ_WRITE
	&& !currentProject.value?.is_archived)

const {
	mode,
	anchor,
	showDone,
	weekStart,
	tasks,
	planner,
	plannerEnabled,
	plannerOpen,
	isLoading,
	moveTask,
	createOn,
} = useForkCalendar({
	projectId: () => props.projectId,
	createProjectId: () => canWrite.value ? props.projectId : null,
})
</script>

<template>
	<ProjectWrapper
		class="fork-project-calendar"
		:is-loading-project="project.isPending.value"
		:project-id="projectId"
		:view-id="0"
	>
		<ForkCalendar
			v-model:mode="mode"
			v-model:anchor="anchor"
			v-model:show-done="showDone"
			v-model:planner-open="plannerOpen"
			:tasks
			:planner="plannerEnabled ? planner : undefined"
			:week-start="weekStart"
			:loading="isLoading"
			:can-move="canWrite"
			:can-create="canWrite"
			:show-project="tasks.some(task => task.project_id !== projectId)"
			@move="moveTask"
			@create="createOn"
		/>
	</ProjectWrapper>
</template>
