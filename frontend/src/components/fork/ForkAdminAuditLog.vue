<script setup lang="ts">
// Fork: who did what on this instance, from the audit log file.
import {computed, ref} from 'vue'
import {useInfiniteQuery, useQuery} from '@tanstack/vue-query'
import {refDebounced} from '@vueuse/core'
import {useI18n} from 'vue-i18n'

import ForkLogList from '@/components/fork/ForkLogList.vue'
import ForkLogPeriod from '@/components/fork/ForkLogPeriod.vue'
import FormSelect from '@/components/input/FormSelect.vue'
import Multiselect from '@/components/input/Multiselect.vue'
import Message from '@/components/misc/Message.vue'
import User from '@/components/misc/User.vue'

import type {AdminUser, AuditLogEntry} from '@/client/generated'
import {adminUserSearchQuery} from '@/client/queries/admin'
import {auditLogsQuery, useDownloadAuditLogsMutation, type AuditLogFilters} from '@/client/queries/forkAdminLogs'
import {
	AUDIT_CATEGORIES,
	auditActionKey,
	auditTargetRoute,
	type AuditCategory,
	type LogRange,
} from '@/helpers/forkLogs'

const {t, te} = useI18n({useScope: 'global'})

const search = ref('')
const debouncedSearch = refDebounced(search, 300)
const category = ref<AuditCategory | ''>('')
const outcome = ref<'success' | 'failure' | ''>('')
const user = ref<AdminUser | null>(null)
const range = ref<LogRange>({})

const categoryOptions = computed(() => [
	{
		value: '',
		label: t('fork.logs.allActions'),
	},
	...AUDIT_CATEGORIES.map(value => ({
		value,
		label: t(`fork.logs.categories.${value}`),
	})),
])
const outcomeOptions = computed(() => [
	{
		value: '',
		label: t('fork.logs.allOutcomes'),
	},
	...(['success', 'failure'] as const).map(value => ({
		value,
		label: t(`fork.logs.outcomes.${value}`),
	})),
])

const userSearch = ref('')
const {data: userData, isFetching: usersLoading} = useQuery(computed(() => ({
	...adminUserSearchQuery(userSearch.value),
	enabled: userSearch.value.length >= 2,
})))
const userResults = computed(() => userSearch.value.length >= 2 ? userData.value?.items ?? [] : [])

const filters = computed<AuditLogFilters>(() => ({
	q: debouncedSearch.value.trim() || undefined,
	category: category.value || undefined,
	outcome: outcome.value || undefined,
	user_id: user.value?.id,
	...range.value,
}))
const logs = useInfiniteQuery(computed(() => auditLogsQuery(filters.value)))
const disabled = computed(() => logs.data.value?.pages[0]?.enabled === false)
const items = computed(() => (logs.data.value?.pages ?? [])
	.flatMap(page => page.items ?? [])
	.filter((entry): entry is AuditLogEntry & {id: string} => entry.id !== undefined))

const download = useDownloadAuditLogsMutation()

function actionLabel(entry: AuditLogEntry) {
	const key = auditActionKey(entry.action ?? '')
	// Upstream can add actions before they are translated here.
	return te(key) || te(key, 'en') ? t(key) : entry.action
}

function actorLabel(entry: AuditLogEntry) {
	if (entry.actor_type === 'user') {
		return entry.actor_name || t('fork.logs.unknownUser', {id: entry.actor_id})
	}
	return entry.actor_type === 'link_share'
		? t('fork.logs.linkShare', {id: entry.actor_id})
		: t('fork.logs.system')
}

function targetLabel(entry: AuditLogEntry) {
	if (!entry.target_type) return ''
	if (entry.target_type === 'user' && entry.target_name) return entry.target_name
	return t(`fork.logs.targets.${entry.target_type}`, {id: entry.target_id})
}

// The action already says what kind of thing it is about.
function shortTarget(entry: AuditLogEntry) {
	return entry.target_type === 'user' ? targetLabel(entry) : `#${entry.target_id}`
}

// Logging in is done by a user to the same user: naming them twice says nothing.
function hasOtherTarget(entry: AuditLogEntry) {
	return Boolean(entry.target_type) &&
		(entry.target_type !== entry.actor_type || entry.target_id !== entry.actor_id)
}
</script>

