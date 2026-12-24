<script lang="ts" setup>
// Fork: per-project notification rules — which event goes to ntfy, e-mail or which webhook.
import {computed, ref, watch, watchEffect} from 'vue'
import {useRoute} from 'vue-router'
import {useI18n} from 'vue-i18n'
import {useTitle} from '@vueuse/core'
import {useQuery} from '@tanstack/vue-query'

import CreateEdit from '@/components/misc/CreateEdit.vue'
import FancyCheckbox from '@/components/input/FancyCheckbox.vue'
import FormCheckbox from '@/components/input/FormCheckbox.vue'
import FormField from '@/components/input/FormField.vue'
import FormInput from '@/components/input/FormInput.vue'
import WebhookManager from '@/components/misc/WebhookManager.vue'
import {PERMISSIONS} from '@/constants/permissions'
import {useBaseStore} from '@/stores/base'
import {useConfigStore} from '@/stores/config'
import {projectQuery} from '@/client/queries/projects'
import {webhooksQuery} from '@/client/queries/webhooks'
import {
	notificationRuleEventsQuery,
	ntfySettingsQuery,
	projectNotificationRulesQuery,
	useSaveProjectNotificationRulesMutation,
} from '@/client/queries/forkNotifications'
import type {ProjectNotificationRule} from '@/client/generated'

defineOptions({name: 'ProjectSettingsNotifications'})

const {t} = useI18n({useScope: 'global'})
useTitle(t('fork.notifications.project.title'))

const route = useRoute()
const baseStore = useBaseStore()
const configStore = useConfigStore()
const projectId = computed(() => Number(route.params.projectId))

const {data: project} = useQuery(computed(() => ({...projectQuery(projectId.value), enabled: projectId.value > 0})))
watchEffect(() => {
	if (project.value?.id === projectId.value) baseStore.setCurrentProject(project.value)
})

const EVENT_ORDER = [
	'task.created', 'task.updated', 'task.deleted', 'task.restored',
	'task.assignee.created', 'task.assignee.deleted',
	'task.comment.created', 'task.comment.edited', 'task.comment.deleted',
	'task.attachment.created', 'task.attachment.deleted',
	'task.relation.created', 'task.relation.deleted',
	'task.reminder.fired', 'task.overdue',
	'project.updated', 'project.shared.user', 'project.shared.team', 'project.deleted', 'project.restored',
]
const {data: eventData} = useQuery(notificationRuleEventsQuery())
const events = computed(() => [...(eventData.value ?? [])].sort((a, b) => {
	const ia = EVENT_ORDER.indexOf(a)
	const ib = EVENT_ORDER.indexOf(b)
	return (ia === -1 ? EVENT_ORDER.length : ia) - (ib === -1 ? EVENT_ORDER.length : ib) || a.localeCompare(b)
}))
const {data: ntfy} = useQuery(ntfySettingsQuery())
const {data: webhookPage} = useQuery(computed(() => ({
	...webhooksQuery({kind: 'user'}, 1),
	enabled: configStore.webhooks_enabled,
})))
// Webhooks of the project itself, from Vikunja or the API: they keep sending, so they stay manageable.
const {data: projectWebhookPage} = useQuery(computed(() => ({
	...webhooksQuery({kind: 'project', projectId: projectId.value}, 1),
	placeholderData: undefined,
	enabled: configStore.webhooks_enabled
		&& project.value?.id === projectId.value
		&& (project.value?.max_permission ?? 0) >= PERMISSIONS.READ_WRITE,
})))
const hasProjectWebhooks = computed(() => (projectWebhookPage.value?.total ?? 0) > 0)
const {data: stored, isPending} = useQuery(computed(() => ({
	...projectNotificationRulesQuery(projectId.value),
	enabled: projectId.value > 0,
})))
const saveMutation = useSaveProjectNotificationRulesMutation()

type Column = {key: string, label: string, channel: 'ntfy' | 'email' | 'webhook', webhookId?: number, hint?: string}

function webhookLabel(url: string) {
	try {
		return new URL(url).host
	} catch {
		return url
	}
}

const columns = computed<Column[]>(() => [
	{key: 'ntfy', label: 'ntfy', channel: 'ntfy', hint: ntfy.value?.enabled ? undefined : t('fork.notifications.project.ntfyDisabled')},
	{key: 'email', label: t('fork.notifications.project.email'), channel: 'email'},
	...(webhookPage.value?.items ?? []).map(w => ({
		key: `webhook:${w.id}`,
		label: webhookLabel(w.target_url ?? ''),
		channel: 'webhook' as const,
		webhookId: w.id,
		hint: w.target_url,
	})),
])

function ruleKey(rule: ProjectNotificationRule) {
	return `${rule.event}|${rule.channel === 'webhook' ? `webhook:${rule.webhook_id}` : rule.channel}`
}

