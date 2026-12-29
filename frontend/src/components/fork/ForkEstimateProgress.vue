<script setup lang="ts">
// Fork: thin bar comparing a duration with an estimate; red once it is exceeded.
defineProps<{
	value: number
	total: number
}>()
</script>

<template>
	<div
		class="fork-estimate-progress"
		:class="{'is-over': value > total}"
		aria-hidden="true"
	>
		<div
			class="fork-estimate-progress__bar"
			:style="{inlineSize: `${total > 0 ? Math.min(100, value / total * 100) : 0}%`}"
		/>
	</div>
</template>

<style lang="scss" scoped>
.fork-estimate-progress {
	block-size: .35rem;
	overflow: hidden;
	border-radius: 999px;
	background: var(--grey-200);
}

.fork-estimate-progress__bar {
	block-size: 100%;
	border-radius: inherit;
	background: var(--primary);

	.is-over & {
		background: var(--danger);
	}
}
</style>
