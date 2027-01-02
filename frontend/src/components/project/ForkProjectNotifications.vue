<script setup lang="ts">
// Fork: read-only summary of what a project notifies you about, and where it is sent.
import {computed} from 'vue'
import {useI18n} from 'vue-i18n'
import type {IconProp} from '@fortawesome/fontawesome-svg-core'

import Message from '@/components/misc/Message.vue'

import type {ProjectResponse} from '@/client/queries/projects'
import {useForkNotificationSummary} from '@/composables/useForkNotificationSummary'
import {useProjects} from '@/composables/useProjects'
import type {NotificationChannel, NotificationOrigin} from '@/helpers/forkNotificationSummary'
import {getProjectTitle} from '@/helpers/getProjectTitle'

const props = defineProps<{
	project: ProjectResponse
}>()

const {t} = useI18n({useScope: 'global'})
const projectList = useProjects()
const {channels, isLoading, isError} = useForkNotificationSummary(() => props.project)

const ICONS: Record<NotificationChannel['kind'], IconProp> = {
	ntfy: 'mobile-alt',
	email: 'envelope',
	webhook: 'link',
	subscription: 'bell',
	projectWebhook: 'link',
}

function channelLabel({kind}: NotificationChannel) {
	switch (kind) {
		case 'ntfy': return t('fork.notifications.ntfy.title')
		case 'email': return t('fork.notifications.project.email')
		case 'webhook': return t('fork.notifications.summary.webhook')
		case 'subscription': return t('fork.notifications.summary.subscription')
		default: return t('fork.notifications.summary.projectWebhook')
	}
}

function channelDetail({kind, target}: NotificationChannel) {
	if (kind === 'subscription') return t('fork.notifications.summary.subscriptionDetail')
	if (kind === 'ntfy') return target && t('fork.notifications.summary.topic', {topic: target})
	return target
}

function offReason({kind}: NotificationChannel) {
	return kind === 'ntfy'
		? t('fork.notifications.project.ntfyDisabled')
		: t('fork.notifications.summary.webhookDisabled')
}

function originLabel(origin: NotificationOrigin) {
	if (origin === props.project.id) return ''
	if (origin === 'everywhere') return t('fork.notifications.summary.everywhere')
	const parent = projectList.projects[origin]
	return parent
		? t('fork.notifications.summary.inherited', {project: getProjectTitle(parent)})
		: t('fork.notifications.summary.inheritedUnknown')
}

function eventLabel(event: string) {
	return t(`fork.notifications.events.${event.replaceAll('.', '_')}`)
}

// The webhooks also send what you do yourself.
const skipsOwnActions = computed(() => channels.value.some(({kind}) =>
	kind === 'ntfy' || kind === 'email' || kind === 'subscription'))
</script>

<template>
	<section
		class="fork-project-notifications"
		data-cy="forkProjectNotifications"
		:aria-busy="isLoading"
	>
		<div class="fork-project-notifications__header">
			<h2>{{ $t('fork.notifications.project.title') }}</h2>
			<XButton
				:to="{name: 'project.settings.notifications', params: {projectId: project.id}}"
				variant="secondary"
				icon="pen"
			>
				{{ $t('menu.edit') }}
			</XButton>
		</div>

		<Message
			v-if="isError"
			variant="warning"
		>
			{{ $t('fork.notifications.summary.error') }}
		</Message>
		<p
			v-else-if="isLoading"
			class="fork-project-notifications__note"
		>
			{{ $t('misc.loading') }}
		</p>
		<p
			v-else-if="channels.length === 0"
			class="fork-project-notifications__note"
		>
			{{ $t('fork.notifications.summary.none') }}
		</p>
		<template v-else>
			<ul class="fork-project-notifications__channels">
				<li
					v-for="channel in channels"
					:key="channel.key"
					class="fork-project-notifications__channel"
					:class="{'is-off': !channel.enabled}"
					:data-channel="channel.kind"
				>
					<Icon
						:icon="ICONS[channel.kind]"
						class="fork-project-notifications__icon"
					/>
					<div class="fork-project-notifications__body">
						<p class="fork-project-notifications__name">
							<strong>{{ channelLabel(channel) }}</strong>
							<span
								v-if="channelDetail(channel)"
								class="fork-project-notifications__detail"
							>{{ channelDetail(channel) }}</span>
						</p>
						<p
							v-if="!channel.enabled"
							class="fork-project-notifications__off"
						>
							<Icon icon="exclamation-circle" />
							{{ $t('fork.notifications.summary.nothingSent', {reason: offReason(channel)}) }}
						</p>
						<div
							v-for="group in channel.groups"
							:key="group.origin"
							class="fork-project-notifications__group"
						>
							<span
								v-if="originLabel(group.origin)"
								class="fork-project-notifications__origin"
							>{{ originLabel(group.origin) }}</span>
							<ul class="fork-project-notifications__events">
								<li
									v-for="event in group.events"
									:key="event"
								>
									{{ eventLabel(event) }}
								</li>
							</ul>
						</div>
					</div>
				</li>
			</ul>
			<p
				v-if="skipsOwnActions"
				class="fork-project-notifications__note"
			>
				{{ $t('fork.notifications.summary.ownActions') }}
			</p>
		</template>
	</section>
</template>

<style lang="scss" scoped>
.fork-project-notifications {
	padding: 1.25rem;
	background: var(--white);
	border-radius: var(--fork-radius-panel);
	box-shadow: var(--fork-card-shadow);

	h2 {
		margin: 0;
		font-size: 1.1rem;
		font-weight: 600;
	}
}

.fork-project-notifications__header {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: .5rem 1rem;
	margin-block-end: .75rem;
}

.fork-project-notifications__channels,
.fork-project-notifications__events {
	margin: 0;
	padding: 0;
	list-style: none;
}

.fork-project-notifications__channel {
	display: flex;
	gap: .75rem;
	margin: 0;
	padding-block: .75rem;
	border-block-start: 1px solid var(--grey-200);
}

.fork-project-notifications__icon {
	inline-size: 1.25rem;
	margin-block-start: .2rem;
	color: var(--grey-500);
}

.fork-project-notifications__body {
	flex: 1;
	min-inline-size: 0;
}

.fork-project-notifications__name {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	gap: .1rem .5rem;
	margin: 0;
}

.fork-project-notifications__detail {
	color: var(--text-muted);
	font-size: .875rem;
	overflow-wrap: anywhere;
}

.fork-project-notifications__off {
	margin: .25rem 0 0;
	// Readable on both the light and the dark panel
	color: color-mix(in srgb, var(--warning) 50%, var(--text));
	font-size: .875rem;
}

.fork-project-notifications__group {
	margin-block-start: .5rem;
}

.fork-project-notifications__origin {
	display: block;
	margin-block-end: .25rem;
	color: var(--text-muted);
	font-size: .8rem;
}

.fork-project-notifications__events {
	display: flex;
	flex-wrap: wrap;
	gap: .375rem;

	li {
		margin: 0;
		padding: .1rem .6rem;
		border: 1px solid var(--grey-200);
		border-radius: 100vmax;
		background: var(--grey-100);
		font-size: .85rem;
	}

	.is-off & li {
		color: var(--text-muted);
		border-style: dashed;
	}
}

.fork-project-notifications__note {
	margin: .5rem 0 0;
	color: var(--text-muted);
	font-size: .875rem;
}
</style>
