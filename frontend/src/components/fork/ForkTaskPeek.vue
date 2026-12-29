<script setup lang="ts">
// Fork: quick look at a kanban card without opening the task (ticket #80).
import {computed, ref, useTemplateRef, watch} from 'vue'
import {autoUpdate, computePosition, flip, offset, shift} from '@floating-ui/dom'

import BaseButton from '@/components/base/BaseButton.vue'
import Editor from '@/components/input/AsyncEditor'
import Done from '@/components/misc/Done.vue'
import Icon from '@/components/misc/Icon'
import Shortcut from '@/components/misc/Shortcut.vue'
import AssigneeList from '@/components/tasks/partials/AssigneeList.vue'
import ChecklistSummary from '@/components/tasks/partials/ChecklistSummary.vue'
import CommentCount from '@/components/tasks/partials/CommentCount.vue'
import Labels from '@/components/tasks/partials/Labels.vue'
import PriorityLabel from '@/components/tasks/partials/PriorityLabel.vue'

import type {TaskResponse} from '@/client/queries/tasks'
import {useForkDuration, useForkEstimates} from '@/composables/useForkEstimates'
import {useGlobalNow} from '@/composables/useGlobalNow'
import {useProjects} from '@/composables/useProjects'
import {isEditorContentEmpty} from '@/helpers/editorContentEmpty'
import {parseDateOrNull} from '@/helpers/parseDateOrNull'
import {getTaskIdentifier} from '@/helpers/task'
import {formatDateLong, formatDisplayDate} from '@/helpers/time/formatDate'

const props = defineProps<{
	task: TaskResponse
	bucketTitle: string
	anchor: HTMLElement | null
}>()

const emit = defineEmits<{
	close: []
	open: []
}>()

const DATES = [
	{
		field: 'due_date',
		label: 'task.attributes.dueDate',
	},
	{
		field: 'start_date',
		label: 'task.attributes.startDate',
	},
	{
		field: 'end_date',
		label: 'task.attributes.endDate',
	},
] as const

const {now} = useGlobalNow()
const projectList = useProjects()
const {estimates} = useForkEstimates()
const duration = useForkDuration()
const estimate = computed(() => estimates.value[props.task.id] ?? 0)
const panel = useTemplateRef<HTMLElement>('panel')
const position = ref({
	x: 0,
	y: 0,
})

const projectTitle = computed(() => projectList.projects[props.task.project_id]?.title)
const hasDescription = computed(() => !isEditorContentEmpty(props.task.description))
const dates = computed(() => DATES.flatMap(({field, label}) => {
	const date = parseDateOrNull(props.task[field])
	if (!date) return []
	return [{
		field,
		label,
		value: props.task[field],
		isOverdue: field === 'due_date' && !props.task.done && date <= now.value,
	}]
}))

async function place(anchor: HTMLElement, element: HTMLElement) {
	const {x, y} = await computePosition(anchor, element, {
		strategy: 'fixed',
		placement: 'right-start',
		middleware: [
			offset(12),
			flip({
				fallbackPlacements: ['left-start'],
			}),
			shift({
				padding: 12,
				crossAxis: true,
			}),
		],
	})
	position.value = {
		x,
		y,
	}
}

watch(
	[() => props.anchor, panel],
	([anchor, element], _, onCleanup) => {
		if (!anchor || !element) return
		onCleanup(autoUpdate(anchor, element, () => place(anchor, element)))
	},
	{
		immediate: true,
		flush: 'post',
	},
)
</script>

<template>
	<Teleport to="body">
		<section
			ref="panel"
			class="fork-task-peek"
			role="dialog"
			aria-labelledby="fork-task-peek-title"
			:style="{'inset-block-start': `${position.y}px`, left: `${position.x}px`}"
			data-cy="forkTaskPeek"
		>
			<header class="fork-task-peek__header">
				<Done
					:is-done="task.done"
					variant="small"
				/>
				<span class="fork-task-peek__context">
					{{ [getTaskIdentifier(task), projectTitle, bucketTitle].filter(Boolean).join(' · ') }}
				</span>
				<BaseButton
					class="fork-task-peek__action"
					:aria-label="$t('fork.taskPeek.open')"
					:title="$t('fork.taskPeek.open')"
					data-cy="forkTaskPeekOpen"
					@click="emit('open')"
				>
					<Icon icon="arrow-up-right-from-square" />
				</BaseButton>
				<BaseButton
					class="fork-task-peek__action"
					:aria-label="$t('misc.close')"
					:title="$t('misc.close')"
					@click="emit('close')"
				>
					<Icon icon="times" />
				</BaseButton>
			</header>

			<div
				:key="task.id"
				class="fork-task-peek__body"
			>
				<h2
					id="fork-task-peek-title"
					class="fork-task-peek__title"
				>
					{{ task.title }}
				</h2>

				<dl class="fork-task-peek__properties">
					<template
						v-for="date in dates"
						:key="date.field"
					>
						<dt>{{ $t(date.label) }}</dt>
						<dd
							:class="{'is-overdue': date.isOverdue}"
							:title="formatDateLong(date.value)"
						>
							{{ formatDisplayDate(date.value) }}
						</dd>
					</template>
					<template v-if="task.priority > 0">
						<dt>{{ $t('task.attributes.priority') }}</dt>
						<dd>
							<PriorityLabel
								:priority="task.priority"
								show-all
							/>
						</dd>
					</template>
					<template v-if="task.assignees.length > 0">
						<dt>{{ $t('task.attributes.assignees') }}</dt>
						<dd>
							<AssigneeList
								:assignees="task.assignees"
								:avatar-size="24"
							/>
						</dd>
					</template>
					<template v-if="task.labels.length > 0">
						<dt>{{ $t('task.attributes.labels') }}</dt>
						<dd><Labels :labels="task.labels" /></dd>
					</template>
					<template v-if="estimate > 0">
						<dt>{{ $t('fork.estimate.title') }}</dt>
						<dd>{{ duration(estimate) }}</dd>
					</template>
					<template v-if="task.percent_done > 0">
						<dt>{{ $t('task.attributes.percentDone') }}</dt>
						<dd>{{ Math.round(task.percent_done * 100) }} %</dd>
					</template>
				</dl>

				<Editor
					v-if="hasDescription"
					class="fork-task-peek__description"
					:model-value="task.description"
					:is-edit-enabled="false"
					enable-mentions
					:project-id="task.project_id"
				/>
				<p
					v-else
					class="fork-task-peek__empty"
				>
					{{ $t('fork.taskPeek.noDescription') }}
				</p>

				<div class="fork-task-peek__counts">
					<ChecklistSummary :task="task" />
					<CommentCount :task="task" />
					<span v-if="task.attachments.length > 0">
						<Icon icon="paperclip" />
						{{ $t('task.attributes.attachment', task.attachments.length) }}
					</span>
				</div>
			</div>

			<footer class="fork-task-peek__footer">
				<span><Shortcut
					is="span"
					:keys="['↑ ↓ ← →']"
				/>{{ $t('fork.taskPeek.navigate') }}</span>
				<span><Shortcut
					is="span"
					:keys="[$t('fork.taskPeek.enterKey')]"
				/>{{ $t('fork.taskPeek.openShort') }}</span>
				<span><Shortcut
					is="span"
					:keys="[$t('fork.taskPeek.spaceKey')]"
				/>{{ $t('misc.close') }}</span>
			</footer>
		</section>
	</Teleport>
