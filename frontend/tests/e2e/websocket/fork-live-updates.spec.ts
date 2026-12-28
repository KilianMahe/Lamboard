// Fork: changes made by another client show up in the open view without a reload.
import type {APIRequestContext, Page} from '@playwright/test'
import dayjs from 'dayjs'
import {test, expect} from '../../support/fixtures'
import {authenticateWs, closeWs, collectMessages, openWs, subscribeWs} from '../../support/websocket'
import {BucketFactory} from '../../factories/bucket'
import {ProjectFactory} from '../../factories/project'
import {ProjectViewFactory} from '../../factories/project_view'
import {TaskFactory} from '../../factories/task'
import {TaskBucketFactory} from '../../factories/task_buckets'
import {UserFactory} from '../../factories/user'
import {TEST_PASSWORD} from '../../support/constants'

const LIST_VIEW = 1
const GANTT_VIEW = 2
const TABLE_VIEW = 3
const KANBAN_VIEW = 4
const EVENT = 'project.changed'

type Api = ReturnType<typeof otherClient>

// Everything here goes through the API only, like another computer would.
function otherClient(apiContext: APIRequestContext, token: string) {
	const headers = {Authorization: `Bearer ${token}`}
	async function send(method: string, path: string, data?: object) {
		const response = await apiContext.fetch(`/api/v2/${path}`, {
			method,
			headers,
			data,
		})
		expect(response.ok(), `${method} ${path}: ${response.status()}`).toBeTruthy()
		return response.status() === 204 ? undefined : response.json()
	}
	const buckets = `projects/1/views/${KANBAN_VIEW}/buckets`
	return {
		send,
		moveToBucket: (task: number, bucket: number) => send('PUT', `${buckets}/${bucket}/tasks`, {task_id: task}),
		createTask: (title: string) => send('POST', 'projects/1/tasks', {title}),
		patchTask: async (task: number, patch: object) => {
			const response = await apiContext.patch(`/api/v2/tasks/${task}`, {
				headers: {
					...headers,
					'Content-Type': 'application/merge-patch+json',
				},
				data: patch,
			})
			expect(response.ok(), await response.text()).toBeTruthy()
		},
		patchProject: async (project: number, patch: object) => {
			const response = await apiContext.patch(`/api/v2/projects/${project}`, {
				headers: {
					...headers,
					'Content-Type': 'application/merge-patch+json',
				},
				data: patch,
			})
			expect(response.ok(), await response.text()).toBeTruthy()
		},
		deleteTask: (task: number) => send('DELETE', `tasks/${task}`),
		createBucket: (title: string) => send('POST', buckets, {title}),
		updateBucket: (id: number, bucket: object) => send('PUT', `${buckets}/${id}`, bucket),
		deleteBucket: (id: number) => send('DELETE', `${buckets}/${id}`),
	}
}

async function open(page: Page, path: string) {
	const subscribed = page.waitForEvent('websocket').then(socket => socket.waitForEvent('framesent', {
		predicate: frame => {
			const message = JSON.parse(frame.payload.toString())
			return message.action === 'subscribe' && message.event === EVENT
		},
	}))
	await page.goto(path)
	await subscribed
}

async function seedBoard(taskCount: number) {
	await ProjectFactory.create(1, {
		id: 1,
		title: 'Live project',
	})
	const view = (id: number, view_kind: number, truncate = false) => ProjectViewFactory.create(1, {
		id,
		project_id: 1,
		view_kind,
		bucket_configuration_mode: view_kind === 3 ? 1 : 0,
	}, truncate)
	await view(LIST_VIEW, 0, true)
	await view(GANTT_VIEW, 1)
	await view(TABLE_VIEW, 2)
	await view(KANBAN_VIEW, 3)
	await BucketFactory.create(2, {
		title: (i: number) => `Column ${i}`,
		project_view_id: KANBAN_VIEW,
	})
	await TaskFactory.create(taskCount, {
		project_id: 1,
		title: (i: number) => `Card ${i}.`,
	})
	await TaskBucketFactory.create(taskCount, {
		task_id: '{increment}',
		bucket_id: 1,
		project_view_id: KANBAN_VIEW,
	})
}

const column = (page: Page, id: number) => page.locator(`.kanban .bucket[data-bucket-id="${id}"]`)
const card = (page: Page, title: string) => page.locator('.kanban .task').filter({hasText: title})

