<script setup lang="ts">
// Fork: renames a template and changes the list of its tasks.
import {computed, nextTick, ref, useTemplateRef, watch} from 'vue'
import {useI18n} from 'vue-i18n'
import {useQuery} from '@tanstack/vue-query'

import BaseButton from '@/components/base/BaseButton.vue'
import FormField from '@/components/input/FormField.vue'
import CreateEdit from '@/components/misc/CreateEdit.vue'
import ErrorMessage from '@/components/misc/Error.vue'

import {templateQuery, useUpdateTemplateMutation} from '@/client/queries/forkTemplates'
import {useGoBack} from '@/composables/useGoBack'
import {useTitle} from '@/composables/useTitle'
import {addTemplateTask, removeTemplateTask, templateRows, withDueDay, type TemplateTask} from '@/helpers/forkTemplates'
import {useAuthStore} from '@/stores/auth'

const props = defineProps<{
	templateId: number
}>()

const {t} = useI18n({useScope: 'global'})
useTitle(() => t('fork.templates.edit'))
const goBack = useGoBack()
const authStore = useAuthStore()
const updateTemplate = useUpdateTemplateMutation()

const {data: template, isPending, isError} = useQuery(computed(() => ({
	...templateQuery(props.templateId),
	// What is being typed must not be replaced.
	refetchOnWindowFocus: false,
})))

const title = ref('')
const tasks = ref<TemplateTask[]>([])
const saving = ref(false)
let loadedId = 0
watch(template, loaded => {
	if (!loaded || loadedId === loaded.id) return
	loadedId = loaded.id
	title.value = loaded.title
	tasks.value = [...loaded.tasks]
}, {immediate: true})

const rows = computed(() => templateRows(tasks.value))
// The first task of a task template is the one that is created, everything else hangs below it.
const rootId = computed(() => template.value?.kind === 'task' ? rows.value[0]?.task.id ?? 0 : 0)

function change(id: number, update: (task: TemplateTask) => TemplateTask) {
	tasks.value = tasks.value.map(task => task.id === id ? update(task) : task)
}

function setDay(id: number, value: string) {
	const day = value === '' ? null : Math.trunc(Number(value))
	if (day !== null && !Number.isFinite(day)) return
	change(id, task => withDueDay(task, day, authStore.settings.frontend_settings.default_due_time ?? '12:00'))
}

const list = useTemplateRef<HTMLElement>('list')
async function add(parent: number) {
	const added = addTemplateTask(tasks.value, parent)
	tasks.value = added.tasks
	await nextTick()
	list.value?.querySelector<HTMLInputElement>(`[data-task="${added.id}"]`)?.focus()
}

const incomplete = computed(() => title.value.trim() === ''
	|| tasks.value.some(task => task.title.trim() === ''))

async function save() {
	if (!template.value || incomplete.value || saving.value) return
	saving.value = true
	try {
		await updateTemplate.mutateAsync({
			id: template.value.id,
			title: title.value,
			description: template.value.description,
			hex_color: template.value.hex_color,
			tasks: rows.value.map(({task}) => task),
		})
		goBack()
	} finally {
		saving.value = false
	}
}
</script>

<template>
	<CreateEdit
		:title="$t('fork.templates.edit')"
		:primary-label="$t('misc.save')"
		primary-icon=""
		:primary-disabled="incomplete"
		:loading="saving || isPending"
		:wide="true"
		@primary="save"
	>
		<ErrorMessage v-if="isError" />
		<div
			v-else-if="template"
			class="fork-template-edit"
			data-cy="forkTemplateEdit"
		>
			<FormField
				v-model="title"
				:label="$t('fork.templates.name')"
				type="text"
				maxlength="250"
			/>
			<div
				class="fork-template-edit__head"
				aria-hidden="true"
			>
				<span>{{ $t('fork.templates.tasksLabel') }}</span>
				<span>{{ $t('fork.templates.dueDay') }}</span>
			</div>
			<ul
				ref="list"
				class="fork-template-edit__tasks"
			>
				<li
					v-for="{task, depth} in rows"
					:key="task.id"
					:style="{'--depth': depth}"
				>
					<input
						:data-task="task.id"
						:value="task.title"
						class="input fork-template-edit__title"
						type="text"
						maxlength="1000"
						:placeholder="$t('fork.newTask.titlePlaceholder')"
						:aria-label="$t('fork.newTask.taskTitle')"
						@input="change(task.id, current => ({...current, title: ($event.target as HTMLInputElement).value}))"
						@keydown.enter.prevent="add(task.id === rootId ? task.id : task.parent)"
					>
					<input
						:value="task.due_date?.day ?? ''"
						class="input fork-template-edit__day"
						type="number"
						min="-36500"
						max="36500"
						step="1"
						:aria-label="$t('fork.templates.dueDayOf', {title: task.title})"
						@change="setDay(task.id, ($event.target as HTMLInputElement).value)"
					>
					<BaseButton
						v-tooltip="$t('fork.templates.addSubtask')"
						class="fork-template-edit__button"
						:aria-label="$t('fork.templates.addSubtaskTo', {title: task.title})"
						@click="add(task.id)"
					>
						<Icon icon="plus" />
					</BaseButton>
					<BaseButton
						v-tooltip="$t('misc.delete')"
						class="fork-template-edit__button"
						:class="{'is-invisible': task.id === rootId}"
						:disabled="task.id === rootId"
						:aria-label="$t('fork.templates.removeTask', {title: task.title})"
						@click="tasks = removeTemplateTask(tasks, task.id)"
					>
						<Icon icon="trash-alt" />
					</BaseButton>
				</li>
			</ul>
			<XButton
				variant="secondary"
				icon="plus"
				@click="add(rootId)"
			>
				{{ rootId ? $t('fork.templates.addSubtask') : $t('fork.templates.addTask') }}
			</XButton>
			<p class="help fork-template-edit__help">
				{{ $t('fork.templates.editHint') }}
			</p>
		</div>
	</CreateEdit>
</template>

<style lang="scss" scoped>
.fork-template-edit__head {
	display: flex;
	justify-content: space-between;
	margin-block-end: .4rem;
	padding-inline-end: 4.75rem;
	font-weight: 600;
}

.fork-template-edit__tasks {
	margin: 0 0 1rem;
	list-style: none;

	li {
		display: flex;
		align-items: center;
		gap: .25rem;
		margin: 0 0 .4rem;
		padding-inline-start: calc(min(var(--depth), 5) * 1.5rem);
	}
}

.fork-template-edit__title {
	flex: 1 1 0;
	min-inline-size: 0;
}

.fork-template-edit__day {
	flex: 0 0 5rem;
	margin-inline-start: .25rem;
}

.fork-template-edit__button {
	flex: 0 0 2.1rem;
	padding: .5rem 0;
	border-radius: var(--fork-radius-control);
	color: var(--grey-500);
	text-align: center;

	&:hover {
		background: var(--grey-100);
		color: var(--text);
	}
}

.fork-template-edit__help {
	margin-block-start: .75rem;
}
</style>
