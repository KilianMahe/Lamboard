<script setup lang="ts" generic="T extends CalendarTask & {id: number, title: string, done: boolean, hex_color?: string, project_id?: number}">
// Fork: calendar view (ticket #47), shared by the global calendar page and the project calendar.
// Month and week grids; tasks with a start and an end date are bars over several days.
import {computed, ref, shallowRef} from 'vue'
import {useI18n} from 'vue-i18n'
import {useRoute} from 'vue-router'

import BaseButton from '@/components/base/BaseButton.vue'
import Icon from '@/components/misc/Icon'
import SwitchView from '@/components/misc/SwitchView.vue'
import FancyCheckbox from '@/components/input/FancyCheckbox.vue'
import Loading from '@/components/misc/Loading.vue'
import ForkCalendarDayLoad from '@/components/fork/ForkCalendarDayLoad.vue'
import ForkCalendarPlanner from '@/components/fork/ForkCalendarPlanner.vue'
import ForkCalendarWeek from '@/components/fork/ForkCalendarWeek.vue'

import {useForkEstimates} from '@/composables/useForkEstimates'
import {useIsMobile} from '@/composables/useIsMobile'
import {useProjects} from '@/composables/useProjects'
import type {ForkPlanner} from '@/composables/useForkPlanner'
import {isSameDay} from '@/helpers/time/dateMath'
import {colorFromHex} from '@/helpers/color/colorFromHex'
import {
	calendarPeriod,
	diffDays,
	hiddenPerDay,
	layoutWeek,
	shiftAnchor,
	taskSpan,
	isAllDay,
	timedRange,
	type CalendarMode,
	type CalendarShift,
	type CalendarTask,
	type WeekSegment,
} from '@/helpers/forkCalendar'

const props = withDefaults(defineProps<{
	tasks: readonly T[]
	weekStart: number
	/** Tasks waiting for a day, in a panel beside the calendar. Left out when it is turned off. */
	planner?: ForkPlanner
	loading?: boolean
	/** Tasks can be dragged to another day. */
	canMove?: boolean
	/** Clicking a day creates a task on it. */
	canCreate?: boolean
	/** Show the project of each task (global calendar). */
	showProject?: boolean
}>(), {
	loading: false,
	canMove: true,
	canCreate: true,
	showProject: false,
	planner: undefined,
})

const emit = defineEmits<{
	move: [task: T, shift: CalendarShift]
	/** timed: the date carries the time of the slot that was clicked. */
	create: [day: Date, timed: boolean]
}>()

const mode = defineModel<CalendarMode>('mode', {required: true})
const anchor = defineModel<Date>('anchor', {required: true})
const showDone = defineModel<boolean>('showDone', {default: false})
const plannerOpen = defineModel<boolean>('plannerOpen', {default: false})

const {locale} = useI18n({useScope: 'global'})
const route = useRoute()
const isMobile = useIsMobile()
const {estimates} = useForkEstimates()
// The load of the day takes the room of the longer text.
const hasEstimates = computed(() => Object.keys(estimates.value).length > 0)
const projectList = useProjects()

const MONTH_LANES = 3
const today = new Date()

const period = computed(() => calendarPeriod(mode.value, anchor.value, props.weekStart))

const weeks = computed(() => {
	const days = period.value.days
	const rows: Date[][] = []
	for (let i = 0; i < days.length; i += 7) {
		rows.push(days.slice(i, i + 7))
	}
	return rows.map(days => {
		const segments = layoutWeek(props.tasks, days[0])
		const lanes = segments.reduce((max, s) => Math.max(max, s.lane + 1), 0)
		const visibleLanes = mode.value === 'month' ? Math.min(lanes, MONTH_LANES) : lanes
		return {
			days,
			segments: segments.filter(s => s.lane < visibleLanes),
			hidden: mode.value === 'month' ? hiddenPerDay(segments, MONTH_LANES) : Array(7).fill(0),
			visibleLanes,
		}
	})
})