<template>
	<Message
		v-if="disabled"
		data-cy="forkAuditDisabled"
	>
		<p>{{ $t('fork.logs.auditDisabled') }}</p>
		<pre>VIKUNJA_AUDIT_ENABLED=true
VIKUNJA_AUDIT_LOGFILE=/app/vikunja/files/audit.log</pre>
		<p>{{ $t('fork.logs.auditDisabledHint') }}</p>
	</Message>
	<ForkLogList
		v-else
		v-model:search="search"
		:items="items"
		:loading="logs.isPending.value || logs.isPlaceholderData.value"
		:error="logs.isError.value"
		:has-more="logs.hasNextPage.value"
		:loading-more="logs.isFetchingNextPage.value"
		:downloading="download.isPending.value"
		@loadMore="logs.fetchNextPage()"
		@download="download.mutate(filters)"
	>
		<template #filters>
			<Multiselect
				v-model="user"
				class="fork-audit-log__user"
				:loading="usersLoading"
				:placeholder="$t('fork.logs.filterByUser')"
				:aria-label="$t('fork.logs.filterByUser')"
				:search-results="userResults"
				:total-results="userData?.total"
				label="username"
				@search="userSearch = $event"
			>
				<template #searchResult="{option}">
					<User
						v-if="typeof option !== 'string'"
						:avatar-size="24"
						:show-username="true"
						:user="option"
					/>
				</template>
			</Multiselect>
			<FormSelect
				v-model="category"
				:options="categoryOptions"
				:aria-label="$t('fork.logs.action')"
			/>
			<FormSelect
				v-model="outcome"
				:options="outcomeOptions"
				:aria-label="$t('fork.logs.outcome')"
			/>
			<ForkLogPeriod @change="range = $event" />
		</template>
		<template #status>
			<XButton
				variant="tertiary"
				icon="arrows-rotate"
				:loading="logs.isRefetching.value"
				@click="logs.refetch()"
			>
				{{ $t('fork.logs.refresh') }}
			</XButton>
		</template>
		<template #summary="{item}">
			<!-- One line on purpose: the spaces keep the sentence readable for screen readers. -->
			<!-- eslint-disable-next-line vue/singleline-html-element-content-newline, vue/max-attributes-per-line -->
			<span class="fork-audit-log__action"><strong>{{ actorLabel(item) }}</strong> {{ actionLabel(item) }} <span v-if="hasOtherTarget(item)" class="fork-audit-log__target">{{ shortTarget(item) }}</span></span>
			<span
				v-if="item.outcome === 'failure'"
				class="tag is-danger"
			>{{ $t('fork.logs.outcomes.failure') }}</span>
		</template>
		<template #details="{item}">
			<dt>{{ $t('fork.logs.action') }}</dt>
			<dd>{{ item.action }}</dd>
			<template v-if="item.reason">
				<dt>{{ $t('fork.logs.reason') }}</dt>
				<dd>{{ item.reason }}</dd>
			</template>
			<template v-if="item.target_type">
				<dt>{{ $t('fork.logs.target') }}</dt>
				<dd>
					<RouterLink
						v-if="auditTargetRoute(item)"
						:to="auditTargetRoute(item)!"
					>
						{{ targetLabel(item) }}
					</RouterLink>
					<template v-else>
						{{ targetLabel(item) }}
					</template>
				</dd>
			</template>
			<template v-if="item.ip">
				<dt>{{ $t('fork.logs.ip') }}</dt>
				<dd>{{ item.ip }}</dd>
			</template>
			<template v-if="item.user_agent">
				<dt>{{ $t('fork.logs.userAgent') }}</dt>
				<dd>{{ item.user_agent }}</dd>
			</template>
			<template
				v-for="(value, key) in item.metadata"
				:key="key"
			>
				<dt>{{ key }}</dt>
				<dd>{{ value }}</dd>
			</template>
		</template>
	</ForkLogList>
</template>

<style lang="scss" scoped>
pre {
	margin-block: .75rem;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
}

.fork-audit-log__user {
	flex: 0 1 15rem;

	@media screen and (max-width: $tablet) {
		flex: 1 1 100%;
	}
}

.fork-audit-log__action {
	flex: 1 1 14rem;
}

.fork-audit-log__target {
	color: var(--grey-600);
}
</style>
