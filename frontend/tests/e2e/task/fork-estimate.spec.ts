// Fork: estimated duration of tasks and load of the day.
import type {APIRequestContext, Page} from '@playwright/test'
import {test, expect} from '../../support/fixtures'
import {BucketFactory} from '../../factories/bucket'
import {ProjectFactory} from '../../factories/project'
import {TaskFactory} from '../../factories/task'
import {TaskBucketFactory} from '../../factories/task_buckets'
import {TimeEntryFactory} from '../../factories/time_entry'
import {createDefaultViews} from '../project/prepareProjects'

function today(hours: number, minutes = 0) {
	const date = new Date()
	date.setHours(hours, minutes, 0, 0)
	return date
}

const auth = (token: string) => ({headers: {Authorization: `Bearer ${token}`}})

async function setEstimate(apiContext: APIRequestContext, token: string, id: number, minutes: number) {
	const response = await apiContext.put(`/api/v2/tasks/${id}/estimate`, {
		...auth(token),
		data: {minutes},
	})
	expect(response.ok()).toBeTruthy()
}

async function readEstimate(apiContext: APIRequestContext, token: string, id: number) {
	const response = await apiContext.get(`/api/v2/tasks/${id}/estimate`, auth(token))
	expect(response.ok()).toBeTruthy()
	return (await response.json()).minutes
}

const input = (page: Page) => page.locator('[data-cy="forkEstimateInput"]')
const load = (page: Page) => page.locator('[data-cy="forkDayLoad"]')

