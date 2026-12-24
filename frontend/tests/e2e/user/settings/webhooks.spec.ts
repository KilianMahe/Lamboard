import {test, expect} from '../../../support/fixtures'
import {gotoUserSettings} from '../../../support/userSettings'
import {serverPageSize} from '../../../support/pagination'
import {WebhookFactory} from '../../../factories/webhook'

test('creates and deletes an account webhook with persisted state', async ({
	authenticatedPage: page,
	apiContext,
	userToken,
}) => {
	await gotoUserSettings(page, 'webhooks')
	await page.locator('#targetUrl').fill('https://example.com/account-hook')
	await page.locator('.available-events-check').first().locator('.base-checkbox__label').click()
	await page.getByRole('button', {name: /create webhook/i}).click()
	const row = page.locator('tbody tr', {hasText: 'example.com/account-hook'})
	await expect(row).toBeVisible()
	await page.reload()
	await expect(row).toBeVisible()
	const headers = {Authorization: `Bearer ${userToken}`}
	const stored = await apiContext.get('/api/v2/user/settings/webhooks', {headers})
	expect(stored.ok()).toBe(true)
	const items = (await stored.json()).items
	expect(items).toEqual([expect.objectContaining({target_url: 'https://example.com/account-hook'})])
	await row.locator('.button.is-danger').click()
	await page.locator('[data-cy="modalPrimary"]').click()
	await expect(row).toHaveCount(0)
	await page.reload()
	await expect(row).toHaveCount(0)
	const deleted = await apiContext.get('/api/v2/user/settings/webhooks', {headers})
	expect((await deleted.json()).items ?? []).toEqual([])
})

test.describe('Account webhooks', () => {
	test('validates the target URL', async ({authenticatedPage: page}) => {
		await gotoUserSettings(page, 'webhooks')
		await page.locator('#targetUrl').fill('not-a-url')
		await page.locator('#targetUrl').blur()
		await expect(page.locator('.help.is-danger')).toContainText(/valid URL/i)
	})

	test('creates a webhook without events of its own', async ({authenticatedPage: page}) => {
		await gotoUserSettings(page, 'webhooks')
		await page.locator('#targetUrl').fill('https://example.com/hook')
		await page.getByRole('button', {name: /create webhook/i}).click()

		// Fork: the notification rules of a project send events to it.
		const row = page.locator('table.table tbody tr', {hasText: 'example.com/hook'})
		await expect(row).toBeVisible()
		await page.reload()
		await expect(row.locator('td').nth(1)).toHaveText('')
	})

	test('selects all events at once', async ({authenticatedPage: page}) => {
		await gotoUserSettings(page, 'webhooks')

		const eventChecks = page.locator('.available-events-check input')
		const selectAll = page.locator('.webhook-events-select-all input')
		await expect(eventChecks.first()).toBeAttached()

		await page.locator('.webhook-events-select-all .base-checkbox__label').click()
		for (const check of await eventChecks.all()) {
			await expect(check).toBeChecked()
		}

		await page.locator('.available-events-check', {hasText: 'task.reminder.fired'})
			.locator('.base-checkbox__label').click()
		await expect(selectAll).not.toBeChecked()

		await page.locator('.available-events-check', {hasText: 'task.reminder.fired'})
			.locator('.base-checkbox__label').click()
		await expect(selectAll).toBeChecked()

		await page.locator('.webhook-events-select-all .base-checkbox__label').click()
		for (const check of await eventChecks.all()) {
			await expect(check).not.toBeChecked()
		}

		await page.locator('#targetUrl').fill('https://example.com/all')
		await page.locator('.webhook-events-select-all .base-checkbox__label').click()
		const events = await page.locator('.available-events-check .fancy-checkbox__content').allTextContents()
		await page.getByRole('button', {name: /create webhook/i}).click()

		const row = page.locator('table.table tbody tr', {hasText: 'example.com/all'})
		await expect(row.locator('td').nth(1)).toHaveText(events.map(e => e.trim()).join(', '))
	})

	test('selects all events of a group', async ({authenticatedPage: page}) => {
		await gotoUserSettings(page, 'webhooks')

		const taskGroup = page.locator('.webhook-events-group', {hasText: 'task.overdue'})
		await taskGroup.locator('.webhook-events-group-toggle .base-checkbox__label').click()

		for (const check of await taskGroup.locator('.available-events-check input').all()) {
			await expect(check).toBeChecked()
		}
		await expect(page.locator('.available-events-check', {hasText: 'tasks.overdue'}).locator('input')).not.toBeChecked()
		await expect(page.locator('.webhook-events-select-all input')).not.toBeChecked()
	})

	test('does not overflow the table with a long target URL', async ({authenticatedPage: page, currentUser}) => {
		const longUrl = 'https://discord.com/api/webhooks/1234567890123456789/' +
			'aVeryLongDiscordWebhookTokenWithoutAnyBreakOpportunitiesAtAllWhatsoever1234567890'
		await WebhookFactory.create(1, {
			project_id: 0,
			user_id: currentUser.id,
			target_url: longUrl,
			created_by_id: currentUser.id,
			owner_id: currentUser.id,
		})

		await gotoUserSettings(page, 'webhooks')

		const table = page.locator('table.table')
		await expect(table).toContainText('discord.com')

		// The table grows past its container instead of wrapping when the URL cell can't break
		const overflow = await table.evaluate(el => el.getBoundingClientRect().width - el.parentElement!.clientWidth)
		expect(overflow).toBeLessThanOrEqual(1)
	})

	test('pages the list and deletes a webhook on a later page', async ({authenticatedPage: page, currentUser, apiContext}) => {
		const pageSize = await serverPageSize(apiContext)
		await WebhookFactory.create(pageSize + 1, {
			project_id: 0,
			user_id: currentUser.id,
			target_url: i => `https://example.com/hook-${i}`,
			created_by_id: currentUser.id,
			owner_id: currentUser.id,
		})

		await gotoUserSettings(page, 'webhooks')

		const rows = page.locator('table.table tbody tr')
		await expect(rows).toHaveCount(pageSize)

		const secondPage = page.waitForResponse(r =>
			r.url().includes('/user/settings/webhooks') && r.url().includes('page=2') && r.request().method() === 'GET',
		)
		await page.getByRole('button', {name: 'Goto page 2'}).click()
		await secondPage
		await expect(rows).toHaveCount(1)

		const deleted = page.waitForResponse(r =>
			r.url().match(/\/user\/settings\/webhooks\/\d+/) !== null && r.request().method() === 'DELETE',
		)
		await rows.first().locator('.button.is-danger').click()
		await page.locator('dialog[open] .modal-content .actions .button').filter({hasText: 'Do it!'}).click()
		await deleted

		await expect(rows).toHaveCount(pageSize)
		await expect(page.locator('nav.pagination')).toHaveCount(0)
		await page.reload()
		await expect(rows).toHaveCount(pageSize)
		await expect(page.locator('nav.pagination')).toHaveCount(0)
	})
})
