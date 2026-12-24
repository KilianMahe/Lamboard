import {describe, expect, it} from 'vitest'

import type {ProjectResponse} from '@/client/queries/projects'
import {childProjects, topLevelProjects} from './forkProjectHierarchy'

function project(id: number, parent = 0, position = id): ProjectResponse {
	return {
		id,
		parent_project_id: parent,
		position,
	} as ProjectResponse
}

const ids = (projects: ProjectResponse[]) => projects.map(({id}) => id)

describe('forkProjectHierarchy', () => {
	it('keeps only the projects without a parent at the top level, by position', () => {
		expect(ids(topLevelProjects([project(1, 0, 300), project(2, 1), project(3, 2), project(4, 0, 100)]))).toEqual([4, 1])
	})

	it('shows a child at the top level when its parent is not in the list', () => {
		expect(ids(topLevelProjects([project(2, 99), project(3, 2)]))).toEqual([2])
	})

	it('returns the direct children only, by position', () => {
		const projects = [project(1), project(2, 1, 300), project(3, 1, 100), project(4, 2)]
		expect(ids(childProjects(projects, 1))).toEqual([3, 2])
		expect(childProjects(projects, 4)).toEqual([])
	})
})
