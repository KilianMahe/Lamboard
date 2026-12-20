import {describe, expect, it, vi, beforeEach} from 'vitest'
import {ref} from 'vue'

const param = ref<string | undefined>(undefined)
const children = ref<{id: number, parent_project_id: number, is_archived?: boolean}[]>([])

vi.mock('@/composables/useViewRouteQuery', () => ({useViewRouteQuery: () => param}))
vi.mock('@/composables/useProjects', () => ({
	useProjects: () => ({getChildProjects: (id: number) => children.value.filter(p => p.parent_project_id === id)}),
}))

import {useIncludeSubprojects} from './useIncludeSubprojects'

const view = (kind: 'list' | 'kanban', include = false) => ({id: 1, project_id: 4, view_kind: kind, filter: {include_subprojects: include}})

describe('useIncludeSubprojects (fork default)', () => {
	beforeEach(() => {
		param.value = undefined
		children.value = []
	})

	it('is off for a project without subprojects', () => {
		const {includeSubprojects} = useIncludeSubprojects(() => view('list'))
		expect(includeSubprojects.value).toBe(false)
	})

	it('is on by default for a project with subprojects, without counting as a filter', () => {
		children.value = [{id: 5, parent_project_id: 4}]
		const {includeSubprojects, overridesView} = useIncludeSubprojects(() => view('list'))
		expect(includeSubprojects.value).toBe(true)
		expect(overridesView.value).toBe(false)
	})

	it('ignores archived subprojects and kanban views', () => {
		children.value = [{id: 5, parent_project_id: 4, is_archived: true}]
		expect(useIncludeSubprojects(() => view('list')).includeSubprojects.value).toBe(false)
		children.value = [{id: 5, parent_project_id: 4}]
		expect(useIncludeSubprojects(() => view('kanban')).includeSubprojects.value).toBe(false)
	})

	it('can be turned off, which is stored as an explicit choice', () => {
		children.value = [{id: 5, parent_project_id: 4}]
		const {includeSubprojects, overridesView} = useIncludeSubprojects(() => view('list'))
		includeSubprojects.value = false
		expect(param.value).toBe('false')
		expect(includeSubprojects.value).toBe(false)
		expect(overridesView.value).toBe(true)
		includeSubprojects.value = true
		expect(param.value).toBeUndefined()
	})
})
