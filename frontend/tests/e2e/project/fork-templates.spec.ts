// Fork: task and project templates.
import type {APIRequestContext, Page} from '@playwright/test'
import {test, expect} from '../../support/fixtures'
import {BucketFactory} from '../../factories/bucket'
import {LabelFactory} from '../../factories/labels'
import {LabelTaskFactory} from '../../factories/label_task'
import {ProjectFactory} from '../../factories/project'
import {ProjectViewFactory} from '../../factories/project_view'
import {TaskBucketFactory} from '../../factories/task_buckets'
import {TaskFactory} from '../../factories/task'
import {TaskRelationFactory} from '../../factories/task_relation'

const auth = (token: string) => ({headers: {Authorization: `Bearer ${token}`}})

async function read(apiContext: APIRequestContext, token: string, path: string) {
	const response = await apiContext.get(`/api/v2${path}`, auth(token))
	expect(response.ok()).toBeTruthy()
	return response.json()
}

async function createTemplate(apiContext: APIRequestContext, token: string, kind: string, sourceId: number, title: string) {
	const response = await apiContext.post('/api/v2/templates', {
		...auth(token),
		data: {
			kind,
			source_id: sourceId,
			title,
		},
	})
	expect(response.ok()).toBeTruthy()
	return (await response.json()).id as number
}

function daysFromNow(days: number, hours: number) {
	const date = new Date()
	date.setDate(date.getDate() + days)
	date.setHours(hours, 0, 0, 0)
	return date
}

const dialog = (page: Page, name: string) => page.getByRole('dialog', {name})