// Mobile week: one list per day instead of seven narrow columns.
const agenda = computed(() => period.value.days.map(day => ({
	day,
	tasks: props.tasks
		.filter(task => {
			const span = taskSpan(task)
			return span !== null && diffDays(day, span.start) >= 0 && diffDays(span.end, day) >= 0
		})
		.sort((a, b) => Number(!isAllDay(a)) - Number(!isAllDay(b)) || startMinutes(a) - startMinutes(b)),
})))

const weekdayNames = computed(() => period.value.days.slice(0, 7).map(day => ({
	short: day.toLocaleDateString(locale.value, {weekday: 'short'}),
	long: day.toLocaleDateString(locale.value, {weekday: 'long'}),
})))

const title = computed(() => {
	if (mode.value === 'month') {
		return anchor.value.toLocaleDateString(locale.value, {month: 'long', year: 'numeric'})
	}
	const first = period.value.days[0]
	const last = period.value.days[6]
	const sameMonth = first.getMonth() === last.getMonth()
	const start = first.toLocaleDateString(locale.value, sameMonth ? {day: 'numeric'} : {day: 'numeric', month: 'short'})
	const end = last.toLocaleDateString(locale.value, {day: 'numeric', month: 'short', year: 'numeric'})
	return `${start} – ${end}`
})

function go(direction: -1 | 1) {
	anchor.value = shiftAnchor(mode.value, anchor.value, direction)
}

function goToday() {
	anchor.value = new Date()
}

function showWeekOf(day: Date) {
	anchor.value = day
	mode.value = 'week'
}

type CalendarItem = Pick<T, 'hex_color' | 'project_id'>

function taskColor(task: CalendarItem): string {
	const own = colorFromHex(task.hex_color ?? '')
	if (own) return `#${own}`
	const project = task.project_id ? projectList.projects[task.project_id] : undefined
	const fromProject = colorFromHex(project?.hex_color ?? '')
	return fromProject ? `#${fromProject}` : 'var(--primary)'
}

function projectTitle(task: CalendarItem): string {
	return task.project_id ? projectList.projects[task.project_id]?.title ?? '' : ''
}

function taskRoute(task: {id: number}) {
	return {
		name: 'task.detail',
		params: {id: task.id},
		state: {backdropView: route.fullPath},
	}
}

function dayLabel(day: Date) {
	return day.toLocaleDateString(locale.value, {weekday: 'long', day: 'numeric', month: 'long'})
}

// Drag and drop: the day under the pointer when the drag starts is moved onto the drop day.
const dragging = shallowRef<{task: T, grabbedDay: Date} | null>(null)
const dropTarget = ref<Date | null>(null)

function onDragStart(event: DragEvent, segment: WeekSegment<T>, days: Date[]) {
	if (!props.canMove || !event.dataTransfer) return
	const target = event.currentTarget as HTMLElement
	const width = target.getBoundingClientRect().width || 1
	const col = Math.min(segment.span - 1, Math.max(0, Math.floor(event.offsetX / (width / segment.span))))
	dragging.value = {task: segment.task, grabbedDay: days[segment.startCol + col]}
	event.dataTransfer.effectAllowed = 'move'
	event.dataTransfer.setData('text/plain', String(segment.task.id))
}

// A task dragged from the panel, onto either grid.
type PlannedTask = ForkPlanner['overdue'][number]
const planning = shallowRef<PlannedTask | null>(null)

function onPlan(day: Date, minutes: number | null) {
	const task = planning.value
	// The dropped row leaves the page, and with it its dragend event.
	planning.value = null
	if (task) void props.planner?.planTask(task, day, minutes)
}

function onDragOver(event: DragEvent, day: Date) {
	if (!dragging.value && !planning.value) return
	event.preventDefault()
	dropTarget.value = day
}

