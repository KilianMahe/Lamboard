<script setup lang="ts">
// Fork: panel beside the calendar with the tasks waiting for a day (ticket #75).
import {useI18n} from 'vue-i18n'
import type {RouteLocationRaw} from 'vue-router'

import BaseButton from '@/components/base/BaseButton.vue'
import ForkEstimateBadge from '@/components/fork/ForkEstimateBadge.vue'
import Icon from '@/components/misc/Icon'
import Loading from '@/components/misc/Loading.vue'

import type {ForkPlanner} from '@/composables/useForkPlanner'
import {deadline} from '@/helpers/forkPlanner'

type PlannedTask = ForkPlanner['overdue'][number]

const props = defineProps<{
	planner: ForkPlanner
	canDrag: boolean
	colorOf: (task: PlannedTask) => string
	projectOf: (task: PlannedTask) => string
	routeOf: (task: PlannedTask) => RouteLocationRaw
}>()

const emit = defineEmits<{
	dragStart: [task: PlannedTask]
	dragEnd: []
}>()

const {locale} = useI18n({useScope: 'global'})

function onDragStart(event: DragEvent, task: PlannedTask) {
	if (!props.canDrag || !event.dataTransfer) return
	event.dataTransfer.effectAllowed = 'move'
	event.dataTransfer.setData('text/plain', String(task.id))
	emit('dragStart', task)
}

function deadlineLabel(task: PlannedTask) {
	return deadline(task)?.toLocaleDateString(locale.value, {
		day: 'numeric',
		month: 'short',
	}) ?? ''
}

function planToday(task: PlannedTask) {
	const {planner} = props
	void planner.planTask(task, planner.today, null)
}
</script>

<template>
	<aside
		class="fork-planner"
		:aria-label="$t('fork.planner.title')"
		data-cy="forkPlanner"
	>
		<p
			v-if="canDrag"
			class="fork-planner__hint"
		>
			{{ $t('fork.planner.hint') }}
		</p>
		<Loading
			v-if="planner.isLoading"
			variant="small"
		/>
		<section
			v-for="group in (['overdue', 'undated'] as const)"
			:key="group"
			class="fork-planner__group"
			:data-cy="`forkPlanner-${group}`"
		>
			<h3 class="fork-planner__title">
				{{ $t(`fork.planner.${group}`) }}
				<span class="fork-planner__count">{{
					planner[group].length + (group === 'undated' ? planner.undatedHidden : 0)
				}}</span>
			</h3>
			<BaseButton
				v-if="group === 'overdue' && planner.overdue.length > 0"
				class="fork-planner__postpone"
				:aria-disabled="planner.isSaving"
				data-cy="forkPlannerPostponeAll"
				@click="planner.postponeAll()"
			>
				<Icon icon="forward" />
				{{ $t('fork.planner.postponeAll') }}
			</BaseButton>
			<input
				v-if="group === 'undated'"
				class="input fork-planner__search"
				type="search"
				:value="planner.search"
				:placeholder="$t('fork.planner.search')"
				:aria-label="$t('fork.planner.search')"
				data-cy="forkPlannerSearch"
				@input="planner.setSearch(($event.target as HTMLInputElement).value)"
			>
			<p
				v-if="planner[group].length === 0 && !planner.isLoading"
				class="fork-planner__empty"
			>
				<template v-if="group === 'overdue'">
					{{ $t('fork.planner.noOverdue') }}
				</template>
				<template v-else>
					{{ planner.search ? $t('fork.planner.noResults') : $t('fork.planner.noUndated') }}
				</template>
			</p>
			<ul class="fork-planner__list">
				<li
					v-for="task in planner[group]"
					:key="task.id"
					class="fork-planner__task"
					:class="{'can-drag': canDrag}"
					:style="{'--fork-event-color': colorOf(task)}"
					:draggable="canDrag"
					data-cy="forkPlannerTask"
					@dragstart="onDragStart($event, task)"
					@dragend="emit('dragEnd')"
				>
					<div class="fork-planner__text">
						<RouterLink
							:to="routeOf(task)"
							class="fork-planner__link"
							:title="task.title"
							draggable="false"
						>
							{{ task.title }}
						</RouterLink>
						<span class="fork-planner__meta">
							<span
								v-if="group === 'overdue'"
								class="fork-planner__date"
							>{{ deadlineLabel(task) }}</span>
							<ForkEstimateBadge :task />
							<span class="fork-planner__project">{{ projectOf(task) }}</span>
						</span>
					</div>
					<BaseButton
						class="fork-planner__today"
						:aria-label="$t('fork.planner.planToday', {title: task.title})"
						:title="$t('fork.planner.planToday', {title: task.title})"
						:aria-disabled="planner.isSaving"
						data-cy="forkPlannerToday"
						@click="planToday(task)"
					>
						<Icon icon="calendar-plus" />
					</BaseButton>
				</li>
			</ul>
			<p
				v-if="group === 'undated' && planner.undatedHidden > 0"
				class="fork-planner__empty"
			>
				{{ $t('fork.planner.moreUndated', {count: planner.undatedHidden}, planner.undatedHidden) }}
			</p>
		</section>
	</aside>
