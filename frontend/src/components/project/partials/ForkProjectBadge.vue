<script lang="ts" setup>
// Fork: colored tile with the initial of a project, or the icon of a pseudo project.
import {computed} from 'vue'

import Icon from '@/components/misc/Icon'
import {getProjectTitle} from '@/helpers/getProjectTitle'
import {getTextColor} from '@/helpers/color/getTextColor'
import {
	isFavoritesPseudoProject,
	isSavedFilterProject,
	type ProjectResponse,
} from '@/client/queries/projects'

const props = defineProps<{
	project: ProjectResponse
}>()

const colors = computed(() => props.project.hex_color
	? {
		'background-color': props.project.hex_color,
		'color': getTextColor(props.project.hex_color),
	}
	: undefined)
const initial = computed(() => ([...getProjectTitle(props.project).trim()][0] ?? '').toUpperCase())
</script>

<template>
	<span
		class="fork-project-badge"
		:style="colors"
		aria-hidden="true"
	>
		<Icon
			v-if="isSavedFilterProject(project)"
			icon="filter"
		/>
		<Icon
			v-else-if="isFavoritesPseudoProject(project)"
			icon="star"
		/>
		<template v-else>{{ initial }}</template>
	</span>
</template>

<style lang="scss" scoped>
.fork-project-badge {
	display: inline-flex;
	flex: 0 0 auto;
	align-items: center;
	justify-content: center;
	inline-size: 2.75rem;
	block-size: 2.75rem;
	border-radius: var(--fork-radius-control);
	background: hsla(var(--primary-hsl), .14);
	color: var(--primary);
	font-size: 1.25rem;
	font-weight: 600;
}
</style>