</template>

<style lang="scss" scoped>
.fork-task-peek {
	position: fixed;
	z-index: 40;
	display: flex;
	flex-direction: column;
	inline-size: min(27rem, calc(100vw - 24px));
	max-block-size: min(36rem, calc(100dvh - 24px));
	overflow: hidden;
	border: 1px solid var(--grey-200);
	border-radius: var(--fork-radius-panel);
	background: var(--white);
	box-shadow: 0 16px 48px rgba(20, 28, 60, .25);
	color: var(--text);
	animation: fork-task-peek-in .14s ease-out;
}

@keyframes fork-task-peek-in {
	from {
		opacity: 0;
		transform: scale(.97);
	}
}

@media (prefers-reduced-motion: reduce) {
	.fork-task-peek {
		animation: none;
	}
}

.fork-task-peek__header {
	display: flex;
	align-items: center;
	gap: .35rem;
	padding: .6rem .6rem .35rem 1rem;
}

.fork-task-peek__header :deep(.is-done) {
	font-size: .75rem;
}

.fork-task-peek__context {
	flex: 1;
	min-inline-size: 0;
	overflow: hidden;
	font-size: .8rem;
	color: var(--grey-500);
	white-space: nowrap;
	text-overflow: ellipsis;
}

.fork-task-peek__action {
	flex-shrink: 0;
	inline-size: 1.9rem;
	block-size: 1.9rem;
	border-radius: var(--fork-radius-control);
	color: var(--grey-500);

	&:hover,
	&:focus-visible {
		background: var(--grey-100);
		color: var(--primary);
	}
}

.fork-task-peek__body {
	flex: 1;
	min-block-size: 0;
	padding: 0 1rem 1rem;
	overflow-y: auto;
	overscroll-behavior: contain;
}

.fork-task-peek__title {
	margin: 0 0 .75rem;
	font-size: 1.1rem;
	font-weight: 600;
	line-height: 1.35;
	color: var(--text-strong);
	overflow-wrap: anywhere;
}

.fork-task-peek__properties {
	display: grid;
	grid-template-columns: max-content 1fr;
	align-items: center;
	gap: .45rem 1rem;
	font-size: .85rem;

	dt {
		color: var(--grey-500);
	}

	dd {
		min-inline-size: 0;
		margin: 0;
	}

	.is-overdue {
		font-weight: 600;
		color: var(--danger-text);
	}
}

.fork-task-peek__description,
.fork-task-peek__empty {
	margin-block-start: .75rem;
	padding-block-start: .5rem;
	border-block-start: 1px solid var(--grey-200);
	font-size: .9rem;
}

.fork-task-peek__empty {
	color: var(--grey-500);
}

.fork-task-peek__counts {
	display: flex;
	flex-wrap: wrap;
	gap: .35rem 1rem;
	font-size: .8rem;
	color: var(--grey-500);

	&:not(:empty) {
		margin-block-start: .75rem;
	}

	:deep(.checklist-summary) {
		padding: 0;
		font-size: inherit;
	}
}

.fork-task-peek__footer {
	display: flex;
	flex-wrap: wrap;
	gap: .35rem .9rem;
	padding: .5rem 1rem;
	border-block-start: 1px solid var(--grey-200);
	background: var(--grey-50);
	font-size: .75rem;
	color: var(--grey-500);

	> span {
		display: inline-flex;
		align-items: center;
		gap: .3rem;
		white-space: nowrap;
	}

	:deep(.shortcuts) {
		padding: 0;
	}
}
</style>
