import type {APIRequestContext} from '@playwright/test'
import {test, expect} from '../../support/fixtures'
import {ProjectFactory} from '../../factories/project'
import {UserFactory} from '../../factories/user'
import {UserProjectFactory} from '../../factories/users_project'
import {WebhookFactory} from '../../factories/webhook'

async function put(api: APIRequestContext, token: string, path: string, data: object) {
	const response = await api.put(`/api/v2${path}`, {
		headers: {Authorization: `Bearer ${token}`},
		data,
	})
	expect(response.ok()).toBe(true)
}

test.describe('Notification summary of a project (fork)', () => {
	test.beforeEach(async ({currentUser}) => {
		await ProjectFactory.create(1, {
			id: 1,
			title: 'Parent',
			owner_id: currentUser.id,
		})
		await ProjectFactory.create(1, {
			id: 2,
			title: 'Child',
			parent_project_id: 1,
			owner_id: currentUser.id,
		}, false)
		await WebhookFactory.truncate()
	})

	test('shows what is sent where, the rules of the parent included', async ({authenticatedPage: page, currentUser, apiContext, userToken}) => {
		await put(apiContext, userToken, '/user/settings/ntfy', {
			enabled: true,
			server_url: 'https://ntfy.sh',
			topic: 'my-topic',
			default_priority: 3,
		})
		await put(apiContext, userToken, '/projects/1/notification-rules', {
			rules: [{event: 'task.created', channel: 'ntfy'}],
			ntfy_topic: 'house',
			include_children: true,
		})
		await put(apiContext, userToken, '/projects/2/notification-rules', {
			rules: [{event: 'task.overdue', channel: 'email'}],
			ntfy_topic: '',
			include_children: false,
		})
		await WebhookFactory.create(1, {
			project_id: 1,
			target_url: 'https://example.com/secret-path',
			events: JSON.stringify(['task.updated']),
			created_by_id: currentUser.id,
			owner_id: currentUser.id,
		})

		await page.goto('/projects/2/overview')
		const summary = page.locator('[data-cy="forkProjectNotifications"]')
		await expect(summary.locator('[data-channel="ntfy"]')).toContainText(/topic house.*Inherited from Parent.*Task created/)
		const email = summary.locator('[data-channel="email"]')
		await expect(email).toContainText('Task overdue')
		await expect(email).not.toContainText('Inherited')
		const webhook = summary.locator('[data-channel="projectWebhook"]')
		await expect(webhook).toContainText(/example\.com.*Inherited from Parent.*Task updated/)
		await expect(webhook).not.toContainText('secret-path')
		await expect(summary.locator('[data-channel="subscription"]')).toHaveCount(0)

		await page.locator('[data-cy="forkProjectSettings"]').getByText('Subscribe', {exact: true}).click()
		await expect(summary.locator('[data-channel="subscription"]')).toContainText('New comment')
	})

	test('follows a change made from its edit button', async ({authenticatedPage: page}) => {
		await page.goto('/projects/1/overview')
		const summary = page.locator('[data-cy="forkProjectNotifications"]')
		await expect(summary).toContainText('No notification is enabled for this project.')

		await summary.getByRole('link', {name: 'Edit'}).click()
		const row = page.getByRole('row', {name: /^Task created/})
		await row.locator('.base-checkbox__label').first().click()
		await page.getByRole('button', {name: 'Save', exact: true}).click()
		await expect(page.locator('.global-notification')).toContainText('The notification rules were saved.')

		// Without a reload: the summary must follow the saved rules.
		await page.goBack()
		await expect(page).toHaveURL('/projects/1/overview')
		await expect(summary.locator('[data-channel="ntfy"]')).toContainText(/Nothing is sent: ntfy is disabled.*Task created/)
		await page.reload()
		await expect(summary.locator('[data-channel="ntfy"]')).toContainText('Task created')
	})

	test('shows their own rules to a member who can only read', async ({authenticatedPage: page, currentUser, apiContext, userToken}) => {
		const [owner] = await UserFactory.create(1, {id: 2}, false)
		await ProjectFactory.create(1, {
			id: 3,
			title: 'Shared',
			owner_id: owner.id,
		}, false)
		await UserProjectFactory.create(1, {
			project_id: 3,
			user_id: currentUser.id,
			permission: 0,
		})
		await WebhookFactory.create(1, {
			project_id: 3,
			created_by_id: owner.id,
			owner_id: owner.id,
		})
		await put(apiContext, userToken, '/projects/3/notification-rules', {
			rules: [{event: 'task.created', channel: 'email'}],
			ntfy_topic: '',
			include_children: false,
		})

		await page.goto('/projects/3/overview')
		const summary = page.locator('[data-cy="forkProjectNotifications"]')
		await expect(summary.locator('[data-channel="email"]')).toContainText('Task created')
		await expect(summary.locator('[data-channel="projectWebhook"]')).toHaveCount(0)
		await expect(page.locator('[data-cy="forkProjectSettings"]')).toHaveCount(0)
	})
})
