import {describe, it, expect, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createRouter, createMemoryHistory} from 'vue-router'

import type {ProjectResponse} from '@/client/queries/projects'

vi.mock('@/helpers/getProjectTitle', () => ({getProjectTitle: (p: {title: string}) => p.title}))

import ForkProjectTree from './ForkProjectTree.vue'

function project(id: number, title: string, parent = 0, position = id): ProjectResponse {
	return {id, title, parent_project_id: parent, position, hex_color: '', is_archived: false} as ProjectResponse
}

function mountTree(projects: ProjectResponse[]) {
	const router = createRouter({
		history: createMemoryHistory(),
		routes: [{path: '/projects/:projectId', name: 'project.index', component: {render: () => null}}],
	})
	return mount(ForkProjectTree, {
		props: {projects},
		global: {
			plugins: [router],
			mocks: {$t: (key: string) => key},
			stubs: {Icon: true, ColorBubble: true},
		},
	})
}

const titles = (wrapper: ReturnType<typeof mountTree>) =>
	wrapper.findAll('.fork-project-tree__title').map(el => el.text())

describe('ForkProjectTree', () => {
	it('lists children under their parent, depth first', () => {
		const wrapper = mountTree([
			project(3, 'Child B', 1, 2),
			project(1, 'Root'),
			project(4, 'Grandchild', 2),
			project(2, 'Child A', 1, 1),
			project(5, 'Other root'),
		])

		expect(titles(wrapper)).toEqual(['Root', 'Child A', 'Grandchild', 'Child B', 'Other root'])
		const depths = wrapper.findAll('.fork-project-tree__row').map(el => el.attributes('style'))
		expect(depths[2]).toContain('--depth: 2')
	})

	it('shows a child at the top level when its parent is not in the list', () => {
		const wrapper = mountTree([project(2, 'Orphan', 99)])

		expect(titles(wrapper)).toEqual(['Orphan'])
	})

	it('folds and unfolds the children of a project', async () => {
		const wrapper = mountTree([project(1, 'Root'), project(2, 'Child', 1)])

		await wrapper.find('button.fork-project-tree__toggle').trigger('click')
		expect(titles(wrapper)).toEqual(['Root'])

		await wrapper.find('button.fork-project-tree__toggle').trigger('click')
		expect(titles(wrapper)).toEqual(['Root', 'Child'])
	})
})
