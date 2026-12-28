// Fork: refreshes the open views when another client, or the MCP server, changes a project.
import {onScopeDispose, watch} from 'vue'
import {useIsMutating, useQueryClient} from '@tanstack/vue-query'
import {useForkPointerHeld} from './useForkPointerHeld'
import {useWebSocket} from './useWebSocket'
import {
	captureClientRequestContext,
	isClientRequestContextCurrent,
	type ClientRequestContext,
} from '@/client/requestContext'
import {
	PROJECT_CHANGED_EVENT,
	parseProjectChange,
	refreshChangedProjects,
	type ProjectChange,
} from '@/client/queries/forkProjectChanges'

export function useForkLiveUpdates() {
	const client = useQueryClient()
	const mutating = useIsMutating()
	const pointerHeld = useForkPointerHeld()
	let pending: ProjectChange[] = []
	let context: ClientRequestContext | undefined

	// A refetch racing one of our own writes could put the old state back on screen, so wait for those.
	// Redrawing under the pointer would pull a dragged bar, card or calendar entry away.
	function flush() {
		if (pending.length === 0 || pointerHeld.value || client.isMutating() > 0) return
		const changes = pending
		pending = []
		if (!context || !isClientRequestContextCurrent(context)) return
		void refreshChangedProjects(client, changes)
	}

	const unsubscribe = useWebSocket().subscribe(PROJECT_CHANGED_EVENT, message => {
		const change = parseProjectChange(message.data)
		if (!change) return
		if (pending.length === 0) context = captureClientRequestContext()
		pending.push(change)
		flush()
	})
	watch([mutating, pointerHeld], flush)
	onScopeDispose(() => {
		pending = []
		unsubscribe()
	})
}
