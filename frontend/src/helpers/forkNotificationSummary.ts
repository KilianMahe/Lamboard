// Fork: what a project notifies you about and through which channel, for its overview page.
// The routing mirrors collectTargets in pkg/models/fork_notification_rules.go.
import type {
	NtfySettings,
	ProjectNotificationSettings,
	Subscription,
	Webhook,
} from '@/client/generated'

export const NOTIFICATION_EVENT_ORDER = [
	'task.created', 'task.updated', 'task.deleted', 'task.restored',
	'task.assignee.created', 'task.assignee.deleted',
	'task.comment.created', 'task.comment.edited', 'task.comment.deleted',
	'task.attachment.created', 'task.attachment.deleted',
	'task.relation.created', 'task.relation.deleted',
	'task.reminder.fired', 'task.overdue',
	'project.created',
	'project.updated', 'project.shared.user', 'project.shared.team', 'project.deleted', 'project.restored',
]

// What the server sends to the subscribers of a project (Send…Notification in pkg/models/listeners.go).
export const SUBSCRIPTION_EVENTS = [
	'task.created',
	'task.deleted',
	'task.assignee.created',
	'task.comment.created',
	'project.created',
]

export function compareNotificationEvents(a: string, b: string): number {
	const rank = (event: string) => {
		const index = NOTIFICATION_EVENT_ORDER.indexOf(event)
		return index === -1 ? NOTIFICATION_EVENT_ORDER.length : index
	}
	return rank(a) - rank(b) || a.localeCompare(b)
}

// The host only: the rest of a webhook address may hold a secret.
export function webhookLabel(url: string): string {
	try {
		return new URL(url).host
	} catch {
		return url
	}
}

// Where a rule was set: a project of the chain, or the user's settings, which cover every project.
export type NotificationOrigin = number | 'everywhere'

export interface NotificationGroup {
	origin: NotificationOrigin
	events: string[]
}

export interface NotificationChannel {
	key: string
	kind: 'ntfy' | 'email' | 'webhook' | 'subscription' | 'projectWebhook'
	target: string
	enabled: boolean
	groups: NotificationGroup[]
}

export interface NotificationSource {
	projectId: number
	settings?: ProjectNotificationSettings
	webhooks?: readonly Webhook[]
}

export interface NotificationSummaryInput {
	// The project itself first, then its parents up to the farthest one
	chain: readonly NotificationSource[]
	ntfy?: NtfySettings
	userWebhooks?: readonly Webhook[]
	subscription?: Subscription | null
}

type ChannelInfo = Omit<NotificationChannel, 'groups'>
type AddEvent = (channel: ChannelInfo, origin: NotificationOrigin, event: string) => void

const KIND_ORDER: NotificationChannel['kind'][] = ['ntfy', 'email', 'webhook', 'subscription', 'projectWebhook']

export function summarizeNotifications(input: NotificationSummaryInput): NotificationChannel[] {
	const channels = new Map<string, NotificationChannel>()

	function add(channel: ChannelInfo, origin: NotificationOrigin, event: string) {
		const entry = channels.get(channel.key) ?? {
			...channel,
			groups: [],
		}
		channels.set(channel.key, entry)
		// The nearest project wins, a parent repeating the event changes nothing.
		if (origin !== 'everywhere' && entry.groups.some(group =>
			group.origin !== 'everywhere' && group.events.includes(event))) {
			return
		}
		const group = entry.groups.find(candidate => candidate.origin === origin)
		if (group) {
			group.events.push(event)
		} else {
			entry.groups.push({
				origin,
				events: [event],
			})
		}
	}

	addRules(input, add)
	addAccountWebhooks(input, add)
	addSubscription(input, add)
	addProjectWebhooks(input, add)

	const result = [...channels.values()].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
	for (const channel of result) {
		for (const group of channel.groups) group.events.sort(compareNotificationEvents)
	}
	return result
}

function addRules({chain, ntfy, userWebhooks}: NotificationSummaryInput, add: AddEvent) {
	const sources = chain.filter(({settings}, index) => index === 0 || settings?.include_children)
	const rules = sources.flatMap(({projectId, settings}) =>
		(settings?.rules ?? []).map(rule => ({
			...rule,
			projectId,
		})))

	for (const {projectId, event = '', channel, webhook_id} of rules) {
		if (channel === 'email') {
			add({
				key: 'email',
				kind: 'email',
				target: '',
				enabled: true,
			}, projectId, event)
		} else if (channel === 'ntfy') {
			const topic = ntfyTopic(sources, event) || (ntfy?.topic ?? '')
			add({
				key: `ntfy:${topic}`,
				kind: 'ntfy',
				target: topic,
				enabled: ntfy?.enabled ?? false,
			}, projectId, event)
		} else {
			const webhook = userWebhooks?.find(({id}) => id === webhook_id)
			if (webhook) add(webhookChannel(webhook, 'webhook'), projectId, event)
		}
	}
}

function addAccountWebhooks({userWebhooks}: NotificationSummaryInput, add: AddEvent) {
	for (const webhook of userWebhooks ?? []) {
		for (const event of webhook.events ?? []) {
			add(webhookChannel(webhook, 'webhook'), 'everywhere', event)
		}
	}
}

function addSubscription({subscription}: NotificationSummaryInput, add: AddEvent) {
	if (!subscription?.entity_id) return
	for (const event of SUBSCRIPTION_EVENTS) {
		add({
			key: 'subscription',
			kind: 'subscription',
			target: '',
			enabled: true,
		}, subscription.entity_id, event)
	}
}

// Unlike the rules, the webhooks of a project always apply to its subprojects.
function addProjectWebhooks({chain}: NotificationSummaryInput, add: AddEvent) {
	const webhooks = chain.flatMap(source => (source.webhooks ?? []).map(webhook => ({
		webhook,
		projectId: source.projectId,
	})))
	for (const {webhook, projectId} of webhooks) {
		for (const event of webhook.events ?? []) {
			add(webhookChannel(webhook, 'projectWebhook'), projectId, event)
		}
	}
}

// The topic of the nearest project that both sends this event to ntfy and names a topic
function ntfyTopic(sources: readonly NotificationSource[], event: string): string {
	return sources.find(({settings}) => settings?.ntfy_topic &&
		settings.rules?.some(rule => rule.channel === 'ntfy' && rule.event === event))?.settings?.ntfy_topic ?? ''
}

function webhookChannel(webhook: Webhook, kind: 'webhook' | 'projectWebhook'): ChannelInfo {
	return {
		key: `${kind}:${webhook.id}`,
		kind,
		target: webhookLabel(webhook.target_url ?? ''),
		enabled: webhook.is_enabled ?? true,
	}
}
