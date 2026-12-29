// Fork: display helpers for the logs page of the admin panel.
import type {AuditLogEntry, MemoryEntry} from '@/client/generated'

export const LOG_LEVELS = ['error', 'warning', 'info', 'debug'] as const
export const LOG_COMPONENTS = ['server', 'http', 'database', 'events', 'mail'] as const
export const AUDIT_CATEGORIES = ['auth', 'task', 'project', 'team', 'user', 'bot', 'admin'] as const
export const LOG_PERIODS = ['all', 'hour', 'day', 'week', 'custom'] as const

export type LogLevel = typeof LOG_LEVELS[number]
export type LogComponent = typeof LOG_COMPONENTS[number]
export type AuditCategory = typeof AUDIT_CATEGORIES[number]
export type LogPeriod = typeof LOG_PERIODS[number]

export interface LogRange {
	from?: string
	to?: string
}

const HOUR = 60 * 60 * 1000
const PERIOD_LENGTH: Partial<Record<LogPeriod, number>> = {
	hour: HOUR,
	day: 24 * HOUR,
	week: 7 * 24 * HOUR,
}

function inputToISO(value: string): string | undefined {
	const date = new Date(value)
	return value === '' || Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

/** customFrom and customTo are the values of datetime-local inputs, in the browser's time zone. */
export function logRange(period: LogPeriod, now: Date, customFrom = '', customTo = ''): LogRange {
	if (period === 'custom') {
		return {
			from: inputToISO(customFrom),
			to: inputToISO(customTo),
		}
	}
	const length = PERIOD_LENGTH[period]
	return length === undefined ? {} : {from: new Date(now.getTime() - length).toISOString()}
}

/** Go durations such as 1m2.5s, 12.345678ms or 830.1µs, rounded to what is worth reading. */
export function shortDuration(duration: string): string {
	const match = /^([\d.]+)(µs|ms|s)$/.exec(duration)
	if (!match) return duration
	const value = Number(match[1])
	if (match[2] === 'µs') return '<1\u00a0ms'
	return match[2] === 'ms' ? `${Math.round(value)}\u00a0ms` : `${value.toFixed(1)}\u00a0s`
}

/** One line for a record: http requests carry everything in their fields, the others have a message. */
export function logSummary(entry: MemoryEntry): string {
	const fields = entry.attributes ?? {}
	if (entry.component !== 'http' || !fields.method) return entry.message ?? ''
	return [
		`${fields.method} ${fields.route || '—'}`,
		fields.status,
		shortDuration(fields.latency ?? ''),
		fields.err,
	].filter(Boolean).join(' · ')
}

/** "auth.api_token.used" is a path in the translation file otherwise. */
export function auditActionKey(action: string): string {
	return `fork.logs.actions.${action.replaceAll('.', '_')}`
}

/** The page of what an event was done to, unless that event removed it. */
export function auditTargetRoute(entry: AuditLogEntry) {
	if (!entry.target_id || /\.(deleted|purged)$/.test(entry.action ?? '')) return null
	switch (entry.target_type) {
		case 'task':
			return {
				name: 'task.detail',
				params: {id: entry.target_id},
			}
		case 'project':
			return {
				name: 'project.index',
				params: {projectId: entry.target_id},
			}
		default:
			return null
	}
}