function onDrop(event: DragEvent, day: Date) {
	event.preventDefault()
	const drag = dragging.value
	dragging.value = null
	dropTarget.value = null
	if (!drag) {
		onPlan(day, null)
		return
	}
	const days = diffDays(day, drag.grabbedDay)
	if (days !== 0) emit('move', drag.task, {days})
}

function onDragEnd() {
	dragging.value = null
	planning.value = null
	dropTarget.value = null
}

function onCellClick(event: MouseEvent, day: Date) {
	// Only a click on the empty part of the day creates a task.
	if (!props.canCreate || (event.target as HTMLElement).closest('a, button')) return
	emit('create', day, false)
}

// Time of a task shown in the month bars and the mobile agenda; empty for all-day tasks.
function timeOf(task: T): string {
	const range = timedRange(task)
	if (!range) return ''
	const format = (date: Date) => date.toLocaleTimeString(locale.value, {hour: '2-digit', minute: '2-digit'})
	return range.isRange && range.end.getTime() !== range.start.getTime()
		? `${format(range.start)} – ${format(range.end)}`
		: format(range.start)
}

function startMinutes(task: T): number {
	const range = timedRange(task)
	return range ? range.start.getHours() * 60 + range.start.getMinutes() : -1
}
</script>

<template>
	<section
		class="fork-calendar"
		:class="`fork-calendar--${mode}`"
		data-cy="forkCalendar"
	>
		<header class="fork-calendar__toolbar">
			<div class="fork-calendar__nav">
				<BaseButton
					class="fork-calendar__arrow"
					:aria-label="$t('fork.calendar.previous')"
					:title="$t('fork.calendar.previous')"
					data-cy="forkCalendarPrevious"
					@click="go(-1)"
				>
					<Icon icon="angle-left" />
				</BaseButton>
				<BaseButton
					class="fork-calendar__today"
					data-cy="forkCalendarToday"
					@click="goToday"
				>
					{{ $t('fork.calendar.today') }}
				</BaseButton>
				<BaseButton
					class="fork-calendar__arrow"
					:aria-label="$t('fork.calendar.next')"
					:title="$t('fork.calendar.next')"
					data-cy="forkCalendarNext"
					@click="go(1)"
				>
					<Icon icon="angle-right" />
				</BaseButton>
				<h2
					class="fork-calendar__title"
					aria-live="polite"
					data-cy="forkCalendarTitle"
				>
					{{ title }}
				</h2>
				<Loading
					v-if="loading"
					variant="small"
					class="fork-calendar__loading"
				/>
			</div>
			<div class="fork-calendar__options">
				<BaseButton
					v-if="planner && canMove"
					class="fork-calendar__planner-toggle"
					:class="{'is-active': plannerOpen}"
					:aria-expanded="plannerOpen"
					data-cy="forkPlannerToggle"
					@click="plannerOpen = !plannerOpen"
				>
					<Icon icon="list-check" />
					{{ $t('fork.planner.title') }}
					<span
						v-if="planner.overdue.length > 0"
						class="fork-calendar__planner-count"
						:title="$t('fork.planner.overdueCount', {count: planner.overdue.length}, planner.overdue.length)"
					>{{ planner.overdue.length }}</span>
				</BaseButton>
				<FancyCheckbox
					v-model="showDone"
					data-cy="forkCalendarShowDone"
				>
					{{ $t('fork.calendar.showDone') }}
				</FancyCheckbox>
				<SwitchView>
					<BaseButton
						class="switch-view-button"
						:class="{'is-active': mode === 'month'}"
						:aria-pressed="mode === 'month'"
						data-cy="forkCalendarMonth"
						@click="mode = 'month'"
					>
						{{ $t('fork.calendar.month') }}
					</BaseButton>
					<BaseButton
						class="switch-view-button"
						:class="{'is-active': mode === 'week'}"
						:aria-pressed="mode === 'week'"
						data-cy="forkCalendarWeek"
						@click="mode = 'week'"
					>
						{{ $t('fork.calendar.week') }}
					</BaseButton>
				</SwitchView>
			</div>
		</header>

		<div class="fork-calendar__body">
			<ForkCalendarPlanner
				v-if="planner && canMove && plannerOpen"
				class="fork-calendar__planner"
				:planner
				:can-drag="!isMobile"
				:color-of="taskColor"
				:project-of="projectTitle"
				:route-of="taskRoute"
				@dragStart="task => planning = task"
				@dragEnd="onDragEnd"
			/>
			<div class="fork-calendar__main">
				<!-- Mobile week: a list per day -->
				<ol
					v-if="mode === 'week' && isMobile"
					class="fork-calendar__agenda"
				>
					<li
						v-for="{day, tasks: dayTasks} in agenda"
						:key="day.toISOString()"
						class="fork-calendar__agenda-day"
						:class="{'is-today': isSameDay(day, today)}"
					>
						<div class="fork-calendar__agenda-header">
							<span>{{ dayLabel(day) }}</span>
							<ForkCalendarDayLoad
								class="fork-calendar__agenda-load"
								:tasks
								:day
							/>
							<BaseButton
								v-if="canCreate"
								class="fork-calendar__add"
								:aria-label="$t('fork.calendar.addOn', {day: dayLabel(day)})"
								@click="emit('create', day, false)"
							>
								<Icon icon="plus" />
							</BaseButton>
						</div>
						<p
							v-if="dayTasks.length === 0"
							class="fork-calendar__agenda-empty"
						>
							{{ $t('fork.calendar.noTasks') }}
						</p>
						<RouterLink
							v-for="task in dayTasks"
							:key="task.id"
							:to="taskRoute(task)"
							class="fork-calendar__event"
							:class="{'is-done': task.done}"
							:style="{'--fork-event-color': taskColor(task)}"
							data-cy="forkCalendarEvent"
						>
							<span
								v-if="timeOf(task)"
								class="fork-calendar__event-time"
							>{{ timeOf(task) }}</span>
							<span class="fork-calendar__event-title">{{ task.title }}</span>
							<span
								v-if="showProject && projectTitle(task)"
								class="fork-calendar__event-project"
							>{{ projectTitle(task) }}</span>
						</RouterLink>
					</li>
				</ol>

				<!-- Desktop week: hour grid -->
				<ForkCalendarWeek
					v-else-if="mode === 'week'"
					:days="period.days"
					:tasks
					:can-move="canMove"
					:can-create="canCreate"
					:planning
					:show-project="showProject"
					:color-of="taskColor"
					:project-of="projectTitle"
					:route-of="taskRoute"
					@move="(task, shift) => emit('move', task, shift)"
					@create="(date, timed) => emit('create', date, timed)"
					@plan="onPlan"
				/>

				<div
					v-else
					class="fork-calendar__grid"
					role="grid"
					:aria-label="title"
				>
					<div
						class="fork-calendar__weekdays"
						role="row"
					>
						<div
							v-for="name in weekdayNames"
							:key="name.long"
							class="fork-calendar__weekday"
							role="columnheader"
							:aria-label="name.long"
						>
							{{ name.short }}
						</div>
					</div>
					<div
						v-for="week in weeks"
						:key="week.days[0].toISOString()"
						class="fork-calendar__week"
						role="row"
						:style="{'--fork-calendar-lanes': week.visibleLanes}"
					>
						<div
							v-for="(day, col) in week.days"
							:key="day.toISOString()"
							class="fork-calendar__day"
							:class="{
								'is-other-month': mode === 'month' && day.getMonth() !== anchor.getMonth(),
								'is-today': isSameDay(day, today),
								'is-drop-target': dropTarget && isSameDay(day, dropTarget),
								'can-create': canCreate,
							}"
							:style="{gridColumn: col + 1}"
							role="gridcell"
							:aria-label="dayLabel(day)"
							data-cy="forkCalendarDay"
							:data-day="day.toISOString()"
							@click="onCellClick($event, day)"
							@dragover="onDragOver($event, day)"
							@dragleave="dropTarget = null"
							@drop="onDrop($event, day)"
						>
							<div class="fork-calendar__day-header">
								<span class="fork-calendar__day-number">{{ day.getDate() }}</span>
								<ForkCalendarDayLoad
									v-if="!isMobile"
									class="fork-calendar__day-load"
									:tasks
									:day
									short
								/>
								<BaseButton
									v-if="week.hidden[col] > 0"
									class="fork-calendar__more"
									data-cy="forkCalendarMore"
									:title="$t('fork.calendar.more', {count: week.hidden[col]}, week.hidden[col])"
									@click="showWeekOf(day)"
								>
									{{ isMobile || hasEstimates ? `+${week.hidden[col]}` : $t('fork.calendar.more', {count: week.hidden[col]}, week.hidden[col]) }}
								</BaseButton>
								<BaseButton
									v-if="canCreate"
									class="fork-calendar__add"
									:aria-label="$t('fork.calendar.addOn', {day: dayLabel(day)})"
									:title="$t('fork.calendar.addOn', {day: dayLabel(day)})"
									@click="emit('create', day, false)"
								>
									<Icon icon="plus" />
								</BaseButton>
							</div>
						</div>
						<RouterLink
							v-for="segment in week.segments"
							:key="segment.task.id"
							:to="taskRoute(segment.task)"
							class="fork-calendar__event fork-calendar__bar"
							:class="{
								'is-done': segment.task.done,
								'continues-before': segment.continuesBefore,
								'continues-after': segment.continuesAfter,
								'is-dragging': dragging?.task.id === segment.task.id,
							}"
							:style="{
								gridColumn: `${segment.startCol + 1} / span ${segment.span}`,
								gridRow: segment.lane + 2,
								'--fork-event-color': taskColor(segment.task),
							}"
							:draggable="canMove && !isMobile"
							:title="showProject && projectTitle(segment.task) ? `${segment.task.title} · ${projectTitle(segment.task)}` : segment.task.title"
							data-cy="forkCalendarEvent"
							@dragstart="onDragStart($event, segment, week.days)"
							@dragend="onDragEnd"
						>
							<span
								v-if="segment.span === 1 && timeOf(segment.task)"
								class="fork-calendar__event-time"
							>{{ timeOf(segment.task).split(' – ')[0] }}</span>
							<span class="fork-calendar__event-title">{{ segment.task.title }}</span>
						</RouterLink>
					</div>
				</div>
			</div>
		</div>
		<p class="fork-calendar__hint help">
			{{ canMove && !isMobile ? $t(mode === 'week' ? 'fork.calendar.hintMoveWeek' : 'fork.calendar.hintMove') : '' }}
		</p>
	</section>
