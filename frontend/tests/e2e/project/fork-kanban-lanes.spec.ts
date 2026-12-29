// Fork: lanes crossing the kanban columns (ticket #81).
import type {Locator, Page} from '@playwright/test'
import {test, expect} from '../../support/fixtures'
import {BucketFactory} from '../../factories/bucket'
import {LabelFactory} from '../../factories/labels'
import {LabelTaskFactory} from '../../factories/label_task'
import {ProjectFactory} from '../../factories/project'
import {ProjectViewFactory} from '../../factories/project_view'
import {SavedFilterFactory} from '../../factories/saved_filter'
import {TaskFactory} from '../../factories/task'
import {TaskBucketFactory} from '../../factories/task_buckets'
import {touchCenter} from '../../support/touch'

const VIEW = 4
const cell = (page: Page, lane: number, bucket: number) =>
	page.locator(`.fork-lanes .tasks[data-lane-id="${lane}"][data-bucket-id="${bucket}"]`)
const card = (page: Page, title: string) => page.locator('.fork-lanes .task-item').filter({hasText: title})

async function dragToCell(page: Page, source: Locator, target: Locator) {
	await source.hover()
	await page.mouse.down()
	// The rows change height while the card crosses them, so aim until it lands.
	await expect.poll(async () => {
		const box = (await target.boundingBox())!
		await page.mouse.move(box.x + box.width / 2 - 2, box.y + 8, {steps: 8})
		await page.mouse.move(box.x + box.width / 2, box.y + 9)
		return target.locator('.ghost').count()
	}).toBe(1)
	await page.mouse.up()
	// The card shows in its new cell before the writes are over.
	await expect(page.locator('.fork-lanes')).toHaveAttribute('aria-busy', 'false')
}

async function groupBy(page: Page, group: string) {
	await page.locator('[data-cy="kanbanLanes"]').selectOption(group)
	await expect(page.locator('.fork-lanes')).toBeVisible()
}

