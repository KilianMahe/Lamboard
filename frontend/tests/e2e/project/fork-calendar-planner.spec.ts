// Fork: planning panel of the calendar (ticket #75).
import type {APIRequestContext, Page} from '@playwright/test'
import {test, expect} from '../../support/fixtures'
import {ProjectFactory} from '../../factories/project'
import {TaskFactory} from '../../factories/task'
import {createDefaultViews} from './prepareProjects'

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

const group = (page: Page, name: 'overdue' | 'undated') => page.locator(`[data-cy="forkPlanner-${name}"]`)
const dayOf = (locator: string, date: Date) => {
	const start = new Date(date)
	start.setHours(0, 0, 0, 0)
	return `[data-cy="${locator}"][data-day="${start.toISOString()}"]`
}

test.describe('Calendar planning panel (fork)', () => {
	test.beforeEach(async ({authenticatedPage}) => {
		await ProjectFactory.create(1, {
			id: 1,
			title: 'Home',
		})
		await createDefaultViews(1, 1)
		await TaskFactory.create(1, {
			id: 1,
			title: 'Late task',
			due_date: daysFromToday(-3, 17).toISOString(),
		})
		await TaskFactory.create(1, {
			id: 2,
			title: 'Late meeting',
			start_date: daysFromToday(-2, 9).toISOString(),
			end_date: daysFromToday(-2, 11).toISOString(),
		}, false)
		await TaskFactory.create(1, {
			id: 3,
			title: 'Someday',
		}, false)
		await TaskFactory.create(1, {
			id: 4,
			title: 'Another idea',
		}, false)
		await TaskFactory.create(1, {
			id: 5,
			title: 'Next month',
			due_date: daysFromToday(30, 12).toISOString(),
		}, false)
		await TaskFactory.create(1, {
			id: 6,
			title: 'Finished late',
			done: true,
			due_date: daysFromToday(-3, 17).toISOString(),
		}, false)
	})

	test('Should list only overdue and undated tasks, and search the undated ones', async ({authenticatedPage: page}) => {
		await page.goto('/calendar')
		await expect(group(page, 'overdue').getByRole('listitem')).toHaveCount(2)
		await expect(group(page, 'overdue')).toContainText('Late task')
		await expect(group(page, 'overdue')).toContainText('Late meeting')
		await expect(group(page, 'undated').getByRole('listitem')).toHaveCount(2)

		await page.locator('[data-cy="forkPlannerSearch"]').fill('someday')
		await expect(group(page, 'undated').getByRole('listitem')).toHaveCount(1)
		await expect(group(page, 'undated')).toContainText('Someday')
	})

	test('Should plan an undated task by dropping it on a time slot', async ({authenticatedPage: page, apiContext, userToken}) => {
		await page.goto('/projects/1/calendar?mode=week')
		const today = new Date()
		const column = page.locator(dayOf('forkCalendarColumn', today))
		// 48px per hour: 10:00.
		await group(page, 'undated').getByRole('listitem').filter({hasText: 'Someday'})
			.dragTo(column, {targetPosition: {x: 20, y: 480}})

		await expect(column.locator('[data-cy="forkCalendarBlock"]')).toContainText('Someday')
		await expect(group(page, 'undated').getByRole('listitem')).toHaveCount(1)
		const task = await readTask(apiContext, userToken, 3)
		expect(new Date(task.start_date)).toEqual(daysFromToday(0, 10))
		expect(new Date(task.end_date)).toEqual(daysFromToday(0, 11))

		await page.reload()
		await expect(column.locator('[data-cy="forkCalendarBlock"]')).toContainText('Someday')
	})

	test('Should move an overdue task to a day of the month', async ({authenticatedPage: page, apiContext, userToken}) => {
		await page.goto('/calendar')
		await group(page, 'overdue').getByRole('listitem').filter({hasText: 'Late task'})
			.dragTo(page.locator(dayOf('forkCalendarDay', new Date())), {targetPosition: {x: 40, y: 12}})

		await expect(group(page, 'overdue').getByRole('listitem')).toHaveCount(1)
		await expect(async () => {
			const task = await readTask(apiContext, userToken, 1)
			expect(new Date(task.due_date)).toEqual(daysFromToday(0, 17))
		}).toPass()
	})

	test('Should move every overdue task to today and undo it', async ({authenticatedPage: page, apiContext, userToken}) => {
		await page.goto('/calendar')
		await page.locator('[data-cy="forkPlannerPostponeAll"]').click()
		await expect(page.locator('.global-notification')).toContainText('2 tasks moved to today')
		await expect(group(page, 'overdue').getByRole('listitem')).toHaveCount(0)
		expect(new Date((await readTask(apiContext, userToken, 1)).due_date)).toEqual(daysFromToday(0, 17))
		const meeting = await readTask(apiContext, userToken, 2)
		expect(new Date(meeting.start_date)).toEqual(daysFromToday(0, 9))
		expect(new Date(meeting.end_date)).toEqual(daysFromToday(0, 11))
		expect(new Date((await readTask(apiContext, userToken, 5)).due_date)).toEqual(daysFromToday(30, 12))

		await page.locator('.global-notification').getByRole('button', {name: 'Undo'}).click()
		await expect(group(page, 'overdue').getByRole('listitem')).toHaveCount(2)
		expect(new Date((await readTask(apiContext, userToken, 1)).due_date)).toEqual(daysFromToday(-3, 17))
	})

	test('Should clear the date again when planning an undated task is undone', async ({authenticatedPage: page}) => {
		await page.goto('/calendar')
		await group(page, 'undated').getByRole('listitem').filter({hasText: 'Someday'})
			.locator('[data-cy="forkPlannerToday"]').click()
		await expect(group(page, 'undated').getByRole('listitem')).toHaveCount(1)
		await page.locator('.global-notification').getByRole('button', {name: 'Undo'}).click()
		await expect(group(page, 'undated').getByRole('listitem')).toHaveCount(2)
		await page.reload()
		await expect(group(page, 'undated').getByRole('listitem')).toHaveCount(2)
	})

	test('Should disappear when turned off in the settings', async ({authenticatedPage: page}) => {
		await page.goto('/user/settings/general')
		const setting = page.getByRole('checkbox', {name: /To plan/})
		await expect(setting).toBeChecked()
		await page.locator('label').filter({hasText: 'To plan'}).click()
		await page.locator('[data-cy="saveGeneralSettings"]').click()
		await expect(page.locator('.global-notification')).toContainText('Success')

		await page.goto('/calendar')
		await expect(page.locator('[data-cy="forkCalendarDay"]').first()).toBeVisible()
		await expect(page.locator('[data-cy="forkPlannerToggle"]')).toHaveCount(0)
		await expect(page.locator('[data-cy="forkPlanner"]')).toHaveCount(0)

		await page.goto('/user/settings/general')
		await expect(setting).not.toBeChecked()
	})

	test('Should remember that the panel was closed', async ({authenticatedPage: page}) => {
		await page.goto('/calendar')
		await expect(page.locator('[data-cy="forkPlanner"]')).toBeVisible()
		await page.locator('[data-cy="forkPlannerToggle"]').click()
		await expect(page.locator('[data-cy="forkPlanner"]')).toHaveCount(0)
		await page.reload()
		await expect(page.locator('[data-cy="forkPlannerToggle"]')).toContainText('2')
		await expect(page.locator('[data-cy="forkPlanner"]')).toHaveCount(0)
	})
})
