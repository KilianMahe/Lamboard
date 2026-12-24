import {test, expect} from '../../support/fixtures'
import {ProjectFactory} from '../../factories/project'
import {TaskFactory} from '../../factories/task'
import {createDefaultViews} from './prepareProjects'

test.describe('Projects page (fork)', () => {
	test.beforeEach(async ({authenticatedPage}) => {
		await ProjectFactory.create(1, {
			id: 1,
			title: 'Parent',
		})
		await ProjectFactory.create(1, {
			id: 2,
			title: 'Child',
			parent_project_id: 1,
		}, false)
		await ProjectFactory.create(1, {
			id: 3,
			title: 'Grandchild',
			parent_project_id: 2,
		}, false)
		for (const id of [1, 2, 3]) {
			await createDefaultViews(id, id * 4 - 3)
		}
	})

	test('Should go from a parent square to its settings, subprojects and tasks', async ({authenticatedPage: page}) => {
		await page.goto('/projects')
		const roots = page.locator('[data-cy="forkRootProjects"]')
		await expect(roots.getByRole('link')).toHaveCount(1)
		await expect(roots.getByRole('link')).toContainText('Parent')

		await roots.getByRole('link').click()
		await expect(page).toHaveURL('/projects/1/overview')
		await expect(page.getByRole('heading', {level: 1, name: 'Parent'})).toBeVisible()
		const children = page.locator('[data-cy="forkProjectChildren"]')
		await expect(children.getByRole('listitem')).toHaveCount(1)
		await children.getByRole('listitem').getByRole('link').click()
		await expect(page).toHaveURL('/projects/2/overview')
		await expect(children.getByRole('listitem')).toContainText('Grandchild')

		await page.locator('[data-cy="forkOpenTasks"]').click()
		await expect(page).toHaveURL(/\/projects\/2\/\d+/)
	})

	test('Should rename a project from its page and come back to it', async ({authenticatedPage: page}) => {
		await page.goto('/projects/1/overview')
		await page.locator('[data-cy="forkProjectSettings"]').getByRole('link', {name: /^edit$/i}).click()
		await page.locator('input#title').fill('Renamed')
		await page.locator('footer.card-footer .button').filter({hasText: /^Save$/}).click()
		await expect(page.locator('.global-notification')).toContainText('Success')
		await expect(page.getByRole('heading', {level: 1, name: 'Renamed'})).toBeVisible()

		await page.goto('/projects')
		await expect(page.locator('[data-cy="forkRootProjects"]')).toContainText('Renamed')
	})

	test('Should show the task progress of a project and of its subprojects', async ({authenticatedPage: page}) => {
		await TaskFactory.create(1, {
			id: 1,
			project_id: 1,
			done: true,
		})
		await TaskFactory.create(1, {
			id: 2,
			project_id: 1,
		}, false)
		await TaskFactory.create(1, {
			id: 3,
			project_id: 2,
		}, false)

		await page.goto('/projects/1/overview')
		await expect(page.locator('.fork-project-overview__header')).toContainText('1 of 2 tasks done')
		await expect(page.locator('[data-cy="forkProjectChildren"]')).toContainText('0 of 1 task done')
	})

	test('Should have no settings menu in the sidebar', async ({authenticatedPage: page}) => {
		await page.goto('/')
		const item = page.locator('.menu-container li[data-project-id="1"]')
		await expect(item.getByRole('link', {name: 'Parent'})).toBeVisible()
		await expect(item.getByRole('button', {name: /settings menu/i})).toHaveCount(0)
	})
})
