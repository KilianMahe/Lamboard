// Fork: whether the user is holding the pointer down, so possibly dragging something.
import {readonly, ref} from 'vue'
import {useEventListener, useTimeoutFn} from '@vueuse/core'

export function useForkPointerHeld() {
	const held = ref(false)
	let nativeDrag = false

	const options = {
		capture: true,
		passive: true,
	}
	// One tick later, once the handlers of the drop have started saving it.
	const {start: release, stop: keep} = useTimeoutFn(() => {
		nativeDrag = false
		held.value = false
	}, 0, {immediate: false})
	const hold = () => {
		keep()
		held.value = true
	}

	useEventListener(window, 'pointerdown', () => {
		nativeDrag = false
		hold()
	}, options)
	useEventListener(window, 'dragstart', () => {
		nativeDrag = true
		hold()
	}, options)
	useEventListener(window, ['pointerup', 'dragend', 'drop'], () => release(), options)
	// Browsers cancel the pointer when a native drag takes over, before or after dragstart.
	useEventListener(window, 'pointercancel', () => {
		if (!nativeDrag) release()
	}, options)
	// The release is lost when it happens outside the window or over a context menu.
	useEventListener(window, 'pointermove', event => {
		if (held.value && event.buttons === 0) release()
	}, options)

	return readonly(held)
}
