<script setup lang="ts">
// Fork: global calendar with the tasks of every project (ticket #47).
import {computed} from 'vue'
import {useI18n} from 'vue-i18n'

import ForkCalendar from '@/components/fork/ForkCalendar.vue'
import {useForkCalendar} from '@/composables/useForkCalendar'
import {useProjects} from '@/composables/useProjects'
import {useAuthStore} from '@/stores/auth'
import {useTitle} from '@/composables/useTitle'
import {PERMISSIONS} from '@/constants/permissions'

const {t} = useI18n({useScope: 'global'})
useTitle(() => t('fork.calendar.title'))

const authStore = useAuthStore()
const projectList = useProjects()

// New tasks go to the default project, or else the first project the user can write to.
const createProjectId = computed(() => {
	const projects = Object.values(projectList.projects)
		.filter(project => project.id > 0 && !project.is_archived && (project.max_permission ?? 0) >= PERMISSIONS.READ_WRITE)
	const preferred = authStore.settings.default_project_id
	return projects.find(project => project.id === preferred)?.id ?? projects[0]?.id ?? null
})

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
	projectId: null,
	createProjectId,
})
</script>

<template>
	<div
		class="fork-calendar-page has-text-start"
		data-cy="forkCalendarPage"
	>
		<div class="fork-calendar-page__header">
			<h2 class="title">
				{{ $t('fork.calendar.title') }}
			</h2>
			<RouterLink
				:to="{name: 'user.settings.calendarImport'}"
				class="fork-calendar-page__import"
				data-cy="forkCalendarImportLink"
			>
				<Icon icon="arrows-rotate" />
				{{ $t('fork.calendarImport.openSettings') }}
			</RouterLink>
		</div>
		<ForkCalendar
			v-model:mode="mode"
			v-model:anchor="anchor"
			v-model:show-done="showDone"
			v-model:planner-open="plannerOpen"
			:tasks
			:planner="plannerEnabled ? planner : undefined"
			:week-start="weekStart"
			:loading="isLoading"
			:can-create="createProjectId !== null"
			show-project
			@move="moveTask"
			@create="createOn"
		/>
	</div>
</template>

<style lang="scss" scoped>
.fork-calendar-page__header {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	justify-content: space-between;
	gap: .5rem 1rem;
	margin-block-end: 1rem;

	.title {
		margin-block-end: 0;
	}
}

.fork-calendar-page__import {
	display: inline-flex;
	align-items: center;
	gap: .4rem;
	font-size: .9rem;
}
</style>
