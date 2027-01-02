import {describe, expect, it} from 'vitest'

import type {ProjectNotificationRule, ProjectNotificationSettings, Webhook} from '@/client/generated'
import {summarizeNotifications, webhookLabel} from './forkNotificationSummary'

function settings(
	rules: ProjectNotificationRule[],
	extra: Partial<ProjectNotificationSettings> = {},
): ProjectNotificationSettings {
	return {
		rules,
		...extra,
	}
}

const ntfy = {
	enabled: true,
	topic: 'mine',
}
const hook: Webhook = {
	id: 5,
	target_url: 'https://example.com/secret',
	is_enabled: true,
}

describe('forkNotificationSummary', () => {
	it('groups the events by channel, in the order of the settings page', () => {
		const result = summarizeNotifications({
			chain: [{
				projectId: 1,
				settings: settings([
					{event: 'task.overdue', channel: 'email'},
					{event: 'task.overdue', channel: 'ntfy'},
					{event: 'task.created', channel: 'ntfy'},
				]),
			}],
			ntfy,
		})
		expect(result).toEqual([
			{key: 'ntfy:mine', kind: 'ntfy', target: 'mine', enabled: true, groups: [{origin: 1, events: ['task.created', 'task.overdue']}]},
			{key: 'email', kind: 'email', target: '', enabled: true, groups: [{origin: 1, events: ['task.overdue']}]},
		])
	})

	it('inherits the rules of a parent only when they apply to subprojects', () => {
		const rules: ProjectNotificationRule[] = [{event: 'task.created', channel: 'email'}]
		const from = (include_children: boolean) => summarizeNotifications({
			chain: [
				{projectId: 2, settings: settings([{event: 'task.deleted', channel: 'email'}])},
				{projectId: 1, settings: settings([...rules, {event: 'task.deleted', channel: 'email'}], {include_children})},
			],
		})[0].groups
		expect(from(false)).toEqual([{origin: 2, events: ['task.deleted']}])
		expect(from(true)).toEqual([
			{origin: 2, events: ['task.deleted']},
			{origin: 1, events: ['task.created']},
		])
	})

	it('uses the topic of the nearest project that sends the event, as the server does', () => {
		const result = summarizeNotifications({
			chain: [
				{projectId: 2, settings: settings([{event: 'task.created', channel: 'ntfy'}])},
				{
					projectId: 1,
					settings: settings([
						{event: 'task.created', channel: 'ntfy'},
						{event: 'task.deleted', channel: 'ntfy'},
					], {
						include_children: true,
						ntfy_topic: 'parent',
					}),
				},
			],
			ntfy,
		})
		expect(result).toHaveLength(1)
		expect(result[0].target).toBe('parent')
		expect(result[0].groups).toEqual([
			{origin: 2, events: ['task.created']},
			{origin: 1, events: ['task.deleted']},
		])
	})

	it('marks the channels that send nothing', () => {
		const result = summarizeNotifications({
			chain: [{
				projectId: 1,
				settings: settings([
					{event: 'task.created', channel: 'ntfy'},
					{event: 'task.created', channel: 'webhook', webhook_id: 5},
				]),
			}],
			ntfy: {
				...ntfy,
				enabled: false,
			},
			userWebhooks: [{
				...hook,
				is_enabled: false,
			}],
		})
		expect(result.map(({kind, enabled}) => [kind, enabled])).toEqual([['ntfy', false], ['webhook', false]])
	})

	it('adds the events of an account webhook, the subscription and the webhooks of every parent', () => {
		const result = summarizeNotifications({
			chain: [
				{projectId: 2},
				{projectId: 1, webhooks: [{...hook, id: 9, events: ['task.updated']}]},
			],
			userWebhooks: [{...hook, events: ['task.overdue']}],
			subscription: {
				entity: 'project',
				entity_id: 1,
			},
		})
		expect(result.map(({kind, groups}) => [kind, groups[0].origin])).toEqual([
			['webhook', 'everywhere'],
			['subscription', 1],
			['projectWebhook', 1],
		])
	})

	it('shows the host of a webhook only', () => {
		expect(webhookLabel('https://example.com/secret')).toBe('example.com')
	})
})
