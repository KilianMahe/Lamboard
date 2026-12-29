<script setup lang="ts">
// Fork: period filter of the log lists. Emits a range fixed at the time of the choice, so that the
// query key stays the same while the list refreshes.
import {computed, ref, watch} from 'vue'
import {useI18n} from 'vue-i18n'

import FormSelect from '@/components/input/FormSelect.vue'
import {LOG_PERIODS, logRange, type LogPeriod, type LogRange} from '@/helpers/forkLogs'

const emit = defineEmits<{
	change: [range: LogRange],
}>()

const {t} = useI18n({useScope: 'global'})
const period = ref<LogPeriod>('all')
const from = ref('')
const to = ref('')
const options = computed(() => LOG_PERIODS.map(value => ({
	value,
	label: t(`fork.logs.periods.${value}`),
})))

watch([period, from, to], () => emit('change', logRange(period.value, new Date(), from.value, to.value)))
</script>

<template>
	<FormSelect
		v-model="period"
		:options="options"
		:aria-label="$t('fork.logs.period')"
	/>
	<template v-if="period === 'custom'">
		<input
			v-model.lazy="from"
			type="datetime-local"
			class="input fork-log-date"
			:max="to || undefined"
			:aria-label="$t('fork.logs.from')"
		>
		<input
			v-model.lazy="to"
			type="datetime-local"
			class="input fork-log-date"
			:min="from || undefined"
			:aria-label="$t('fork.logs.to')"
		>
	</template>
</template>

<style lang="scss" scoped>
.fork-log-date {
	inline-size: auto;
}
</style>
