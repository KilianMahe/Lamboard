// Fork: task and project templates. They belong to the user, so no live update announces them.
import {queryOptions, useMutation, type QueryClient} from '@tanstack/vue-query'
import {
	templatesCreate,
	templatesDelete,
	templatesList,
	templatesRead,
	templatesReplace,
	templatesUpdate,
	templatesUse,
	type TemplateResult,
	type TemplateSourceWritable,
	type TemplateUseWritable,
	type TemplateWritable,
} from '@/client/generated'
import {i18n} from '@/i18n'
import {normalizeTemplate, type Template} from '@/helpers/forkTemplates'
import {contextMutationOptions} from './contextMutation'
import {forkTaskEstimateKeys} from './forkTaskEstimates'
import {kanbanKeys} from './kanban'
import {projectKeys} from './projects'
import {taskKeys} from './tasks'

export const forkTemplateKeys = {
	all: ['fork', 'templates'] as const,
	list: ['fork', 'templates', 'list'] as const,
	detail: (templateId: number) => ['fork', 'templates', 'detail', templateId] as const,
}

export function templatesQuery() {
	return queryOptions({
		queryKey: forkTemplateKeys.list,
		queryFn: async ({signal}): Promise<Template[]> => ((await templatesList({signal})).data ?? []).map(normalizeTemplate),
	})
}

export function templateQuery(templateId: number) {
	return queryOptions({
		queryKey: forkTemplateKeys.detail(templateId),
		queryFn: async ({signal}): Promise<Template> => normalizeTemplate((await templatesRead({
			path: {template: templateId},
			signal,
		})).data),
	})
}

const refreshTemplates = (_input: unknown, client: QueryClient) =>
	client.invalidateQueries({queryKey: forkTemplateKeys.all})

/** Copies a task or project into a new template, or into the one given by templateId. */
export function useSaveTemplateMutation() {
	return useMutation(contextMutationOptions({
		mutationFn: async ({templateId, ...body}: TemplateSourceWritable & {templateId?: number}): Promise<Template> => {
			const {data} = templateId
				? await templatesReplace({path: {template: templateId}, body})
				: await templatesCreate({body})
			return normalizeTemplate(data)
		},
		onSettled: refreshTemplates,
		successMessage: ({title}) => i18n.global.t('fork.templates.saved', {title}),
	}))
}

export function useUpdateTemplateMutation() {
	return useMutation(contextMutationOptions({
		mutationFn: async ({id, ...body}: TemplateWritable & {id: number}): Promise<Template> => normalizeTemplate((await templatesUpdate({
			path: {template: id},
			body,
		})).data),
		onSettled: refreshTemplates,
		successMessage: ({title}) => i18n.global.t('fork.templates.saved', {title}),
	}))
}

export function useDeleteTemplateMutation() {
	return useMutation(contextMutationOptions({
		mutationFn: async (templateId: number) => {
			await templatesDelete({path: {template: templateId}})
		},
		onSettled: refreshTemplates,
		successMessage: () => i18n.global.t('fork.templates.deleted'),
	}))
}

export function useTemplateMutation() {
	return useMutation(contextMutationOptions({
		mutationFn: async ({id, ...body}: TemplateUseWritable & {id: number}) => (await templatesUse({
			path: {template: id},
			body,
		})).data as Required<TemplateResult>,
		onSettled: (_input, client) => Promise.all([
			// The new project has to be known before its page opens.
			client.invalidateQueries({queryKey: projectKeys.all}),
			client.invalidateQueries({queryKey: taskKeys.all}),
			client.invalidateQueries({queryKey: kanbanKeys.all}),
			client.invalidateQueries({queryKey: forkTaskEstimateKeys.all}),
		]),
	}))
}
