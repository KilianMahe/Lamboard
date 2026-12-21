#!/usr/bin/env node
// Captures the README preview images (docs/screenshots/) from a local Lamboard
// instance filled with demo data.
//
// Usage, with the API on :3456 and `pnpm vite --port 4173` running:
//   node scripts/readme-screenshots.mjs            seed the "demo" account, then capture
//   node scripts/readme-screenshots.mjs --no-seed  capture only
// Env: API_URL, APP_URL, CHROMIUM_PATH (defaults to `which chromium`/google-chrome).
// Registration must be enabled on the instance. Never point this at a real instance.

import {chromium} from '@playwright/test'
import {execSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import {dirname, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const API = (process.env.API_URL ?? 'http://localhost:3456') + '/api/v1'
const APP = process.env.APP_URL ?? 'http://localhost:4173'
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../docs/screenshots')
const USER = {username: 'demo', email: 'demo@example.com', password: 'demo-lamboard-2026'}

const DAY = 24 * 3600 * 1000
function at(days, hour = 18) {
	const d = new Date(Date.now() + days * DAY)
	d.setHours(hour, 0, 0, 0)
	return d.toISOString()
}

async function api(token, method, path, body) {
	const res = await fetch(API + path, {
		method,
		headers: {'Content-Type': 'application/json', ...(token ? {Authorization: `Bearer ${token}`} : {})},
		body: body === undefined ? undefined : JSON.stringify(body),
	})
	const data = await res.json().catch(() => null)
	if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data)}`)
	return data
}

async function login() {
	return (await api(null, 'POST', '/login', {username: USER.username, password: USER.password})).token
}

async function seed() {
	await api(null, 'POST', '/register', USER).catch(e => {
		if (!String(e).includes('already exists') && !String(e).includes('1001') && !String(e).includes('1002')) throw e
	})
	const t = await login()

	const user = await api(t, 'GET', '/user')
	const settings = {
		...user.settings,
		name: 'Camille',
		language: 'fr-FR',
		frontend_settings: {
			...(user.settings.frontend_settings ?? {}),
			fork_kanban_default_buckets: [
				{title: 'À faire', default: true, done: false},
				{title: 'En cours', default: false, done: false},
				{title: 'En revue', default: false, done: false},
				{title: 'Terminé', default: false, done: true},
			],
		},
	}
	await api(t, 'POST', '/user/settings/general', settings)

	for (const p of await api(t, 'GET', '/projects')) {
		if (p.id > 0 && p.title !== 'Inbox') await api(t, 'DELETE', `/projects/${p.id}`).catch(() => {})
	}

	const label = async (title, hex_color) => (await api(t, 'PUT', '/labels', {title, hex_color})).id
	const labels = {
		design: await label('Design', 'a855f7'),
		front: await label('Front', '3b82f6'),
		urgent: await label('Urgent', 'ef4444'),
		courses: await label('Courses', '22c55e'),
	}
	const project = async (title, hex_color, parent = 0) =>
		(await api(t, 'PUT', '/projects', {title, hex_color, parent_project_id: parent})).id
	const task = async (projectId, data, labelIds = []) => {
		const created = await api(t, 'PUT', `/projects/${projectId}/tasks`, data)
		for (const id of labelIds) await api(t, 'PUT', `/tasks/${created.id}/labels`, {label_id: id})
		return created
	}

	const site = await project('Site web', '4f46e5')
	const blog = await project('Blog', '0ea5e9', site)
	const maison = await project('Maison', 'f59e0b')
	const travaux = await project('Travaux', 'f97316', maison)
	const sport = await project('Sport', '10b981')
	await api(t, 'POST', '/user/settings/general', {...settings, default_project_id: site})

	const hero = await task(site, {
		title: 'Refaire la page d\'accueil',
		description: '<p>Nouvelle mise en page plus claire, avec les captures de l\'application.</p><ul data-type="taskList"><li data-checked="true" data-type="taskItem"><p>Maquette validée</p></li><li data-checked="true" data-type="taskItem"><p>Textes</p></li><li data-checked="false" data-type="taskItem"><p>Intégration</p></li><li data-checked="false" data-type="taskItem"><p>Tests sur mobile</p></li></ul>',
		priority: 3, start_date: at(-3, 9), due_date: at(2), percent_done: 0.5,
	}, [labels.design, labels.front])
	await api(t, 'PUT', `/tasks/${hero.id}/comments`, {comment: '<p>La maquette est en ligne, il reste l\'intégration du bandeau.</p>'})
	const siteTasks = [
		hero,
		await task(site, {title: 'Corriger le formulaire de contact', priority: 4, due_date: at(-1)}, [labels.urgent, labels.front]),
		await task(site, {title: 'Optimiser les images', priority: 2, due_date: at(4)}, [labels.front]),
		await task(site, {title: 'Choisir la nouvelle typographie', priority: 2, due_date: at(1)}, [labels.design]),
		await task(site, {title: 'Mettre à jour les mentions légales', due_date: at(9)}),
		await task(site, {title: 'Configurer les sauvegardes', priority: 1}),
		await task(site, {title: 'Installer le certificat HTTPS', done: true}),
	]
	await task(blog, {title: 'Écrire l\'article de lancement', priority: 3, due_date: at(3)}, [labels.design])
	await task(blog, {title: 'Relire le brouillon de janvier', start_date: at(0, 9), end_date: at(5)})
	await task(maison, {title: 'Faire les courses de la semaine', due_date: at(0, 19)}, [labels.courses])
	await task(maison, {title: 'Payer la facture d\'électricité', priority: 3, due_date: at(1)})
	await task(travaux, {title: 'Repeindre le salon', start_date: at(-2, 9), end_date: at(6)})
	await task(travaux, {title: 'Demander un devis pour la cuisine', due_date: at(2)})
	await task(sport, {title: 'Séance de course à pied', due_date: at(1, 7)})

	const views = await api(t, 'GET', `/projects/${site}/views`)
	const kanban = views.find(v => v.view_kind === 'kanban')
	const buckets = await api(t, 'GET', `/projects/${site}/views/${kanban.id}/buckets`)
	const byTitle = Object.fromEntries(buckets.map(b => [b.title, b.id]))
	const moves = [[0, 'En cours'], [3, 'En cours'], [2, 'En revue']]
	for (const [i, bucket] of moves) {
		await api(t, 'POST', `/projects/${site}/views/${kanban.id}/buckets/${byTitle[bucket]}/tasks`, {task_id: siteTasks[i].id})
	}
	return {site, kanban: kanban.id, hero: hero.id}
}

async function findIds() {
	const t = await login()
	const projects = await api(t, 'GET', '/projects')
	const site = projects.find(p => p.title === 'Site web').id
	const kanban = (await api(t, 'GET', `/projects/${site}/views`)).find(v => v.view_kind === 'kanban').id
	const tasks = await api(t, 'GET', `/projects/${site}/tasks`)
	return {site, kanban, hero: tasks.find(x => x.title.startsWith('Refaire')).id}
}

function chromiumPath() {
	if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH
	for (const bin of ['chromium', 'google-chrome', 'chromium-browser']) {
		try { return execSync(`which ${bin}`, {encoding: 'utf-8'}).trim() } catch { /* next */ }
	}
	return undefined
}

async function capture(ids) {
	mkdirSync(OUT, {recursive: true})
	const browser = await chromium.launch({executablePath: chromiumPath(), args: ['--no-sandbox']})
	const open = async (width, height) => {
		const page = await browser.newPage({viewport: {width, height}, colorScheme: 'light', deviceScaleFactor: width < 600 ? 2 : 1})
		await page.goto(APP + '/login')
		await page.evaluate(url => {
			localStorage.setItem('API_URL', url)
			localStorage.setItem('hideAddToHomeScreenMessage', 'true')
		}, API.replace(/\/api\/v1$/, ''))
		await page.goto(APP + '/login')
		await page.fill('#username', USER.username)
		await page.fill('#password', USER.password)
		await page.keyboard.press('Enter')
		await page.waitForURL(url => !url.pathname.startsWith('/login'))
		await page.waitForTimeout(1500)
		return page
	}
	const shot = async (page, path, file) => {
		await page.goto(APP + path)
		await page.waitForLoadState('networkidle')
		// The dev server's Vue devtools button is not part of the app.
		await page.addStyleTag({content: '#__vue-devtools-container__ { display: none !important; }'})
		await page.waitForTimeout(1500)
		await page.screenshot({path: `${OUT}/${file}`})
		console.log('wrote', file)
	}

	const desktop = await open(1440, 900)
	await shot(desktop, '/', 'vue-ensemble.png')
	await shot(desktop, `/projects/${ids.site}/${ids.kanban}`, 'kanban.png')
	await shot(desktop, `/tasks/${ids.hero}`, 'tache.png')
	const mobile = await open(390, 844)
	await shot(mobile, '/', 'mobile.png')
	await browser.close()
}

const ids = process.argv.includes('--no-seed') ? await findIds() : await seed()
await capture(ids)
