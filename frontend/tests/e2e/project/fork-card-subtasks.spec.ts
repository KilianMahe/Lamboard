// Fork: unfold and check the subtasks of a kanban card (ticket #76).
import type {APIRequestContext, Page} from '@playwright/test'
import {test, expect} from '../../support/fixtures'
import {BucketFactory} from '../../factories/bucket'
import {ProjectFactory} from '../../factories/project'
import {ProjectViewFactory} from '../../factories/project_view'
import {TaskFactory} from '../../factories/task'
import {TaskBucketFactory} from '../../factories/task_buckets'
import {TaskRelationFactory} from '../../factories/task_relation'
import {UserFactory} from '../../factories/user'
import {UserProjectFactory} from '../../factories/users_project'

const VIEW = 4
const PARENT = 1
const SUBTASKS = [
	[2, 'Pack the boxes'],
	[3, 'Rent a van'],
] as const

const card = (page: Page) => page.locator(`.kanban .task-item[data-task-id="${PARENT}"]`)
const toggle = (page: Page) => card(page).getByTestId('forkCardSubtasksToggle')
const checkbox = (page: Page, title: string) => card(page).getByRole('checkbox', {name: title})
const checkmark = (page: Page, title: string) => card(page).locator('li').filter({hasText: title}).locator('label')

async function isDone(apiContext: APIRequestContext, token: string, id: number) {
	const response = await apiContext.get(`/api/v2/tasks/${id}`, {headers: {Authorization: `Bearer ${token}`}})
	expect(response.ok()).toBeTruthy()
	return (await response.json()).done
}

async function relateSubtask(id: number, truncate: boolean) {
	await TaskRelationFactory.create(1, {
		id: id * 2,
		task_id: PARENT,
		other_task_id: id,
		relation_kind: 'subtask',
	}, truncate)
	await TaskRelationFactory.create(1, {
		id: id * 2 + 1,
		task_id: id,
		other_task_id: PARENT,
		relation_kind: 'parenttask',
	}, false)
}

async function seedBoard() {
	await ProjectFactory.create(1, {
		id: 1,
		title: 'Home',
	})
	await ProjectViewFactory.create(1, {
		id: VIEW,
		project_id: 1,
		view_kind: 3,
		bucket_configuration_mode: 1,
	})
	const buckets = await BucketFactory.create(2, {project_view_id: VIEW})
	await TaskFactory.create(1, {
		id: PARENT,
		project_id: 1,
		title: 'Move house',
	})
	await TaskBucketFactory.create(1, {
		task_id: PARENT,
		bucket_id: buckets[0].id,
		project_view_id: VIEW,
	})
	for (const [index, [id, title]] of SUBTASKS.entries()) {
		await TaskFactory.create(1, {
			id,
			project_id: 1,
			title,
		}, false)
		await TaskBucketFactory.create(1, {
			task_id: id,
			bucket_id: buckets[1].id,
			project_view_id: VIEW,
		}, false)
		await relateSubtask(id, index === 0)
	}
}