test.describe('Kanban lanes (fork)', () => {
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
		await BucketFactory.create(3, {project_view_id: VIEW})
		await LabelFactory.create(2, {title: (i: number) => ['Bug', 'Design'][i - 1]})
		// Title, column, priority
		const cards = [
			['Fix the login', 1, 4],
			['Draw the logo', 1, 0],
			['Write the docs', 2, 4],
		] as const
		for (const [index, [title, bucket, priority]] of cards.entries()) {
			await TaskFactory.create(1, {
				id: index + 1,
				project_id: 1,
				title,
				description: `<p>About: ${title}</p>`,
				priority,
			}, index === 0)
			await TaskBucketFactory.create(1, {
				task_id: index + 1,
				bucket_id: bucket,
				project_view_id: VIEW,
			}, index === 0)
		}
		await LabelTaskFactory.create(1, {
			id: 1,
			task_id: 1,
			label_id: 1,
		})
		await LabelTaskFactory.create(1, {
			id: 2,
			task_id: 1,
			label_id: 2,
		}, false)
		await page.goto(`/projects/1/${VIEW}`)
		await expect(page.locator('.kanban .task-item')).toHaveCount(3)
	})

	test('Crosses the columns with the priorities and remembers the choice', async ({authenticatedPage: page}) => {
		await expect(page.locator('[data-cy="kanbanLanes"] option')).toHaveCount(3)
		await groupBy(page, 'priority')
		await expect(cell(page, 4, 1)).toContainText('Fix the login')
		await expect(cell(page, 0, 1)).toContainText('Draw the logo')
		await expect(cell(page, 4, 2)).toContainText('Write the docs')

		await page.reload()
		await expect(cell(page, 4, 1)).toContainText('Fix the login')
	})

	test('Dropping a card in another cell changes its column and its priority', async ({authenticatedPage: page}) => {
		await groupBy(page, 'priority')
		await dragToCell(page, card(page, 'Draw the logo'), cell(page, 4, 2))
		await expect(cell(page, 4, 2)).toContainText('Draw the logo')
		await expect(card(page, 'Draw the logo')).toHaveCount(1)

		await page.reload()
		await expect(cell(page, 4, 2)).toContainText('Draw the logo')
		await expect(cell(page, 4, 2)).toContainText('Write the docs')
		await expect(cell(page, 0, 1).locator('.task-item')).toHaveCount(0)
	})

	test('Shows a card per label and swaps the label on a drop', async ({authenticatedPage: page}) => {
		await groupBy(page, 'label')
		await expect(card(page, 'Fix the login')).toHaveCount(2)

		// From "Bug" to "No label": the other label stays.
		await dragToCell(page, cell(page, 1, 1).locator('.task-item'), cell(page, 0, 3))
		await expect(card(page, 'Fix the login')).toHaveCount(1)
		await expect(cell(page, 2, 3)).toContainText('Fix the login')

		await dragToCell(page, cell(page, 0, 1).locator('.task-item'), cell(page, 2, 1))
		await expect(cell(page, 2, 1)).toContainText('Draw the logo')
		await page.reload()
		await expect(cell(page, 2, 1)).toContainText('Draw the logo')
		await expect(cell(page, 2, 3)).toContainText('Fix the login')
		await expect(card(page, 'Fix the login')).toHaveCount(1)
	})

	test('The quick look follows the lanes', async ({authenticatedPage: page}) => {
		await groupBy(page, 'label')
		const peek = page.getByTestId('forkTaskPeek')
		await cell(page, 2, 1).locator('.task-item').hover()
		await page.keyboard.press('Space')
		await expect(peek).toContainText('About: Fix the login')
		await expect(page.locator('.is-peeked')).toHaveCount(1)
		await expect(cell(page, 2, 1).locator('.is-peeked')).toBeVisible()

		await page.keyboard.press('ArrowDown')
		await expect(peek).toContainText('About: Draw the logo')
		await page.keyboard.press('ArrowRight')
		await expect(peek).toContainText('About: Write the docs')
		await page.keyboard.press('Enter')
		await expect(page).toHaveURL(/\/tasks\/3$/)
	})

	test('Creates a task with the priority of the lane', async ({authenticatedPage: page}) => {
		await groupBy(page, 'priority')
		const target = cell(page, 3, 2)
		await target.locator('.fork-lanes__add').click()
		await target.locator('input').fill('Call the bank')
		await target.locator('input').press('Enter')
		await expect(cell(page, 3, 2)).toContainText('Call the bank')
		await page.reload()
		await expect(cell(page, 3, 2)).toContainText('Call the bank')
	})

	test('Folds a lane and a column', async ({authenticatedPage: page}) => {
		await groupBy(page, 'priority')
		await page.locator('.fork-lanes__lane[data-lane-id="4"] .fork-lanes__lane-toggle').click()
		await expect(card(page, 'Fix the login')).toHaveCount(0)
		await page.locator('.fork-lanes__column[data-bucket-id="1"] .fork-lanes__toggle').click()
		await expect(card(page, 'Draw the logo')).toHaveCount(0)

		await page.reload()
		await expect(page.locator('.fork-lanes__lane')).toHaveCount(6)
		await expect(page.locator('.fork-lanes .task-item')).toHaveCount(0)
	})

	test('Groups a saved filter by project and moves a task to another one', async ({authenticatedPage: page}) => {
		await ProjectFactory.create(1, {
			id: 2,
			title: 'Garden',
			parent_project_id: 1,
		}, false)
		await TaskFactory.create(1, {
			id: 4,
			project_id: 2,
			title: 'Plant the roses',
		}, false)
		await SavedFilterFactory.create(1, {
			id: 1,
			title: 'Everything',
		})
		await ProjectViewFactory.create(1, {
			id: 20,
			project_id: -2,
			view_kind: 3,
			bucket_configuration_mode: 1,
		}, false)
		await BucketFactory.create(2, {
			id: (i: number) => 9 + i,
			project_view_id: 20,
		}, false)
		for (const task of [1, 4]) {
			await TaskBucketFactory.create(1, {
				task_id: task,
				bucket_id: 10,
				project_view_id: 20,
			}, false)
		}
		await page.goto('/projects/-2/20')
		await groupBy(page, 'project')
		await expect(page.locator('.fork-lanes__lane[data-lane-id="2"]')).toContainText('Home › Garden')

		await dragToCell(page, card(page, 'Fix the login'), cell(page, 2, 11))
		await expect(cell(page, 2, 11)).toContainText('Fix the login')
		await page.reload()
		await expect(cell(page, 2, 11)).toContainText('Fix the login')
	})

	test('Loads the tasks beyond the first page, then more on demand', async ({authenticatedPage: page}) => {
		await TaskFactory.create(130, {
			id: (i: number) => 100 + i,
			index: (i: number) => 100 + i,
			project_id: 1,
			title: (i: number) => `Task ${i}`,
			priority: 2,
		}, false)
		await TaskBucketFactory.create(130, {
			task_id: (i: number) => 100 + i,
			bucket_id: 3,
			project_view_id: VIEW,
		}, false)
		await page.reload()
		await groupBy(page, 'priority')
		await expect(cell(page, 2, 3).locator('.task-item')).toHaveCount(100)
		const more = page.locator('.fork-lanes__more').getByRole('button')
		await expect(more).toHaveText(/100 of 130/)
		await more.click()
		await expect(cell(page, 2, 3).locator('.task-item')).toHaveCount(125)
		await more.click()
		await expect(cell(page, 2, 3).locator('.task-item')).toHaveCount(130)
		await expect(more).toHaveCount(0)
	})

	test.describe('With a finger', () => {
		test.use({
			viewport: {
				width: 390,
				height: 700,
			},
			hasTouch: true,
			isMobile: true,
		})

		test('Scrolls the board, and moves a card after a long press', async ({authenticatedPage: page}) => {
			await groupBy(page, 'priority')
			const board = page.locator('.fork-lanes')
			const swipe = await touchCenter(card(page, 'Fix the login'))
			await swipe.moveBy(-120, 0)
			await swipe.end()
			await expect.poll(() => board.evaluate(el => el.scrollLeft)).toBeGreaterThan(60)
			await expect(page).toHaveURL(new RegExp(`/projects/1/${VIEW}$`))

			await board.evaluate(el => el.scrollTo(0, 0))
			const source = (await card(page, 'Fix the login').boundingBox())!
			const target = (await cell(page, 5, 1).boundingBox())!
			const press = await touchCenter(card(page, 'Fix the login'))
			await expect(page.locator('.fork-lanes .sortable-chosen, .fork-lanes .ghost')).toHaveCount(1)
			await press.moveBy(0, target.y + 12 - source.y - source.height / 2, 15)
			await expect(cell(page, 5, 1).locator('.ghost')).toHaveCount(1)
			await press.end()
			await expect(board).toHaveAttribute('aria-busy', 'false')
			await page.reload()
			await expect(cell(page, 5, 1)).toContainText('Fix the login')
		})
	})
})
