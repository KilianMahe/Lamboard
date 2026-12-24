<script lang="ts" setup>
// Fork: projects as clickable squares, used on the projects page and on a project's overview.
import Icon from '@/components/misc/Icon'
import {getProjectTitle} from '@/helpers/getProjectTitle'
import {getTextColor} from '@/helpers/color/getTextColor'
import {childProjects} from '@/helpers/forkProjectHierarchy'
import {
	isFavoritesPseudoProject,
	isSavedFilterProject,
	type ProjectResponse,
} from '@/client/queries/projects'

const props = defineProps<{
	projects: ProjectResponse[],
	// Every visible project, to count the subprojects of each square
	allProjects: ProjectResponse[],
}>()

const childCount = (project: ProjectResponse) => project.id > 0
	? childProjects(props.allProjects, project.id).length
	: 0

// The favorites have neither settings nor subprojects, so their square opens the tasks.
const target = (project: ProjectResponse) => ({
	name: isFavoritesPseudoProject(project) ? 'project.index' : 'project.overview',
	params: {projectId: project.id},
})

const badgeStyle = (project: ProjectResponse) => project.hex_color
	? {
		'background-color': project.hex_color,
		'color': getTextColor(project.hex_color),
	}
	: undefined

const initial = (project: ProjectResponse) => ([...getProjectTitle(project).trim()][0] ?? '').toUpperCase()
</script>

<template>
	<ul class="fork-project-squares">
		<li
			v-for="project in projects"
			:key="project.id"
		>
			<RouterLink
				:to="target(project)"
				class="fork-project-square"
				:class="{'is-archived': project.is_archived}"
			>
				<span class="fork-project-square__top">
					<span
						class="fork-project-square__badge"
						:style="badgeStyle(project)"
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
						<template v-else>{{ initial(project) }}</template>
					</span>
					<span class="fork-project-square__marks">
						<span
							v-if="project.is_shared"
							v-tooltip="$t('project.sharedWithOthers')"
						>
							<Icon icon="users" />
							<span class="is-sr-only">{{ $t('project.sharedWithOthers') }}</span>
						</span>
						<Icon
							v-if="project.is_favorite"
							icon="star"
							class="fork-project-square__favorite"
						/>
					</span>
				</span>
				<span class="fork-project-square__title">{{ getProjectTitle(project) }}</span>
				<span class="fork-project-square__meta">
					<span
						v-if="project.is_archived"
						class="fork-project-square__archived"
					>{{ $t('project.archived') }}</span>
					<span v-if="childCount(project) > 0">
						{{ $t('fork.projects.subprojects', {count: childCount(project)}, childCount(project)) }}
					</span>
				</span>
			</RouterLink>
		</li>
	</ul>
</template>

<style lang="scss" scoped>
.fork-project-squares {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
	gap: 1rem;
	margin: 0;
	padding: 0;
	list-style: none;

	@media screen and (max-width: $tablet) {
		grid-template-columns: repeat(auto-fill, minmax(135px, 1fr));
		gap: .75rem;
	}

	// Cancels the list spacing of .content
	li {
		margin: 0;
		min-inline-size: 0;
	}
}

.fork-project-square {
	display: flex;
	flex-direction: column;
	aspect-ratio: 1;
	padding: 1rem;
	background: var(--white);
	border-radius: var(--fork-radius-card);
	box-shadow: var(--fork-card-shadow);
	color: var(--text-strong);
	transition: box-shadow $transition, transform $transition;

	&:hover {
		color: var(--text-strong);
		box-shadow: var(--fork-card-shadow-hover);
		transform: translateY(-2px);
	}

	&:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: 2px;
	}

	&.is-archived {
		opacity: .7;
	}

	@media (prefers-reduced-motion: reduce) {
		transition: none;

		&:hover {
			transform: none;
		}
	}
}

.fork-project-square__top {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
}

.fork-project-square__badge {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	inline-size: 2.75rem;
	block-size: 2.75rem;
	border-radius: var(--fork-radius-control);
	background: var(--grey-200);
	color: var(--text);
	font-size: 1.25rem;
	font-weight: 600;
}

.fork-project-square__marks {
	display: inline-flex;
	gap: .5rem;
	color: var(--grey-500);
	font-size: .875rem;
}

.fork-project-square__favorite {
	color: var(--warning);
}

.fork-project-square__title {
	display: -webkit-box;
	margin-block-start: auto;
	overflow: hidden;
	font-weight: 600;
	line-height: 1.3;
	overflow-wrap: anywhere;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 3;
}

.fork-project-square__meta {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: .25rem .5rem;
	min-block-size: 1.5rem;
	color: var(--text-muted);
	font-size: .8rem;
}

.fork-project-square__archived {
	padding: 0 .4rem;
	border: 1px solid var(--grey-300);
	border-radius: 4px;
}
</style>
