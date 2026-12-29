// Fork: server logs and audit log in the admin panel.
import {readFile} from 'node:fs/promises'
import {test, expect} from '../../support/fixtures'
import {UserFactory} from '../../factories/user'
import {login} from '../../support/authenticateUser'

const rows = 'ul[data-cy="forkLogs"] > li'

test.describe('Admin logs (fork)', () => {
	test('shows failed requests of the server, live, filtered and downloaded', async ({page, apiContext}) => {
		const [admin] = await UserFactory.create(1, {is_admin: true}, false)
		await login(page, apiContext, admin)
		await page.goto('/admin')
		await page.locator('.side-nav-shell > nav').getByRole('link', {name: 'Logs'}).click()
		await expect(page).toHaveURL(/\/admin\/logs$/)

		// The test server only logs warnings and errors. The list picks the new one up by itself.
		await page.getByLabel('Search the logs…').fill('/api/v2/tasks/')
		await expect(page.getByText('Server started:')).toBeVisible()
		await apiContext.get('/api/v2/tasks/987654')
		const row = page.locator(rows, {hasText: 'GET /api/v2/tasks/'}).first()
		await expect(row).toBeVisible({timeout: 10_000})
		await expect(row).toContainText('Warning')
		await expect(row).toContainText('Requests')

		await row.locator('summary').click()
		await expect(row.locator('dl')).toContainText('remote_ip')

		const downloading = page.waitForEvent('download')
		await page.getByRole('button', {name: 'Download'}).click()
		const download = await downloading
		expect(download.suggestedFilename()).toBe('lamboard-logs.txt')
		expect(await readFile(await download.path(), 'utf8')).toMatch(/WARNING \[http\] .*route=\/api\/v2\/tasks\//)

		await page.getByLabel('Level').selectOption('error')
		await expect(page.getByText('No logs match these filters.')).toBeVisible()
	})

	test('shows who did what in the audit log', async ({page, apiContext}) => {
		const [admin, other] = await UserFactory.create(2, {is_admin: true}, false)
		await login(null, apiContext, other)
		await apiContext.post('login', {
			data: {
				username: other.username,
				password: 'wrong-password',
			},
		})
		await login(page, apiContext, admin)
		await page.goto('/admin/logs/audit')

		const failed = page.locator(rows, {hasText: `${other.username} failed to log in`}).first()
		await expect(failed).toBeVisible()
		await failed.locator('summary').click()
		await expect(failed.locator('dl')).toContainText('auth.login.failed')
		await expect(failed.locator('dl')).toContainText('wrong password')

		await page.getByLabel('Outcome').selectOption('failure')
		await expect(page.locator(rows, {hasText: 'failed to log in'}).first()).toBeVisible()
		await expect(page.locator(rows, {hasText: /\d\s*\S+\s+logged in/})).toHaveCount(0)

		await page.getByLabel('Outcome').selectOption('')
		// The field searches on key presses, which fill() does not send.
		await page.getByLabel('Filter by user').pressSequentially(admin.username.slice(0, 8))
		await page.locator('.multiselect .search-results').getByText(admin.username, {exact: true}).first().click()
		await expect(page.locator(rows, {hasText: `${admin.username} logged in`}).first()).toBeVisible()
		await expect(page.locator(rows, {hasText: 'failed to log in'})).toHaveCount(0)
	})

	test('explains how to turn the audit log on', async ({page, apiContext}) => {
		const [admin] = await UserFactory.create(1, {is_admin: true}, false)
		await login(page, apiContext, admin)
		await page.route('**/api/v2/admin/logs/audit*', route => route.fulfill({
			json: {
				enabled: false,
				items: [],
				next: '',
			},
		}))
		await page.goto('/admin/logs/audit')
		await expect(page.getByText('VIKUNJA_AUDIT_ENABLED=true')).toBeVisible()
		await expect(page.getByLabel('Outcome')).toHaveCount(0)
	})

	test('stays closed to other users', async ({authenticatedPage: page}) => {
		await page.goto('/admin/logs')
		await expect(page).not.toHaveURL(/\/admin\/logs/)
	})
})
