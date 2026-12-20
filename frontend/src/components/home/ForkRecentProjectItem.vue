<script setup lang="ts">
// Fork: one recently viewed project with its parent and a done/total progress bar.
import {computed} from 'vue'
import {useQuery} from '@tanstack/vue-query'

import type {ProjectResponse} from '@/client/queries/projects'
import {projectProgressQuery} from '@/client/queries/forkOverview'
import {useProjects} from '@/composables/useProjects'

const props = defineProps<{project: ProjectResponse}>()

const projectList = useProjects()
const queries = computed(() => projectProgressQuery(props.project.id))
const {data: total} = useQuery(computed(() => queries.value.all))
const {data: done} = useQuery(computed(() => queries.value.done))

const parentTitle = computed(() => {
	const parentId = props.project.parent_project_id
	return parentId ? projectList.projects[parentId]?.title : undefined
})
const percent = computed(() => total.value ? Math.round(((done.value ?? 0) / total.value) * 100) : 0)
const color = computed(() => props.project.hex_color ? `#${props.project.hex_color.replace('#', '')}` : 'var(--primary)')
</script>

<template>
	<RouterLink
		:to="{name: 'project.index', params: {projectId: project.id}}"
		class="fork-recent-project"
	>
		<span
			class="fork-recent-project__dot"
			:style="{background: color}"
		/>
		<span class="fork-recent-project__text">
			<span class="fork-recent-project__title">{{ project.title }}</span>
			<span
				v-if="parentTitle"
				class="fork-recent-project__parent"
			>{{ parentTitle }}</span>
		</span>
		<span class="fork-recent-project__count">{{ done ?? 0 }}/{{ total ?? 0 }}</span>
		<span
			class="fork-recent-project__bar"
			role="progressbar"
			:aria-valuenow="percent"
			aria-valuemin="0"
			aria-valuemax="100"
		>
			<span :style="{inlineSize: `${percent}%`, background: color}" />
		</span>
	</RouterLink>
</template>

<style lang="scss" scoped>
.fork-recent-project {
	display: grid;
	grid-template-columns: auto 1fr auto;
	align-items: center;
	gap: .25rem .6rem;
	padding: .6rem .75rem;
	border-radius: var(--fork-radius-control);
	color: var(--text);
	transition: background-color .15s ease;

	&:hover {
		background: var(--grey-100);
	}

	&__dot {
		inline-size: .6rem;
		block-size: .6rem;
		border-radius: 50%;
	}

	&__text {
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
	}

	&__title {
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	&__parent,
	&__count {
		color: var(--grey-500);
		font-size: .8rem;
	}

	&__bar {
		grid-column: 2 / 4;
		block-size: 4px;
		border-radius: 2px;
		background: var(--grey-200);
		overflow: hidden;

		span {
			display: block;
			block-size: 100%;
			border-radius: inherit;
			transition: inline-size .3s ease;
		}
	}
}
</style>
