<script setup lang="ts" generic="T extends CalendarTask & {id: number, title: string, done: boolean}">
// Fork: week of the calendar with hours (feedback on ticket #47). Tasks with a time of day are
// blocks on an hour grid; tasks over several days, or without a time, stay in the all-day band.
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch} from 'vue'
import {useI18n} from 'vue-i18n'
import type {RouteLocationRaw} from 'vue-router'

import ForkCalendarDayLoad from '@/components/fork/ForkCalendarDayLoad.vue'

import {useForkEstimates} from '@/composables/useForkEstimates'
import {isSameDay} from '@/helpers/time/dateMath'
import {
	atMinutes,
	diffDays,
	isAllDay,
	layoutDay,
	layoutWeek,
	snapMinutes,
	type CalendarShift,
	type CalendarTask,
	type TimedBlock,
	type WeekSegment,
} from '@/helpers/forkCalendar'
import {plannedMinutes, takesTime} from '@/helpers/forkPlanner'

const props = defineProps<{
	days: Date[]
	tasks: readonly T[]
	canMove: boolean
	canCreate: boolean
	/** A task being dragged from the planning panel. */
	planning: CalendarTask | null
	showProject: boolean
	colorOf: (task: T) => string
	projectOf: (task: T) => string
	routeOf: (task: T) => RouteLocationRaw
}>()

const emit = defineEmits<{
	/** Move every date of the task by whole days, or by an exact amount of time. */
	move: [task: T, shift: CalendarShift]
	/** Create a task on this day, at this time when timed is true. */
	create: [date: Date, timed: boolean]
	/** The task of the planning panel was dropped on a day, at a time unless minutes is null. */
	plan: [day: Date, minutes: number | null]
}>()

const {locale, t} = useI18n({useScope: 'global'})
const {estimates} = useForkEstimates()

const HOUR_PX = 48
const PX_PER_MINUTE = HOUR_PX / 60
const hours = Array.from({length: 24}, (_, hour) => hour)

const now = ref(new Date())
const timer = setInterval(() => now.value = new Date(), 60 * 1000)
onBeforeUnmount(() => clearInterval(timer))

const allDaySegments = computed(() => layoutWeek(props.tasks.filter(task => isAllDay(task)), props.days[0]))
const allDayLanes = computed(() => allDaySegments.value.reduce((max, s) => Math.max(max, s.lane + 1), 0))
const columns = computed(() => props.days.map(day => ({day, blocks: layoutDay(props.tasks, day)})))

function hourLabel(hour: number) {
	return new Date(2000, 0, 1, hour).toLocaleTimeString(locale.value, {hour: '2-digit', minute: '2-digit'})
}

function timeLabel(date: Date) {
	return date.toLocaleTimeString(locale.value, {hour: '2-digit', minute: '2-digit'})
}

function blockTime(block: TimedBlock<T>) {
	if (!block.isRange) return timeLabel(block.start)
	return `${timeLabel(atMinutes(block.start, block.top))} – ${timeLabel(atMinutes(block.start, block.bottom % (24 * 60)))}`
}

function dayLabel(day: Date) {
	return day.toLocaleDateString(locale.value, {weekday: 'long', day: 'numeric', month: 'long'})
}

function blockTitle(block: TimedBlock<T>) {
	const project = props.showProject ? props.projectOf(block.task) : ''
	return [blockTime(block), block.task.title, project].filter(Boolean).join(' · ')
}

// Scroll to the morning, or to the first task of the week if it is earlier.
const scroller = useTemplateRef<HTMLElement>('scroller')
function scrollToStart() {
	const first = Math.min(8 * 60, ...columns.value.flatMap(column => column.blocks.map(block => block.top)))
	if (scroller.value) scroller.value.scrollTop = Math.max(0, first - 30) * PX_PER_MINUTE
}
onMounted(() => nextTick(scrollToStart))
// Once per week shown: when its tasks arrive after the first render, scroll again so that an
// early task is in view.
let scrolledWeek: number | null = null
watch(() => [props.days[0]?.getTime(), props.tasks.length] as const, ([week, count]) => {
	if (week === undefined || scrolledWeek === week) return
	if (count > 0) scrolledWeek = week
	nextTick(scrollToStart)
})

