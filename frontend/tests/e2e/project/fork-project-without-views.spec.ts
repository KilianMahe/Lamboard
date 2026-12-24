import {test, expect} from '../../support/fixtures'
import {ProjectFactory} from '../../factories/project'
import {ProjectViewFactory} from '../../factories/project_view'

// The calendar is not a stored view: a project can lose all its views and still have it.
test.describe('Project without stored views (fork)', () => {
	test.beforeEach(async ({authenticatedPage}) => {
		await ProjectFactory.create(1, {id: 1, title: 'Agenda'})
		await ProjectViewFactory.create(1, {id: 1, project_id: 1, view_kind: 0, title: 'List'})
	})

	test('Should open the calendar once the last view is deleted', async ({authenticatedPage: page}) => {
		await page.goto('/projects/1/1')
		await expect(page.locator('.switch-view')).toContainText('List')

		await page.goto('/projects/1/settings/views')
		await page.getByRole('button', {name: 'Delete this view'}).click()
		const deleted = page.waitForResponse(response =>
			response.request().method() === 'DELETE' && response.url().endsWith('/projects/1/views/1'))
		await page.locator('[data-cy="modalPrimary"]').click()
		expect((await deleted).ok()).toBe(true)

		await page.goto('/')
		await page.locator('.menu-container li[data-project-id="1"]').getByRole('link', {name: 'Agenda'}).click()
		await expect(page).toHaveURL('/projects/1/calendar')
		await expect(page.locator('.fork-project-calendar')).toBeVisible()
		await expect(page.locator('[data-cy="forkProjectCalendar"]')).toBeVisible()

		// A bookmark of the deleted view.
		await page.goto('/projects/1/1')
		await expect(page).toHaveURL('/projects/1/calendar')
	})

	test('Should explain how to get a view back when the calendar is hidden too', async ({authenticatedPage: page}) => {
		await ProjectViewFactory.truncate()
		await page.goto('/projects/1/settings/views')
		const saved = page.waitForResponse(response =>
			response.request().method() === 'PUT' && response.url().endsWith('/projects/1/preferences'))
		await page.locator('[data-cy="projectViewCalendar"]').getByText('Shown').click()
		expect((await saved).ok()).toBe(true)

		await page.goto('/projects/1')
		const notice = page.locator('[data-cy="forkProjectNoViews"]')
		await expect(notice).toBeVisible()

		await notice.getByRole('link', {name: 'Manage views'}).click()
		await page.locator('[data-cy="projectViewCalendar"]').getByText('Shown').click()
		await expect(page.locator('.global-notification')).toContainText('Display saved.')
		await page.goto('/projects/1')
		await expect(page).toHaveURL('/projects/1/calendar')
		await expect(page.locator('.fork-project-calendar')).toBeVisible()
	})
})
