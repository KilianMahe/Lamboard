import {computed} from 'vue'
import {useI18n} from 'vue-i18n'

import {canLinkAccounts} from '@/helpers/canLinkAccounts'
import {useAuthStore} from '@/stores/auth'
import {useConfigStore} from '@/stores/config'

// Fork: the settings pages, for the settings menu and the search palette (ticket #82).
// After an upstream sync, add here any entry new in views/user/Settings.vue.
export function useForkSettingsPages() {
	const {t} = useI18n({useScope: 'global'})
	const configStore = useConfigStore()
	const authStore = useAuthStore()

	return computed(() => {
		const items = [
			{
				// Fork: identity, e-mail, password, avatar and 2FA on one page
				title: t('fork.account.title'),
				keywords: [
					t('user.settings.updateEmailTitle'),
					t('user.settings.newPasswordTitle'),
					t('user.settings.avatar.title'),
					t('user.settings.totp.title'),
				],
				routeName: 'user.settings.account',
				activeRouteNames: [
					'user.settings.password-update',
					'user.settings.email-update',
					'user.settings.avatar',
					'user.settings.totp',
				],
			},
			{
				title: t('user.settings.general.title'),
				keywords: [
					t('user.settings.general.language'),
					t('user.settings.general.timezone'),
					t('user.settings.general.weekStart'),
					t('user.settings.general.dateDisplay'),
					t('user.settings.general.timeFormat'),
					t('user.settings.appearance.title'),
					t('user.settings.appearance.colorScheme.light'),
					t('user.settings.appearance.colorScheme.dark'),
					t('fork.palette.themeKeyword'),
					t('fork.kanbanColumns.section'),
				],
				routeName: 'user.settings.general',
			},
			{
				title: t('user.settings.linkedAccounts.title'),
				routeName: 'user.settings.linked-accounts',
				condition: canLinkAccounts(configStore.auth.openid_connect, authStore.currentAccount),
			},
			{
				title: t('user.export.title'),
				routeName: 'user.settings.data-export',
			},
			{
				title: t('migrate.title'),
				routeName: 'migrate.start',
				activeRouteNames: ['migrate.service', 'migrate.csv'],
				condition: configStore.migratorsEnabled,
			},
			{
				title: t('user.settings.caldav.title'),
				routeName: 'user.settings.caldav',
				condition: configStore.caldav_enabled,
			},
			{
				title: 'MCP',
				routeName: 'user.settings.mcp',
			},
			{
				title: t('user.settings.feeds.title'),
				routeName: 'user.settings.feeds',
			},
			{
				title: t('user.settings.apiTokens.title'),
				routeName: 'user.settings.apiTokens',
			},
			{
				title: t('user.settings.sessions.title'),
				routeName: 'user.settings.sessions',
			},
			{
				// Fork: ntfy and the per-project rules
				title: t('fork.notifications.title'),
				routeName: 'user.settings.notifications',
			},
			{
				// Fork: imported calendars (Google Calendar)
				title: t('fork.calendarImport.title'),
				routeName: 'user.settings.calendarImport',
			},
			{
				title: t('fork.notifications.webhooks.title'),
				routeName: 'user.settings.webhooks',
				condition: configStore.webhooks_enabled,
			},
			{
				title: t('user.settings.bots.title'),
				routeName: 'user.settings.bots',
			},
			{
				title: t('user.deletion.title'),
				routeName: 'user.settings.deletion',
				condition: configStore.user_deletion_enabled,
			},
		]

		return items.filter(({condition}) => condition !== false)
	})
}