// Drag and drop. A timed block moves to the time under the pointer (15 minute steps), keeping
// the point where it was grabbed; the all-day band and all-day bars move by whole days.
type Drag =
	| {kind: 'timed', task: T, start: Date, grabMinutes: number, length: number}
	| {kind: 'allDay', task: T, grabbedDay: Date}
const dragging = shallowRef<Drag | null>(null)
const preview = ref<{day: Date, minutes: number, length: number} | null>(null)
const allDayTarget = ref<Date | null>(null)

function onBlockDragStart(event: DragEvent, block: TimedBlock<T>) {
	if (!props.canMove || !event.dataTransfer) return
	dragging.value = {
		kind: 'timed',
		task: block.task,
		start: block.start,
		grabMinutes: (event.clientY - (event.currentTarget as HTMLElement).getBoundingClientRect().top) / PX_PER_MINUTE,
		length: block.bottom - block.top,
	}
	event.dataTransfer.effectAllowed = 'move'
	event.dataTransfer.setData('text/plain', String(block.task.id))
}

function onBarDragStart(event: DragEvent, segment: WeekSegment<T>) {
	if (!props.canMove || !event.dataTransfer) return
	const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
	const col = Math.min(segment.span - 1, Math.max(0, Math.floor((event.clientX - rect.left) / ((rect.width || 1) / segment.span))))
	dragging.value = {kind: 'allDay', task: segment.task, grabbedDay: props.days[segment.startCol + col]}
	event.dataTransfer.effectAllowed = 'move'
	event.dataTransfer.setData('text/plain', String(segment.task.id))
}

function pointerMinutes(event: MouseEvent | DragEvent, column: HTMLElement) {
	return (event.clientY - column.getBoundingClientRect().top) / PX_PER_MINUTE
}

function onPlanDragOver(event: DragEvent, day: Date, task: CalendarTask) {
	event.preventDefault()
	if (!takesTime(task)) {
		allDayTarget.value = day
		return
	}
	const minutes = snapMinutes(pointerMinutes(event, event.currentTarget as HTMLElement))
	preview.value = {
		day,
		minutes,
		length: Math.min(plannedMinutes(task, estimates.value[task.id ?? 0]), 24 * 60 - minutes),
	}
}

function onColumnDragOver(event: DragEvent, day: Date) {
	const drag = dragging.value
	if (!drag) {
		if (props.planning) onPlanDragOver(event, day, props.planning)
		return
	}
	event.preventDefault()
	if (drag.kind === 'allDay') {
		allDayTarget.value = day
		return
	}
	const minutes = snapMinutes(pointerMinutes(event, event.currentTarget as HTMLElement) - drag.grabMinutes)
	preview.value = {day, minutes, length: drag.length}
}

function onColumnDrop(event: DragEvent, day: Date) {
	event.preventDefault()
	const drag = dragging.value
	const target = preview.value
	endDrag()
	if (!drag) {
		if (props.planning) emit('plan', day, target?.minutes ?? null)
		return
	}
	if (drag.kind === 'allDay') {
		const days = diffDays(day, drag.grabbedDay)
		if (days !== 0) emit('move', drag.task, {days})
		return
	}
	if (!target) return
	const ms = atMinutes(target.day, target.minutes).getTime() - drag.start.getTime()
	if (ms !== 0) emit('move', drag.task, {ms})
}

function onAllDayDragOver(event: DragEvent, day: Date) {
	if (!dragging.value && !props.planning) return
	event.preventDefault()
	preview.value = null
	allDayTarget.value = day
}

function onAllDayDrop(event: DragEvent, day: Date) {
	event.preventDefault()
	const drag = dragging.value
	endDrag()
	if (!drag) {
		if (props.planning) emit('plan', day, null)
		return
	}
	const from = drag.kind === 'allDay' ? drag.grabbedDay : drag.start
	const days = diffDays(day, from)
	if (days !== 0) emit('move', drag.task, {days})
}

function endDrag() {
	dragging.value = null
	preview.value = null
	allDayTarget.value = null
}

