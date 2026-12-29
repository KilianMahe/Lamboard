import {computed} from 'vue'
import {useI18n} from 'vue-i18n'
import {useRouter} from 'vue-router'

import {useForkSettingsPages} from '@/composables/useForkSettingsPages'
import {useForkTaskCommands} from '@/composables/useForkTaskCommands'
import {PRO_FEATURE} from '@/constants/proFeatures'
import {SHORTCUTS} from '@/constants/shortcuts'
import type {PaletteCommand} from '@/helpers/forkPalette'
import {shortcutBindingToDisplay} from '@/helpers/shortcut'
import {useAuthStore} from '@/stores/auth'
import {useBaseStore} from '@/stores/base'
import {useConfigStore} from '@/stores/config'

/** Fork: the pages, the settings and the actions on the open task, for the search palette (ticket #82). */
export function useForkPalette() {
	const {t} = useI18n({useScope: 'global'})
	const router = useRouter()
	const baseStore = useBaseStore()
	const configStore = useConfigStore()
	const authStore = useAuthStore()
	const settingsPages = useForkSettingsPages()
	const {commands: taskCommands, task} = useForkTaskCommands()

	const pages = computed<PaletteCommand[]>(() => {
		const page = (
			name: string,
			title: string,
			icon: PaletteCommand['icon'],
			binding?: string,
		): PaletteCommand => ({
			id: name,
			title,
			icon,
			shortcut: binding ? shortcutBindingToDisplay(binding) : undefined,
			run: () => router.push({name}),
		})
		const {navigation} = SHORTCUTS

		return [
			page('home', t('navigation.overview'), 'house', navigation.overview),
			page('tasks.range', t('navigation.upcoming'), ['far', 'calendar-alt'], navigation.upcoming),
			page('calendar', t('fork.calendar.title'), 'calendar-week'),
			page('projects.index', t('project.projects'), 'layer-group', navigation.projects),
			page('templates.index', t('fork.templates.title'), 'paste'),
			page('labels.index', t('label.title'), 'tags', navigation.labels),
			page('teams.index', t('team.title'), 'users', navigation.teams),
			...(configStore.isProFeatureEnabled(PRO_FEATURE.TIME_TRACKING)
				? [page('time-tracking', t('timeTracking.title'), ['far', 'clock'])]
				: []),
			page('trash', t('trash.title'), 'trash-alt'),
			page('user.settings', t('user.settings.title'), 'cog'),
			...(configStore.isProFeatureEnabled(PRO_FEATURE.ADMIN_PANEL) && authStore.info?.is_admin
				? [page('admin.overview', t('admin.title'), 'lock')]
				: []),
			page('filters.create', t('filters.create.title'), 'filter'),
			{
				id: 'keyboardShortcuts',
				title: t('keyboardShortcuts.title'),
				icon: 'keyboard',
				shortcut: shortcutBindingToDisplay(SHORTCUTS.showKeyboardShortcuts),
				afterClose: true,
				run: () => baseStore.setKeyboardShortcutsActive(true),
			},
			page('about', t('about.title'), 'circle-info'),
		]
	})

	// "Settings" in the pages leads to them, so they only show up in a search.
	const settings = computed<PaletteCommand[]>(() => settingsPages.value.map(({title, routeName, keywords}) => ({
		id: routeName,
		title,
		icon: 'cog',
		keywords: [t('user.settings.title'), ...(keywords ?? [])],
		searchOnly: true,
		run: () => router.push({name: routeName}),
	})))

	return {
		task,
		taskCommands,
		pages,
		settings,
	}
}
