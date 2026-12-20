import {ref} from 'vue'
import {useEventListener} from '@vueuse/core'

// Scrolls shorter than this are ignored, to avoid flicker on small movements.
const DELTA = 8
// Near the top of a scroller the element always stays visible.
const TOP_ZONE = 48

function scrollTopOf(target: EventTarget | null): number | null {
	if (target === document || target === window || target === document.documentElement || target === document.body) {
		return window.scrollY || document.documentElement.scrollTop
	}
	if (target instanceof Element) {
		return target.scrollTop
	}
	return null
}

/**
 * Returns `hidden`, true after the user scrolls down and false again as soon as they
 * scroll up. Listens to the page and to every inner scroller (capture phase), so it also
 * reacts inside scrollable columns such as kanban buckets. Horizontal scrolling is ignored.
 */
export function useHideOnScroll() {
	const hidden = ref(false)
	const lastTop = new WeakMap<object, number>()
	lastTop.set(document, window.scrollY || document.documentElement.scrollTop)

	function onScroll(event: Event) {
		const target = event.target === document.documentElement || event.target === document.body
			? document
			: event.target
		const top = scrollTopOf(target)
		if (top === null || target === null) {
			return
		}

		const previous = lastTop.get(target)
		if (previous === undefined) {
			// First event from this scroller: the direction is not known yet.
			lastTop.set(target, top)
			return
		}

		const delta = top - previous
		if (Math.abs(delta) < DELTA) {
			return
		}
		lastTop.set(target, top)

		if (top <= TOP_ZONE || delta < 0) {
			hidden.value = false
		} else {
			hidden.value = true
		}
	}

	useEventListener(document, 'scroll', onScroll, {capture: true, passive: true})

	function show() {
		hidden.value = false
	}

	return {hidden, show}
}