</template>

<style lang="scss" scoped>
.fork-calendar {
	--fork-calendar-border: var(--grey-200);
	background: var(--white);
	border-radius: var(--fork-radius-lg, $radius-large);
	box-shadow: var(--shadow-sm);
	padding: 1rem;
}

.fork-calendar__toolbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: .75rem;
	margin-block-end: 1rem;
}

.fork-calendar__nav,
.fork-calendar__options {
	display: flex;
	align-items: center;
	gap: .5rem;
}

.fork-calendar__options :deep(.fancy-checkbox) {
	margin: 0;
}

.fork-calendar__arrow,
.fork-calendar__today {
	border: 1px solid var(--grey-200);
	border-radius: $radius;
	padding: .25rem .6rem;
	font-size: .875rem;
	color: var(--text);

	&:hover {
		background: var(--grey-100);
	}
}

.fork-calendar__planner-toggle {
	display: inline-flex;
	align-items: center;
	gap: .4rem;
	padding: .25rem .6rem;
	border: 1px solid var(--grey-200);
	border-radius: $radius;
	font-size: .875rem;
	color: var(--text);
	white-space: nowrap;

	&:hover {
		background: var(--grey-100);
	}

	&.is-active {
		border-color: var(--primary);
		color: var(--primary);
	}
}

