import {onMounted, onUpdated, useId, type Ref} from 'vue'

/**
 * Fork: gives the ids of inlined SVGs a suffix unique to the component instance.
 * When the same SVG is inlined twice, `url(#id)` resolves to the first one in the page,
 * and its gradient is not painted when that first one is hidden with `display: none`.
 */
export function useUniqueSvgIds(root: Readonly<Ref<HTMLElement | null>>) {
	const suffix = `-${useId()}`

	function apply() {
		root.value?.querySelectorAll('svg [id]').forEach(el => {
			const oldId = el.id
			if (oldId.endsWith(suffix)) return

			el.id = oldId + suffix
			const svg = el.closest('svg')
			for (const attribute of ['fill', 'clip-path']) {
				svg?.querySelectorAll(`[${attribute}="url(#${oldId})"]`)
					.forEach(user => user.setAttribute(attribute, `url(#${el.id})`))
			}
		})
	}

	onMounted(apply)
	onUpdated(apply)
}