test.describe('Subtasks on a kanban card (fork)', () => {
	test.beforeEach(async ({authenticatedPage: page}) => {
		await seedBoard()
		await page.goto(`/projects/1/${VIEW}`)
	})

	test('Unfolds, checks a subtask off and undoes it', async ({authenticatedPage: page, apiContext, userToken}) => {
		await expect(toggle(page)).toHaveText('0/2')
		await expect(checkbox(page, 'Rent a van')).toHaveCount(0)
		await toggle(page).click()

		await checkmark(page, 'Rent a van').click()
		await expect(checkbox(page, 'Rent a van')).toBeChecked()
		await expect(toggle(page)).toHaveText('1/2')
		await expect.poll(() => isDone(apiContext, userToken, 3)).toBe(true)
		expect(await isDone(apiContext, userToken, PARENT)).toBe(false)
		await expect(page).toHaveURL(new RegExp(`/projects/1/${VIEW}$`))

		await page.locator('.global-notification').getByText('Undo').click()
		await expect(toggle(page)).toHaveText('0/2')
		await expect.poll(() => isDone(apiContext, userToken, 3)).toBe(false)

		await page.reload()
		await expect(checkbox(page, 'Rent a van')).not.toBeChecked()
		await toggle(page).click()
		await expect(checkbox(page, 'Rent a van')).toHaveCount(0)
		await page.reload()
		await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false')
	})

	test('Ctrl+click between the subtasks leaves the parent alone', async ({
		authenticatedPage: page,
		apiContext,
		userToken,
	}) => {
		await toggle(page).click()
		await card(page).getByRole('list').click({
			modifiers: ['Control'],
			position: {
				x: 2,
				y: 2,
			},
		})
		await checkmark(page, 'Pack the boxes').click()
		await expect.poll(() => isDone(apiContext, userToken, 2)).toBe(true)
		expect(await isDone(apiContext, userToken, PARENT)).toBe(false)
	})

	test('Opens a subtask over the board', async ({authenticatedPage: page}) => {
		await toggle(page).click()
		await card(page).getByRole('link', {name: 'Pack the boxes'}).click()
		await expect(page).toHaveURL(/\/tasks\/2$/)
		await expect(page.locator('dialog[open]')).toContainText('Pack the boxes')
		await expect(card(page)).toBeAttached()
	})

	test('Space on the button or a checkbox does not open the quick look', async ({authenticatedPage: page}) => {
		await toggle(page).focus()
		await page.keyboard.press('Space')
		await expect(checkbox(page, 'Pack the boxes')).toBeVisible()
		await checkbox(page, 'Pack the boxes').focus()
		await page.keyboard.press('Space')
		await expect(toggle(page)).toHaveText('1/2')
		await expect(page.getByTestId('forkTaskPeek')).toHaveCount(0)
	})

	test('Shows a subtask added from the open task', async ({authenticatedPage: page}) => {
		await card(page).getByRole('link', {name: 'Move house'}).click()
		const dialog = page.locator('dialog[open]')
		await dialog.locator('#showRelatedTasksFormButton').click()
		await dialog.locator('.task-relations select').selectOption('subtask')
		const search = dialog.locator('.task-relation-search-field input')
		await search.fill('Call the landlord')
		await search.press('Enter')
		await expect(dialog.locator('.related-tasks')).toContainText('Call the landlord')
		await page.goBack()
		await expect(toggle(page)).toHaveText('0/3')
	})
})

test('A subtask of a read-only project cannot be checked (fork)', async ({authenticatedPage: page}) => {
	await seedBoard()
	await UserFactory.create(1, {id: 2}, false)
	await ProjectFactory.create(1, {
		id: 2,
		title: 'Shared',
		owner_id: 2,
	}, false)
	await UserProjectFactory.create(1, {
		project_id: 2,
		user_id: 1,
		permission: 0,
	})
	await TaskFactory.create(1, {
		id: 9,
		project_id: 2,
		title: 'Sign the lease',
		created_by_id: 2,
	}, false)
	await relateSubtask(9, false)

	await page.goto(`/projects/1/${VIEW}`)
	await toggle(page).click()
	await expect(checkbox(page, 'Pack the boxes')).toBeEnabled()
	await expect(checkbox(page, 'Sign the lease')).toBeDisabled()
})

test.describe('Subtasks on a kanban card with a finger (fork)', () => {
	test.use({
		viewport: {
			width: 390,
			height: 780,
		},
		hasTouch: true,
		isMobile: true,
	})

	test('Unfolds and checks above the drag handle', async ({authenticatedPage: page, apiContext, userToken}) => {
		await seedBoard()
		await page.goto(`/projects/1/${VIEW}`)
		await toggle(page).tap()
		await checkmark(page, 'Pack the boxes').tap()
		await checkmark(page, 'Rent a van').tap()
		await expect(toggle(page)).toHaveText('2/2')
		await expect.poll(() => isDone(apiContext, userToken, 2)).toBe(true)
		await expect.poll(() => isDone(apiContext, userToken, 3)).toBe(true)
		await expect(page).toHaveURL(new RegExp(`/projects/1/${VIEW}$`))
	})
})
