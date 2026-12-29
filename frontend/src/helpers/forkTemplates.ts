// Fork: task and project templates.
import type {
	Template as GeneratedTemplate,
	TemplateDate as GeneratedDate,
	TemplateRelation,
	TemplateTask as GeneratedTask,
} from '@/client/generated'

export type TemplateKind = 'task' | 'project'

// The generated types leave everything optional, the server always sends it.
type TaskDates = 'due_date' | 'start_date' | 'end_date'
export type TemplateDate = Required<GeneratedDate>
export type TemplateTask = Required<Omit<GeneratedTask, TaskDates | 'label_ids' | 'relations'>>
	& Partial<Record<TaskDates, TemplateDate>>
	& {
		label_ids: number[]
		relations: Required<TemplateRelation>[]
	}
export type Template = Required<Omit<GeneratedTemplate, 'tasks'>> & {tasks: TemplateTask[]}

export function normalizeTemplate(template: GeneratedTemplate): Template {
	return {
		...template,
		tasks: (template.tasks ?? []).map(task => ({
			...task,
			label_ids: task.label_ids ?? [],
			relations: task.relations ?? [],
		})),
	} as Template
}

export interface TemplateRow {
	task: TemplateTask
	depth: number
}

/** The tasks as a tree: each one followed by its subtasks. */
export function templateRows(tasks: readonly TemplateTask[]): TemplateRow[] {
	const children = new Map<number, TemplateTask[]>()
	for (const task of tasks) {
		const siblings = children.get(task.parent)
		if (siblings) siblings.push(task)
		else children.set(task.parent, [task])
	}
	const rows: TemplateRow[] = []
	const add = (parent: number, depth: number) => {
		for (const task of children.get(parent) ?? []) {
			rows.push({task, depth})
			add(task.id, depth + 1)
		}
	}
	add(0, 0)
	return rows
}

/** Adds an empty task at the end of the subtasks of its parent, 0 for the top level. */
export function addTemplateTask(tasks: readonly TemplateTask[], parent: number): {tasks: TemplateTask[], id: number} {
	const id = Math.max(0, ...tasks.map(task => task.id)) + 1
	const task: TemplateTask = {
		id,
		parent,
		title: '',
		description: '',
		priority: 0,
		hex_color: '',
		repeat_after: 0,
		repeat_mode: 0,
		estimate_minutes: 0,
		reminders: [],
		label_ids: [],
		relations: [],
		placements: [],
	}
	return {tasks: [...tasks, task], id}
}

/** Removes a task with its subtasks, and the relations to them. */
export function removeTemplateTask(tasks: readonly TemplateTask[], id: number): TemplateTask[] {
	const removed = new Set([id])
	for (const {task} of templateRows(tasks)) {
		if (removed.has(task.parent)) removed.add(task.id)
	}
	return tasks
		.filter(task => !removed.has(task.id))
		.map(task => ({
			...task,
			relations: task.relations.filter(relation => !removed.has(relation.task)),
		}))
}

/** Changes the day a task is due, null for no due date. The time of day is kept. */
export function withDueDay(task: TemplateTask, day: number | null, defaultTime: string): TemplateTask {
	const {due_date: current, ...others} = task
	if (day === null) return others
	return {
		...others,
		due_date: {
			day,
			time: current?.time ?? defaultTime,
		},
	}
}

/** The date shown for a task: when it is due, or else when it starts. */
export function templateTaskDate(task: TemplateTask): TemplateDate | null {
	return task.due_date ?? task.start_date ?? task.end_date ?? null
}

export function addDays(date: Date, days: number): Date {
	const result = new Date(date)
	result.setDate(result.getDate() + days)
	return result
}
