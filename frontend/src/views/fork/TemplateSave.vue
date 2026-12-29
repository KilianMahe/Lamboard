<script setup lang="ts">
// Fork: saves a task or project as a template.
import {computed, ref, watch} from 'vue'
import {useI18n} from 'vue-i18n'
import {useQuery} from '@tanstack/vue-query'

import FormField from '@/components/input/FormField.vue'
import FormSelect from '@/components/input/FormSelect.vue'
import CreateEdit from '@/components/misc/CreateEdit.vue'

import {useSaveTemplateMutation} from '@/client/queries/forkTemplates'
import {taskQuery} from '@/client/queries/tasks'
import {useForkTemplates} from '@/composables/useForkTemplates'
import {useGoBack} from '@/composables/useGoBack'
import {useProjects} from '@/composables/useProjects'
import {useTitle} from '@/composables/useTitle'
import type {TemplateKind} from '@/helpers/forkTemplates'

const props = defineProps<{
	kind: TemplateKind
	sourceId: number
}>()

const {t} = useI18n({useScope: 'global'})
useTitle(() => t('fork.templates.save'))
const goBack = useGoBack()
const projectList = useProjects()
const {data: task} = useQuery(computed(() => ({
	...taskQuery(props.sourceId),
	enabled: props.kind === 'task',
})))
const {ofKind} = useForkTemplates()
const saveTemplate = useSaveTemplateMutation()

const title = ref('')
const replaced = ref(0)
const saving = ref(false)
const existing = computed(() => ofKind(props.kind))
const sourceTitle = computed(() => props.kind === 'task'
	? task.value?.title ?? ''
	: projectList.projects[props.sourceId]?.title ?? '')

watch(sourceTitle, loaded => {
	if (title.value === '') title.value = loaded.slice(0, 250)
}, {immediate: true})

function pickReplaced(value: string | number) {
	replaced.value = Number(value)
	title.value = existing.value.find(({id}) => id === replaced.value)?.title ?? sourceTitle.value.slice(0, 250)
}

async function save() {
	if (title.value.trim() === '' || saving.value) return
	saving.value = true
	try {
		await saveTemplate.mutateAsync({
			kind: props.kind,
			source_id: props.sourceId,
			title: title.value,
			templateId: replaced.value || undefined,
		})
		goBack()
	} finally {
		saving.value = false
	}
}
</script>

<template>
	<CreateEdit
		:title="$t('fork.templates.save')"
		:primary-label="replaced ? $t('fork.templates.replace') : $t('misc.save')"
		primary-icon=""
		:primary-disabled="title.trim() === ''"
		:loading="saving"
		@primary="save"
	>
		<div data-cy="forkTemplateSave">
			<p class="fork-template-save__intro">
				{{ kind === 'project' ? $t('fork.templates.saveProjectText') : $t('fork.templates.saveTaskText') }}
			</p>
			<FormField
				v-model="title"
				v-focus
				:label="$t('fork.templates.name')"
				type="text"
				maxlength="250"
				@keyup.enter="save"
			/>
			<FormField
				v-if="existing.length > 0"
				v-slot="{id}"
				:label="$t('fork.templates.saveIn')"
			>
				<FormSelect
					:id="id"
					:model-value="replaced"
					:options="[
						{value: 0, label: $t('fork.templates.saveNew')},
						...existing.map(template => ({
							value: template.id,
							label: $t('fork.templates.replaceNamed', {title: template.title}),
						})),
					]"
					@update:modelValue="pickReplaced"
				/>
			</FormField>
			<p class="help">
				{{ $t('fork.templates.notIncluded') }}
			</p>
		</div>
	</CreateEdit>
</template>

<style lang="scss" scoped>
.fork-template-save__intro {
	margin-block-end: 1rem;
}
</style>