// Dropped elsewhere: the panel ends the drag, not this grid.
watch(() => props.planning, task => {
	if (!task) endDrag()
})

function onColumnClick(event: MouseEvent, day: Date) {
	if (!props.canCreate || (event.target as HTMLElement).closest('a, button')) return
	const minutes = Math.min(23 * 60 + 30, Math.floor(pointerMinutes(event, event.currentTarget as HTMLElement) / 30) * 30)
	emit('create', atMinutes(day, minutes), true)
}

function onAllDayClick(event: MouseEvent, day: Date) {
	if (!props.canCreate || (event.target as HTMLElement).closest('a, button')) return
	emit('create', day, false)
}

const nowTop = computed(() => (now.value.getHours() * 60 + now.value.getMinutes()) * PX_PER_MINUTE)
</script>

<template>
	<div
		ref="scroller"
		class="fork-week"
		:style="{'--fork-week-hour': `${HOUR_PX}px`}"
		data-cy="forkCalendarWeekGrid"
	>
		<div class="fork-week__sticky">
			<div class="fork-week__head">
				<div class="fork-week__gutter" />
				<div
					v-for="day in days"
					:key="day.toISOString()"
					class="fork-week__day-head"
					:class="{'is-today': isSameDay(day, now)}"
					role="columnheader"
					:aria-label="dayLabel(day)"
				>
					<span class="fork-week__weekday">{{ day.toLocaleDateString(locale, {weekday: 'short'}) }}</span>
					<span class="fork-week__number">{{ day.getDate() }}</span>
					<ForkCalendarDayLoad
						class="fork-week__load"
						:tasks
						:day
						short
					/>
				</div>
			</div>

			<div
				class="fork-week__allday"
				:style="{'--fork-week-lanes': Math.max(1, allDayLanes)}"
			>
				<div class="fork-week__gutter fork-week__allday-label">
					{{ t('fork.calendar.allDay') }}
				</div>
				<div class="fork-week__allday-grid">
					<div
						v-for="(day, col) in days"
						:key="day.toISOString()"
						class="fork-week__allday-cell"
						:class="{
							'is-drop-target': allDayTarget && isSameDay(day, allDayTarget),
							'can-create': canCreate,
						}"
						:style="{gridColumn: col + 1}"
						data-cy="forkCalendarAllDay"
						:data-day="day.toISOString()"
						@click="onAllDayClick($event, day)"
						@dragover="onAllDayDragOver($event, day)"
						@dragleave="allDayTarget = null"
						@drop="onAllDayDrop($event, day)"
					/>
					<RouterLink
						v-for="segment in allDaySegments"
						:key="segment.task.id"
						:to="routeOf(segment.task)"
						class="fork-week__bar"
						:class="{
							'is-done': segment.task.done,
							'continues-before': segment.continuesBefore,
							'continues-after': segment.continuesAfter,
							'is-dragging': dragging?.task.id === segment.task.id,
						}"
						:style="{
							gridColumn: `${segment.startCol + 1} / span ${segment.span}`,
							gridRow: segment.lane + 1,
							'--fork-event-color': colorOf(segment.task),
						}"
						:draggable="canMove"
						:title="showProject && projectOf(segment.task) ? `${segment.task.title} · ${projectOf(segment.task)}` : segment.task.title"
						data-cy="forkCalendarEvent"
						@dragstart="onBarDragStart($event, segment)"
						@dragend="endDrag"
					>
						<span class="fork-week__bar-title">{{ segment.task.title }}</span>
					</RouterLink>
				</div>
			</div>
		</div>
		<div class="fork-week__body">
			<div class="fork-week__gutter fork-week__hours">
				<span
					v-for="hour in hours"
					:key="hour"
					class="fork-week__hour"
					:style="{insetBlockStart: `${hour * HOUR_PX}px`}"
				>{{ hour === 0 ? '' : hourLabel(hour) }}</span>
			</div>
			<div
				v-for="{day, blocks} in columns"
				:key="day.toISOString()"
				class="fork-week__column"
				:class="{'is-today': isSameDay(day, now), 'can-create': canCreate}"
				role="gridcell"
				:aria-label="dayLabel(day)"
				data-cy="forkCalendarColumn"
				:data-day="day.toISOString()"
				@click="onColumnClick($event, day)"
				@dragover="onColumnDragOver($event, day)"
				@drop="onColumnDrop($event, day)"
			>
				<RouterLink
					v-for="block in blocks"
					:key="block.task.id"
					:to="routeOf(block.task)"
					class="fork-week__block"
					:class="{
						'is-done': block.task.done,
						'is-short': block.bottom - block.top < 45,
						'is-dragging': dragging?.task.id === block.task.id,
					}"
					:style="{
						insetBlockStart: `${block.top * PX_PER_MINUTE}px`,
						blockSize: `${(block.bottom - block.top) * PX_PER_MINUTE}px`,
						insetInlineStart: `calc(${block.col} * 100% / ${block.cols})`,
						inlineSize: `calc(100% / ${block.cols})`,
						'--fork-event-color': colorOf(block.task),
					}"
					:draggable="canMove"
					:title="blockTitle(block)"
					data-cy="forkCalendarBlock"
					@dragstart="onBlockDragStart($event, block)"
					@dragend="endDrag"
				>
					<span class="fork-week__block-time">{{ blockTime(block) }}</span>
					<span class="fork-week__block-title">{{ block.task.title }}</span>
					<span
						v-if="showProject && projectOf(block.task) && block.bottom - block.top >= 75"
						class="fork-week__block-project"
					>{{ projectOf(block.task) }}</span>
				</RouterLink>
				<div
					v-if="preview && isSameDay(preview.day, day)"
					class="fork-week__preview"
					:style="{
						insetBlockStart: `${preview.minutes * PX_PER_MINUTE}px`,
						blockSize: `${preview.length * PX_PER_MINUTE}px`,
					}"
					data-cy="forkCalendarDropPreview"
				>
					{{ timeLabel(atMinutes(day, preview.minutes)) }}
				</div>
				<div
					v-if="isSameDay(day, now)"
					class="fork-week__now"
					:style="{insetBlockStart: `${nowTop}px`}"
					aria-hidden="true"
				/>
			</div>
		</div>
	</div>
