<script setup lang="ts">
// Fork: field for an estimated duration, typed ("1h30") or picked.
import {ref, watch} from 'vue'

import BaseButton from '@/components/base/BaseButton.vue'
import FormInput from '@/components/input/FormInput.vue'

import {useForkDuration} from '@/composables/useForkEstimates'
import {ESTIMATE_PRESETS, parseEstimate} from '@/helpers/forkEstimate'

defineProps<{
	id?: string
	disabled?: boolean
	labelledby?: string
}>()

const minutes = defineModel<number>({required: true})

const duration = useForkDuration()
const text = ref('')
const invalid = ref(false)

function reset() {
	text.value = minutes.value > 0 ? duration(minutes.value) : ''
	invalid.value = false
}
watch(minutes, reset, {immediate: true})

function commit() {
	const parsed = parseEstimate(text.value)
	if (parsed === null) {
		invalid.value = true
		return
	}
	if (parsed === minutes.value) {
		reset()
		return
	}
	minutes.value = parsed
}

function pick(preset: number) {
	minutes.value = preset
	reset()
}
</script>

<template>
	<div class="fork-estimate-input">
		<FormInput
			:id="id"
			v-model="text"
			type="text"
			autocomplete="off"
			:disabled="disabled"
			:placeholder="$t('fork.estimate.placeholder')"
			:aria-labelledby="labelledby"
			:error="invalid ? $t('fork.estimate.invalid') : null"
			data-cy="forkEstimateInput"
			@input="invalid = false"
			@blur="commit"
			@keydown.enter.prevent.stop="commit"
			@keydown.esc.stop="reset"
		/>
		<div
			v-if="!disabled"
			class="fork-estimate-input__presets"
		>
			<!-- Keeps the focus in the field, whose blur would save the unfinished text first. -->
			<BaseButton
				v-for="preset in ESTIMATE_PRESETS"
				:key="preset"
				class="fork-estimate-input__preset"
				:class="{'is-active': preset === minutes}"
				:aria-pressed="preset === minutes"
				@mousedown.prevent
				@click="pick(preset)"
			>
				{{ duration(preset) }}
			</BaseButton>
		</div>
	</div>
</template>

<style lang="scss" scoped>
.fork-estimate-input {
	inline-size: 100%;
}

.fork-estimate-input__presets {
	display: flex;
	flex-wrap: wrap;
	gap: .25rem;
	margin-block-start: .35rem;
}

.fork-estimate-input__preset {
	padding: .1rem .5rem;
	border: 1px solid var(--grey-200);
	border-radius: 999px;
	color: var(--grey-600);
	font-size: .75rem;
	white-space: nowrap;

	&:hover,
	&:focus-visible,
	&.is-active {
		border-color: var(--primary);
		color: var(--primary);
	}
}
</style>
