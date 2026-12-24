import {test, expect} from '../../support/fixtures'
import {ProjectFactory} from '../../factories/project'
import {UserFactory} from '../../factories/user'
import {UserProjectFactory} from '../../factories/users_project'
import {WebhookFactory} from '../../factories/webhook'

// Fork: webhooks belong to an account, a project only picks the events it sends to them.
test.describe('Project webhooks', () => {
	test.beforeEach(async ({currentUser}) => {
		await ProjectFactory.create(1, {id: 1, owner_id: currentUser.id}, false)
	})

	test('sends a project event to an account webhook', async ({authenticatedPage: page, currentUser, apiContext, userToken}) => {
		const [webhook] = await WebhookFactory.create(1, {
			project_id: 0,
			user_id: currentUser.id,
			target_url: 'https://example.com/hook',
			events: '[]',
			created_by_id: currentUser.id,
			owner_id: currentUser.id,
		})

		// The former address of the project webhooks.
		await page.goto('/projects/1/settings/webhooks')
		await expect(page).toHaveURL('/projects/1/settings/notifications')

		const checkbox = page.getByRole('checkbox', {name: 'Task created → example.com'})
		await expect(checkbox).not.toBeChecked()
		await page.getByRole('row', {name: /^Task created/}).locator('.base-checkbox__label').last().click()
		await expect(checkbox).toBeChecked()
		const saved = page.waitForResponse(r =>
			r.url().endsWith('/projects/1/notification-rules') && r.request().method() === 'PUT',
		)
		await page.getByRole('button', {name: 'Save', exact: true}).click()
		expect((await saved).ok()).toBe(true)

		await page.goto('/projects/1/settings/notifications')
		await expect(checkbox).toBeChecked()
		const stored = await apiContext.get('/api/v2/projects/1/notification-rules', {
			headers: {Authorization: `Bearer ${userToken}`},
		})
		expect((await stored.json()).rules).toEqual([
			{event: 'task.created', channel: 'webhook', webhook_id: webhook.id},
		])
	})

	test('lists the webhooks of the project itself and deletes them', async ({authenticatedPage: page, currentUser}) => {
		await page.goto('/projects/1/settings/notifications')
		await expect(page.getByRole('row', {name: /^Task created/})).toBeVisible()
		await page.waitForLoadState('networkidle')
		const section = page.locator('[data-cy="forkProjectWebhooks"]')
		await expect(section).toHaveCount(0)

		await WebhookFactory.create(1, {
			project_id: 1,
			target_url: 'https://example.com/from-vikunja',
			created_by_id: currentUser.id,
			owner_id: currentUser.id,
		})
		await page.reload()
		const row = section.getByRole('row').filter({hasText: 'example.com/from-vikunja'})
		await expect(row).toBeVisible()
		// New webhooks belong to the account.
		await expect(section.getByRole('button', {name: /create webhook/i})).toHaveCount(0)
		await expect(section.locator('#targetUrl')).toHaveCount(0)

		const deleted = page.waitForResponse(r =>
			/\/projects\/1\/webhooks\/\d+/.test(r.url()) && r.request().method() === 'DELETE',
		)
		await row.getByRole('button', {name: 'Delete this webhook'}).click()
		await page.locator('[data-cy="modalPrimary"]').click()
		expect((await deleted).ok()).toBe(true)
		await expect(section).toHaveCount(0)
		await page.reload()
		await expect(page.getByRole('row', {name: /^Task created/})).toBeVisible()
		await page.waitForLoadState('networkidle')
		await expect(section).toHaveCount(0)
	})

	test('hides the webhooks of the project from a member who can only read', async ({authenticatedPage: page, currentUser}) => {
		const [owner] = await UserFactory.create(1, {id: 2}, false)
		await ProjectFactory.create(1, {id: 2, owner_id: owner.id}, false)
		await UserProjectFactory.create(1, {project_id: 2, user_id: currentUser.id, permission: 0})
		await WebhookFactory.create(1, {project_id: 2, created_by_id: owner.id, owner_id: owner.id})

		const requests: string[] = []
		page.on('request', r => {
			if (r.url().includes('/projects/2/webhooks')) requests.push(r.url())
		})
		await page.goto('/projects/2/settings/notifications')
		await expect(page.getByRole('row', {name: /^Task created/})).toBeVisible()
		await page.waitForLoadState('networkidle')
		await expect(page.locator('[data-cy="forkProjectWebhooks"]')).toHaveCount(0)
		expect(requests).toEqual([])
	})
})
