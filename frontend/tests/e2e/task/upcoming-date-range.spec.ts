import {test, expect} from '../../support/fixtures'
import type {Page} from '@playwright/test'
import {ProjectFactory} from '../../factories/project'
import {TaskFactory} from '../../factories/task'

function dateKey(date: Date) {
	const month = String(date.getMonth() + 1).padStart(2, '0')
	const day = String(date.getDate()).padStart(2, '0')
	return `${date.getFullYear()}-${month}-${day}`
}

async function pickPreset(page: Page, name: string) {
	const popup = page.locator('.datepicker-with-range-container .popup')
	const trigger = page.getByRole('button', {name: 'Select a date range'})

	await trigger.click()
	await popup.locator('.selections').getByRole('button', {name, exact: true}).click()
	await expect(page).toHaveTitle(`${name} | Lamboard`)
	if (!await popup.isVisible()) {
		await trigger.click()
	}

	return popup.locator('.calendar-month__cell:is(.is-selected, .is-in-range) button')
}

test.describe('Upcoming date range picker', () => {
	test('highlights a datemath preset in the calendar', async ({authenticatedPage: page}) => {
		await page.goto('/tasks/by/upcoming')

		const today = new Date()
		const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (today.getDay() + 6) % 7)
		const week = Array.from({length: 7}, (_, i) => dateKey(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)))

		const thisWeek = await pickPreset(page, 'This Week')
		await expect(thisWeek).toHaveCount(7)
		await expect(thisWeek.first()).toHaveAttribute('data-date', week[0])
		await expect(thisWeek.last()).toHaveAttribute('data-date', week[6])

		await page.keyboard.press('Escape')

		// The end of `now/d+1d` is exclusive, so tomorrow must not be highlighted.
		const todayRange = await pickPreset(page, 'Today')
		await expect(todayRange).toHaveCount(1)
		await expect(todayRange).toHaveAttribute('data-date', dateKey(today))
	})
})

test.describe('Upcoming start and end dates', () => {
	test('lists tasks whose start or end date falls in the period', async ({authenticatedPage: page}) => {
		const project = (await ProjectFactory.create())[0]
		const now = new Date()
		const inDays = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString()
		const base = {project_id: project.id, done: false, created_by_id: 1, created: now.toISOString(), updated: now.toISOString()}
		await TaskFactory.seed(TaskFactory.table, [
			{...base, id: 1, index: 1, title: 'Ends this week', end_date: inDays(2)},
			{...base, id: 2, index: 2, title: 'Starts this week', start_date: inDays(3), end_date: inDays(30)},
			{...base, id: 3, index: 3, title: 'Ends much later', end_date: inDays(60)},
		])

		await page.goto('/tasks/by/upcoming')

		const list = page.locator('[data-cy="showTasks"] .card')
		await expect(list.getByText('Ends this week')).toBeVisible()
		await expect(list.getByText('Starts this week')).toBeVisible()
		await expect(list.getByText('Ends much later')).toHaveCount(0)
		await expect(list.locator('[data-cy="forkRangeDate"]').first()).toContainText('Ends')
	})
})