const selected = ref(new Set<string>())
const ntfyTopic = ref('')
const includeChildren = ref(false)
const topicError = ref<string | null>(null)

watch(stored, (value) => {
	if (!value) return
	selected.value = new Set((value.rules ?? []).map(ruleKey))
	ntfyTopic.value = value.ntfy_topic ?? ''
	includeChildren.value = value.include_children ?? false
}, {immediate: true})

function isOn(event: string, column: Column) {
	return selected.value.has(`${event}|${column.key}`)
}

function toggle(event: string, column: Column, on: boolean) {
	const key = `${event}|${column.key}`
	const next = new Set(selected.value)
	if (on) next.add(key)
	else next.delete(key)
	selected.value = next
}

function eventLabel(event: string) {
	return t(`fork.notifications.events.${event.replaceAll('.', '_')}`)
}

async function save() {
	topicError.value = null
	if (!/^[-_A-Za-z0-9]{0,64}$/.test(ntfyTopic.value)) {
		topicError.value = t('fork.notifications.ntfy.topicInvalid')
		return
	}
	const rules: ProjectNotificationRule[] = []
	for (const key of selected.value) {
		const [event, target] = key.split('|')
		if (target.startsWith('webhook:')) {
			rules.push({event, channel: 'webhook', webhook_id: Number(target.slice('webhook:'.length))})
		} else {
			rules.push({event, channel: target as 'ntfy' | 'email'})
		}
	}
	await saveMutation.mutateAsync({
		projectId: projectId.value,
		body: {rules, ntfy_topic: ntfyTopic.value, include_children: includeChildren.value},
	})
}
</script>

<template>
	<CreateEdit
		:title="$t('fork.notifications.project.title')"
		:primary-label="$t('misc.save')"
		primary-icon=""
		:wide="true"
		:loading="isPending || saveMutation.isPending.value"
		@primary="save"
	>
		<p class="mbe-4">
			{{ $t('fork.notifications.project.description') }}
			<RouterLink :to="{name: 'user.settings.notifications'}">
				{{ $t('fork.notifications.project.manageChannels') }}
			</RouterLink>
		</p>

		<div class="fork-rules-table-wrapper">
			<table class="table is-fullwidth fork-rules-table">
				<thead>
					<tr>
						<th>{{ $t('fork.notifications.project.event') }}</th>
						<th
							v-for="column in columns"
							:key="column.key"
							:title="column.hint"
							class="has-text-centered"
						>
							{{ column.label }}
						</th>
					</tr>
				</thead>
				<tbody>
					<tr
						v-for="event in events"
						:key="event"
					>
						<td>{{ eventLabel(event) }}</td>
						<td
							v-for="column in columns"
							:key="column.key"
							class="has-text-centered"
						>
							<FancyCheckbox
								:model-value="isOn(event, column)"
								:aria-label="`${eventLabel(event)} → ${column.label}`"
								@update:modelValue="(on: boolean) => toggle(event, column, on)"
							/>
						</td>
					</tr>
				</tbody>
			</table>
		</div>
		<p
			v-if="configStore.webhooks_enabled"
			class="help"
		>
			{{ $t('fork.notifications.project.webhooksHint') }}
			<RouterLink :to="{name: 'user.settings.webhooks'}">
				{{ $t('fork.notifications.webhooks.title') }}
			</RouterLink>
		</p>

		<div class="field-group mbs-4">
			<FormField
				:label="$t('fork.notifications.project.ntfyTopic')"
				:error="topicError"
				layout="two-col"
			>
				<FormInput
					v-model="ntfyTopic"
					type="text"
					:placeholder="ntfy?.topic || ''"
					@input="topicError = null"
				/>
			</FormField>
			<p class="help">
				{{ $t('fork.notifications.project.ntfyTopicHint') }}
			</p>
			<FormCheckbox
				v-model="includeChildren"
				:label="$t('fork.notifications.project.includeChildren')"
			/>
		</div>

		<section
			v-if="hasProjectWebhooks"
			v-cy="'forkProjectWebhooks'"
			class="mbs-4"
		>
			<h3>{{ $t('fork.notifications.project.existingWebhooks') }}</h3>
			<p class="help mbe-4">
				{{ $t('fork.notifications.project.existingWebhooksHint') }}
			</p>
			<WebhookManager
				:key="projectId"
				:scope="{kind: 'project', projectId}"
				existing-only
			/>
		</section>
	</CreateEdit>
</template>

<style lang="scss" scoped>
.fork-rules-table-wrapper {
	overflow-x: auto;
}

.fork-rules-table {
	th, td {
		vertical-align: middle;
		white-space: nowrap;
	}

	td:first-child {
		white-space: normal;
	}

	:deep(.fancy-checkbox) {
		justify-content: center;
		margin: 0;
	}
}
</style>
