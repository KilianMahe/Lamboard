// Fork: server logs and audit log of the admin panel.
import {infiniteQueryOptions, keepPreviousData, useMutation} from '@tanstack/vue-query'
import {
	adminAuditLogsDownload,
	adminAuditLogsList,
	adminLogsDownload,
	adminLogsList,
} from '@/client/generated'
import type {AdminAuditLogsDownloadData, AdminLogsDownloadData} from '@/client/generated'
import {downloadBlob} from '@/helpers/downloadBlob'
import {adminKeys} from './admin'
import {expectBlob} from './blobResponse'
import {contextMutationOptions} from './contextMutation'

export type ServerLogFilters = NonNullable<AdminLogsDownloadData['query']>
export type AuditLogFilters = NonNullable<AdminAuditLogsDownloadData['query']>

export const forkAdminLogKeys = {
	server: (filters: ServerLogFilters) => [...adminKeys.all, 'fork-logs', 'server', filters] as const,
	audit: (filters: AuditLogFilters) => [...adminKeys.all, 'fork-logs', 'audit', filters] as const,
}

export function serverLogsQuery(filters: ServerLogFilters) {
	return infiniteQueryOptions({
		queryKey: forkAdminLogKeys.server(filters),
		queryFn: async ({pageParam, signal}) => (await adminLogsList({
			query: {
				...filters,
				before: pageParam,
			},
			signal,
		})).data,
		initialPageParam: undefined as number | undefined,
		getNextPageParam: page => page.next ? Number(page.next) : undefined,
		placeholderData: keepPreviousData,
		staleTime: 0,
	})
}

export function auditLogsQuery(filters: AuditLogFilters) {
	return infiniteQueryOptions({
		queryKey: forkAdminLogKeys.audit(filters),
		queryFn: async ({pageParam, signal}) => (await adminAuditLogsList({
			query: {
				...filters,
				before: pageParam,
			},
			signal,
		})).data,
		initialPageParam: undefined as string | undefined,
		getNextPageParam: page => page.next || undefined,
		placeholderData: keepPreviousData,
		staleTime: 0,
	})
}

export function useDownloadServerLogsMutation() {
	return useMutation(contextMutationOptions({
		mutationFn: async (query: ServerLogFilters) => {
			const {data} = await adminLogsDownload({
				query,
				parseAs: 'blob',
			})
			return expectBlob(data, 'Logs')
		},
		onSuccess: blob => downloadBlob(URL.createObjectURL(blob), 'lamboard-logs.txt'),
	}))
}

export function useDownloadAuditLogsMutation() {
	return useMutation(contextMutationOptions({
		mutationFn: async (query: AuditLogFilters) => {
			const {data} = await adminAuditLogsDownload({
				query,
				parseAs: 'blob',
			})
			return expectBlob(data, 'Audit log')
		},
		onSuccess: blob => downloadBlob(URL.createObjectURL(blob), 'lamboard-audit.jsonl'),
	}))
}
