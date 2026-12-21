// Fork (ticket #36): on the overview, tasks are grouped by root project, with one sub-block per
// direct child project. Tasks of deeper projects go into the sub-block of their child project.

export interface GroupProject {
	id: number
	title: string
	parent_project_id?: number | null
	hex_color?: string
}

export interface GroupTask {
	id: number
	project_id: number
}

export interface ChildGroup<T> {
	projectId: number
	title: string
	color: string
	tasks: T[]
}

export interface RootGroup<T> {
	projectId: number
	title: string
	color: string
	total: number
	// Tasks stored directly in the root project.
	tasks: T[]
	children: ChildGroup<T>[]
}

/** The chain from the project up to its root: [project, parent, …, root]. Stops on unknown parents and cycles. */
function ancestry(projectId: number, projects: Record<number, GroupProject | undefined>): number[] {
	const chain: number[] = [projectId]
	const seen = new Set(chain)
	let current = projects[projectId]
	while (current?.parent_project_id && projects[current.parent_project_id] && !seen.has(current.parent_project_id)) {
		chain.push(current.parent_project_id)
		seen.add(current.parent_project_id)
		current = projects[current.parent_project_id]
	}
	return chain
}

/**
 * Groups keep the order of the task list (the first task of a root places its block, the first
 * task of a child places its sub-block), except the default project's root, which comes first.
 */
export function groupTasksByRootProject<T extends GroupTask>(
	tasks: T[],
	projects: Record<number, GroupProject | undefined>,
	titleOf: (project: GroupProject) => string,
	defaultProjectId?: number | null,
): RootGroup<T>[] {
	const roots = new Map<number, RootGroup<T>>()
	const children = new Map<number, Map<number, ChildGroup<T>>>()

	const makeInfo = (id: number) => {
		const project = projects[id]
		return {
			projectId: id,
			title: project ? titleOf(project) : `#${id}`,
			color: project?.hex_color ?? '',
		}
	}

	for (const task of tasks) {
		const chain = ancestry(task.project_id, projects)
		const rootId = chain[chain.length - 1]
		let root = roots.get(rootId)
		if (!root) {
			root = {...makeInfo(rootId), total: 0, tasks: [], children: []}
			roots.set(rootId, root)
			children.set(rootId, new Map())
		}
		root.total++

		if (chain.length === 1) {
			root.tasks.push(task)
			continue
		}

		const childId = chain[chain.length - 2]
		const childMap = children.get(rootId)!
		let child = childMap.get(childId)
		if (!child) {
			child = {...makeInfo(childId), tasks: []}
			childMap.set(childId, child)
			root.children.push(child)
		}
		child.tasks.push(task)
	}

	const defaultRoot = defaultProjectId ? ancestry(defaultProjectId, projects).at(-1) : undefined
	return [...roots.values()].sort((a, b) =>
		Number(b.projectId === defaultRoot) - Number(a.projectId === defaultRoot))
}
