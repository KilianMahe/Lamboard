import {diffDays, parseTaskDate, shiftTaskDates, type CalendarTask} from '@/helpers/forkCalendar'
import {deadline, planDates, type TaskDates} from '@/helpers/forkPlanner'

// Fork: swipe gestures on the task rows (ticket #78). Pure helpers.

export type SwipeSide = 'done' | 'postpone'

/** Movement before a touch counts as a swipe, or as a scroll, in px. */
const SLOP = 10

/** Phones go back one page when a swipe starts at the edge of the screen. */
const SCREEN_EDGE = 20

const MAX_TRIGGER = 110

/** Whether a touch is a horizontal swipe: null while it is too short to tell. */
export function isHorizontalSwipe(dx: number, dy: number): boolean | null {
	if (Math.hypot(dx, dy) < SLOP) return null
	return Math.abs(dx) > Math.abs(dy) * 1.2
}

export function startsAtScreenEdge(x: number, screenWidth: number): boolean {
	return x < SCREEN_EDGE || x > screenWidth - SCREEN_EDGE
}

/** Towards the end of the line completes the task, towards its start postpones it. */
export function swipeSide(dx: number, rtl: boolean): SwipeSide {
	return (rtl ? -dx : dx) > 0 ? 'done' : 'postpone'
}

/** Distance from which releasing the row runs the action. */
export function triggerDistance(rowWidth: number): number {
	return Math.min(MAX_TRIGGER, rowWidth * .3)
}

/** Follows the finger up to the trigger, then resists. */
export function rowOffset(dx: number, trigger: number): number {
	const beyond = Math.abs(dx) - trigger
	return beyond <= 0 ? dx : Math.sign(dx) * (trigger + beyond * .4)
}

/**
 * The dates of a task whose deadline moves to a day. Its other dates move along and it keeps its
 * time; a task without any date is due that day.
 */
export function postponeDates(task: CalendarTask, day: Date, defaultDueMinutes: number): TaskDates {
	const from = deadline(task) ?? parseTaskDate(task.start_date)
	return from
		? shiftTaskDates(task, diffDays(day, from))
		: planDates(task, day, null, defaultDueMinutes)
}