</template>

<style lang="scss" scoped>
.fork-week {
	--fork-week-gutter: 3.5rem;
	max-block-size: min(70vh, calc(var(--fork-week-hour) * 15));
	overflow-y: auto;
	border: 1px solid var(--fork-calendar-border, var(--grey-200));
	border-radius: $radius;
}

.fork-week__sticky {
	position: sticky;
	inset-block-start: 0;
	z-index: 5;
	background: var(--white);
	box-shadow: 0 1px 0 var(--fork-calendar-border, var(--grey-200));
}

.fork-week__head,
.fork-week__allday,
.fork-week__body {
	display: grid;
	grid-template-columns: var(--fork-week-gutter) repeat(7, minmax(0, 1fr));
}

.fork-week__head {
	background: var(--grey-50);
	border-block-end: 1px solid var(--fork-calendar-border, var(--grey-200));
}

.fork-week__day-head {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	align-content: flex-start;
	justify-content: center;
	gap: 0 .35rem;
	min-inline-size: 0;
	padding: .4rem .25rem;
	border-inline-start: 1px solid var(--fork-calendar-border, var(--grey-200));

	&.is-today .fork-week__number {
		background: var(--primary);
		color: var(--white);
	}
}

.fork-week__load {
	flex-basis: 100%;
	text-align: center;
}

.fork-week__weekday {
	font-size: .75rem;
	font-weight: 600;
	text-transform: uppercase;
	color: var(--grey-500);
}

.fork-week__number {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-inline-size: 1.6rem;
	block-size: 1.6rem;
	padding-inline: .25rem;
	border-radius: 999px;
	font-weight: 600;
}

.fork-week__allday {
	border-block-end: 1px solid var(--fork-calendar-border, var(--grey-200));
}

.fork-week__allday-label {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	padding-inline-end: .4rem;
	font-size: .7rem;
	color: var(--grey-500);
}

