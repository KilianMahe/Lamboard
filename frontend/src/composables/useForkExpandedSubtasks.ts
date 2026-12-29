import {createSharedComposable, useLocalStorage} from '@vueuse/core'

// Cards unmount when they change column or leave the board, so the state lives outside of them.
const useExpandedIds = createSharedComposable(() => useLocalStorage<number[]>('forkExpandedSubtasks', []))

/** Fork: the kanban cards whose subtasks are unfolded, remembered on this device (ticket #76). */
export function useForkExpandedSubtasks() {
	const ids = useExpandedIds()

	function toggle(id: number) {
		ids.value = ids.value.includes(id)
			? ids.value.filter(item => item !== id)
			: [...ids.value, id]
	}

	return {
		isExpanded: (id: number) => ids.value.includes(id),
		toggle,
	}
}