</template>

<style lang="scss" scoped>
.fork-planner {
	display: flex;
	flex-direction: column;
	gap: .75rem;
	min-inline-size: 0;
	max-block-size: min(75vh, 48rem);
	padding: .75rem;
	overflow-y: auto;
	border: 1px solid var(--fork-calendar-border, var(--grey-200));
	border-radius: $radius;
	background: var(--grey-50);
}

.fork-planner__hint,
.fork-planner__empty {
	margin: 0;
	font-size: .78rem;
	color: var(--grey-500);
}

.fork-planner__group {
	display: flex;
	flex-direction: column;
	gap: .4rem;
}

.fork-planner__title {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin: 0;
	font-size: .85rem;
	font-weight: 600;
	color: var(--text);
}

.fork-planner__count {
	font-size: .75rem;
	color: var(--grey-500);
}

.fork-planner__postpone {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: .4rem;
	padding: .3rem .6rem;
	border: 1px solid var(--primary);
	border-radius: $radius;
	font-size: .8rem;
	color: var(--primary);

	&:hover {
		background: var(--primary);
		color: var(--white);
	}

	&[aria-disabled='true'] {
		opacity: .5;
		cursor: progress;
	}
}

.fork-planner__search {
	block-size: 2rem;
	font-size: .8rem;
}

.fork-planner__list {
	display: flex;
	flex-direction: column;
	gap: .3rem;
	margin: 0;
	list-style: none;
}

.fork-planner__task {
	display: flex;
	align-items: center;
	gap: .35rem;
	padding: .3rem .45rem;
	border-inline-start: 3px solid var(--fork-event-color);
	border-radius: 4px;
	background: color-mix(in srgb, var(--fork-event-color) 12%, var(--white));

	&.can-drag {
		cursor: grab;
	}
}

.fork-planner__text {
	flex: 1;
	min-inline-size: 0;
}

.fork-planner__link {
	display: block;
	overflow: hidden;
	font-size: .8rem;
	color: var(--text);
	white-space: nowrap;
	text-overflow: ellipsis;

	&:hover {
		color: var(--primary);
	}
}

.fork-planner__meta {
	display: flex;
	gap: .4rem;
	font-size: .7rem;
	color: var(--grey-500);
	white-space: nowrap;
}

.fork-planner__date {
	font-weight: 600;
	color: var(--danger);
}

.fork-planner__project {
	overflow: hidden;
	text-overflow: ellipsis;
}

.fork-planner__today {
	flex-shrink: 0;
	inline-size: 1.75rem;
	block-size: 1.75rem;
	border-radius: $radius;
	color: var(--grey-500);

	&:hover,
	&:focus-visible {
		background: var(--white);
		color: var(--primary);
	}
}

@media screen and (max-width: $desktop) {
	.fork-planner {
		max-block-size: 40vh;
	}
}
</style>