.fork-calendar__planner-count {
	min-inline-size: 1.25rem;
	padding-inline: .3rem;
	border-radius: 999px;
	background: var(--danger);
	color: var(--white);
	font-size: .7rem;
	font-weight: 600;
	line-height: 1.25rem;
	text-align: center;
}

.fork-calendar__body {
	display: flex;
	gap: 1rem;
}

.fork-calendar__main {
	flex: 1;
	min-inline-size: 0;
}

.fork-calendar__planner {
	flex: 0 0 16rem;
}

@media screen and (max-width: $desktop) {
	.fork-calendar__body {
		flex-direction: column;
	}

	.fork-calendar__planner {
		flex-basis: auto;
	}
}

.fork-calendar__title {
	margin: 0 0 0 .5rem;
	font-size: 1.15rem;
	font-weight: 600;

	&::first-letter {
		text-transform: uppercase;
	}
}

.fork-calendar__loading {
	inline-size: 1.25rem;
}

.fork-calendar__grid {
	border: 1px solid var(--fork-calendar-border);
	border-radius: $radius;
	overflow: hidden;
}

.fork-calendar__weekdays,
.fork-calendar__week {
	display: grid;
	grid-template-columns: repeat(7, minmax(0, 1fr));
}

.fork-calendar__weekday {
	padding: .4rem .5rem;
	font-size: .75rem;
	font-weight: 600;
	text-transform: uppercase;
	color: var(--grey-500);
	background: var(--grey-50);
	border-block-end: 1px solid var(--fork-calendar-border);
}

