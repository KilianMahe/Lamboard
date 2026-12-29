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

const BASE = process.env.API_URL ?? 'http://localhost:3456'
const API = BASE + '/api/v1'
const APP = process.env.APP_URL ?? 'http://localhost:4173'
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../docs/screenshots')
const USER = {username: 'demo', email: 'demo@example.com', password: 'demo-lamboard-2026'}

const DAY = 24 * 3600 * 1000
function at(days, hour = 18) {
	const d = new Date(Date.now() + days * DAY)
	d.setHours(hour, 0, 0, 0)
	return d.toISOString()
}

// Monday of the week shown on the calendar capture: next week, so that no task is overdue there.
const monday = (() => {
	const d = new Date()
	d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7))
	d.setHours(0, 0, 0, 0)
	return d
})()
// `day` is 0 for that Monday, `time` is a decimal hour (9.5 for 9:30).
function onWeek(day, time) {
	const d = new Date(monday)
	d.setDate(d.getDate() + day)
	d.setHours(Math.floor(time), Math.round((time % 1) * 60), 0, 0)
	return d.toISOString()
}
const mondayParam = [
	monday.getFullYear(),
	String(monday.getMonth() + 1).padStart(2, '0'),
	String(monday.getDate()).padStart(2, '0'),
].join('-')

