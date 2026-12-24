<template>
	<div
		v-cy="'projects-list'"
		class="content loader-container"
		:class="{'is-loading': loading}"
	>
		<header class="project-header">
			<FancyCheckbox
				v-model="showArchived"
				v-cy="'show-archived-check'"
			>
				{{ $t('project.showArchived') }}
			</FancyCheckbox>

			<div class="action-buttons">
				<XButton
					:to="{name: 'filters.create'}"
					icon="filter"
				>
					{{ $t('filters.create.title') }}
				</XButton>
				<XButton
					v-cy="'new-project'"
					:to="{name: 'project.create'}"
					icon="plus"
				>
					{{ $t('project.create.header') }}
				</XButton>
			</div>
		</header>

		<!-- Fork: top level projects as squares, subprojects are on each project's overview -->
		<ForkProjectSquares
			v-if="rootProjects.length > 0"
			:projects="rootProjects"
			:all-projects="projects"
			data-cy="forkRootProjects"
		/>
		<p v-else-if="!projectList.isLoading">
			{{ $t('fork.projects.empty') }}
		</p>

		<template v-if="pseudoProjects.length > 0">
			<h2 class="fork-filters-title">
				{{ $t('fork.projects.filters') }}
			</h2>
			<ForkProjectSquares
				:projects="pseudoProjects"
				:all-projects="projects"
			/>
		</template>
	</div>
</template>

<script setup lang="ts">
import {computed} from 'vue'
import {useI18n} from 'vue-i18n'

import FancyCheckbox from '@/components/input/FancyCheckbox.vue'
import ForkProjectSquares from '@/components/project/partials/ForkProjectSquares.vue'

import {useTitle} from '@/composables/useTitle'
import {useStorage} from '@vueuse/core'

import {useProjects} from '@/composables/useProjects'
import {useDelayedLoading} from '@/composables/useDelayedLoading'
import {topLevelProjects} from '@/helpers/forkProjectHierarchy'

const {t} = useI18n()
const projectList = useProjects()

useTitle(() => t('project.projects'))
const showArchived = useStorage('showArchived', false)

const loading = useDelayedLoading(() => projectList.isLoading)
const projects = computed(() => {
	return showArchived.value
		? projectList.projectsArray
		: projectList.projectsArray.filter(({is_archived}) => !is_archived)
})
const rootProjects = computed(() => topLevelProjects(projects.value.filter(({id}) => id > 0)))
// Favorites and saved filters
const pseudoProjects = computed(() => projects.value.filter(({id}) => id < 0))
</script>

<style lang="scss" scoped>
.project-header {
	display: flex;
	justify-content: space-between;
	align-items: center;
	gap: 1rem;
	margin-block-end: 1rem;

	@media screen and (max-width: $tablet) {
		flex-direction: column;
	}
}

.action-buttons {
	display: flex;
	justify-content: space-between;
	gap: 1rem;

	@media screen and (max-width: $tablet) {
		inline-size: 100%;
		flex-direction: column;
		align-items: stretch;
	}
}

.fork-filters-title {
	margin-block: 2rem .75rem;
	font-size: 1.1rem;
	font-weight: 600;
}
</style>
