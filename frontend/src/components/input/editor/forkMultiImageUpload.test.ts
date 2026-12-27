import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount, type VueWrapper} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import type {Editor} from '@tiptap/core'

import TipTap from './TipTap.vue'
import en from '@/i18n/lang/en.json'

const {errorMessage} = vi.hoisted(() => ({errorMessage: vi.fn()}))
vi.mock('@/message', async importOriginal => ({
	...await importOriginal<typeof import('@/message')>(),
	error: errorMessage,
}))

// The real prompt adds a listener after 100 ms, when the test dom may already be gone.
vi.mock('@/helpers/inputPrompt', () => ({default: vi.fn(async () => null)}))

const i18n = createI18n({legacy: false, locale: 'en', messages: {en}})
const mounted: VueWrapper[] = []

const image = (name: string) => new File(['x'], name, {type: 'image/png'})
const pdf = new File(['x'], 'doc.pdf', {type: 'application/pdf'})

async function mountEditor() {
	const uploadCallback = vi.fn(async (files: File[] | FileList) => {
		if (files[0].name === 'broken.png') throw new Error('too large')
		return Array.from(files).map(file => `https://example.com/${file.name}`)
	})
	const wrapper = mount(TipTap, {
		props: {modelValue: '', uploadCallback},
		global: {plugins: [i18n], stubs: {Icon: true}, directives: {tooltip: {}}},
		attachTo: document.body,
	})
	mounted.push(wrapper)
	await flushPromises()
	// the test dom has no layout, so a drop has no position to resolve
	const {editor} = wrapper.find('.ProseMirror').element as unknown as {editor: Editor}
	editor.view.posAtCoords = () => ({pos: 1, inside: 0, affinity: 1})
	return {wrapper, uploadCallback}
}

function transfer(files: File[]) {
	return {
		files,
		items: files.map(file => ({kind: 'file', type: file.type, getAsFile: () => file})),
		types: ['Files'],
		getData: () => '',
	}
}

async function dispatch(wrapper: VueWrapper, type: 'paste' | 'drop', files: File[]) {
	const event = new Event(type, {bubbles: true, cancelable: true})
	Object.defineProperty(event, type === 'paste' ? 'clipboardData' : 'dataTransfer', {value: transfer(files)})
	wrapper.find('.ProseMirror').element.dispatchEvent(event)
	await flushPromises()
}

async function pick(wrapper: VueWrapper, files: File[]) {
	const input = wrapper.find('input[type="file"]')
	Object.defineProperty(input.element, 'files', {value: files, configurable: true})
	await input.trigger('change')
	await flushPromises()
}

const insertedImages = (wrapper: VueWrapper) => wrapper.findAll('.ProseMirror img[src^="https"]')
	.map(img => img.attributes('src')?.split('/').pop())

beforeEach(() => {
	setActivePinia(createPinia())
})

afterEach(() => {
	mounted.splice(0).forEach(wrapper => wrapper.unmount())
	document.body.innerHTML = ''
	errorMessage.mockClear()
})

describe('uploading several images in the editor', () => {
	it('lets the file picker select several images', async () => {
		const {wrapper} = await mountEditor()
		expect(wrapper.find('input[type="file"]').attributes()).toHaveProperty('multiple')
	})

	it.each([
		['picked', pick],
		['pasted', (wrapper: VueWrapper, files: File[]) => dispatch(wrapper, 'paste', files)],
		['dropped', (wrapper: VueWrapper, files: File[]) => dispatch(wrapper, 'drop', files)],
	])('inserts every %s image in order', async (_name, add) => {
		const {wrapper} = await mountEditor()

		await add(wrapper, [image('a.png'), image('b.png'), image('c.png')])

		expect(insertedImages(wrapper)).toEqual(['a.png', 'b.png', 'c.png'])
		expect(wrapper.text()).not.toContain('UPLOAD_PLACEHOLDER')
		const emitted = wrapper.emitted('update:modelValue')?.at(-1)?.[0]
		expect(emitted).toContain('c.png')
	})

	it('keeps the images that worked when one fails', async () => {
		const {wrapper} = await mountEditor()

		await pick(wrapper, [image('a.png'), image('broken.png'), image('c.png')])

		expect(insertedImages(wrapper)).toEqual(['a.png', 'c.png'])
		expect(errorMessage).toHaveBeenCalledTimes(1)
	})

	it('only uploads the images of a mixed drop', async () => {
		const {wrapper, uploadCallback} = await mountEditor()

		await dispatch(wrapper, 'drop', [image('a.png'), pdf])

		expect(uploadCallback).toHaveBeenCalledTimes(1)
		expect(insertedImages(wrapper)).toEqual(['a.png'])
	})
})
