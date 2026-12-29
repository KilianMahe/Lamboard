<script setup lang="ts">
// Fork: unfold the subtasks of a kanban card and check them off without opening the task (ticket #76).
import {computed, useId} from 'vue'
import {useRouter} from 'vue-router'

import BaseButton from '@/components/base/BaseButton.vue'
import FancyCheckbox from '@/components/input/FancyCheckbox.vue'
import Icon from '@/components/misc/Icon'
import {notifyTaskCompletion} from '@/components/tasks/notifyTaskCompletion'

import type {Task} from '@/client/generated'
import {useUpdateTaskMutation} from '@/client/queries/taskMutations'
import type {TaskResponse} from '@/client/queries/tasks'
import {useForkExpandedSubtasks} from '@/composables/useForkExpandedSubtasks'
import {useProjects} from '@/composables/useProjects'
import {useTaskCompletion} from '@/composables/useTaskCompletion'
import {PERMISSIONS} from '@/constants/permissions'
import {isRecurringTask} from '@/helpers/task'

const props = defineProps<{
	task: TaskResponse
}>()

const emit = defineEmits<{
	taskCompletedRecurring: [task: Task]
}>()

const router = useRouter()
const listId = useId()
const projectList = useProjects()
const {setDone} = useTaskCompletion(useUpdateTaskMutation(true))
const expandedSubtasks = useForkExpandedSubtasks()

const subtasks = computed(() => props.task.related_tasks.subtask ?? [])
const doneCount = computed(() => subtasks.value.filter(({done}) => done).length)
const isExpanded = computed(() => expandedSubtasks.isExpanded(props.task.id))

// A subtask can live in another project than its parent.
function canWrite(subtask: TaskResponse) {
	const project = projectList.projects[subtask.project_id]
	return project !== undefined
		&& !project.is_archived
		&& (project.max_permission ?? PERMISSIONS.READ) > PERMISSIONS.READ
}

async function markAsDone(subtask: TaskResponse, done: boolean) {
	const result = await setDone(subtask, done, {related: true})
	if (!result) return
	notifyTaskCompletion(result, updated => {
		if (isRecurringTask(updated)) emit('taskCompletedRecurring', updated)
	})
}

function detailRoute(subtask: TaskResponse) {
	return {
		name: 'task.detail',
		params: {id: subtask.id},
	}
}

function open(subtask: TaskResponse) {
	router.push({
		...detailRoute(subtask),
		state: {backdropView: router.currentRoute.value.fullPath},
	})
}
</script>

<template>
	<!-- Clicks in here must not reach the card, which opens or completes the parent task. -->
	<div
		v-if="subtasks.length > 0"
		class="fork-card-subtasks"
		data-cy="forkCardSubtasks"
		@click.stop
	>
		<BaseButton
			class="fork-card-subtasks__toggle"
			:class="{'is-expanded': isExpanded}"
			:aria-expanded="isExpanded"
			:aria-controls="isExpanded ? listId : undefined"
			:aria-label="$t('fork.kanban.subtasks', {done: doneCount, total: subtasks.length})"
			:title="$t('fork.kanban.subtasks', {done: doneCount, total: subtasks.length})"
			data-cy="forkCardSubtasksToggle"
			@click="expandedSubtasks.toggle(task.id)"
		>
			<Icon
				icon="angle-right"
				class="fork-card-subtasks__chevron"
			/>
			<Icon icon="sitemap" />
			<span>{{ doneCount }}/{{ subtasks.length }}</span>
		</BaseButton>
		<ul
			v-if="isExpanded"
			:id="listId"
			class="fork-card-subtasks__list"
			role="list"
		>
			<li
				v-for="subtask in subtasks"
				:key="subtask.id"
				class="fork-card-subtasks__item"
				:class="{'is-done': subtask.done}"
			>
				<FancyCheckbox
					class="fork-card-subtasks__checkbox"
					:model-value="subtask.done"
					:disabled="!canWrite(subtask)"
					:aria-label="subtask.title"
					@update:modelValue="done => markAsDone(subtask, done)"
				/>
				<RouterLink
					:to="detailRoute(subtask)"
					class="fork-card-subtasks__title"
					draggable="false"
					@click.exact.prevent="open(subtask)"
				>
					{{ subtask.title }}
				</RouterLink>
			</li>
		</ul>
	</div>
</template>

<style lang="scss" scoped>
// The button takes its place among the card's other badges while the list gets a full line below them.
.fork-card-subtasks {
	display: contents;
}

// On touch screens a drag handle covers the card, these have to stay above it.
.fork-card-subtasks__toggle,
.fork-card-subtasks__list {
	position: relative;
	z-index: 2;
}

// currentColor keeps everything readable on cards with a custom color.
.fork-card-subtasks__toggle {
	display: inline-flex;
	align-items: center;
	gap: .35rem;
	min-block-size: 1.5rem;
	padding: 0 .5rem;
	border-radius: $radius;
	background: color-mix(in srgb, currentColor 8%, transparent);
	font-size: .8rem;
	font-variant-numeric: tabular-nums;

	&:hover,
	&.is-expanded {
		background: color-mix(in srgb, currentColor 16%, transparent);
	}
}

.fork-card-subtasks__chevron {
	inline-size: .6rem;
	transition: transform $transition;

	[dir="rtl"] & {
		transform: rotate(180deg);
	}

	.is-expanded & {
		transform: rotate(90deg);
	}

	@media (prefers-reduced-motion: reduce) {
		transition: none;
	}
}

.fork-card-subtasks__list {
	order: 1;
	flex: 1 0 100%;
	min-inline-size: 0;
	margin-block-start: .25rem;
	padding-block-start: .25rem;
	border-block-start: 1px solid color-mix(in srgb, currentColor 14%, transparent);
	list-style: none;
	cursor: default;
}

.fork-card-subtasks__item {
	display: flex;
	align-items: flex-start;
	gap: .25rem;
	padding-block: .15rem;
}

.fork-card-subtasks__checkbox {
	flex: none;

	.has-custom-background-color & :deep(.fancy-checkbox__icon) {
		stroke: currentColor;
	}
}

.fork-card-subtasks__title {
	flex: 1;
	min-inline-size: 0;
	padding-block: .15rem;
	color: inherit;
	font-size: .85rem;
	line-height: 1.35;
	overflow-wrap: anywhere;

	&:hover {
		text-decoration: underline;
	}

	.is-done & {
		text-decoration: line-through;
		opacity: .65;
	}
}

@media (pointer: coarse) {
	.fork-card-subtasks__toggle {
		min-block-size: 2rem;
	}

	.fork-card-subtasks__item {
		padding-block: .35rem;
	}
}
</style>
