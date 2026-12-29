<script setup lang="ts">
// Fork: "Logs" page of the admin panel, one tab per kind of log.
import {useI18n} from 'vue-i18n'

import ForkAdminAuditLog from '@/components/fork/ForkAdminAuditLog.vue'
import ForkAdminServerLogs from '@/components/fork/ForkAdminServerLogs.vue'
import Card from '@/components/misc/Card.vue'
import {useTitle} from '@/composables/useTitle'

defineProps<{
	tab: 'server' | 'audit'
}>()

const {t} = useI18n({useScope: 'global'})
useTitle(() => t('fork.logs.title'))
</script>

<template>
	<Card :has-content="false">
		<nav
			class="fork-admin-logs__tabs"
			:aria-label="$t('fork.logs.title')"
		>
			<ul>
				<li :class="{'is-active': tab === 'server'}">
					<RouterLink
						:to="{name: 'admin.logs'}"
						:aria-current="tab === 'server' ? 'page' : undefined"
					>
						{{ $t('fork.logs.server') }}
					</RouterLink>
				</li>
				<li :class="{'is-active': tab === 'audit'}">
					<RouterLink
						:to="{name: 'admin.logs.audit'}"
						:aria-current="tab === 'audit' ? 'page' : undefined"
					>
						{{ $t('fork.logs.audit') }}
					</RouterLink>
				</li>
			</ul>
		</nav>
		<p class="fork-admin-logs__intro">
			{{ $t(`fork.logs.${tab}Description`) }}
		</p>
		<ForkAdminServerLogs v-if="tab === 'server'" />
		<ForkAdminAuditLog v-else />
	</Card>
</template>

<style lang="scss" scoped>
.fork-admin-logs__tabs {
	margin-block-end: 1rem;
	border-block-end: 1px solid var(--grey-200);

	ul {
		display: flex;
		gap: 1rem;
	}

	a {
		display: block;
		margin-block-end: -1px;
		padding: .5rem .25rem;
		border-block-end: 2px solid transparent;
		color: var(--text);

		&:hover {
			border-color: var(--grey-400);
		}
	}

	.is-active a {
		border-color: var(--primary);
		color: var(--primary);
		font-weight: 600;
	}
}

.fork-admin-logs__intro {
	margin-block-end: 1rem;
	color: var(--grey-600);
}
</style>
