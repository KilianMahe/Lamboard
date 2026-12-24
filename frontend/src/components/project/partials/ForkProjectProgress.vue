<script lang="ts" setup>
// Fork: done/total bar of a project's own tasks (subprojects not included).
import {computed} from 'vue'
import {useQuery} from '@tanstack/vue-query'

import {projectProgressQuery} from '@/client/queries/forkOverview'
import type {ProjectResponse} from '@/client/queries/projects'

const props = defineProps<{
	project: ProjectResponse
}>()

const queries = computed(() => projectProgressQuery(props.project.id))
const {data: total} = useQuery(computed(() => queries.value.all))
const {data: done} = useQuery(computed(() => queries.value.done))

const isLoaded = computed(() => total.value !== undefined && done.value !== undefined)
const percent = computed(() => total.value ? Math.round(((done.value ?? 0) / total.value) * 100) : 0)
</script>

<template>
	<span class="fork-project-progress">
		<span class="fork-project-progress__label">
			<template v-if="isLoaded">
				{{ total
					? $t('fork.projects.progress', {done, total}, total)
					: $t('fork.projects.noTasks') }}
			</template>
		</span>
		<span
			class="fork-project-progress__bar"
			aria-hidden="true"
		>
			<span
				:style="{
					'inline-size': `${percent}%`,
					'background-color': project.hex_color || undefined,
				}"
			/>
		</span>
	</span>
</template>

<style lang="scss" scoped>
.fork-project-progress {
	display: flex;
	flex-direction: column;
	gap: .35rem;
}

.fork-project-progress__label {
	min-block-size: 1.5em;
	color: var(--text-muted);
	font-size: .8rem;
	line-height: 1.5;
}

.fork-project-progress__bar {
	display: block;
	block-size: 5px;
	overflow: hidden;
	background: var(--grey-200);
	border-radius: 3px;

	span {
		display: block;
		block-size: 100%;
		background: var(--primary);
		border-radius: inherit;
		transition: inline-size .3s ease;

		@media (prefers-reduced-motion: reduce) {
			transition: none;
		}
	}
}
</style>
