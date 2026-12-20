import {describe, it, expect, afterEach} from 'vitest'
import {effectScope, type EffectScope} from 'vue'

import {useHideOnScroll} from './useHideOnScroll'

function scrollTo(el: HTMLElement, top: number) {
	el.scrollTop = top
	el.dispatchEvent(new Event('scroll'))
}

describe('useHideOnScroll', () => {
	let scope: EffectScope
	let el: HTMLElement

	function setup() {
		scope = effectScope()
		el = document.createElement('div')
		document.body.appendChild(el)
		return scope.run(() => useHideOnScroll())!
	}

	afterEach(() => {
		scope.stop()
		el.remove()
	})

	it('hides when scrolling down and shows again when scrolling up', () => {
		const {hidden} = setup()
		scrollTo(el, 0)
		expect(hidden.value).toBe(false)

		scrollTo(el, 200)
		expect(hidden.value).toBe(true)

		scrollTo(el, 150)
		expect(hidden.value).toBe(false)
	})

	it('ignores tiny movements', () => {
		const {hidden} = setup()
		scrollTo(el, 100)
		scrollTo(el, 104)
		expect(hidden.value).toBe(false)
	})

	it('stays visible near the top', () => {
		const {hidden} = setup()
		scrollTo(el, 0)
		scrollTo(el, 30)
		expect(hidden.value).toBe(false)
	})

	it('can be shown again on demand', () => {
		const {hidden, show} = setup()
		scrollTo(el, 0)
		scrollTo(el, 300)
		expect(hidden.value).toBe(true)
		show()
		expect(hidden.value).toBe(false)
	})

	it('stops listening when the scope is disposed', () => {
		const {hidden} = setup()
		scrollTo(el, 0)
		scope.stop()
		scrollTo(el, 300)
		expect(hidden.value).toBe(false)
	})
})

describe('useHideOnScroll on the page', () => {
	it('reacts to the very first page scroll', () => {
		const scope = effectScope()
		const {hidden} = scope.run(() => useHideOnScroll())!
		Object.defineProperty(window, 'scrollY', {value: 400, configurable: true})
		document.dispatchEvent(new Event('scroll'))
		expect(hidden.value).toBe(true)
		Object.defineProperty(window, 'scrollY', {value: 0, configurable: true})
		scope.stop()
	})
})
