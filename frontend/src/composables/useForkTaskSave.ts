import {computed, onScopeDispose, ref, toValue, watch, type MaybeRefOrGetter} from 'vue'
import {useMutationState} from '@tanstack/vue-query'

import {isTaskChange} from '@/helpers/forkTaskSave'

export type TaskSaveState = 'idle' | 'unsaved' | 'saving' | 'saved'

// Most saves are faster than "Saving…" can be read.
const MIN_SAVING = 500
const SAVED_DURATION = 2000

/** Fork: state of the save button of the task page, fed by every write to the task. */
export function useForkTaskSave({taskId, hasChanges}: {
	taskId: MaybeRefOrGetter<number>
	hasChanges: MaybeRefOrGetter<boolean>
}) {
	const writes = useMutationState({
		select: ({state}) => ({
			input: state.variables,
			status: state.status,
			submittedAt: state.submittedAt,
		}),
	})
	const taskWrites = computed(() => writes.value.filter(({input}) => isTaskChange(input, toValue(taskId))))
	const saving = computed(() => taskWrites.value.some(({status}) => status === 'pending'))

	const heldSaving = ref(false)
	const saved = ref(false)
	let savingTimer: ReturnType<typeof setTimeout> | undefined
	let savedTimer: ReturnType<typeof setTimeout> | undefined

	function confirmSaved() {
		clearTimeout(savedTimer)
		saved.value = true
		savedTimer = setTimeout(() => saved.value = false, SAVED_DURATION)
	}

	function finish() {
		heldSaving.value = false
		if (saving.value) return
		const last = taskWrites.value.reduce<typeof taskWrites.value[number] | undefined>(
			(latest, write) => latest && latest.submittedAt > write.submittedAt ? latest : write,
			undefined,
		)
		if (last?.status === 'success') confirmSaved()
	}

	let startedAt = 0
	watch(saving, isSaving => {
		clearTimeout(savingTimer)
		if (isSaving) {
			if (!heldSaving.value) startedAt = Date.now()
			heldSaving.value = true
			saved.value = false
			return
		}
		savingTimer = setTimeout(finish, Math.max(0, startedAt + MIN_SAVING - Date.now()))
	}, {immediate: true, flush: 'sync'})

	watch(() => toValue(taskId), () => {
		clearTimeout(savingTimer)
		clearTimeout(savedTimer)
		heldSaving.value = saving.value
		saved.value = false
	})

	onScopeDispose(() => {
		clearTimeout(savingTimer)
		clearTimeout(savedTimer)
	})

	const state = computed<TaskSaveState>(() => {
		if (heldSaving.value) return 'saving'
		if (toValue(hasChanges)) return 'unsaved'
		return saved.value ? 'saved' : 'idle'
	})

	return {
		state,
		confirmSaved,
	}
}