async function api(token, method, path, body) {
	// Routes added by Lamboard only exist in v2 and are passed with their full path.
	const res = await fetch((path.startsWith('/api/') ? BASE : API) + path, {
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
		timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		week_start: 1,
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
	const boutique = await project('Boutique', '8b5cf6', site)
	const maison = await project('Maison', 'f59e0b')
	const travaux = await project('Travaux', 'f97316', maison)
	const jardin = await project('Jardin', '84cc16', maison)
	const sport = await project('Sport', '10b981')
	const voyage = await project('Voyage au Japon', 'ec4899')
	const equipe = await project('Équipe', '6366f1')
	const lectures = await project('Lectures', '64748b')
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
		await task(site, {title: 'Réserver le nom de domaine', done: true}),
	]
	await task(blog, {title: 'Écrire l\'article de lancement', priority: 3, due_date: at(3)}, [labels.design])
	await task(blog, {title: 'Relire le brouillon de janvier', start_date: at(0, 9), end_date: at(5)})
	const groceries = await task(maison, {title: 'Faire les courses de la semaine', due_date: at(0, 19)}, [labels.courses])
	await task(maison, {title: 'Payer la facture d\'électricité', priority: 3, due_date: at(1)})
	await task(travaux, {title: 'Repeindre le salon', start_date: at(-2, 9), end_date: at(6)})
	await task(travaux, {title: 'Demander un devis pour la cuisine', due_date: at(2)})
	await task(sport, {title: 'Séance de course à pied', due_date: at(1, 7)})

	// Progress bars of the projects page
	for (const title of ['Choisir le thème du blog', 'Importer les anciens articles']) await task(blog, {title, done: true})
	await task(boutique, {title: 'Comparer les moyens de paiement'})
	for (const title of ['Photographier les produits', 'Choisir les couleurs']) await task(boutique, {title, done: true})
	await task(jardin, {title: 'Tailler la haie'})
	await task(travaux, {title: 'Changer les poignées de porte', done: true})
	await task(voyage, {title: 'Réserver les vols', done: true})
	await task(lectures, {title: 'Finir le roman en cours'})

	// The week shown on the calendar capture
	const week = [
		[equipe, 'Point d\'équipe', 0, 9.5, 10.5],
		[equipe, 'Atelier maquettes', 0, 14, 16],
		[blog, 'Rédaction de l\'article', 1, 9, 11.5],
		[maison, 'Rendez-vous plombier', 1, 14, 15],
		[equipe, 'Revue de code', 2, 10, 11],
		[sport, 'Course à pied', 2, 12, 13],
		[voyage, 'Préparer l\'itinéraire', 2, 15, 17],
		[boutique, 'Appel fournisseur', 3, 9, 10],
		[equipe, 'Démo au client', 3, 11, 12],
		[blog, 'Relecture', 3, 14, 15.5],
		[equipe, 'Mise en ligne', 4, 10, 12],
		[equipe, 'Bilan de la semaine', 4, 16, 17],
		[jardin, 'Planter les bulbes', 5, 10, 12],
	]
	for (const [projectId, title, day, from, to] of week) {
		await task(projectId, {title, start_date: onWeek(day, from), end_date: onWeek(day, to)})
	}

	// Subtasks shown on the kanban card
	const subtasks = [
		await task(site, {title: 'Valider la maquette', done: true}),
		await task(site, {title: 'Intégrer le bandeau', due_date: at(1)}),
		await task(site, {title: 'Tester sur mobile', due_date: at(2)}),
	]
	for (const sub of subtasks) {
		await api(t, 'PUT', `/tasks/${hero.id}/relations`, {other_task_id: sub.id, relation_kind: 'subtask'})
	}

	// Load of the day: estimated durations, in minutes
	const estimate = (taskId, minutes) => api(t, 'PUT', `/api/v2/tasks/${taskId}/estimate`, {minutes})
	await estimate(hero.id, 240)
	await estimate(siteTasks[1].id, 45)
	await estimate(siteTasks[2].id, 90)
	await estimate(siteTasks[5].id, 60)
	await estimate(groceries.id, 60)
	await estimate((await task(site, {title: 'Répondre aux commentaires', due_date: at(0, 17)}, [labels.front])).id, 30)
	await estimate((await task(equipe, {title: 'Préparer la démo au client', priority: 3, due_date: at(0, 18)})).id, 90)
	const review = await task(equipe, {title: 'Relire le compte rendu', due_date: at(0, 12)})
	await estimate(review.id, 60)
	await api(t, 'POST', `/tasks/${review.id}`, {...review, done: true})

	const views = await api(t, 'GET', `/projects/${site}/views`)
	const kanban = views.find(v => v.view_kind === 'kanban')
	const buckets = await api(t, 'GET', `/projects/${site}/views/${kanban.id}/buckets`)
	const byTitle = Object.fromEntries(buckets.map(b => [b.title, b.id]))
	const moves = [[0, 'En cours'], [3, 'En cours'], [2, 'En revue']]
	for (const [i, bucket] of moves) {
		await api(t, 'POST', `/projects/${site}/views/${kanban.id}/buckets/${byTitle[bucket]}/tasks`, {task_id: siteTasks[i].id})
	}

	for (const tpl of (await api(t, 'GET', '/api/v2/templates')).items ?? []) await api(t, 'DELETE', `/api/v2/templates/${tpl.id}`)
	const template = (kind, source_id, title) => api(t, 'POST', '/api/v2/templates', {kind, source_id, title})
	await template('project', site, 'Site vitrine')
	await template('project', voyage, 'Préparer un voyage')
	await template('project', travaux, 'Petits travaux')
	await template('task', hero.id, 'Refonte d\'une page')
	await template('task', groceries.id, 'Courses de la semaine')
	return {site, blog, maison, kanban: kanban.id, hero: hero.id}
}

async function findIds() {
	const t = await login()
	const projects = await api(t, 'GET', '/projects')
	const byTitle = title => projects.find(p => p.title === title).id
	const site = byTitle('Site web')
	const kanban = (await api(t, 'GET', `/projects/${site}/views`)).find(v => v.view_kind === 'kanban').id
	const tasks = await api(t, 'GET', `/projects/${site}/tasks`)
	return {site, blog: byTitle('Blog'), maison: byTitle('Maison'), kanban, hero: tasks.find(x => x.title.startsWith('Refaire')).id}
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
	const open = async (width, height, storageState) => {
		const page = await browser.newPage({viewport: {width, height}, colorScheme: 'light', deviceScaleFactor: width < 600 ? 2 : 1, storageState})
		// Already signed in: the login route is rate limited.
		if (storageState) return page
		await page.goto(APP + '/login')
		await page.evaluate(url => {
			localStorage.setItem('API_URL', url)
			localStorage.setItem('hideAddToHomeScreenMessage', 'true')
		}, BASE)
		await page.goto(APP + '/login')
		await page.fill('#username', USER.username)
		await page.fill('#password', USER.password)
		await page.keyboard.press('Enter')
		await page.waitForURL(url => !url.pathname.startsWith('/login'))
		await page.waitForTimeout(1500)
		return page
	}
	const shot = async (page, path, file, prepare) => {
		await page.goto(APP + path)
		await page.waitForLoadState('networkidle')
		// The dev server's Vue devtools button is not part of the app.
		await page.addStyleTag({content: '#__vue-devtools-container__ { display: none !important; }'})
		await page.waitForTimeout(1500)
		if (prepare) {
			await prepare(page)
			await page.waitForTimeout(800)
		}
		await page.screenshot({path: `${OUT}/${file}`})
		console.log('wrote', file)
	}

	const desktop = await open(1440, 900)
	// Fills the "last viewed" panel of the overview.
	for (const id of [ids.maison, ids.blog, ids.site]) {
		await desktop.goto(`${APP}/projects/${id}`)
		await desktop.waitForLoadState('networkidle')
	}
	await shot(desktop, '/', 'vue-ensemble.png')
	const board = `/projects/${ids.site}/${ids.kanban}`
	await desktop.evaluate(id => localStorage.setItem('forkExpandedSubtasks', JSON.stringify([id])), ids.hero)
	await shot(desktop, board, 'kanban.png')
	await shot(desktop, board, 'apercu-rapide.png', async page => {
		await page.locator('.kanban-card', {hasText: 'Refaire la page d\'accueil'}).first().hover()
		await page.keyboard.press('Space')
	})
	const lanes = 'fork-kanban-lanes-' + ids.kanban
	await desktop.evaluate(key => localStorage.setItem(key, 'priority'), lanes)
	await shot(desktop, board, 'kanban-lignes.png')
	await desktop.evaluate(key => localStorage.removeItem(key), lanes)
	await shot(desktop, `/tasks/${ids.hero}`, 'tache.png')
	await shot(desktop, `/tasks/${ids.hero}`, 'palette.png', page => page.keyboard.press('Control+k'))
	await shot(desktop, `/calendar?mode=week&date=${mondayParam}`, 'calendrier.png', async page => {
		const planner = page.getByRole('button', {name: 'À planifier'})
		if (await planner.getAttribute('aria-expanded') !== 'true') await planner.click()
	})
	await shot(desktop, '/templates', 'modeles.png')
	await shot(desktop, '/projects', 'projets.png')
	await shot(desktop, `/projects/${ids.site}/overview`, 'projet.png')
	const mobile = await open(390, 844, await desktop.context().storageState())
	await shot(mobile, '/', 'mobile.png')
	await browser.close()
}

const ids = process.argv.includes('--no-seed') ? await findIds() : await seed()
await capture(ids)