.fork-week__allday-grid {
	grid-column: 2 / -1;
	display: grid;
	grid-template-columns: repeat(7, minmax(0, 1fr));
	grid-template-rows: repeat(var(--fork-week-lanes), 1.6rem);
	row-gap: 2px;
	padding-block: 3px;
	min-block-size: 2rem;
}

.fork-week__allday-cell {
	grid-row: 1 / -1;
	border-inline-start: 1px solid var(--fork-calendar-border, var(--grey-200));
	margin-block: -3px;

	&.can-create {
		cursor: pointer;
	}

	&.is-drop-target {
		background: hsla(var(--primary-hsl, 224deg, 76%, 48%), .08);
		outline: 2px dashed var(--primary);
		outline-offset: -2px;
	}
}

.fork-week__bar {
	position: relative;
	z-index: 1;
	display: flex;
	align-items: center;
	min-inline-size: 0;
	margin-inline: 3px;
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

	&.is-done .fork-week__bar-title {
		text-decoration: line-through;
		opacity: .6;
	}

	&.is-dragging {
		opacity: .5;
	}
}

.fork-week__bar-title {
	overflow: hidden;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.fork-week__body {
	position: relative;
	block-size: calc(var(--fork-week-hour) * 24);
}

.fork-week__hours {
	position: relative;
}

.fork-week__hour {
	position: absolute;
	inset-inline-end: .4rem;
	transform: translateY(-50%);
	font-size: .7rem;
	color: var(--grey-500);
	white-space: nowrap;
}

.fork-week__column {
	position: relative;
	border-inline-start: 1px solid var(--fork-calendar-border, var(--grey-200));
	background-image:
		linear-gradient(var(--fork-calendar-border, var(--grey-200)) 1px, transparent 1px),
		linear-gradient(var(--grey-100) 1px, transparent 1px);
	background-size: 100% var(--fork-week-hour), 100% calc(var(--fork-week-hour) / 2);
	background-position: 0 0, 0 calc(var(--fork-week-hour) / 2);

	&.can-create {
		cursor: pointer;
	}

	&.is-today {
		background-color: hsla(var(--primary-hsl, 224deg, 76%, 48%), .04);
	}
}

.fork-week__block {
	position: absolute;
	z-index: 1;
	display: flex;
	flex-direction: column;
	overflow: hidden;
	padding: .15rem .35rem;
	border: 1px solid var(--white);
	border-inline-start: 3px solid var(--fork-event-color);
	border-radius: 4px;
	background: color-mix(in srgb, var(--fork-event-color) 18%, var(--white));
	color: var(--text);
	font-size: .75rem;
	line-height: 1.2;
	cursor: pointer;

	&:hover {
		z-index: 2;
		background: color-mix(in srgb, var(--fork-event-color) 28%, var(--white));
		color: var(--text);
	}

	&.is-short {
		flex-direction: row;
		align-items: center;
		gap: .3rem;
	}

	&.is-done .fork-week__block-title {
		text-decoration: line-through;
		opacity: .6;
	}

	&.is-dragging {
		opacity: .5;
	}
}

.fork-week__block-time {
	flex-shrink: 0;
	font-size: .68rem;
	font-weight: 600;
	color: var(--grey-600);
	white-space: nowrap;
}

.fork-week__block-title {
	overflow: hidden;
	font-weight: 500;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.fork-week__block-project {
	font-size: .68rem;
	color: var(--grey-500);
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

.fork-week__preview {
	position: absolute;
	inset-inline: 2px;
	z-index: 3;
	padding: .1rem .35rem;
	border: 2px dashed var(--primary);
	border-radius: 4px;
	background: hsla(var(--primary-hsl, 224deg, 76%, 48%), .1);
	font-size: .7rem;
	font-weight: 600;
	color: var(--primary);
	pointer-events: none;
}

.fork-week__now {
	position: absolute;
	inset-inline: 0;
	z-index: 4;
	block-size: 2px;
	background: var(--danger);
	pointer-events: none;

	&::before {
		content: '';
		position: absolute;
		inset-inline-start: -4px;
		inset-block-start: -3px;
		inline-size: 8px;
		block-size: 8px;
		border-radius: 50%;
		background: var(--danger);
	}
}
</style>
