import {describe, it, expect, vi, afterEach} from 'vitest'
import {mount} from '@vue/test-utils'
import {ref} from 'vue'

import Logo from './Logo.vue'

vi.mock('@/stores/auth', () => ({
	useAuthStore: () => ({settings: {frontend_settings: {allow_icon_changes: false}}}),
}))

vi.mock('@/stores/config', () => ({
	useConfigStore: () => ({allow_icon_changes: false}),
}))

vi.mock('@/composables/useColorScheme', () => ({
	useColorScheme: () => ({isDark: ref(false)}),
}))

afterEach(() => {
	window.CUSTOM_LOGO_URL = ''
	window.CUSTOM_LOGO_URL_DARK = ''
})

describe('Logo.vue', () => {
	it('renders no img without a custom logo', () => {
		window.CUSTOM_LOGO_URL = ''
		window.CUSTOM_LOGO_URL_DARK = ''

		const wrapper = mount(Logo)

		expect(wrapper.find('img').exists()).toBe(false)
	})

	it('renders the custom logo as img', () => {
		window.CUSTOM_LOGO_URL = 'https://example.com/logo.png'

		const wrapper = mount(Logo)

		expect(wrapper.find('img').attributes('src')).toBe('https://example.com/logo.png')
	})

	it('gives each instance its own gradient id', () => {
		const wrapper = mount({components: {Logo}, template: '<div><Logo /><Logo /></div>'})

		const ids = wrapper.findAll('linearGradient').map(g => g.attributes('id'))
		const fills = wrapper.findAll('circle[fill^="url("]').map(c => c.attributes('fill'))

		expect(new Set(ids).size).toBe(2)
		expect(fills).toEqual(ids.map(id => `url(#${id})`))
	})
})
