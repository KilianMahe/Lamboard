// Fork: helpers for the personal project display choices (feedback on ticket #47).

interface ProjectNode {
	id: number
	parent_project_id?: number
}

/** The given projects and all their sub-projects, in ascending order. */
export function withDescendants(rootIds: readonly number[], projects: readonly ProjectNode[]): number[] {
	const result = new Set(rootIds.filter(id => id > 0))
	let added = result.size > 0
	while (added) {
		added = false
		for (const project of projects) {
			if (!result.has(project.id) && project.parent_project_id && result.has(project.parent_project_id)) {
				result.add(project.id)
				added = true
			}
		}
	}
	return [...result].sort((a, b) => a - b)
}

/** Task filter leaving out the given projects, or '' when there are none. */
export function excludeProjectsFilter(projectIds: readonly number[]): string {
	return projectIds.length ? `project not in ${projectIds.join(', ')}` : ''
}

/** Joins filter parts with &&, skipping empty ones. */
export function andFilters(...parts: string[]): string {
	const kept = parts.filter(Boolean)
	return kept.length > 1 ? kept.map(part => `(${part})`).join(' && ') : kept[0] ?? ''
}
