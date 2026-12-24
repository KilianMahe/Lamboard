import {shallowMount} from '@vue/test-utils'
import {describe, expect, it, vi} from 'vitest'

import type {ProjectResponse} from '@/client/queries/projects'

const {currentProject, route, preferences} = vi.hoisted(() => ({
	currentProject: {value: null as ProjectResponse | null},
	route: {name: 'project.view' as string},
	preferences: {hide_calendar: false, hide_from_overview: false},
}))

vi.mock('vue-router', async importOriginal => ({
	...await importOriginal<typeof import('vue-router')>(),
	useRoute: () => route,
}))

vi.mock('@/composables/useCurrentProject', () => ({
	useCurrentProject: () => ({currentProject}),
}))

vi.mock('@/stores/viewFilters', () => ({
	useViewFiltersStore: () => ({getViewQuery: () => ({})}),
}))

vi.mock('vue-i18n', async importOriginal => ({
	...await importOriginal<typeof import('vue-i18n')>(),
	useI18n: () => ({t: (key: string) => key}),
}))

vi.mock('@/composables/useTitle', () => ({useTitle: () => {}}))

vi.mock('@/composables/useForkProjectPreferences', () => ({
	useForkProjectPreferences: () => ({forProject: () => preferences}),
}))

import ProjectWrapper from './ProjectWrapper.vue'

function mountWrapper(projectId: number) {
	return shallowMount(ProjectWrapper, {
		props: {
			isLoadingProject: false,
			projectId,
			viewId: 10,
		},
		global: {
			mocks: {$t: (key: string) => key},
			stubs: {
				RouterLink: true,
				SwitchView: false,
			},
		},
	})
}

describe('ProjectWrapper', () => {
	// The task detail modal renders a project view as its backdrop, where the project id can
	// resolve to NaN – the query then has no project to hand out.
	it('renders when the project is not loaded', () => {
		currentProject.value = null

		const wrapper = mountWrapper(NaN)

		expect(wrapper.find('.switch-view-container').exists()).toBe(true)
		expect(wrapper.find('.switch-view').exists()).toBe(false)
	})

	it('renders the view switcher for a loaded project', () => {
		currentProject.value = {
			id: 1,
			title: 'Test',
			views: [
				{id: 10, title: 'List', view_kind: 'list'},
				{id: 11, title: 'Kanban', view_kind: 'kanban'},
			],
		} as ProjectResponse

		const wrapper = mountWrapper(1)

		expect(wrapper.find('.switch-view').exists()).toBe(true)
	})

	it('offers the calendar next to the stored views', () => {
		currentProject.value = {
			id: 1,
			title: 'Test',
			views: [{id: 10, title: 'List', view_kind: 'list'}],
		} as ProjectResponse
		route.name = 'project.calendar'

		const wrapper = mountWrapper(1)

		expect(wrapper.find('[data-cy=forkProjectCalendar]').exists()).toBe(true)
		route.name = 'project.view'
	})

	it('hides the calendar tab when the user chose so, unless it is open', () => {
		currentProject.value = {
			id: 1,
			title: 'Test',
			views: [{id: 10, title: 'List', view_kind: 'list'}],
		} as ProjectResponse
		preferences.hide_calendar = true

		expect(mountWrapper(1).find('[data-cy=forkProjectCalendar]').exists()).toBe(false)

		route.name = 'project.calendar'
		expect(mountWrapper(1).find('[data-cy=forkProjectCalendar]').exists()).toBe(true)

		route.name = 'project.view'
		preferences.hide_calendar = false
	})

	it('keeps the calendar tab when no stored view is left', () => {
		currentProject.value = {id: 1, title: 'Test', views: []} as unknown as ProjectResponse

		expect(mountWrapper(1).find('[data-cy=forkProjectCalendar]').exists()).toBe(true)

		preferences.hide_calendar = true
		expect(mountWrapper(1).find('.switch-view').exists()).toBe(false)
		preferences.hide_calendar = false
	})
})