test.describe('Task estimates (fork)', () => {
	test.beforeEach(async ({authenticatedPage}) => {
		await ProjectFactory.create(1, {
			id: 1,
			title: 'Home',
		})
		await createDefaultViews(1, 1)
		await TaskFactory.create(1, {
			id: 1,
			title: 'Write the report',
			due_date: today(17).toISOString(),
		})
		await TaskFactory.create(1, {
			id: 2,
			title: 'Team meeting',
			start_date: today(9).toISOString(),
			end_date: today(10).toISOString(),
		}, false)
		await TaskFactory.create(1, {
			id: 3,
			title: 'Call the bank',
			due_date: today(18).toISOString(),
		}, false)
		await TaskFactory.create(1, {
			id: 4,
			title: 'Someday',
		}, false)
	})

	test('Should save a typed or picked duration and remove it again', async ({authenticatedPage: page, apiContext, userToken}) => {
		await page.goto('/tasks/1')
		await input(page).fill('1h30')
		await input(page).press('Enter')
		await expect(input(page)).toHaveValue('1h 30m')
		await expect.poll(() => readEstimate(apiContext, userToken, 1)).toBe(90)

		await page.reload()
		await expect(input(page)).toHaveValue('1h 30m')

		await input(page).focus()
		await page.locator('.property-estimate').getByRole('button', {name: '2h', exact: true}).click()
		await expect(input(page)).toHaveValue('2h')
		await expect.poll(() => readEstimate(apiContext, userToken, 1)).toBe(120)

		await input(page).fill('later')
		await input(page).blur()
		await expect(page.locator('.property-estimate')).toContainText('Enter a duration')
		expect(await readEstimate(apiContext, userToken, 1)).toBe(120)

		await input(page).fill('')
		await input(page).blur()
		await expect.poll(() => readEstimate(apiContext, userToken, 1)).toBe(0)
	})

	test('Should compare the tracked time with the estimate', async ({authenticatedPage: page, apiContext, userToken, currentUser}) => {
		await setEstimate(apiContext, userToken, 1, 60)
		await TimeEntryFactory.create(1, {
			user_id: currentUser.id,
			task_id: 1,
			start_time: new Date(Date.now() - 80 * 60_000).toISOString(),
			end_time: new Date().toISOString(),
		})
		await page.goto('/tasks/1')
		const tracked = page.locator('[data-cy="forkEstimateTracked"]')
		await expect(tracked).toContainText('1h 20m tracked of 1h')
		await expect(tracked).toContainText('20m over the estimate')
	})

	test('Should show the estimate in the list and on the kanban card', async ({authenticatedPage: page, apiContext, userToken}) => {
		await setEstimate(apiContext, userToken, 1, 45)
		await page.goto('/projects/1/1')
		await expect(page.locator('[data-task-id="1"] [data-cy="forkEstimateBadge"]')).toContainText('45m')
		await expect(page.locator('[data-cy="forkEstimateBadge"]')).toHaveCount(1)
		await BucketFactory.create(1, {project_view_id: 4})
		await TaskBucketFactory.create(1, {
			task_id: 1,
			bucket_id: 1,
			project_view_id: 4,
		})
		await page.goto('/projects/1/4')
		await expect(page.locator('.kanban [data-task-id="1"] [data-cy="forkEstimateBadge"]')).toContainText('45m')
	})

	test('Should add up the day on the overview and follow a completed task', async ({authenticatedPage: page, apiContext, userToken}) => {
		await page.goto('/')
		await expect(page.locator('[data-cy="showTasks"]')).toContainText('Write the report')
		await expect(load(page)).toHaveCount(0)

		await setEstimate(apiContext, userToken, 1, 90)
		await setEstimate(apiContext, userToken, 2, 60)
		await setEstimate(apiContext, userToken, 4, 600)
		await page.reload()
		await expect(load(page)).toContainText('3 tasks, 2h 30m')
		await expect(load(page)).toContainText('1 without a duration')
		await expect(load(page)).toContainText('Done0m')

		await page.locator('[data-cy="showTasks"] [data-task-id="1"] .fancy-checkbox').click()
		await expect(load(page)).toContainText('Done1h 30m')
		await expect(load(page)).toContainText('3 tasks, 2h 30m')
		await page.reload()
		await expect(load(page)).toContainText('Done1h 30m')
	})

	test('Should show the load of a day in the calendar', async ({authenticatedPage: page, apiContext, userToken}) => {
		await setEstimate(apiContext, userToken, 1, 90)
		await setEstimate(apiContext, userToken, 2, 60)
		await page.goto('/calendar?mode=week')
		const day = page.locator('[data-cy="forkCalendarDayLoad"]')
		await expect(day).toHaveText('2h 30m')
		await expect(day).toHaveAttribute('title', '3 tasks, 2h 30m (1 without a duration)')
		await page.goto('/calendar')
		await expect(day).toHaveText('2h 30m')
		await page.setViewportSize({width: 390, height: 844})
		await page.goto('/calendar?mode=week')
		await expect(day).toHaveText('3 tasks, 2h 30m')
	})

	test('Should plan a task for as long as its estimate', async ({authenticatedPage: page, apiContext, userToken}) => {
		await setEstimate(apiContext, userToken, 4, 150)
		await page.goto('/projects/1/calendar?mode=week')
		const day = new Date()
		day.setHours(0, 0, 0, 0)
		const column = page.locator(`[data-cy="forkCalendarColumn"][data-day="${day.toISOString()}"]`)
		const row = page.locator('[data-cy="forkPlanner-undated"]').getByRole('listitem').filter({hasText: 'Someday'})
		await expect(row).toContainText('2h 30m')
		// 48px per hour: 12:00.
		await row.dragTo(column, {targetPosition: {x: 20, y: 576}})
		await expect(column.locator('[data-cy="forkCalendarBlock"]').filter({hasText: 'Someday'})).toBeVisible()
		const task = await (await apiContext.get('/api/v2/tasks/4', auth(userToken))).json()
		expect(new Date(task.start_date)).toEqual(today(12))
		expect(new Date(task.end_date)).toEqual(today(14, 30))
	})

	test('Should create a task with an estimate', async ({authenticatedPage: page, apiContext, userToken}) => {
		await page.goto('/projects/1/tasks/new')
		await page.getByPlaceholder('What needs to be done?').fill('Prepare the slides')
		await input(page).fill('2h')
		await page.getByRole('button', {name: 'Create task'}).click()
		await expect(async () => {
			const {items} = await (await apiContext.get('/api/v2/tasks?q=slides', auth(userToken))).json()
			expect(await readEstimate(apiContext, userToken, items[0].id)).toBe(120)
		}).toPass()
	})
})