test.describe('Live updates', () => {
	let api: Api

	test.beforeEach(async ({apiContext, userToken}) => {
		await seedBoard(3)
		api = otherClient(apiContext, userToken)
	})

	test('a card moved, created, renamed and deleted elsewhere follows on the board', async ({authenticatedPage: page}) => {
		await open(page, `/projects/1/${KANBAN_VIEW}`)
		await expect(column(page, 1).locator('.task')).toHaveCount(3)

		await api.moveToBucket(1, 2)
		await expect(column(page, 2)).toContainText('Card 1.')
		await expect(column(page, 1)).not.toContainText('Card 1.')

		await api.createTask('Added elsewhere')
		await expect(card(page, 'Added elsewhere')).toBeVisible()

		await api.patchTask(2, {title: 'Renamed elsewhere'})
		await expect(card(page, 'Renamed elsewhere')).toBeVisible()

		await api.deleteTask(3)
		await expect(card(page, 'Card 3.')).toHaveCount(0)
	})

	test('columns added, renamed and deleted elsewhere follow on the board', async ({authenticatedPage: page}) => {
		await open(page, `/projects/1/${KANBAN_VIEW}`)
		const titles = page.locator('.kanban .bucket .title')
		await expect(titles).toHaveText(['Column 1', 'Column 2'])

		const added = await api.createBucket('Column 3')
		await expect(titles).toHaveCount(3)
		await expect(titles.filter({hasText: 'Column 3'})).toBeVisible()

		await api.updateBucket(1, {
			title: 'Renamed column',
			limit: 0,
			position: 100,
		})
		await expect(titles.filter({hasText: 'Renamed column'})).toBeVisible()

		await api.deleteBucket(added.id)
		await expect(titles).toHaveCount(2)
	})

	test('a drag in one tab moves the card in the other', async ({authenticatedPage: page}) => {
		await open(page, `/projects/1/${KANBAN_VIEW}`)
		const other = await page.context().newPage()
		await open(other, `/projects/1/${KANBAN_VIEW}`)

		await card(other, 'Card 1.').dragTo(column(other, 2).locator('.tasks'))

		await expect(column(page, 2)).toContainText('Card 1.')
		await expect(column(page, 1)).not.toContainText('Card 1.')
		await other.close()
	})

	test('a task moved through MCP follows on the board', async ({
		authenticatedPage: page,
		apiContext,
	}) => {
		const routes = await api.send('GET', 'routes')
		const token = await api.send('POST', 'tokens', {
			title: 'MCP',
			expires_at: new Date(Date.now() + 86_400_000).toISOString(),
			permissions: Object.fromEntries(Object.entries(routes)
				.map(([group, permissions]) => [group, Object.keys(permissions as object)])),
		})
		await open(page, `/projects/1/${KANBAN_VIEW}`)
		await expect(column(page, 1)).toContainText('Card 1.')

		const response = await apiContext.post('/api/v2/mcp', {
			headers: {
				Authorization: `Bearer ${token.token}`,
				Accept: 'application/json, text/event-stream',
			},
			data: {
				jsonrpc: '2.0',
				id: 1,
				method: 'tools/call',
				params: {
					name: 'task_bucket_update',
					arguments: {
						project: 1,
						view: KANBAN_VIEW,
						bucket: 2,
						task_id: 1,
					},
				},
			},
		})
		const body = await response.text()
		expect(response.ok(), body).toBeTruthy()
		expect(body).not.toContain('"isError":true')

		await expect(column(page, 2)).toContainText('Card 1.')
	})

	test('list and table follow changes made elsewhere', async ({authenticatedPage: page}) => {
		await open(page, `/projects/1/${LIST_VIEW}`)
		await expect(page.locator('.tasks')).toContainText('Card 1.')
		await api.patchTask(1, {title: 'Renamed for the list'})
		await expect(page.locator('.tasks')).toContainText('Renamed for the list')
		await api.createTask('New in the list')
		await expect(page.locator('.tasks')).toContainText('New in the list')

		await open(page, `/projects/1/${TABLE_VIEW}`)
		const table = page.locator('.project-table table')
		await expect(table).toContainText('New in the list')
		await api.deleteTask(2)
		await expect(table).not.toContainText('Card 2.')
	})

	test('the open task follows, without touching a title being typed', async ({authenticatedPage: page}) => {
		await open(page, '/tasks/1')
		const title = page.locator('.task-view h1.title.input')
		await expect(title).toHaveText('Card 1.')

		await api.patchTask(1, {title: 'Renamed elsewhere'})
		await expect(title).toHaveText('Renamed elsewhere')

		await title.click()
		await page.keyboard.press('End')
		await page.keyboard.type(' by me')
		await api.patchTask(1, {
			title: 'Renamed again',
			priority: 5,
		})
		// The priority proves the update arrived.
		await expect(page.locator('.task-view')).toContainText('DO NOW')
		await expect(title).toHaveText('Renamed elsewhere by me')
		await title.press('Enter')
		await expect.poll(async () => (await api.send('GET', 'tasks/1')).title).toBe('Renamed elsewhere by me')
	})

	test('an update arriving during a drag waits for the drop', async ({authenticatedPage: page}) => {
		await open(page, `/projects/1/${KANBAN_VIEW}`)
		await card(page, 'Card 1.').hover()
		await page.mouse.down()
		const target = (await column(page, 2).locator('.tasks').boundingBox())!
		await page.mouse.move(target.x + target.width / 2, target.y + 40, {steps: 10})

		await api.patchTask(2, {title: 'Changed mid-drag'})
		await page.waitForTimeout(1000)
		await expect(card(page, 'Changed mid-drag')).toHaveCount(0)

		await page.mouse.move(target.x + target.width / 2, target.y + 45, {steps: 3})
		await page.mouse.up()
		await expect(column(page, 2)).toContainText('Card 1.')
		await expect(card(page, 'Changed mid-drag')).toBeVisible()
		await page.reload()
		await expect(column(page, 2)).toContainText('Card 1.')
	})

	test('changes missed while disconnected appear after reconnecting', async ({authenticatedPage: page}) => {
		let online = true
		let drop = () => {}
		await page.routeWebSocket('**/api/v2/ws', ws => {
			if (!online) {
				void ws.close()
				return
			}
			ws.connectToServer()
			drop = () => void ws.close()
		})
		await page.goto(`/projects/1/${KANBAN_VIEW}`)
		await expect(column(page, 1)).toContainText('Card 1.')
		// Prove the connection works before cutting it.
		await expect(async () => {
			await api.patchTask(3, {title: `Connected ${Date.now()}`})
			await expect(card(page, 'Connected')).toBeVisible({timeout: 1000})
		}).toPass()

		online = false
		drop()
		await api.moveToBucket(1, 2)
		await expect(column(page, 2)).not.toContainText('Card 1.')
		online = true
		await expect(column(page, 2)).toContainText('Card 1.', {timeout: 20000})
	})

	test('the Gantt chart follows, but not while a bar is being dragged', async ({authenticatedPage: page}) => {
		const day = (offset: number) => dayjs().startOf('day').add(offset, 'day').hour(12).toISOString()
		await api.patchTask(1, {
			start_date: day(0),
			end_date: day(3),
		})
		await open(page, `/projects/1/${GANTT_VIEW}`)
		const bars = page.locator('.gantt-rows .gantt-bar')
		await expect(bars).toHaveCount(1)
		const width = async () => (await bars.first().boundingBox())!.width
		const before = await width()

		await api.patchTask(1, {
			title: 'Longer elsewhere',
			end_date: day(7),
		})
		await expect(page.locator('.gantt-rows')).toContainText('Longer elsewhere')
		await expect.poll(width).toBeGreaterThan(before * 1.5)

		const box = (await bars.first().boundingBox())!
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
		await page.mouse.down()
		await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2, {steps: 5})
		await api.patchTask(1, {title: 'Renamed during the drag'})
		await api.patchTask(2, {
			start_date: day(-1),
			end_date: day(1),
		})
		await page.waitForTimeout(1000)
		await expect(bars).toHaveCount(1)
		await expect(page.locator('.gantt-rows')).toContainText('Longer elsewhere')

		await page.mouse.up()
		await expect(bars).toHaveCount(2)
		await expect(page.locator('.gantt-rows')).toContainText('Renamed during the drag')
		const moved = await api.send('GET', 'tasks/1')
		expect(moved.title).toBe('Renamed during the drag')
		expect(dayjs(moved.start_date).isAfter(dayjs().add(12, 'hour'))).toBe(true)
	})

	test('the calendar follows', async ({authenticatedPage: page}) => {
		await open(page, '/projects/1/calendar')
		const events = page.locator('[data-cy="forkCalendarEvent"]')
		await expect(page.locator('.fork-calendar')).toBeVisible()
		await expect(events).toHaveCount(0)
		await api.patchTask(1, {due_date: dayjs().hour(12).toISOString()})
		await expect(events).toContainText(['Card 1.'])
	})

	test('projects created, renamed and deleted elsewhere follow in the sidebar and on the projects page', async ({authenticatedPage: page}) => {
		await open(page, '/projects')
		const squares = page.locator('[data-cy="forkRootProjects"]')
		const sidebar = page.locator('.menu-container')
		await expect(squares).toContainText('Live project')

		const added = await api.send('POST', 'projects', {title: 'Made elsewhere'})
		await expect(squares).toContainText('Made elsewhere')
		await expect(sidebar).toContainText('Made elsewhere')

		await api.patchProject(added.id, {title: 'New name'})
		await expect(squares).toContainText('New name')
		await expect(sidebar).toContainText('New name')

		await api.send('DELETE', `projects/${added.id}`)
		await expect(squares).not.toContainText('New name')
		await expect(sidebar).not.toContainText('New name')
	})

	test('the progress of a project follows its tasks', async ({authenticatedPage: page}) => {
		await open(page, '/projects/1/overview')
		const header = page.locator('.fork-project-overview__header')
		await expect(header).toContainText('0 of 3 tasks done')
		await api.patchTask(1, {done: true})
		await expect(header).toContainText('1 of 3 tasks done')
	})

	test('saved filters created, renamed and deleted elsewhere follow in the sidebar', async ({authenticatedPage: page}) => {
		await open(page, '/projects')
		const sidebar = page.locator('.menu-container')
		await expect(sidebar).toContainText('Live project')
		const filters = {
			filter: 'done = false',
			sort_by: ['id'],
			order_by: ['asc'],
		}
		const added = await api.send('POST', 'filters', {
			title: 'Filter elsewhere',
			filters,
		})
		await expect(sidebar).toContainText('Filter elsewhere')
		await api.send('PUT', `filters/${added.id}`, {
			title: 'Filter renamed',
			filters,
		})
		await expect(sidebar).toContainText('Filter renamed')
		await api.send('DELETE', `filters/${added.id}`)
		await expect(sidebar).not.toContainText('Filter renamed')
	})

	test('a project appears once shared and disappears once unshared', async ({authenticatedPage: page, apiContext, currentUser}) => {
		const [other] = await UserFactory.create(1, {id: 100}, false)
		const login = await apiContext.post('login', {data: {
			username: other.username,
			password: TEST_PASSWORD,
		}})
		const {token} = await login.json()
		const owner = otherClient(apiContext, token)
		const shared = await owner.send('POST', 'projects', {title: 'Shared with me'})
		await open(page, '/projects')
		const sidebar = page.locator('.menu-container')
		await expect(sidebar).toContainText('Live project')
		await expect(sidebar).not.toContainText('Shared with me')

		await owner.send('POST', `projects/${shared.id}/users`, {
			username: currentUser.username,
			permission: 0,
		})
		await expect(sidebar).toContainText('Shared with me')
		await owner.send('DELETE', `projects/${shared.id}/users/${currentUser.username}`)
		await expect(sidebar).not.toContainText('Shared with me')
	})

	test('someone without access is told nothing', async ({apiContext, userToken}) => {
		const [stranger] = await UserFactory.create(1, {id: 100}, false)
		const login = await apiContext.post('login', {data: {
			username: stranger.username,
			password: TEST_PASSWORD,
		}})
		const {token: strangerToken} = await login.json()
		const [mine, theirs] = await Promise.all([openWs(), openWs()])
		try {
			await authenticateWs(mine, userToken)
			await authenticateWs(theirs, strangerToken)
			subscribeWs(mine, EVENT)
			subscribeWs(theirs, EVENT)
			const received = Promise.all([collectMessages(mine, 2000), collectMessages(theirs, 2000)])
			await api.moveToBucket(1, 2)
			const [own, foreign] = await received
			expect(own).toEqual([expect.objectContaining({
				event: EVENT,
				data: {
					project_id: 1,
					task_ids: [1],
					layout: false,
				},
			})])
			expect(foreign).toEqual([])
		} finally {
			closeWs(mine)
			closeWs(theirs)
		}
	})
})

test('a live update keeps the cards of a long column which was scrolled down', async ({
	authenticatedPage: page,
	apiContext,
	userToken,
}) => {
	await seedBoard(60)
	const api = otherClient(apiContext, userToken)
	await open(page, `/projects/1/${KANBAN_VIEW}`)
	const tasks = column(page, 1).locator('.tasks')
	await expect(tasks.locator('.task')).toHaveCount(25)
	await expect(async () => {
		await tasks.evaluate(el => el.scrollTo(0, el.scrollHeight))
		expect(await tasks.locator('.task').count()).toBe(60)
	}).toPass()
	const scrolledTo = await tasks.evaluate(el => el.scrollTop)

	const last = (await tasks.locator('.task').last().innerText()).match(/Card (\d+)\./)![1]
	await api.moveToBucket(Number(last), 2)

	await expect(column(page, 2)).toContainText(`Card ${last}.`)
	await expect(tasks.locator('.task')).toHaveCount(59)
	expect(await tasks.evaluate(el => el.scrollTop)).toBeGreaterThan(scrolledTo / 2)
})
