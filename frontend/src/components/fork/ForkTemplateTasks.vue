<script setup lang="ts">
// Fork: what a template creates, as a read-only list.
import {computed} from 'vue'
import {useI18n} from 'vue-i18n'

import Label from '@/components/tasks/partials/Label.vue'
import PriorityLabel from '@/components/tasks/partials/PriorityLabel.vue'

import {useForkDuration} from '@/composables/useForkEstimates'
import {useLabels} from '@/composables/useLabels'
import {addDays, templateRows, templateTaskDate, type TemplateTask} from '@/helpers/forkTemplates'

const props = defineProps<{
	tasks: readonly TemplateTask[]
	/** The day the dates count from. */
	start: Date
}>()

const {locale} = useI18n({useScope: 'global'})
const duration = useForkDuration()
const {getLabelsByIds} = useLabels()

const rows = computed(() => {
	const format = new Intl.DateTimeFormat(locale.value, {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
	})
	return templateRows(props.tasks).map(({task, depth}) => {
		const date = templateTaskDate(task)
		return {
			task,
			depth,
			labels: getLabelsByIds(task.label_ids),
			date: date ? format.format(addDays(props.start, date.day)) : '',
		}
	})
})
</script>

<template>
	<ul
		class="fork-template-tasks"
		data-cy="forkTemplateTasks"
	>
		<li
			v-for="{task, depth, labels, date} in rows"
			:key="task.id"
			:style="{'--depth': depth}"
		>
			<span
				class="fork-template-tasks__box"
				aria-hidden="true"
			/>
			<span class="fork-template-tasks__title">{{ task.title }}</span>
			<PriorityLabel :priority="task.priority" />
			<Label
				v-for="label in labels"
				:key="label.id"
				:label="label"
			/>
			<span
				v-if="task.estimate_minutes > 0"
				class="fork-template-tasks__meta"
			>{{ duration(task.estimate_minutes) }}</span>
			<span
				v-if="date"
				class="fork-template-tasks__meta"
			>{{ date }}</span>
		</li>
	</ul>
</template>

<style lang="scss" scoped>
.fork-template-tasks {
	max-block-size: 18rem;
	margin: 0;
	padding: .25rem .75rem;
	overflow-y: auto;
	border: 1px solid var(--grey-200);
	border-radius: var(--fork-radius-control);
	list-style: none;

	li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: .25rem .5rem;
		margin: 0;
		padding-block: .4rem;
		padding-inline-start: calc(var(--depth) * 1.5rem);

		& + li {
			border-block-start: 1px solid var(--grey-100);
		}
	}
}

.fork-template-tasks__box {
	flex-shrink: 0;
	inline-size: 1rem;
	block-size: 1rem;
	border: 1px solid var(--grey-300);
	border-radius: 4px;
}

.fork-template-tasks__title {
	flex: 1 1 8rem;
	overflow-wrap: anywhere;
}

.fork-template-tasks__meta {
	color: var(--text-muted);
	font-size: .85rem;
}
</style>
