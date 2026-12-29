import {computed, nextTick, ref, toValue, watch, type MaybeRefOrGetter} from 'vue'
import {useEventListener} from '@vueuse/core'
import {useRouter} from 'vue-router'

import type {BucketResponse} from '@/client/queries/kanban'
import type {TaskResponse} from '@/client/queries/tasks'
import {useIsRtl} from '@/composables/useIsRtl'
import {neighbourTaskId, peekDirection} from '@/helpers/forkTaskPeek'

// Space already means something on these: typing, pressing, opening.
const OWNS_SPACE = 'input, textarea, select, button, summary, [contenteditable="true"], [role="button"], [role="menu"]'

/** With lanes, a task can have several cards: `id` then names the card (its `data-card-id`), not the task. */
export type PeekCard = {
	id: string,
	lane?: number,
	task: TaskResponse,
}

export type PeekCards = {
	id: number,
	bucket: BucketResponse,
	tasks: PeekCard[],
}

/**
 * Fork: quick look at a kanban card (ticket #80). Space opens it on the focused or hovered card,
 * the arrows move it, Space or Escape closes it. Focus stays on the card's link, so Enter opens the task.
 */
export function useForkTaskPeek({board, columns, disabled}: {
	board: MaybeRefOrGetter<HTMLElement | null>,
	/** Columns with visible cards, in display order. */
	columns: MaybeRefOrGetter<PeekCards[]>,
	disabled: MaybeRefOrGetter<boolean>,
}) {
	const router = useRouter()
	const isRtl = useIsRtl()
	const cardId = ref<string | null>(null)
	// The pointer resting on a card must not win over a card reached with the keyboard afterwards.
	let pointerMovedLast = false

	const column = computed(() => cardId.value === null
		? undefined
		: toValue(columns).find(({tasks}) => tasks.some(({id}) => id === cardId.value)))
	const bucket = computed(() => column.value?.bucket)
	const task = computed(() => column.value?.tasks.find(({id}) => id === cardId.value)?.task)

	function cardOf(id: string) {
		return toValue(board)?.querySelector<HTMLElement>(`.task-item[data-card-id="${id}"]`) ?? null
	}

	const anchor = computed(() => task.value && cardId.value !== null ? cardOf(cardId.value) : null)

	function show(id: string) {
		cardId.value = id
		const card = cardOf(id)
		card?.querySelector('a')?.focus({preventScroll: true})
		card?.scrollIntoView({
			block: 'nearest',
			inline: 'nearest',
		})
	}

	function close() {
		cardId.value = null
	}

	function targetedCardId(): string | null {
		const focused = document.activeElement?.closest<HTMLElement>('.task-item')
		const hovered = toValue(board)?.querySelector<HTMLElement>('.task-item:hover')
		const card = pointerMovedLast ? hovered ?? focused : focused ?? hovered
		return card && toValue(board)?.contains(card) ? card.dataset.cardId ?? null : null
	}

	function handleSpace(event: KeyboardEvent) {
		const id = task.value ? null : targetedCardId()
		if (!task.value && id === null) return
		event.preventDefault()
		// Holding the key would flicker the panel.
		if (event.repeat) return
		if (id === null) close()
		else show(id)
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.defaultPrevented || event.isComposing || toValue(disabled)) return
		if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
		if ((event.target as HTMLElement).closest?.(OWNS_SPACE) || document.querySelector('dialog[open]')) return

		if (event.key === ' ') {
			handleSpace(event)
			return
		}
		if (!task.value || cardId.value === null) return
		if (event.key === 'Escape') {
			event.preventDefault()
			close()
			return
		}
		const direction = peekDirection(event.key, isRtl.value)
		if (!direction) return
		event.preventDefault()
		const next = neighbourTaskId(toValue(columns), cardId.value, direction)
		if (next !== null) show(next)
	}

	useEventListener(document, 'keydown', event => {
		handleKeydown(event)
		pointerMovedLast = false
	})
	useEventListener(document, 'mousemove', event => {
		// Browsers also send a still mousemove when the content scrolls under the pointer.
		if (event.movementX !== 0 || event.movementY !== 0) pointerMovedLast = true
	}, {passive: true})
	useEventListener(document, 'pointerdown', event => {
		if (!(event.target as HTMLElement).closest?.('.fork-task-peek')) close()
	})

	watch(() => toValue(disabled), isDisabled => isDisabled && close())
	// Not useRoute(): behind an open task it still reports the board.
	watch(() => router.currentRoute.value.fullPath, close)
	watch(task, async current => {
		if (current || cardId.value === null) return
		// The task was deleted, moved away or filtered out.
		await nextTick()
		if (!task.value) close()
	})

	return {
		cardId,
		task,
		bucket,
		anchor,
		close,
	}
}
