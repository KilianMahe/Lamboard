import {describe, expect, it} from 'vitest'
import {auditActionKey, auditTargetRoute, logRange, logSummary, shortDuration} from './forkLogs'

const now = new Date('2026-12-29T10:00:00Z')

describe('logRange', () => {
	it('turns a period into a start', () => {
		expect(logRange('all', now)).toEqual({})
		expect(logRange('hour', now)).toEqual({from: '2026-12-29T09:00:00.000Z'})
		expect(logRange('week', now)).toEqual({from: '2026-12-22T10:00:00.000Z'})
	})

	it('reads custom dates in local time and ignores empty ones', () => {
		expect(logRange('custom', now, '2026-12-01T08:00', '')).toEqual({
			from: new Date(2026, 11, 1, 8).toISOString(),
			to: undefined,
		})
	})
})

it.each([
	['12.345678ms', '12\u00a0ms'],
	['830.1µs', '<1\u00a0ms'],
	['2.345s', '2.3\u00a0s'],
	['1m2.5s', '1m2.5s'],
	['', ''],
])('shortens the duration %s', (input, expected) => {
	expect(shortDuration(input)).toBe(expected)
})

it('sums up http requests from their fields and others by their message', () => {
	expect(logSummary({
		component: 'http',
		message: '',
		attributes: {
			method: 'GET',
			route: '/api/v2/tasks/:task',
			status: '404',
			latency: '3.2ms',
			err: 'not found',
		},
	})).toBe('GET /api/v2/tasks/:task · 404 · 3\u00a0ms · not found')
	expect(logSummary({
		component: 'http',
		message: 'server closed',
	})).toBe('server closed')
	expect(logSummary({
		component: 'mail',
		message: 'sent',
		attributes: {method: 'x'},
	})).toBe('sent')
})

it('names the translation of an action', () => {
	expect(auditActionKey('auth.api_token.used')).toBe('fork.logs.actions.auth_api_token_used')
})

it('links to the target only while it can exist', () => {
	const target = {
		target_type: 'task',
		target_id: 5,
	}
	expect(auditTargetRoute({
		...target,
		action: 'task.created',
	})).toEqual({
		name: 'task.detail',
		params: {id: 5},
	})
	expect(auditTargetRoute({
		...target,
		action: 'task.deleted',
	})).toBeNull()
	expect(auditTargetRoute({
		target_type: 'user',
		target_id: 5,
		action: 'user.created',
	})).toBeNull()
})
