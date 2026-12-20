<script lang="ts" setup>
// Fork: the projects page shows the project hierarchy as a foldable tree.
import {computed, ref} from 'vue'

import BaseButton from '@/components/base/BaseButton.vue'
import ColorBubble from '@/components/misc/ColorBubble.vue'
import Icon from '@/components/misc/Icon'
import {getProjectTitle} from '@/helpers/getProjectTitle'
import type {ProjectResponse} from '@/client/queries/projects'

const props = defineProps<{
	projects: ProjectResponse[],
}>()

const collapsed = ref(new Set<number>())

const childrenOf = computed(() => {
	const ids = new Set(props.projects.map(p => p.id))
	const map = new Map<number, ProjectResponse[]>()
	for (const project of props.projects) {
		// A child whose parent is hidden (archived, not shared) is shown at the top level.
		const parent = project.parent_project_id && ids.has(project.parent_project_id) ? project.parent_project_id : 0
		const list = map.get(parent) ?? []
		list.push(project)
		map.set(parent, list)
	}
	for (const list of map.values()) {
		list.sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.id - b.id)
	}
	return map
})

interface Row {
	project: ProjectResponse
	depth: number
	childCount: number
}

const rows = computed(() => {
	const out: Row[] = []
	const walk = (parentId: number, depth: number) => {
		for (const project of childrenOf.value.get(parentId) ?? []) {
			const childCount = childrenOf.value.get(project.id)?.length ?? 0
			out.push({project, depth, childCount})
			if (childCount > 0 && !collapsed.value.has(project.id)) {
				walk(project.id, depth + 1)
			}
		}
	}
	walk(0, 0)
	return out
})

function toggle(id: number) {
	const next = new Set(collapsed.value)
	if (next.has(id)) {
		next.delete(id)
	} else {
		next.add(id)
	}
	collapsed.value = next
}
</script>

<template>
	<ul class="fork-project-tree card">
		<li
			v-for="row in rows"
			:key="row.project.id"
			class="fork-project-tree__row"
			:style="{'--depth': row.depth}"
		>
			<BaseButton
				v-if="row.childCount > 0"
				class="fork-project-tree__toggle"
				:aria-label="$t('navigation.toggleChildProjects')"
				:aria-expanded="!collapsed.has(row.project.id)"
				@click="toggle(row.project.id)"
			>
				<Icon
					icon="chevron-down"
					:class="{'is-collapsed': collapsed.has(row.project.id)}"
				/>
			</BaseButton>
			<span
				v-else
				class="fork-project-tree__toggle"
			/>
			<RouterLink
				:to="{name: 'project.index', params: {projectId: row.project.id}}"
				class="fork-project-tree__link"
			>
				<ColorBubble
					v-if="row.project.hex_color"
					:color="row.project.hex_color"
				/>
				<Icon
					v-else-if="row.project.id < -1"
					icon="filter"
					class="fork-project-tree__icon"
				/>
				<span
					v-else
					class="fork-project-tree__dot"
				/>
				<span class="fork-project-tree__title">{{ getProjectTitle(row.project) }}</span>
				<span
					v-if="row.project.is_archived"
					class="fork-project-tree__archived"
				>{{ $t('project.archived') }}</span>
				<span
					v-if="row.childCount > 0"
					class="fork-project-tree__count"
				>{{ $t('fork.projects.subprojects', {count: row.childCount}, row.childCount) }}</span>
			</RouterLink>
		</li>
	</ul>
</template>

<style lang="scss" scoped>
.fork-project-tree {
	list-style: none;
	margin: 0;
	padding: .5rem;
}

.fork-project-tree__row {
	display: flex;
	align-items: center;
	padding-inline-start: calc(var(--depth) * 1.5rem);
	border-radius: var(--fork-radius-control, 8px);

	&:hover {
		background: var(--grey-100);
	}
}

.fork-project-tree__toggle {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	inline-size: 1.75rem;
	block-size: 1.75rem;
	flex: 0 0 1.75rem;
	color: var(--grey-500);

	.icon {
		transition: transform $transition;
	}

	.is-collapsed {
		transform: rotate(-90deg);
	}
}

.fork-project-tree__link {
	display: flex;
	align-items: center;
	gap: .6rem;
	flex: 1;
	min-inline-size: 0;
	padding: .6rem .5rem;
	color: var(--text-strong);

	.color-bubble {
		block-size: 10px;
		inline-size: 10px;
		flex: 0 0 10px;
	}
}

.fork-project-tree__dot {
	inline-size: 10px;
	block-size: 10px;
	flex: 0 0 10px;
	border-radius: 50%;
	border: 1px solid var(--grey-400);
}

.fork-project-tree__icon {
	color: var(--grey-500);
	inline-size: 10px;
}

.fork-project-tree__title {
	font-weight: 500;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.fork-project-tree__archived {
	font-size: .75rem;
	padding: 1px 6px;
	border-radius: 4px;
	border: 1px solid var(--grey-300);
	color: var(--grey-500);
}

.fork-project-tree__count {
	margin-inline-start: auto;
	color: var(--grey-500);
	font-size: .8rem;
	white-space: nowrap;
}
</style>
