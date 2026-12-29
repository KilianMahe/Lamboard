// Fork: quick look at a kanban card with Space (ticket #80).
import type {Page} from '@playwright/test'
import {test, expect} from '../../support/fixtures'
import {BucketFactory} from '../../factories/bucket'
import {ProjectFactory} from '../../factories/project'
import {ProjectViewFactory} from '../../factories/project_view'
import {TaskFactory} from '../../factories/task'
import {TaskBucketFactory} from '../../factories/task_buckets'

const VIEW = 4
const peekOf = (page: Page) => page.getByTestId('forkTaskPeek')
const cardOf = (page: Page, title: string) => page.locator('.kanban .task-item').filter({hasText: title})

test.describe('Quick look at a kanban card (fork)', () => {
	test.beforeEach(async ({authenticatedPage: page}) => {
		await ProjectFactory.create(1, {
			id: 1,
			title: 'Home',
		})
		await ProjectViewFactory.create(1, {
			id: VIEW,
			project_id: 1,
			view_kind: 3,
			bucket_configuration_mode: 1,
		})
		const buckets = await BucketFactory.create(3, {project_view_id: VIEW})
		// The middle column stays empty.
		const cards = [
			['First card', buckets[0].id],
			['Second card', buckets[0].id],
			['Far card', buckets[2].id],
		] as const
		for (const [index, [title, bucket]] of cards.entries()) {
			await TaskFactory.create(1, {
				id: index + 1,
				project_id: 1,
				title,
				description: `<p>About the ${title}</p>`,
				priority: 4,
			}, index === 0)
			await TaskBucketFactory.create(1, {
				task_id: index + 1,
				bucket_id: bucket,
				project_view_id: VIEW,
			}, index === 0)
		}
		await page.goto(`/projects/1/${VIEW}`)
		await expect(cardOf(page, 'Far card')).toBeVisible()
	})

	test('Opens on the hovered card, follows the arrows and closes', async ({authenticatedPage: page}) => {
		const [first, second] = await page.locator('.kanban .bucket').first().locator('.task-item h3').allInnerTexts()
		const peek = peekOf(page)

		await cardOf(page, first).hover()
		await page.keyboard.press('Space')
		await expect(peek).toContainText(first)
		await expect(peek).toContainText(`About the ${first}`)
		await expect(page).toHaveURL(new RegExp(`/projects/1/${VIEW}$`))

		await page.keyboard.press('ArrowDown')
		await expect(peek).toContainText(`About the ${second}`)
		await page.keyboard.press('ArrowDown')
		await expect(peek).toContainText(`About the ${second}`)
		await page.keyboard.press('ArrowRight')
		await expect(peek).toContainText('About the Far card')
		await expect(cardOf(page, 'Far card')).toHaveClass(/is-peeked/)

		await page.keyboard.press('Space')
		await expect(peek).toBeHidden()

		// The pointer still rests on the first card, the keyboard moved last.
		await page.keyboard.press('Space')
		await expect(peek).toContainText('About the Far card')
		await page.keyboard.press('Escape')
		await expect(peek).toBeHidden()
	})

	test('Enter opens the task being looked at', async ({authenticatedPage: page}) => {
		await cardOf(page, 'Far card').hover()
		await page.keyboard.press('Space')
		await expect(peekOf(page)).toBeVisible()
		await page.keyboard.press('Enter')
		await expect(page).toHaveURL(/\/tasks\/3$/)
		await expect(peekOf(page)).toBeHidden()
	})

	test('Leaves Space alone while typing', async ({authenticatedPage: page}) => {
		await page.locator('.kanban .bucket').first().getByRole('button', {name: /add another task/i}).click()
		const input = page.locator('.kanban .bucket-footer input')
		await cardOf(page, 'Far card').hover()
		await input.pressSequentially('a b')
		await expect(input).toHaveValue('a b')
		await expect(peekOf(page)).toBeHidden()
	})

	test('Closes on an outside click', async ({authenticatedPage: page}) => {
		await cardOf(page, 'Far card').hover()
		await page.keyboard.press('Space')
		await expect(peekOf(page)).toBeVisible()
		await page.locator('.kanban .bucket-header').first().click({position: {
			x: 5,
			y: 5,
		}})
		await expect(peekOf(page)).toBeHidden()
	})
})
