<script setup lang="ts">
// Fork: creates a task or project from a template.
import {computed, ref, watch} from 'vue'
import {useI18n} from 'vue-i18n'
import {useRoute, useRouter} from 'vue-router'
import {useQuery} from '@tanstack/vue-query'

import FormField from '@/components/input/FormField.vue'
import CreateEdit from '@/components/misc/CreateEdit.vue'
import ErrorMessage from '@/components/misc/Error.vue'
import ForkTemplateTasks from '@/components/fork/ForkTemplateTasks.vue'
import ProjectSearch from '@/components/tasks/partials/ProjectSearch.vue'

import {templateQuery, useTemplateMutation} from '@/client/queries/forkTemplates'
import type {ProjectResponse} from '@/client/queries/projects'
import {useProjects} from '@/composables/useProjects'
import {useTitle} from '@/composables/useTitle'
import {PERMISSIONS} from '@/constants/permissions'
import {fromDayParam, toDayParam} from '@/helpers/forkCalendar'
import {success} from '@/message'
import {useAuthStore} from '@/stores/auth'

const props = defineProps<{
	templateId: number
}>()

const {t} = useI18n({useScope: 'global'})
const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const projectList = useProjects()
const applyTemplate = useTemplateMutation()

const {data: template, isPending, isError} = useQuery(computed(() => templateQuery(props.templateId)))
const isProject = computed(() => template.value?.kind === 'project')
useTitle(() => template.value?.title ?? t('fork.templates.title'))

const title = ref('')
const project = ref<ProjectResponse | null>(null)
const start = ref(toDayParam(fromDayParam(route.query.start) ?? new Date()))
const startDate = computed(() => fromDayParam(start.value))
const saving = ref(false)

const isTarget = (candidate: ProjectResponse) => candidate.id > 0
	&& !candidate.is_archived
	&& (candidate.max_permission ?? 0) >= PERMISSIONS.READ_WRITE

watch(template, loaded => {
	if (loaded && title.value === '') {
		title.value = loaded.kind === 'task' ? loaded.tasks[0]?.title ?? loaded.title : loaded.title
	}
}, {immediate: true})

// A task needs a project; a new project only has a parent when it was started from one.
let picked = false
watch(() => [template.value, projectList.projects] as const, ([loaded, projects]) => {
	if (picked || !loaded || Object.keys(projects).length === 0) return
	picked = true
	const wanted = Number(route.query.project)
		|| (loaded.kind === 'task' ? authStore.settings.default_project_id ?? 0 : 0)
	const found = projects[wanted]
	if (found && isTarget(found)) project.value = found
}, {immediate: true})

const incomplete = computed(() => !template.value
	|| title.value.trim() === ''
	|| !startDate.value
	|| (!isProject.value && !project.value))

async function create() {
	if (incomplete.value || saving.value) return
	saving.value = true
	try {
		const created = await applyTemplate.mutateAsync({
			id: props.templateId,
			title: title.value,
			project_id: project.value?.id ?? 0,
			start_date: start.value,
		})
		success({message: isProject.value ? t('fork.templates.projectCreated') : t('fork.newTask.created')})
		await router.replace(created.task_id > 0
			? {name: 'task.detail', params: {id: created.task_id}}
			: {name: 'project.index', params: {projectId: created.project_id}})
	} finally {
		saving.value = false
	}
}
</script>

<template>
	<CreateEdit
		:title="isProject ? $t('fork.templates.newProject') : $t('fork.templates.newTask')"
		:primary-label="isProject ? $t('fork.templates.createProject') : $t('fork.newTask.create')"
		:primary-disabled="incomplete"
		:loading="saving || isPending"
		@primary="create"
	>
		<ErrorMessage v-if="isError" />
		<div
			v-else-if="template"
			class="fork-template-use"
			data-cy="forkTemplateUse"
		>
			<p class="fork-template-use__name">
				{{ $t('fork.templates.from', {title: template.title}) }}
			</p>
			<FormField
				v-model="title"
				v-focus
				:label="$t('fork.newTask.taskTitle')"
				type="text"
				maxlength="250"
				@keyup.enter="create"
			/>
			<FormField :label="isProject ? $t('project.parent') : $t('task.attributes.project')">
				<ProjectSearch
					v-model="project"
					:filter="isTarget"
					show-all-on-focus
				/>
			</FormField>
			<template v-if="template.has_dates">
				<div class="fork-template-use__start">
					<FormField
						v-model="start"
						:label="$t('fork.templates.start')"
						type="date"
					/>
				</div>
				<p class="help fork-template-use__help">
					{{ $t('fork.templates.startHint') }}
				</p>
			</template>
			<template v-if="template.task_count > 0">
				<p class="label">
					{{ $t('fork.templates.taskCount', {count: template.task_count}, template.task_count) }}
				</p>
				<ForkTemplateTasks
					:tasks="template.tasks"
					:start="startDate ?? new Date()"
				/>
			</template>
		</div>
	</CreateEdit>
</template>

<style lang="scss" scoped>
.fork-template-use__name {
	margin-block-end: 1rem;
	color: var(--text-muted);
}

.fork-template-use__start {
	max-inline-size: 12rem;
}

.dark .fork-template-use__start {
	// For the calendar icon of the browser
	color-scheme: dark;
}

.fork-template-use__help {
	margin-block: .35rem 1rem;
}
</style>
