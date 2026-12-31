// Fork: save button of the task page.
import type {APIRequestContext, Page} from '@playwright/test'
import {test, expect} from '../../support/fixtures'
import {ProjectFactory} from '../../factories/project'
import {TaskFactory} from '../../factories/task'

const button = (page: Page) => page.locator('[data-cy="forkTaskSave"]')
const editor = (page: Page) => page.locator('.task-view .details.content.description .tiptap.ProseMirror')
const title = (page: Page) => page.locator('.task-view h1.title.input')

async function readTask(apiContext: APIRequestContext, token: string) {
	const response = await apiContext.get('tasks/1', {headers: {Authorization: `Bearer ${token}`}})
	expect(response.ok()).toBeTruthy()
	return response.json()
}

/** Holds the writes to the task until released, and counts them. */
async function holdSaves(page: Page) {
	let release = () => {}
	const released = new Promise<void>(resolve => release = resolve)
	const saves: string[] = []
	await page.route('**/api/v2/tasks/1', async route => {
		if (route.request().method() === 'PATCH') {
			saves.push(route.request().postData() ?? '')
			await released
		}
		await route.continue()
	})
	return {
		release,
		saves,
	}
}

test.describe('Task save button (fork)', () => {
	test.beforeEach(async ({authenticatedPage: page}) => {
		await ProjectFactory.create(1)
		await TaskFactory.create(1, {
			id: 1,
			title: 'Write the report',
			description: '<p>First draft</p>',
		})
		await page.goto('/tasks/1')
		await expect(button(page)).toHaveAttribute('data-state', 'idle')
		await expect(button(page)).toHaveText('Save')
	})

	async function typeInDescription(page: Page, text: string) {
		await page.locator('.details.content.description button.done-edit').click()
		await editor(page).click()
		await page.keyboard.press('ControlOrMeta+End')
		await page.keyboard.type(text)
	}

	test('Should show the automatic save of the description', async ({authenticatedPage: page, apiContext, userToken}) => {
		const {release, saves} = await holdSaves(page)
		await typeInDescription(page, ' and more')
		await expect(button(page)).toHaveAttribute('data-state', 'unsaved')
		expect(saves).toHaveLength(0)

		await expect(button(page)).toHaveText('Saving…', {timeout: 8000})
		release()
		await expect(button(page)).toHaveText('Saved!')
		await expect(button(page)).toHaveAttribute('data-state', 'idle')
		expect((await readTask(apiContext, userToken)).description).toContain('First draft and more')
	})

	test('Should save the description at once and keep it when leaving the editor', async ({authenticatedPage: page, apiContext, userToken}) => {
		await typeInDescription(page, ' and more')
		await button(page).click()
		await expect(button(page)).toHaveText('Saved!', {timeout: 3000})
		expect((await readTask(apiContext, userToken)).description).toContain('First draft and more')

		await editor(page).click()
		await page.keyboard.press('Escape')
		await expect(editor(page)).toHaveText('First draft and more')
	})

	test('Should send a title being typed only once', async ({authenticatedPage: page, apiContext, userToken}) => {
		const {release, saves} = await holdSaves(page)
		await title(page).click()
		await page.keyboard.press('End')
		await page.keyboard.type(' today')
		await expect(button(page)).toHaveAttribute('data-state', 'unsaved')
		await button(page).click()
		await expect(button(page)).toHaveAttribute('data-state', 'saving')
		release()
		await expect(button(page)).toHaveText('Saved!')
		expect(saves).toHaveLength(1)
		expect((await readTask(apiContext, userToken)).title).toBe('Write the report today')
	})

	test('Should save the title with Ctrl+S without leaving it', async ({authenticatedPage: page, apiContext, userToken}) => {
		await title(page).click()
		await page.keyboard.press('End')
		await page.keyboard.type(' today')
		await page.keyboard.press('Control+s')
		await expect(button(page)).toHaveText('Saved!')
		await expect(title(page)).toBeFocused()
		expect((await readTask(apiContext, userToken)).title).toBe('Write the report today')
	})

	test('Should show the save of a property and keep the page visible meanwhile', async ({authenticatedPage: page}) => {
		const {release} = await holdSaves(page)
		await page.locator('.property-priority select').selectOption({label: 'Urgent'})
		await expect(button(page)).toHaveText('Saving…')
		await page.waitForTimeout(500)
		await expect(page.locator('.task-view-container')).not.toHaveClass(/is-loading/)
		release()
		await expect(button(page)).toHaveText('Saved!')
	})

	test('Should offer to save again after a failure', async ({authenticatedPage: page, apiContext, userToken}) => {
		let failing = true
		await page.route('**/api/v2/tasks/1', route => failing && route.request().method() === 'PATCH'
			? route.fulfill({
				status: 500,
				contentType: 'application/problem+json',
				body: '{"status":500,"title":"Internal Server Error"}',
			})
			: route.continue())
		await page.locator('.property-priority select').selectOption({label: 'Urgent'})
		await expect(button(page)).toHaveAttribute('data-state', 'unsaved')
		failing = false
		await button(page).click()
		await expect(button(page)).toHaveText('Saved!')
		expect((await readTask(apiContext, userToken)).priority).toBe(4)
	})
})