.fork-calendar__week {
	grid-template-rows: 1.9rem repeat(var(--fork-calendar-lanes), 1.6rem) minmax(.5rem, 1fr);
	row-gap: 2px;
	min-block-size: 6.5rem;

	& + & {
		border-block-start: 1px solid var(--fork-calendar-border);
	}
}

.fork-calendar--week .fork-calendar__week {
	min-block-size: 24rem;
}

.fork-calendar__day {
	grid-row: 1 / -1;
	min-inline-size: 0;
	padding: .25rem .35rem;

	&:not(:first-child) {
		border-inline-start: 1px solid var(--fork-calendar-border);
	}

	&.can-create {
		cursor: pointer;
	}

	&.is-other-month {
		background: var(--grey-50);

		.fork-calendar__day-number {
			color: var(--grey-400);
		}
	}

	&.is-today .fork-calendar__day-number {
		background: var(--primary);
		color: var(--white);
	}

	&.is-drop-target {
		background: hsla(var(--primary-hsl, 224deg, 76%, 48%), .08);
		outline: 2px dashed var(--primary);
		outline-offset: -2px;
	}

	&:hover .fork-calendar__add,
	&:focus-within .fork-calendar__add {
		opacity: 1;
	}
}

.fork-calendar__day-header {
	position: relative;
	display: flex;
	align-items: center;
	gap: .25rem;
	min-inline-size: 0;
	overflow: hidden;

	// Over the header rather than beside it: the hidden button would squeeze the load of the day.
	@media (hover: hover) {
		.fork-calendar__add {
			position: absolute;
			inset-inline-end: 0;
			background: var(--grey-100);
		}
	}
}

.fork-calendar__day-number {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-inline-size: 1.5rem;
	block-size: 1.5rem;
	padding-inline: .25rem;
	border-radius: 999px;
	font-size: .8rem;
	font-weight: 600;
	color: var(--text);
}

.fork-calendar__more {
	font-size: .7rem;
	color: var(--primary);
	white-space: nowrap;
}

