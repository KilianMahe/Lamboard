import {test, expect} from '../../../support/fixtures'
import {gotoUserSettings} from '../../../support/userSettings'

test('turns the ntfy notification buttons on and warns about an open topic', async ({
	authenticatedPage: page,
	apiContext,
	userToken,
}) => {
	await gotoUserSettings(page, 'notifications')
	const toggle = page.locator('[data-cy="ntfyActionsEnabled"]')
	const warning = page.locator('[data-cy="ntfyActionsUnprotected"]')
	await expect(toggle).toBeVisible()
	await expect(warning).toHaveCount(0)

	await toggle.click()
	await expect(warning).toBeVisible()
	await page.locator('[data-cy="ntfyAuthMethod"]').selectOption('basic')
	await expect(warning).toHaveCount(0)
	await page.getByRole('button', {name: 'Save', exact: true}).click()
	await expect(page.locator('.global-notification')).toContainText('Success')

	await page.reload()
	await expect(toggle.locator('input')).toBeChecked()
	const stored = await apiContext.get('/api/v2/user/settings/ntfy', {headers: {Authorization: `Bearer ${userToken}`}})
	expect((await stored.json()).actions_enabled).toBe(true)
})
