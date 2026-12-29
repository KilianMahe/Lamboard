import type {Locator, Page} from '@playwright/test'

type Point = {x: number, y: number}

/** Real touch input, so the browser decides between scrolling and handing the moves to the page. */
export async function startTouch(page: Page, from: Point) {
	const client = await page.context().newCDPSession(page)
	let at = from
	const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) =>
		client.send('Input.dispatchTouchEvent', {
			type,
			touchPoints: points,
		})
	await send('touchStart', [from])

	return {
		async moveBy(dx: number, dy: number, steps = 8) {
			const start = at
			for (let step = 1; step <= steps; step++) {
				at = {
					x: start.x + dx * step / steps,
					y: start.y + dy * step / steps,
				}
				await send('touchMove', [at])
			}
		},
		async end() {
			await send('touchEnd', [])
			await client.detach()
		},
	}
}

export async function touchCenter(locator: Locator) {
	await locator.scrollIntoViewIfNeeded()
	const box = (await locator.boundingBox())!
	return startTouch(locator.page(), {
		x: box.x + box.width / 2,
		y: box.y + box.height / 2,
	})
}

export async function swipe(locator: Locator, dx: number, dy = 0) {
	const touch = await touchCenter(locator)
	await touch.moveBy(dx, dy)
	await touch.end()
}
