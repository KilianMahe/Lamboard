import {describe, it, expect} from 'vitest'

import {groupTasksByRootProject, type GroupProject} from './forkOverviewGroups'

const projects: Record<number, GroupProject> = {
	1: {id: 1, title: 'Inbox'},
	5: {id: 5, title: 'StarDashboard', hex_color: '4f6bed'},
	6: {id: 6, title: 'Frontend', parent_project_id: 5},
	7: {id: 7, title: 'Design system', parent_project_id: 6},
	8: {id: 8, title: 'Backend', parent_project_id: 5},
}
const title = (p: GroupProject) => p.title
const task = (id: number, project_id: number) => ({id, project_id})

describe('groupTasksByRootProject', () => {
	it('builds one block per root with a sub-block per direct child', () => {
		const groups = groupTasksByRootProject([task(1, 6), task(2, 8), task(3, 7), task(4, 5)], projects, title)
		expect(groups).toHaveLength(1)
		const [star] = groups
		expect(star.title).toBe('StarDashboard')
		expect(star.total).toBe(4)
		expect(star.tasks.map(t => t.id)).toEqual([4])
		expect(star.children.map(c => c.title)).toEqual(['Frontend', 'Backend'])
		// Design system tasks are merged into Frontend.
		expect(star.children[0].tasks.map(t => t.id)).toEqual([1, 3])
	})

	it('keeps a project without parent or children as a simple block', () => {
		const groups = groupTasksByRootProject([task(1, 1)], projects, title)
		expect(groups).toEqual([{projectId: 1, title: 'Inbox', color: '', total: 1, tasks: [task(1, 1)], children: []}])
	})

	it('keeps the task order and puts the default project root first', () => {
		const tasks = [task(1, 6), task(2, 1)]
		expect(groupTasksByRootProject(tasks, projects, title).map(g => g.projectId)).toEqual([5, 1])
		expect(groupTasksByRootProject(tasks, projects, title, 1).map(g => g.projectId)).toEqual([1, 5])
		expect(groupTasksByRootProject(tasks, projects, title, 7).map(g => g.projectId)).toEqual([5, 1])
	})

	it('survives unknown projects and parent cycles', () => {
		const cyclic: Record<number, GroupProject> = {
			10: {id: 10, title: 'A', parent_project_id: 11},
			11: {id: 11, title: 'B', parent_project_id: 10},
		}
		expect(groupTasksByRootProject([task(1, 10)], cyclic, title)).toHaveLength(1)
		expect(groupTasksByRootProject([task(1, 99)], {}, title)[0].title).toBe('#99')
	})
})
