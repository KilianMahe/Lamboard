import {describe, it, expect} from 'vitest'
import {mount} from '@vue/test-utils'

import ForkKanbanDefaultColumns from './ForkKanbanDefaultColumns.vue'
import type {ForkKanbanColumn} from '@/helpers/forkKanbanColumns'

function render(modelValue?: ForkKanbanColumn[]) {
	return mount(ForkKanbanDefaultColumns, {
		props: {modelValue},
		global: {
			mocks: {$t: (key: string) => key},
			stubs: {
				Icon: true,
				XButton: {template: '<button v-bind="$attrs" @click="$emit(\'click\')"><slot /></button>', emits: ['click']},
			},
		},
	})
}

function lastEmit(wrapper: ReturnType<typeof render>) {
	const events = wrapper.emitted('update:modelValue')!
	return events[events.length - 1][0] as ForkKanbanColumn[] | undefined
}

describe('ForkKanbanDefaultColumns', () => {
	it('shows To-Do, Doing and Done when nothing is set', () => {
		const wrapper = render()
		const inputs = wrapper.findAll<HTMLInputElement>('input[type="text"]')
		expect(inputs.map(i => i.element.value)).toEqual(['To-Do', 'Doing', 'Done'])
	})

	it('adds, renames and reorders columns', async () => {
		const wrapper = render()
		await wrapper.find('[data-cy="forkKanbanColumnAdd"]').trigger('click')
		expect(lastEmit(wrapper)).toHaveLength(4)

		await wrapper.findAll('input[type="text"]')[0].setValue('À faire')
		expect(lastEmit(wrapper)![0].title).toBe('À faire')

		const rows = wrapper.findAll('[data-cy="forkKanbanColumn"]')
		// Move "Doing" up.
		await rows[1].findAll('button')[0].trigger('click')
		expect(lastEmit(wrapper)!.map(c => c.title)).toEqual(['Doing', 'To-Do', 'Done'])
	})

	it('keeps a single default and done column', async () => {
		const wrapper = render()
		const radios = wrapper.findAll('input[type="radio"]')
		// Row 2: default radio is index 2, done radio is index 3.
		await radios[2].trigger('change')
		expect(lastEmit(wrapper)!.map(c => c.default)).toEqual([false, true, false])
		await radios[3].trigger('change')
		expect(lastEmit(wrapper)!.map(c => c.done)).toEqual([false, true, false])
	})

	it('moves the default flag when its column is removed', async () => {
		const wrapper = render([
			{title: 'A', default: false, done: false},
			{title: 'B', default: true, done: false},
		])
		await wrapper.findAll('[data-cy="forkKanbanColumnRemove"]')[1].trigger('click')
		expect(lastEmit(wrapper)).toEqual([{title: 'A', default: true, done: false}])
	})

	it('can go back to the defaults', async () => {
		const wrapper = render([{title: 'A', default: true, done: false}])
		await wrapper.find('.fork-kanban-columns__reset').trigger('click')
		expect(lastEmit(wrapper)).toBeUndefined()
	})
})
