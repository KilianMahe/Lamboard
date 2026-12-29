// Fork: pages, settings and actions on the open task in the search palette (ticket #82).
import type {APIRequestContext, Page} from '@playwright/test'
import {test, expect} from '../../support/fixtures'
import {BucketFactory} from '../../factories/bucket'
import {TaskFactory} from '../../factories/task'
import {TaskBucketFactory} from '../../factories/task_buckets'
import {UserProjectFactory} from '../../factories/users_project'
import {ProjectFactory} from '../../factories/project'
import {createProjects} from '../project/prepareProjects'
import {workerApiRootUrl} from '../../support/apiUrl'

const paletteOf = (page: Page) => page.locator('.quick-actions')
const commandOf = (page: Page, name: string) => paletteOf(page).getByTestId('forkPaletteCommand').filter({hasText: name})

async function openPalette(page: Page) {
	// The shortcut only works once the app is there.
	await expect(page.locator('.menu-container')).toBeAttached()
	await page.keyboard.press('ControlOrMeta+k')
	await expect(paletteOf(page).locator('.action-input input')).toBeFocused()
}

async function openTask(page: Page, id: number) {
	await page.goto(`/tasks/${id}`)
	await expect(page.locator('.task-view h1')).toBeVisible()
}

async function storedTask(apiContext: APIRequestContext, token: string, id: number) {
	const response = await apiContext.get(`${workerApiRootUrl()}/api/v2/tasks/${id}`, {
		headers: {Authorization: `Bearer ${token}`},
	})
	expect(response.ok()).toBe(true)
	return response.json()
}

test.describe('Command palette (fork)', () => {
	test('Goes to a page and to a settings page with Enter', async ({authenticatedPage: page}) => {
		await page.goto('/')
		await openPalette(page)
		await expect(commandOf(page, 'Trash')).toBeVisible()
		await expect(commandOf(page, 'Sessions')).toHaveCount(0)

		await page.keyboard.type('trash')
		await page.keyboard.press('Enter')
		await expect(page).toHaveURL(/\/trash\/tasks$/)
		await expect(paletteOf(page)).toHaveCount(0)

		await openPalette(page)
		// Not in the title of the page: the password is changed in "Account".
		await page.keyboard.type('password')
		await page.keyboard.press('Enter')
		await expect(page).toHaveURL(/\/user\/settings\/account$/)
	})

	test('Offers no task action when no task is open', async ({authenticatedPage: page}) => {
		await createProjects(1)
		await TaskFactory.create(1)
		await openTask(page, 1)
		await openPalette(page)
		await expect(commandOf(page, 'Mark as done')).toBeVisible()
		await page.keyboard.press('Escape')

		await page.goto('/labels')
		await openPalette(page)
		await expect(commandOf(page, 'Trash')).toBeVisible()
		await expect(commandOf(page, 'Mark as done')).toHaveCount(0)
	})

	test('Changes the open task', async ({authenticatedPage: page, apiContext, userToken}) => {
		await createProjects(1)
		await TaskFactory.create(1)
		await openTask(page, 1)

		await openPalette(page)
		await page.keyboard.type('urgent')
		await page.keyboard.press('Enter')
		await expect.poll(async () => (await storedTask(apiContext, userToken, 1)).priority).toBe(4)

		await openPalette(page)
		await page.keyboard.type('due tomorrow')
		await page.keyboard.press('Enter')
		const tomorrow = new Date()
		tomorrow.setDate(tomorrow.getDate() + 1)
		await expect.poll(async () => new Date((await storedTask(apiContext, userToken, 1)).due_date).toDateString())
			.toBe(tomorrow.toDateString())

		// From a focused result, Enter must not toggle twice.
		await openPalette(page)
		await page.keyboard.type('mark as done')
		await page.keyboard.press('ArrowDown')
		await page.keyboard.press('Enter')
		await expect.poll(async () => (await storedTask(apiContext, userToken, 1)).done).toBe(true)
		await page.reload()
		await expect(page.locator('.button--mark-done')).not.toHaveClass(/is-pending/)
		await openPalette(page)
		await expect(commandOf(page, 'Mark as not done')).toBeVisible()
	})

	test('Puts the focus on the field to edit, also in a task opened over a board', async ({authenticatedPage: page}) => {
		await createProjects(1)
		const [bucket] = await BucketFactory.create(1, {project_view_id: 4})
		const [task] = await TaskFactory.create(1)
		await TaskBucketFactory.create(1, {
			task_id: task.id,
			bucket_id: bucket.id,
			project_view_id: 4,
		})
		await page.goto('/projects/1/4')
		await page.locator('.kanban .task-item').first().click()
		await expect(page.locator('dialog .task-view h1')).toBeVisible()

		await openPalette(page)
		await page.keyboard.type('labels')
		await page.keyboard.press('Enter')
		await expect(paletteOf(page)).toHaveCount(0)
		await expect(page.locator('dialog .property', {hasText: 'Labels'}).locator('input')).toBeFocused()

		await openPalette(page)
		await page.keyboard.type('change due')
		await page.keyboard.press('Enter')
		await expect(page.locator('.datepicker-popup')).toBeVisible()
	})

	test('Never deletes on a plain Enter', async ({authenticatedPage: page, apiContext, userToken}) => {
		await createProjects(1)
		await TaskFactory.create(1)
		await openTask(page, 1)

		await openPalette(page)
		await page.keyboard.type('delete the task')
		await expect(commandOf(page, 'Delete the task')).toBeVisible()
		await page.keyboard.press('Enter')
		await expect(paletteOf(page)).toBeVisible()
		expect((await storedTask(apiContext, userToken, 1)).id).toBe(1)

		await page.keyboard.press('ArrowDown')
		await page.keyboard.press('Enter')
		await expect(page).toHaveURL(/\/projects\/1\/\d+$/)
	})

	test('Only copies the link of a read-only task', async ({authenticatedPage: page}) => {
		await ProjectFactory.create(1, {
			id: 2,
			owner_id: 2,
		})
		await UserProjectFactory.create(1, {
			project_id: 2,
			user_id: 1,
			permission: 0,
		})
		await TaskFactory.create(1, {
			id: 1,
			project_id: 2,
		})
		await openTask(page, 1)
		await openPalette(page)
		await expect(commandOf(page, 'Copy the link to the task')).toBeVisible()
		await expect(commandOf(page, 'Mark as done')).toHaveCount(0)
		await expect(commandOf(page, 'Delete the task')).toHaveCount(0)
	})
})
