<template>
	<div
		class="fork-kanban-columns"
		data-cy="forkKanbanDefaultColumns"
	>
		<p class="help mbe-2">
			{{ $t('fork.kanbanColumns.help') }}
		</p>
		<ol class="fork-kanban-columns__list">
			<li
				v-for="(column, index) in columns"
				:key="index"
				class="fork-kanban-columns__row"
				data-cy="forkKanbanColumn"
			>
				<span class="fork-kanban-columns__index">{{ index + 1 }}</span>
				<input
					class="input"
					type="text"
					maxlength="250"
					:value="column.title"
					:aria-label="$t('fork.kanbanColumns.title', {n: index + 1})"
					@input="setTitle(index, ($event.target as HTMLInputElement).value)"
				>
				<label class="fork-kanban-columns__flag">
					<input
						type="radio"
						:name="`${uid}-default`"
						:checked="column.default"
						@change="setFlag(index, 'default')"
					>
					{{ $t('fork.kanbanColumns.default') }}
				</label>
				<label class="fork-kanban-columns__flag">
					<input
						type="radio"
						:name="`${uid}-done`"
						:checked="column.done"
						@change="setFlag(index, 'done')"
					>
					{{ $t('fork.kanbanColumns.done') }}
				</label>
				<BaseButton
					class="fork-kanban-columns__action"
					:disabled="index === 0"
					:aria-label="$t('fork.kanbanColumns.moveUp')"
					:title="$t('fork.kanbanColumns.moveUp')"
					@click="move(index, -1)"
				>
					<Icon icon="chevron-up" />
				</BaseButton>
				<BaseButton
					class="fork-kanban-columns__action"
					:disabled="index === columns.length - 1"
					:aria-label="$t('fork.kanbanColumns.moveDown')"
					:title="$t('fork.kanbanColumns.moveDown')"
					@click="move(index, 1)"
				>
					<Icon icon="chevron-down" />
				</BaseButton>
				<BaseButton
					class="fork-kanban-columns__action"
					:disabled="columns.length <= 1"
					:aria-label="$t('fork.kanbanColumns.remove')"
					:title="$t('fork.kanbanColumns.remove')"
					data-cy="forkKanbanColumnRemove"
					@click="remove(index)"
				>
					<Icon icon="trash-alt" />
				</BaseButton>
			</li>
		</ol>
		<div class="fork-kanban-columns__footer">
			<XButton
				variant="secondary"
				icon="plus"
				:disabled="columns.length >= MAX_COLUMNS"
				data-cy="forkKanbanColumnAdd"
				@click="add"
			>
				{{ $t('fork.kanbanColumns.add') }}
			</XButton>
			<BaseButton
				v-if="modelValue !== undefined"
				class="fork-kanban-columns__reset"
				@click="emit('update:modelValue', undefined)"
			>
				{{ $t('fork.kanbanColumns.reset') }}
			</BaseButton>
		</div>
	</div>
</template>

<script setup lang="ts">
import {computed, useId} from 'vue'

import BaseButton from '@/components/base/BaseButton.vue'
import {
	FORK_DEFAULT_KANBAN_COLUMNS,
	FORK_MAX_KANBAN_COLUMNS as MAX_COLUMNS,
	type ForkKanbanColumn,
} from '@/helpers/forkKanbanColumns'

const props = defineProps<{
	modelValue?: ForkKanbanColumn[]
}>()

const emit = defineEmits<{
	'update:modelValue': [value: ForkKanbanColumn[] | undefined]
}>()

const uid = useId()

const columns = computed<ForkKanbanColumn[]>(() => props.modelValue ?? FORK_DEFAULT_KANBAN_COLUMNS)

function update(next: ForkKanbanColumn[]) {
	emit('update:modelValue', next)
}

function copy() {
	return columns.value.map(column => ({...column}))
}

function setTitle(index: number, title: string) {
	const next = copy()
	next[index].title = title
	update(next)
}

function setFlag(index: number, flag: 'default' | 'done') {
	update(copy().map((column, i) => ({...column, [flag]: i === index})))
}

function move(index: number, delta: -1 | 1) {
	const next = copy()
	const target = index + delta
	if (target < 0 || target >= next.length) {
		return
	}
	[next[index], next[target]] = [next[target], next[index]]
	update(next)
}

function remove(index: number) {
	const next = copy()
	const [removed] = next.splice(index, 1)
	if (removed.default && next.length > 0) {
		next[0].default = true
	}
	update(next)
}

function add() {
	update([...copy(), {title: '', default: false, done: false}])
}
</script>

<style lang="scss" scoped>
.fork-kanban-columns__list {
	list-style: none;
	margin: 0;
	display: flex;
	flex-direction: column;
	gap: .5rem;
}

.fork-kanban-columns__row {
	display: flex;
	align-items: center;
	gap: .5rem;
	flex-wrap: wrap;

	.input {
		flex: 1 1 12rem;
		min-inline-size: 8rem;
	}
}

.fork-kanban-columns__index {
	inline-size: 1.5rem;
	color: var(--grey-500);
	font-variant-numeric: tabular-nums;
	text-align: end;
}

.fork-kanban-columns__flag {
	display: inline-flex;
	align-items: center;
	gap: .25rem;
	font-size: .85rem;
	color: var(--grey-700);
	white-space: nowrap;
	cursor: pointer;
}

.fork-kanban-columns__action {
	padding: .25rem .4rem;
	color: var(--grey-500);
	border-radius: var(--fork-radius-control, 6px);

	&:hover:not(:disabled),
	&:focus-visible {
		color: var(--grey-800);
		background: var(--grey-100);
	}

	&:disabled {
		opacity: .35;
		cursor: default;
	}
}

.fork-kanban-columns__footer {
	display: flex;
	align-items: center;
	gap: 1rem;
	margin-block-start: .75rem;
}

.fork-kanban-columns__reset {
	color: var(--grey-500);
	font-size: .85rem;
	text-decoration: underline;
}
</style>
