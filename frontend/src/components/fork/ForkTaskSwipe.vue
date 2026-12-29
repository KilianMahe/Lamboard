<template>
	<div
		v-if="side"
		class="fork-swipe"
		:class="[`fork-swipe--${side}`, {'is-armed': armed}]"
		:style="{blockSize: `${rowHeight}px`}"
		aria-hidden="true"
		data-cy="forkSwipe"
	>
		<span class="fork-swipe__action">
			<Icon :icon="icon" />
			<span>{{ label }}</span>
		</span>
	</div>
	<Popup
		v-if="picking"
		open
		placement="bottom-start"
		:anchor="row"
		sheet-on-mobile
		:sheet-title="$t('fork.swipe.postponeTitle')"
		@update:open="picking = false"
	>
		<template #content>
			<div
				class="fork-postpone"
				data-cy="forkPostpone"
			>
				<p class="fork-postpone__title">
					{{ $t('fork.swipe.postponeTitle') }}
				</p>
				<p class="fork-postpone__task">
					{{ task.title }}
				</p>
				<DateShortcuts
					layout="chips"
					:active="dueDate"
					@select="postpone"
				/>
				<CalendarMonth
					class="fork-postpone__calendar"
					:selected="dueDate"
					@pick="postpone"
				/>
				<XButton
					v-if="dueDate"
					variant="tertiary"
					icon="times"
					class="fork-postpone__remove"
					@click.stop="removeDueDate"
				>
					{{ $t('task.detail.removeDueDate') }}
				</XButton>
			</div>
		</template>
	</Popup>
</template>

<script setup lang="ts">
import {computed, ref} from 'vue'
import {useI18n} from 'vue-i18n'
import {useTimeoutFn} from '@vueuse/core'
import type {IconProp} from '@fortawesome/fontawesome-svg-core'

import CalendarMonth from '@/components/input/datepicker/CalendarMonth.vue'
import DateShortcuts from '@/components/input/datepicker/DateShortcuts.vue'
import Popup from '@/components/misc/Popup.vue'

import type {Task} from '@/client/generated'
import {useUpdateTaskMutation} from '@/client/queries/taskMutations'
import {useForkSwipe} from '@/composables/useForkSwipe'
import {parseTaskDate} from '@/helpers/forkCalendar'
import {previousDates, type TaskDates} from '@/helpers/forkPlanner'
import {postponeDates} from '@/helpers/forkSwipe'
import {formatDate} from '@/helpers/time/formatDate'
import {getUserDefaultTimeParts} from '@/helpers/time/getDateWithTime'
import {success} from '@/message'
import {useAuthStore} from '@/stores/auth'

// Fork: swipe a task to complete or postpone it on a touch screen (ticket #78). Sits next to the
// row it moves, in a positioned parent.
const props = defineProps<{
	row: HTMLElement | null
	task: Task
	disabled: boolean
}>()

const emit = defineEmits<{
	done: []
	updated: [task: Task]
}>()

const {t} = useI18n({useScope: 'global'})
const authStore = useAuthStore()
const update = useUpdateTaskMutation(true)

const picking = ref(false)
// The browser closes popovers when the touch ends, so open once that is over.
const {start: pickDate} = useTimeoutFn(() => {
	picking.value = true
}, 0, {immediate: false})

const {side, armed, rowHeight} = useForkSwipe(
	() => props.row,
	() => !props.disabled && authStore.settings.frontend_settings.fork_swipe_tasks !== false,
	action => action === 'done' ? emit('done') : pickDate(),
)

const dueDate = computed(() => parseTaskDate(props.task.due_date))
const icon = computed<IconProp>(() => {
	if (side.value === 'postpone') return ['far', 'clock']
	return props.task.done ? 'undo' : 'check'
})
const label = computed(() => {
	if (side.value === 'postpone') return t('fork.swipe.postpone')
	return props.task.done ? t('fork.swipe.undone') : t('fork.swipe.done')
})

async function save(id: number, dates: TaskDates) {
	try {
		// Only the dates: the rest of the task may have changed elsewhere in the meantime.
		emit('updated', await update.mutateAsync({
			...dates,
			id,
		}))
		return true
	} catch {
		// The mutation reports the error.
		return false
	}
}

async function change(dates: TaskDates, message: string) {
	const id = props.task.id!
	const previous = previousDates(props.task, dates)
	picking.value = false
	if (!await save(id, dates)) return
	success({message}, [{
		title: t('task.undo'),
		callback: () => void save(id, previous),
	}])
}

function postpone(day: Date) {
	const due = getUserDefaultTimeParts() ?? {
		hours: 12,
		minutes: 0,
	}
	void change(
		postponeDates(props.task, day, due.hours * 60 + due.minutes),
		t('fork.swipe.postponed', {
			title: props.task.title,
			date: formatDate(day, 'LL'),
		}),
	)
}

function removeDueDate() {
	void change({due_date: ''}, t('fork.swipe.dueDateRemoved', {title: props.task.title}))
}
</script>

<style lang="scss" scoped>
.fork-swipe {
	position: absolute;
	inset-block-start: 0;
	inset-inline: 0;
	display: flex;
	align-items: center;
	padding-inline: 1rem;
	border-radius: $radius;
	background: var(--grey-200);
	color: var(--grey-700);
	font-size: .85rem;
	font-weight: 600;
	transition: background-color $transition, color $transition;
}

.fork-swipe--postpone {
	justify-content: flex-end;
}

.fork-swipe__action {
	display: inline-flex;
	align-items: center;
	gap: .5rem;
}

.fork-swipe.is-armed {
	color: #ffffff;

	// Dark enough for white text in both themes.
	&.fork-swipe--done {
		background: hsl(145, 63%, 30%);
	}

	&.fork-swipe--postpone {
		background: hsl(28, 85%, 36%);
	}
}

// Holding a due date shows its tooltip, over the row being swiped.
:global(body:has(.fork-swipe) .v-popper__popper) {
	display: none;
}

.fork-postpone {
	max-inline-size: 24rem;

	.bottom-sheet & {
		max-inline-size: none;
	}
}

.fork-postpone__title {
	padding: 0 1rem .25rem;
	color: var(--text-strong);
	font-weight: 700;

	.bottom-sheet & {
		display: none;
	}
}

.fork-postpone__task {
	padding: 0 1rem .25rem;
	color: var(--grey-600);
	overflow-wrap: anywhere;
}

.fork-postpone__calendar {
	padding: .75rem 1rem;
}

.fork-postpone__remove {
	margin: 0 1rem 1rem;
}
</style>