test.describe('Templates (fork)', () => {
	test.beforeEach(async ({authenticatedPage}) => {
		await ProjectFactory.create(1, {
			id: 1,
			title: 'Release 1.0',
		})
		await ProjectViewFactory.create(1, {
			id: 1,
			project_id: 1,
			title: 'List',
			view_kind: 0,
			position: 100,
		})
		await ProjectViewFactory.create(1, {
			id: 4,
			project_id: 1,
			title: 'Kanban',
			view_kind: 3,
			position: 200,
			bucket_configuration_mode: 1,
			default_bucket_id: 1,
			done_bucket_id: 3,
		}, false)
		await BucketFactory.create(1, {
			id: 1,
			title: 'To-Do',
			project_view_id: 4,
			position: 100,
		})
		await BucketFactory.create(1, {
			id: 2,
			title: 'Review',
			project_view_id: 4,
			position: 200,
		}, false)
		await BucketFactory.create(1, {
			id: 3,
			title: 'Done',
			project_view_id: 4,
			position: 300,
		}, false)
		await TaskFactory.create(1, {
			id: 1,
			title: 'Write the notes',
			due_date: daysFromNow(-20, 18).toISOString(),
		})
		await TaskFactory.create(1, {
			id: 2,
			title: 'Proofread them',
			index: 2,
			due_date: daysFromNow(-17, 18).toISOString(),
		}, false)
		await TaskFactory.create(1, {
			id: 3,
			title: 'Publish',
			index: 3,
			done: true,
		}, false)
		await TaskRelationFactory.create(1, {
			id: 1,
			task_id: 1,
			other_task_id: 2,
			relation_kind: 'subtask',
		})
		await TaskRelationFactory.create(1, {
			id: 2,
			task_id: 2,
			other_task_id: 1,
			relation_kind: 'parenttask',
		}, false)
		await LabelFactory.create(1, {
			id: 1,
			title: 'docs',
		})
		await LabelTaskFactory.create(1, {
			id: 1,
			task_id: 1,
			label_id: 1,
		})
		await TaskBucketFactory.create(1, {
			task_id: 1,
			bucket_id: 1,
			project_view_id: 4,
		})
		await TaskBucketFactory.create(1, {
			task_id: 2,
			bucket_id: 2,
			project_view_id: 4,
		}, false)
		await TaskBucketFactory.create(1, {
			task_id: 3,
			bucket_id: 3,
			project_view_id: 4,
		}, false)
	})

	test('Should save a project as a template and create a project from it', async ({authenticatedPage: page, apiContext, userToken}) => {
		await page.goto('/projects/1/overview')
		await page.locator('[data-cy="forkProjectSettings"]').getByText('Save as template').click()
		const save = dialog(page, 'Save as template')
		await expect(save.getByLabel('Name of the template')).toHaveValue('Release 1.0')
		await save.getByLabel('Name of the template').fill('Release')
		await save.getByRole('button', {name: 'Save', exact: true}).click()
		await expect(page.locator('.global-notification')).toContainText('The template was saved')
		await expect(page).toHaveURL(/projects\/1\/overview/)

		await page.goto('/projects/new')
		await page.locator('[data-cy="forkTemplatePicker"] select').selectOption({label: 'Release'})
		const use = dialog(page, 'New project from a template')
		await expect(use.locator('[data-cy="forkTemplateTasks"] li')).toHaveCount(3)
		await use.getByLabel('Title').fill('Release 2.0')
		const start = daysFromNow(10, 12)
		const pad = (value: number) => String(value).padStart(2, '0')
		await use.getByLabel('Start date').fill(`${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`)
		await use.getByRole('button', {name: 'Create project'}).click()

		await expect(page).toHaveURL(/projects\/\d+\/\d+/)
		expect(page.url()).not.toContain('/projects/1/')
		await expect(page.getByText('Write the notes')).toBeVisible()
		const id = Number(page.url().match(/projects\/(\d+)/)?.[1])
		const project = await read(apiContext, userToken, `/projects/${id}`)
		expect(project.title).toBe('Release 2.0')

		const {items} = await read(apiContext, userToken, `/projects/${id}/tasks`)
		const byTitle = Object.fromEntries(items.map((task: {title: string}) => [task.title, task]))
		expect(Object.keys(byTitle).sort()).toEqual(['Proofread them', 'Publish', 'Write the notes'])
		expect(byTitle.Publish.done).toBe(false)
		expect(byTitle['Write the notes'].labels[0].title).toBe('docs')
		expect(new Date(byTitle['Write the notes'].due_date).toDateString()).toBe(start.toDateString())
		expect(new Date(byTitle['Proofread them'].due_date).toDateString()).toBe(daysFromNow(13, 18).toDateString())

		const kanban = project.views.find((view: {view_kind: string}) => view.view_kind === 'kanban')
		await page.goto(`/projects/${id}/${kanban.id}`)
		await expect(page.locator('.kanban .bucket', {hasText: 'Review'})).toContainText('Proofread them')
	})

	test('Should save a task as a template and create a task from it', async ({authenticatedPage: page, apiContext, userToken}) => {
		await page.goto('/tasks/1')
		await page.locator('[data-cy="taskDetail.moreActions"]').click()
		await page.locator('[data-cy="forkSaveAsTemplate"]').click()
		await dialog(page, 'Save as template').getByRole('button', {name: 'Save', exact: true}).click()
		await expect(page.locator('.global-notification')).toContainText('The template was saved')
		await expect(page).toHaveURL(/tasks\/1$/)

		await page.goto('/projects/1/tasks/new')
		await page.locator('[data-cy="forkTemplatePicker"] select').selectOption({label: 'Write the notes'})
		const use = dialog(page, 'New task from a template')
		await expect(use.locator('[data-cy="forkTemplateTasks"] li')).toHaveCount(2)
		await use.getByLabel('Title').fill('Notes for 2.0')
		await use.getByRole('button', {name: 'Create task'}).click()

		await expect(page).toHaveURL(/tasks\/\d+$/)
		await expect(page.locator('.task-view')).toContainText('Notes for 2.0')
		await expect(page.locator('.task-view')).toContainText('Proofread them')
		const task = await read(apiContext, userToken, `/tasks/${page.url().match(/tasks\/(\d+)/)?.[1]}`)
		expect(task.project_id).toBe(1)
		expect(task.related_tasks.subtask).toHaveLength(1)
	})

	test('Should change, replace and delete a template', async ({authenticatedPage: page, apiContext, userToken}) => {
		const id = await createTemplate(apiContext, userToken, 'project', 1, 'Release')
		await page.goto('/')
		await page.locator('[data-cy="forkNavTemplates"]').click()
		const card = page.locator('[data-cy="forkTemplates-project"] li')
		await expect(card).toContainText('3 tasks')

		await card.getByRole('link', {name: 'Edit the template Release'}).click()
		const edit = dialog(page, 'Edit template')
		await edit.getByRole('button', {name: 'Remove Write the notes from the template'}).click()
		await expect(edit.locator('li')).toHaveCount(1)
		await edit.getByRole('button', {name: 'Add a task'}).click()
		await expect(edit.getByRole('button', {name: 'Save', exact: true})).toBeDisabled()
		await page.keyboard.type('Announce')
		await edit.getByLabel('Due day of Announce').fill('5')
		await edit.getByRole('button', {name: 'Save', exact: true}).click()
		await expect(card).toContainText('2 tasks')
		const changed = await read(apiContext, userToken, `/templates/${id}`)
		expect(changed.tasks.map((task: {title: string}) => task.title)).toEqual(['Publish', 'Announce'])
		expect(changed.tasks[1].due_date.day).toBe(5)

		await page.goto('/projects/1/settings/template')
		const save = dialog(page, 'Save as template')
		await save.getByLabel('Save in').selectOption({label: 'Replace “Release”'})
		await save.getByRole('button', {name: 'Replace the template'}).click()
		await expect.poll(async () => (await read(apiContext, userToken, '/templates')).map(
			(template: {id: number, task_count: number}) => [template.id, template.task_count],
		)).toEqual([[id, 3]])

		await page.goto('/templates')
		await card.getByRole('button', {name: 'Delete the template Release'}).click()
		await page.locator('[data-cy="modalPrimary"]').click()
		await expect(card).toHaveCount(0)
		expect(await read(apiContext, userToken, '/templates')).toEqual([])
	})

	test('Should not offer templates when there are none', async ({authenticatedPage: page}) => {
		await page.goto('/projects/new')
		await expect(page.getByLabel('Title')).toBeVisible()
		await expect(page.locator('[data-cy="forkTemplatePicker"]')).toHaveCount(0)
		await page.goto('/templates')
		await expect(page.locator('[data-cy="forkTemplates"]')).toContainText('Save as template')
	})
})
