// Fork: swipe a task to complete or postpone it on a touch screen (ticket #78).
import type {APIRequestContext, Page} from '@playwright/test'
import {test, expect} from '../../support/fixtures'
import {swipe, touchCenter} from '../../support/touch'
import {ProjectFactory} from '../../factories/project'
import {TaskFactory} from '../../factories/task'
import {TaskPositionFactory} from '../../factories/task_positions'
import {UserProjectFactory} from '../../factories/users_project'
import {createDefaultViews} from '../project/prepareProjects'
import {updateUserSettings} from '../../support/updateUserSettings'

function daysFromToday(days: number, hours: number) {
	const date = new Date()
	date.setDate(date.getDate() + days)
	date.setHours(hours, 0, 0, 0)
	return date
}

async function readTask(apiContext: APIRequestContext, token: string, id: number) {
	const response = await apiContext.get(`/api/v2/tasks/${id}`, {headers: {Authorization: `Bearer ${token}`}})
	expect(response.ok()).toBeTruthy()
	return response.json()
}

const row = (page: Page, title: string) => page.locator('.tasks .single-task').filter({hasText: title})
const sheet = (page: Page) => page.locator('[data-cy="forkPostpone"]')

test.describe('Swiping tasks (fork)', () => {
	test.use({
		viewport: {
			width: 390,
			height: 780,
		},
		hasTouch: true,
		isMobile: true,
	})

	test.beforeEach(async ({authenticatedPage}) => {
		await ProjectFactory.create(1, {
			id: 1,
			title: 'Home',
		})
		await createDefaultViews(1, 1)
		await TaskFactory.create(1, {
			id: 1,
			title: 'Late task',
			start_date: daysFromToday(-5, 9).toISOString(),
			due_date: daysFromToday(-3, 17).toISOString(),
		})
		await TaskFactory.create(1, {
			id: 2,
			title: 'Undated task',
		}, false)
		for (let id = 3; id < 30; id++) {
			await TaskFactory.create(1, {
				id,
				title: `Filler ${id}`,
			}, false)
		}
		await TaskPositionFactory.seed(TaskPositionFactory.table, Array.from({length: 29}, (_, index) => ({
			task_id: index + 1,
			project_view_id: 1,
			position: [100, 250][index] ?? (index + 1) * 100,
		})))
		await authenticatedPage.goto('/projects/1/1')
	})

	test('Completes a task to the right, and undoes it', async ({authenticatedPage: page, apiContext, userToken}) => {
		await swipe(row(page, 'Late task'), 180)
		await expect(page.locator('.global-notification')).toContainText('marked as done')
		expect((await readTask(apiContext, userToken, 1)).done).toBe(true)
		await expect(page).toHaveURL(/\/projects\/1\/1/)

		await page.locator('.global-notification').getByText('Undo').click()
		await expect.poll(async () => (await readTask(apiContext, userToken, 1)).done).toBe(false)
	})

	test('Postpones an overdue task to the left with its start, and undoes it', async ({
		authenticatedPage: page,
		apiContext,
		userToken,
	}) => {
		const before = await readTask(apiContext, userToken, 1)
		await swipe(row(page, 'Late task'), -180)
		await sheet(page).getByText('Tomorrow').click()
		await expect(sheet(page)).toHaveCount(0)
		await expect(page.locator('.global-notification')).toContainText('is now due on')

		const task = await readTask(apiContext, userToken, 1)
		expect(new Date(task.due_date)).toEqual(daysFromToday(1, 17))
		expect(new Date(task.start_date)).toEqual(daysFromToday(-1, 9))

		await page.locator('.global-notification').getByText('Undo').click()
		await expect.poll(async () => (await readTask(apiContext, userToken, 1)).due_date).toBe(before.due_date)
		expect((await readTask(apiContext, userToken, 1)).start_date).toBe(before.start_date)
	})

	test('Gives a date to a task without any', async ({authenticatedPage: page, apiContext, userToken}) => {
		await swipe(row(page, 'Undated task'), -180)
		await expect(sheet(page).getByText('Remove due date')).toHaveCount(0)
		await sheet(page).getByText('Tomorrow').click()
		await expect.poll(async () => new Date((await readTask(apiContext, userToken, 2)).due_date))
			.toEqual(daysFromToday(1, 12))
	})

	test('Completes a task on the overview', async ({authenticatedPage: page, apiContext, userToken}) => {
		await page.goto('/')
		await swipe(row(page, 'Late task'), 180)
		await expect(row(page, 'Late task')).toHaveCount(0)
		expect((await readTask(apiContext, userToken, 1)).done).toBe(true)
	})

	test('Does nothing on a short swipe or a scroll', async ({authenticatedPage: page, apiContext, userToken}) => {
		const late = row(page, 'Late task')
		const touch = await touchCenter(late)
		await touch.moveBy(50, 0)
		await expect(page.locator('[data-cy="forkSwipe"]')).toBeVisible()
		await expect(page.locator('[data-cy="forkSwipe"]')).not.toHaveClass(/is-armed/)
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
		await touch.end()
		await expect(page.locator('[data-cy="forkSwipe"]')).toHaveCount(0)

		await swipe(row(page, 'Filler 6'), 20, -250)
		await expect.poll(() => page.evaluate(() => document.scrollingElement!.scrollTop
			+ (document.querySelector('.app-content')?.scrollTop ?? 0))).toBeGreaterThan(50)

		await expect(sheet(page)).toHaveCount(0)
		await expect(page.locator('.global-notification').getByText('Undo')).toHaveCount(0)
		expect((await readTask(apiContext, userToken, 1)).done).toBe(false)
		await expect(page).toHaveURL(/\/projects\/1\/1/)
	})

	test('Still opens a task on a tap', async ({authenticatedPage: page}) => {
		await row(page, 'Undated task').tap()
		await expect(page).toHaveURL(/\/tasks\/2/)
	})

	test('Still reorders the tasks by their handle', async ({authenticatedPage: page}) => {
		const titles = page.locator('.tasks .single-task .task-link')
		await expect(titles.nth(0)).toHaveText('Late task')
		const touch = await touchCenter(row(page, 'Late task').locator('.handle'))
		await touch.moveBy(0, 45)
		await expect(page.locator('[data-cy="forkSwipe"]')).toHaveCount(0)
		const saved = page.waitForResponse(response => response.url().includes('/tasks/1/position'))
		await touch.end()
		expect((await saved).ok()).toBe(true)
		await page.reload()
		await expect(titles.nth(0)).toHaveText('Undated task')
		await expect(titles.nth(1)).toHaveText('Late task')
	})

	test('Can be turned off in the settings', async ({authenticatedPage: page, apiContext, userToken}) => {
		await updateUserSettings(apiContext, userToken, {frontend_settings: {fork_swipe_tasks: false}})
		await page.reload()
		const touch = await touchCenter(row(page, 'Late task'))
		await touch.moveBy(180, 0)
		await expect(page.locator('[data-cy="forkSwipe"]')).toHaveCount(0)
		await touch.end()
		expect((await readTask(apiContext, userToken, 1)).done).toBe(false)
	})
})

test.describe('Swiping read-only tasks (fork)', () => {
	test.use({
		viewport: {
			width: 390,
			height: 780,
		},
		hasTouch: true,
		isMobile: true,
	})

	test('Leaves the tasks of a read-only project alone', async ({authenticatedPage: page}) => {
		await ProjectFactory.create(1, {
			id: 1,
			owner_id: 2,
		})
		await createDefaultViews(1, 1)
		await UserProjectFactory.create(1, {
			project_id: 1,
			user_id: 1,
			permission: 0,
		})
		await TaskFactory.create(1, {
			id: 1,
			title: 'Read only',
		})
		await page.goto('/projects/1/1')
		const touch = await touchCenter(row(page, 'Read only'))
		await touch.moveBy(180, 0)
		await expect(page.locator('[data-cy="forkSwipe"]')).toHaveCount(0)
		await touch.end()
	})
})
