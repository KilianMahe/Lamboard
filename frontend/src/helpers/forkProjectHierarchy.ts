import type {ProjectResponse} from '@/client/queries/projects'

function byPosition(a: ProjectResponse, b: ProjectResponse) {
	return a.position - b.position || a.id - b.id
}

// A child whose parent is not in the list (archived, not shared) counts as top level,
// otherwise nothing on the projects page would lead to it.
export function topLevelProjects(projects: readonly ProjectResponse[]): ProjectResponse[] {
	const ids = new Set(projects.map(project => project.id))
	return projects.filter(project => !ids.has(project.parent_project_id)).sort(byPosition)
}

export function childProjects(projects: readonly ProjectResponse[], parentId: number): ProjectResponse[] {
	return projects.filter(project => project.parent_project_id === parentId).sort(byPosition)
}
