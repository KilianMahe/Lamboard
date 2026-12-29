<script setup lang="ts">
// Fork: "New task" modal — title with quick-add magic, description and the main attributes,
// with due date shortcuts and several reminders.
import {computed, onMounted, ref, useTemplateRef, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {useI18n} from 'vue-i18n'
import {useTitle} from '@vueuse/core'

import CreateEdit from '@/components/misc/CreateEdit.vue'
import FormField from '@/components/input/FormField.vue'
import FormInput from '@/components/input/FormInput.vue'
import Datepicker from '@/components/input/Datepicker.vue'
import BaseButton from '@/components/base/BaseButton.vue'
import Expandable from '@/components/base/Expandable.vue'
import QuickAddMagic from '@/components/tasks/partials/QuickAddMagic.vue'
import PrioritySelect from '@/components/tasks/partials/PrioritySelect.vue'
import EditLabels from '@/components/tasks/partials/EditLabels.vue'
import Reminders from '@/components/tasks/partials/Reminders.vue'
import RepeatAfter from '@/components/tasks/partials/RepeatAfter.vue'
import ProjectSearch from '@/components/tasks/partials/ProjectSearch.vue'
import Editor from '@/components/input/AsyncEditor'
import ForkEstimateInput from '@/components/fork/ForkEstimateInput.vue'
import ForkTemplatePicker from '@/components/fork/ForkTemplatePicker.vue'

import {useQuickAddTask, reportSkippedLabels} from '@/composables/useQuickAddTask'
import {useAddTaskLabelMutation, useUpdateTaskMutation} from '@/client/queries/taskMutations'
import {useSaveTaskEstimateMutation} from '@/client/queries/forkTaskEstimates'
import {useProjects} from '@/composables/useProjects'
import {useAuthStore} from '@/stores/auth'
import {REMINDER_PERIOD_RELATIVE_TO_TYPES} from '@/types/IReminderPeriodRelativeTo'
import {success} from '@/message'
import {atMinutes, fromDayParam, fromTimeParam, toDayParam} from '@/helpers/forkCalendar'
import type {Label, Task, TaskReminder} from '@/client/generated'
import type {ProjectResponse} from '@/client/queries/projects'

defineOptions({name: 'ForkNewTask'})

const {t} = useI18n({useScope: 'global'})
useTitle(t('fork.newTask.title'))

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const projectList = useProjects()
const {createNewTask, isLoading} = useQuickAddTask()
const updateTask = useUpdateTaskMutation()
const addLabel = useAddTaskLabelMutation()
const saveEstimate = useSaveTaskEstimateMutation()

const project = ref<ProjectResponse | null>(null)
watch(() => [Number(route.params.projectId), projectList.projects] as const, ([id]) => {
	if (!project.value && id > 0) project.value = projectList.projects[id] ?? null
}, {immediate: true})

const title = ref('')
const titleError = ref<string | null>(null)
const description = ref('')
const priority = ref(0)
const estimate = ref(0)
const labels = ref<Label[]>([])
const dueDate = ref<Date | null>(null)
const startDate = ref<Date | null>(null)
const endDate = ref<Date | null>(null)
const reminders = ref<TaskReminder[]>([])
const repeat = ref<Task>({repeat_after: 0, repeat_mode: 0})
const showMore = ref(false)
const titleInput = useTemplateRef<{focus: () => void}>('titleInput')
onMounted(() => titleInput.value?.focus())

function atDefaultTime(date: Date) {
	const [hours, minutes] = (authStore.settings.frontend_settings.default_due_time ?? '12:00').split(':').map(Number)
	date.setHours(hours || 12, minutes || 0, 0, 0)
	return date
}

const shortcuts = computed(() => {
	const today = new Date()
	const tomorrow = new Date(today)
	tomorrow.setDate(today.getDate() + 1)
	const monday = new Date(today)
	monday.setDate(today.getDate() + ((8 - today.getDay()) % 7 || 7))
	const nextWeek = new Date(today)
	nextWeek.setDate(today.getDate() + 7)
	return [
		{key: 'today', date: today},
		{key: 'tomorrow', date: tomorrow},
		{key: 'monday', date: monday},
		{key: 'nextWeek', date: nextWeek},
	]
})

function setDue(date: Date) {
	dueDate.value = atDefaultTime(new Date(date))
}

// The calendar opens this dialog with ?date=YYYY-MM-DD for the day that was clicked, and
// &time=HH:MM for a slot of the week with hours: the task then runs from that time for an hour.
const dayFromCalendar = fromDayParam(route.query.date)
const timeFromCalendar = fromTimeParam(route.query.time)
if (dayFromCalendar && timeFromCalendar !== null) {
	const start = atMinutes(dayFromCalendar, timeFromCalendar)
	startDate.value = start
	endDate.value = new Date(start.getTime() + 60 * 60 * 1000)
	showMore.value = true
} else if (dayFromCalendar) {
	setDue(dayFromCalendar)
}

const iso = (date: Date | null) => date ? date.toISOString() : undefined

// The quick-add magic may already have set some values; what was picked in the form wins.
function formOverrides(created: Task): Partial<Task> {
	const overrides: Partial<Task> = {}
	if (priority.value) overrides.priority = priority.value
	if (dueDate.value) overrides.due_date = iso(dueDate.value)
	if (startDate.value) overrides.start_date = iso(startDate.value)
	if (endDate.value) overrides.end_date = iso(endDate.value)
	if (reminders.value.length) overrides.reminders = reminders.value
	if ((repeat.value.repeat_after ?? 0) > 0 || repeat.value.repeat_mode !== 0) {
		overrides.repeat_after = repeat.value.repeat_after
		overrides.repeat_mode = repeat.value.repeat_mode
	}
	return Object.fromEntries(
		Object.entries(overrides).filter(([key, value]) => created[key as keyof Task] !== value),
	)
}

async function addPickedLabels(created: Task) {
	const existing = new Set((created.labels ?? []).map(label => label.id))
	const skipped: string[] = []
	for (const label of labels.value) {
		if (!label.id || existing.has(label.id)) continue
		try {
			await addLabel.mutateAsync({taskId: created.id!, label: {...label, id: label.id}})
		} catch {
			skipped.push(label.title ?? '')
		}
	}
	reportSkippedLabels(skipped)
}

async function create() {
	titleError.value = null
	if (title.value.trim() === '') {
		titleError.value = t('fork.newTask.titleRequired')
		return
	}
	const created = await createNewTask({
		title: title.value,
		description: description.value,
		project_id: project.value?.id ?? Number(route.params.projectId),
	})
	const overrides = formOverrides(created)
	if (Object.keys(overrides).length) await updateTask.mutateAsync({...created, ...overrides, id: created.id!})
	await addPickedLabels(created)
	if (estimate.value > 0) {
		// The task exists by now: a failure is reported by the mutation and must not create it twice.
		await saveEstimate.mutateAsync({
			taskId: created.id!,
			minutes: estimate.value,
		}).catch(() => undefined)
	}

	success({message: t('fork.newTask.created')})
	router.back()
}
</script>

<template>
	<CreateEdit
		:title="$t('fork.newTask.title')"
		:primary-label="$t('fork.newTask.create')"
		:wide="true"
		:loading="isLoading || updateTask.isPending.value"
		@primary="create"
	>
		<div class="fork-new-task">
			<div class="fork-new-task__main">
				<ForkTemplatePicker
					kind="task"
					:project-id="project?.id ?? Number(route.params.projectId)"
					:start="dayFromCalendar ? toDayParam(dayFromCalendar) : undefined"
				/>
				<FormField
					:label="$t('fork.newTask.taskTitle')"
					:error="titleError"
				>
					<FormInput
						ref="titleInput"
						v-model="title"
						type="text"
						:placeholder="$t('fork.newTask.titlePlaceholder')"
						@input="titleError = null"
						@keyup.enter="create"
					/>
				</FormField>
				<p class="help fork-new-task__magic">
					<QuickAddMagic />
					{{ $t('fork.newTask.magicHint') }}
				</p>
				<FormField :label="$t('task.attributes.description')">
					<!-- Rich text editor, as on the task detail page (attachments need an existing task) -->
					<Editor
						v-model="description"
						class="fork-new-task__description"
						:placeholder="$t('fork.newTask.descriptionPlaceholder')"
						:enable-mentions="true"
						:project-id="project?.id ?? 0"
					/>
				</FormField>
			</div>

			<div class="fork-new-task__side">
				<FormField :label="$t('task.attributes.project')">
					<ProjectSearch
						v-model="project"
						show-all-on-focus
					/>
				</FormField>
				<FormField :label="$t('task.attributes.priority')">
					<PrioritySelect v-model="priority" />
				</FormField>
				<FormField :label="$t('task.attributes.labels')">
					<EditLabels
						v-model="labels"
						:creatable="false"
					/>
				</FormField>

				<FormField :label="$t('task.attributes.dueDate')">
					<Datepicker
						v-model="dueDate"
						:choose-date-label="$t('fork.newTask.noDueDate')"
					/>
				</FormField>
				<div class="fork-new-task__shortcuts">
					<BaseButton
						v-for="shortcut in shortcuts"
						:key="shortcut.key"
						class="fork-chip"
						@click="setDue(shortcut.date)"
					>
						{{ $t(`fork.newTask.shortcuts.${shortcut.key}`) }}
					</BaseButton>
				</div>

				<FormField :label="$t('fork.estimate.title')">
					<ForkEstimateInput v-model="estimate" />
				</FormField>

				<FormField :label="$t('task.attributes.reminders')">
					<Reminders
						v-model="reminders"
						:default-relative-to="dueDate ? REMINDER_PERIOD_RELATIVE_TO_TYPES.DUEDATE : null"
					/>
				</FormField>

				<BaseButton
					class="fork-new-task__more"
					:aria-expanded="showMore"
					@click="showMore = !showMore"
				>
					{{ showMore ? $t('fork.newTask.fewerOptions') : $t('fork.newTask.moreOptions') }}
				</BaseButton>
				<Expandable :open="showMore">
					<FormField :label="$t('task.attributes.startDate')">
						<Datepicker v-model="startDate" />
					</FormField>
					<FormField :label="$t('task.attributes.endDate')">
						<Datepicker v-model="endDate" />
					</FormField>
					<FormField :label="$t('task.attributes.repeat')">
						<RepeatAfter v-model="repeat" />
					</FormField>
				</Expandable>
			</div>
		</div>
	</CreateEdit>
</template>

<style lang="scss" scoped>
.fork-new-task {
	display: grid;
	gap: 1.5rem;

	@media screen and (min-width: $tablet) {
		grid-template-columns: minmax(0, 1fr) 280px;
	}

	&__magic {
		display: flex;
		align-items: center;
		gap: .35rem;
		margin-block: -.5rem 1rem;
	}

	&__side {
		display: flex;
		flex-direction: column;
		gap: .25rem;
	}

	&__shortcuts {
		display: flex;
		flex-wrap: wrap;
		gap: .35rem;
		margin-block: -.25rem .75rem;
	}

	&__more {
		color: var(--primary);
		font-size: .9rem;
		margin-block: .5rem;
	}
}

.fork-chip {
	padding: .15rem .6rem;
	border: 1px solid var(--grey-200);
	border-radius: 999px;
	background: var(--white);
	font-size: .8rem;

	&:hover {
		border-color: var(--primary);
		color: var(--primary);
	}
}
</style>
