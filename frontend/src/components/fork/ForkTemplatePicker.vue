<script setup lang="ts">
// Fork: starts from a template instead of the empty form. Hidden as long as there is none.
import {computed, ref} from 'vue'
import {useRouter} from 'vue-router'

import FormField from '@/components/input/FormField.vue'
import FormSelect from '@/components/input/FormSelect.vue'

import {useForkTemplates} from '@/composables/useForkTemplates'
import type {TemplateKind} from '@/helpers/forkTemplates'

const props = defineProps<{
	kind: TemplateKind
	projectId?: number
	/** YYYY-MM-DD */
	start?: string
}>()

const router = useRouter()
const {ofKind} = useForkTemplates()
const templates = computed(() => ofKind(props.kind))
const picked = ref(0)

function open(templateId: string | number) {
	picked.value = Number(templateId)
	if (picked.value === 0) return
	router.replace({
		name: 'templates.use',
		params: {templateId: picked.value},
		query: {
			project: props.projectId || undefined,
			start: props.start,
		},
	})
}
</script>

<template>
	<div
		v-if="templates.length > 0"
		class="fork-template-picker"
		data-cy="forkTemplatePicker"
	>
		<FormField
			v-slot="{id}"
			:label="$t('fork.templates.startFrom')"
		>
			<FormSelect
				:id="id"
				:model-value="picked"
				:options="[
					{value: 0, label: $t('fork.templates.none')},
					...templates.map(({id: value, title}) => ({value, label: title})),
				]"
				@update:modelValue="open"
			/>
		</FormField>
	</div>
</template>

<style lang="scss" scoped>
.fork-template-picker {
	margin-block-end: .75rem;
}
</style>
