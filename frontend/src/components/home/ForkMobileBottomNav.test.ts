import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount} from '@vue/test-utils'
import {nextTick, ref} from 'vue'

import ForkMobileBottomNav from './ForkMobileBottomNav.vue'

const isMobile = ref(true)
const menuActive = ref(false)
const toggleMenu = vi.fn(() => { menuActive.value = !menuActive.value })
const routePath = ref('/')

vi.mock('@/composables/useIsMobile', () => ({useIsMobile: () => isMobile}))
vi.mock('@/stores/base', () => ({
	useBaseStore: () => ({
		get menuActive() { return menuActive.value },
		toggleMenu,
	}),
}))
vi.mock('vue-router', () => ({
	useRoute: () => ({get fullPath() { return routePath.value }}),
}))

function render() {
	return mount(ForkMobileBottomNav, {
		attachTo: document.body,
		global: {
			mocks: {$t: (key: string) => key},
			stubs: {
				Icon: true,
				RouterLink: {props: ['to'], template: '<a :data-to="to.name"><slot /></a>'},
			},
		},
	})
}

describe('ForkMobileBottomNav', () => {
	beforeEach(() => {
		isMobile.value = true
		menuActive.value = false
		toggleMenu.mockClear()
	})

	it('shows menu, home and projects on mobile', () => {
		const wrapper = render()
		expect(wrapper.find('[data-cy="forkBottomNav"]').exists()).toBe(true)
		expect(wrapper.find('[data-cy="forkBottomNavHome"]').attributes('data-to')).toBe('home')
		expect(wrapper.find('[data-cy="forkBottomNavProjects"]').attributes('data-to')).toBe('projects.index')
		wrapper.unmount()
	})

	it('is not rendered on desktop', () => {
		isMobile.value = false
		const wrapper = render()
		expect(wrapper.find('[data-cy="forkBottomNav"]').exists()).toBe(false)
		wrapper.unmount()
	})

	it('opens the side menu and hides itself while the menu is open', async () => {
		const wrapper = render()
		await wrapper.find('[data-cy="forkBottomNavMenu"]').trigger('click')
		expect(toggleMenu).toHaveBeenCalledOnce()
		await nextTick()
		expect(wrapper.find('[data-cy="forkBottomNav"]').classes()).toContain('is-hidden')
		wrapper.unmount()
	})

	it('hides on scroll down and comes back on scroll up', async () => {
		const wrapper = render()
		const scroller = document.createElement('div')
		document.body.appendChild(scroller)
		const scrollTo = (top: number) => {
			scroller.scrollTop = top
			scroller.dispatchEvent(new Event('scroll'))
		}
		const nav = () => wrapper.find('[data-cy="forkBottomNav"]')

		scrollTo(0)
		scrollTo(300)
		await nextTick()
		expect(nav().classes()).toContain('is-hidden')

		scrollTo(200)
		await nextTick()
		expect(nav().classes()).not.toContain('is-hidden')

		scroller.remove()
		wrapper.unmount()
	})
})
