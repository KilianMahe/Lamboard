import {defineComponent} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {QueryClient, VueQueryPlugin} from '@tanstack/vue-query'
import {expect, it, vi} from 'vitest'
import {useForkLiveUpdates} from './useForkLiveUpdates'
import {kanbanKeys} from '@/client/queries/kanban'

const ws = vi.hoisted(() => ({
	send: undefined as unknown as (message: {data: unknown}) => void,
	unsubscribe: vi.fn(),
}))
vi.mock('./useWebSocket', () => ({
	useWebSocket: () => ({
		subscribe: (_event: string, callback: typeof ws.send) => {
			ws.send = callback
			return ws.unsubscribe
		},
	}),
}))

const boardKey = kanbanKeys.board(1, 4)

function mountUpdates() {
	const client = new QueryClient()
	client.setQueryData(boardKey, {buckets: []})
	const wrapper = mount(defineComponent({
		setup() {
			useForkLiveUpdates()
			return () => null
		},
	}), {global: {plugins: [[VueQueryPlugin, {queryClient: client}]]}})
	const isStale = () => client.getQueryState(boardKey)?.isInvalidated
	return {
		client,
		wrapper,
		isStale,
	}
}

it('refreshes as soon as a change is announced', async () => {
	const {isStale, wrapper} = mountUpdates()
	ws.send({data: {project_id: 1, task_ids: [2]}})
	await flushPromises()
	expect(isStale()).toBe(true)
	wrapper.unmount()
	expect(ws.unsubscribe).toHaveBeenCalled()
})

it('waits for a running write, so its result is not overwritten by an older read', async () => {
	const {client, isStale} = mountUpdates()
	let finish = () => {}
	const write = client.getMutationCache()
		.build(client, {mutationFn: () => new Promise<void>(resolve => { finish = resolve })})
		.execute(undefined)
	await flushPromises()
	ws.send({data: {project_id: 1, task_ids: [2]}})
	await flushPromises()
	expect(isStale()).toBe(false)

	finish()
	await write
	await vi.waitFor(() => expect(isStale()).toBe(true))
})

it.each([
	['a pointer drag', ['pointerdown'], 'pointerup'],
	['a native drag', ['pointerdown', 'pointercancel', 'dragstart'], 'dragend'],
	['a native drag whose pointer is cancelled late', ['pointerdown', 'dragstart', 'pointercancel'], 'drop'],
])('waits for the end of %s, so nothing moves under the pointer', async (_name, start, end) => {
	const {isStale, wrapper} = mountUpdates()
	start.forEach(type => document.body.dispatchEvent(new Event(type, {bubbles: true})))
	ws.send({data: {project_id: 1, task_ids: [2]}})
	await flushPromises()
	expect(isStale()).toBe(false)

	document.body.dispatchEvent(new Event(end, {bubbles: true}))
	await vi.waitFor(() => expect(isStale()).toBe(true))
	wrapper.unmount()
})

it('catches up when the release of the pointer went unnoticed', async () => {
	const {isStale, wrapper} = mountUpdates()
	document.body.dispatchEvent(new Event('pointerdown', {bubbles: true}))
	ws.send({data: {project_id: 1, task_ids: [2]}})
	document.body.dispatchEvent(new MouseEvent('pointermove', {
		bubbles: true,
		buttons: 0,
	}))
	await vi.waitFor(() => expect(isStale()).toBe(true))
	wrapper.unmount()
})