.fork-calendar__add {
	margin-inline-start: auto;
	opacity: 0;
	inline-size: 1.4rem;
	block-size: 1.4rem;
	border-radius: $radius;
	color: var(--grey-500);
	font-size: .75rem;

	&:hover,
	&:focus-visible {
		opacity: 1;
		background: var(--grey-100);
		color: var(--primary);
	}

	@media (hover: none) {
		opacity: 1;
	}
}

.fork-calendar__event {
	position: relative;
	z-index: 1;
	display: flex;
	align-items: center;
	gap: .35rem;
	min-inline-size: 0;
	padding: 0 .45rem;
	border-inline-start: 3px solid var(--fork-event-color);
	border-radius: 4px;
	background: color-mix(in srgb, var(--fork-event-color) 16%, var(--white));
	color: var(--text);
	font-size: .78rem;
	line-height: 1.6rem;
	cursor: pointer;

	&:hover {
		background: color-mix(in srgb, var(--fork-event-color) 26%, var(--white));
		color: var(--text);
	}

	&.is-done .fork-calendar__event-title {
		text-decoration: line-through;
		opacity: .6;
	}

	&.is-dragging {
		opacity: .5;
	}
}

.fork-calendar__bar {
	margin-inline: 3px;

	&.continues-before {
		margin-inline-start: 0;
		border-start-start-radius: 0;
		border-end-start-radius: 0;
		border-inline-start-style: dashed;
	}

	&.continues-after {
		margin-inline-end: 0;
		border-start-end-radius: 0;
		border-end-end-radius: 0;
	}
}

.fork-calendar__event-title {
	overflow: hidden;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.fork-calendar__event-time {
	flex-shrink: 0;
	font-size: .7rem;
	font-weight: 600;
	color: var(--grey-600);
}

.fork-calendar__event-project {
	margin-inline-start: auto;
	font-size: .7rem;
	color: var(--grey-500);
	white-space: nowrap;
}

.fork-calendar__agenda {
	list-style: none;
	margin: 0;
	display: flex;
	flex-direction: column;
	gap: .75rem;
}

.fork-calendar__agenda-day {
	display: flex;
	flex-direction: column;
	gap: .3rem;

	&.is-today .fork-calendar__agenda-header {
		color: var(--primary);
	}

	.fork-calendar__event {
		line-height: 2rem;
		font-size: .875rem;
	}

	.fork-calendar__add {
		opacity: 1;
	}
}

.fork-calendar__agenda-header {
	display: flex;
	align-items: center;
	font-size: .8rem;
	font-weight: 600;
	color: var(--grey-600);

	> span::first-letter {
		text-transform: uppercase;
	}
}

.fork-calendar__day-load {
	flex-shrink: 0;
}

.fork-calendar__agenda-load {
	margin-inline: auto .5rem;
}

.fork-calendar__agenda-empty {
	margin: 0;
	font-size: .8rem;
	color: var(--grey-400);
}

.fork-calendar__hint {
	margin-block-start: .5rem;
	min-block-size: 1em;
}

@media screen and (max-width: $tablet) {
	.fork-calendar {
		padding: .75rem .5rem;
	}

	.fork-calendar__options {
		flex-wrap: wrap;
	}

	.fork-calendar__week {
		grid-template-rows: 1.7rem repeat(var(--fork-calendar-lanes), 1.2rem) minmax(.25rem, 1fr);
		min-block-size: 4.5rem;
	}

	.fork-calendar__day {
		padding: .15rem;
	}

	.fork-calendar__bar {
		font-size: .65rem;
		line-height: 1.2rem;
		padding-inline: .2rem;
		margin-inline: 1px;
		border-inline-start-width: 2px;
	}

	.fork-calendar__add {
		display: none;
	}

	.fork-calendar__bar .fork-calendar__event-time {
		display: none;
	}
}

@media (prefers-reduced-motion: no-preference) {
	.fork-calendar__event {
		transition: background-color 120ms ease, opacity 120ms ease;
	}
}
</style>
