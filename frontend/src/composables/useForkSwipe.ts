import {computed, onScopeDispose, ref, toValue, watchEffect, type MaybeRefOrGetter} from 'vue'
import {useEventListener, usePreferredReducedMotion, useTimeoutFn} from '@vueuse/core'

import {
	isHorizontalSwipe,
	rowOffset,
	startsAtScreenEdge,
	swipeSide,
	triggerDistance,
	type SwipeSide,
} from '@/helpers/forkSwipe'

const SETTLE_MS = 200

type Touch = {
	id: number
	x: number
	y: number
	trigger: number
	rtl: boolean
	swiping: boolean
}

/** Fork: swiping a row sideways with a finger (ticket #78). Mouse and pen are left alone. */
export function useForkSwipe(
	row: MaybeRefOrGetter<HTMLElement | null>,
	enabled: MaybeRefOrGetter<boolean>,
	onSwipe: (side: SwipeSide) => void,
) {
	const target = computed(() => toValue(enabled) ? toValue(row) : null)
	const reducedMotion = usePreferredReducedMotion()

	/** The action under the row, null while it is at rest. */
	const side = ref<SwipeSide | null>(null)
	/** Releasing now runs the action. */
	const armed = ref(false)
	const rowHeight = ref(0)
	let touch: Touch | null = null

	// Vertical scrolling stays with the browser, which cancels the pointer when it starts.
	watchEffect(onCleanup => {
		const el = target.value
		if (!el) return
		el.style.touchAction = 'pan-y pinch-zoom'
		onCleanup(() => {
			el.style.touchAction = ''
		})
	}, {flush: 'post'})

	function clear() {
		const el = toValue(row)
		if (el) {
			el.style.transform = ''
			el.style.transition = ''
			el.style.background = ''
		}
		side.value = null
		armed.value = false
	}
	const {start: clearLater, stop: keep} = useTimeoutFn(clear, SETTLE_MS, {immediate: false})

	function settle() {
		touch = null
		const el = toValue(row)
		if (!el || side.value === null || reducedMotion.value === 'reduce') {
			clear()
			return
		}
		el.style.transition = `transform ${SETTLE_MS}ms ease-out`
		el.style.transform = 'translateX(0)'
		clearLater()
	}

	useEventListener(target, 'pointerdown', (event: PointerEvent) => {
		const el = target.value
		if (!el || event.pointerType !== 'touch') return
		// A second finger is a pinch.
		if (!event.isPrimary) {
			if (touch) settle()
			return
		}
		if (startsAtScreenEdge(event.clientX, window.innerWidth)
			|| (event.target instanceof Element && event.target.closest('.handle'))) {
			return
		}
		touch = {
			id: event.pointerId,
			x: event.clientX,
			y: event.clientY,
			trigger: triggerDistance(el.offsetWidth),
			rtl: getComputedStyle(el).direction === 'rtl',
			swiping: false,
		}
	})

	useEventListener(target, 'pointermove', (event: PointerEvent) => {
		const el = target.value
		if (!el || !touch || event.pointerId !== touch.id) return
		const dx = event.clientX - touch.x
		if (!touch.swiping) {
			const horizontal = isHorizontalSwipe(dx, event.clientY - touch.y)
			if (horizontal === false) touch = null
			if (!horizontal || !touch) return
			touch.swiping = true
			keep()
			rowHeight.value = el.offsetHeight
			el.style.transition = 'none'
			el.style.background = 'var(--white)'
			el.setPointerCapture(event.pointerId)
		}
		const wasArmed = armed.value
		side.value = swipeSide(dx, touch.rtl)
		armed.value = Math.abs(dx) >= touch.trigger
		if (armed.value && !wasArmed) navigator.vibrate?.(10)
		el.style.transform = `translateX(${rowOffset(dx, touch.trigger)}px)`
	})

	useEventListener(target, 'pointerup', (event: PointerEvent) => {
		if (!touch || event.pointerId !== touch.id) return
		const action = touch.swiping && armed.value ? side.value : null
		settle()
		if (action) onSwipe(action)
	})

	useEventListener(target, 'pointercancel', (event: PointerEvent) => {
		if (touch && event.pointerId === touch.id) settle()
	})

	onScopeDispose(clear)

	return {
		side,
		armed,
		rowHeight,
	}
}
