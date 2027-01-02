<script setup lang="ts">
// Fork: the page behind a project square, with the project's settings and its subprojects.
import {computed, watch} from 'vue'
import {useStorage} from '@vueuse/core'

import Message from '@/components/misc/Message.vue'
import ForkProjectNotifications from '@/components/project/ForkProjectNotifications.vue'
import ForkProjectSettings from '@/components/project/ForkProjectSettings.vue'
import ForkProjectBadge from '@/components/project/partials/ForkProjectBadge.vue'
import ForkProjectProgress from '@/components/project/partials/ForkProjectProgress.vue'
import ForkProjectSquares from '@/components/project/partials/ForkProjectSquares.vue'

import {useProjects} from '@/composables/useProjects'
import {useDelayedLoading} from '@/composables/useDelayedLoading'
import {useTitle} from '@/composables/useTitle'
import {getProjectTitle} from '@/helpers/getProjectTitle'
import {htmlToPreviewText} from '@/helpers/htmlToPreviewText'
import {childProjects} from '@/helpers/forkProjectHierarchy'
import {PERMISSIONS} from '@/constants/permissions'
import {useAuthStore} from '@/stores/auth'
import {useBaseStore} from '@/stores/base'

const props = defineProps<{
	projectId: number
}>()

const authStore = useAuthStore()
const baseStore = useBaseStore()
const projectList = useProjects()
const loading = useDelayedLoading(() => projectList.isLoading)
const project = computed(() => projectList.projects[props.projectId])

useTitle(() => project.value ? getProjectTitle(project.value) : '')

// Only when the project itself changes: the list is refetched while a settings dialog is open.
watch(() => project.value?.id, id => {
	baseStore.setCurrentProject(id === undefined ? null : {id})
}, {immediate: true})

const ancestors = computed(() => project.value && project.value.id > 0
	? projectList.getAncestors(project.value).slice(0, -1)
	: [])
const canWrite = computed(() => (project.value?.max_permission ?? 0) >= PERMISSIONS.READ_WRITE)
const description = computed(() => htmlToPreviewText(project.value?.description ?? ''))

// Same setting as the checkbox on the projects page
const showArchived = useStorage('showArchived', false)
const visibleProjects = computed(() => projectList.projectsArray
	.filter(({is_archived}) => showArchived.value || !is_archived))
const children = computed(() => childProjects(visibleProjects.value, props.projectId))
</script>

<template>
	<div
		class="fork-project-overview loader-container has-text-start"
		:class="{'is-loading': loading}"
		data-cy="forkProjectOverview"
	>
		<template v-if="project">
			<header class="fork-project-overview__panel fork-project-overview__header">
				<ForkProjectBadge
					:project="project"
					class="fork-project-overview__badge"
				/>
				<div class="fork-project-overview__intro">
					<nav
						class="fork-project-overview__breadcrumb"
						:aria-label="$t('fork.projects.breadcrumb')"
					>
						<RouterLink :to="{name: 'projects.index'}">
							{{ $t('project.projects') }}
						</RouterLink>
						<template
							v-for="ancestor in ancestors"
							:key="ancestor.id"
						>
							<span aria-hidden="true">/</span>
							<RouterLink :to="{name: 'project.overview', params: {projectId: ancestor.id}}">
								{{ getProjectTitle(ancestor) }}
							</RouterLink>
						</template>
					</nav>
					<h1 class="fork-project-overview__title">
						{{ getProjectTitle(project) }}
					</h1>
					<p
						v-if="description"
						class="fork-project-overview__description"
					>
						{{ description }}
					</p>
					<ForkProjectProgress
						v-if="project.id > 0"
						:project="project"
						class="fork-project-overview__progress"
					/>
				</div>
				<XButton
					:to="{name: 'project.index', params: {projectId: project.id}}"
					icon="list-check"
					data-cy="forkOpenTasks"
				>
					{{ $t('fork.projects.openTasks') }}
				</XButton>
			</header>

			<Message
				v-if="project.is_archived"
				variant="warning"
			>
				{{ $t('project.archivedMessage') }}
			</Message>

			<div class="fork-project-overview__columns">
				<div
					v-if="project.id > 0"
					class="fork-project-overview__main"
				>
					<section
						data-cy="forkProjectChildren"
					>
						<div class="fork-project-overview__section-header">
							<h2>{{ $t('fork.projects.children') }}</h2>
							<XButton
								v-if="canWrite && !project.is_archived"
								:to="{name: 'project.createFromParent', params: {parentProjectId: project.id}}"
								variant="secondary"
								icon="plus"
							>
								{{ $t('fork.projects.newChild') }}
							</XButton>
						</div>
						<ForkProjectSquares
							v-if="children.length > 0"
							:projects="children"
							:all-projects="visibleProjects"
							show-progress
						/>
						<p
							v-else
							class="fork-project-overview__empty"
						>
							{{ $t('fork.projects.noChildren') }}
						</p>
					</section>

					<ForkProjectNotifications
						v-if="!authStore.isLinkShareAuth"
						:project="project"
					/>
				</div>

				<section
					v-if="canWrite"
					class="fork-project-overview__panel fork-project-overview__settings"
					data-cy="forkProjectSettings"
				>
					<h2>{{ $t('fork.projects.settings') }}</h2>
					<ForkProjectSettings :project="project" />
				</section>
			</div>
		</template>
		<Message
			v-else-if="!projectList.isLoading"
			variant="warning"
		>
			{{ $t('fork.projects.notFound') }}
		</Message>
	</div>
</template>

<style lang="scss" scoped>
.fork-project-overview {
	display: flex;
	flex-direction: column;
	gap: 1.5rem;

	h2 {
		margin: 0;
		font-size: 1.1rem;
		font-weight: 600;
	}
}

.fork-project-overview__panel {
	padding: 1.25rem;
	background: var(--white);
	border-radius: var(--fork-radius-panel);
	box-shadow: var(--fork-card-shadow);

	h2 {
		margin-block-end: .75rem;
	}
}

.fork-project-overview__header {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 1rem;
}

.fork-project-overview__intro {
	min-inline-size: 0;
	flex: 1 1 12rem;
}

.fork-project-overview__breadcrumb {
	display: flex;
	flex-wrap: wrap;
	gap: .4rem;
	color: var(--text-muted);
	font-size: .875rem;
}

.fork-project-overview__title {
	margin: .25rem 0 0;
	font-size: 1.5rem;
	font-weight: 600;
	overflow-wrap: anywhere;
}

.fork-project-overview__badge {
	align-self: flex-start;
	inline-size: 4rem;
	block-size: 4rem;
	border-radius: var(--fork-radius-card);
	font-size: 1.75rem;
}

.fork-project-overview__progress {
	max-inline-size: 24rem;
	margin-block-start: .75rem;
}

.fork-project-overview__columns {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-start;
	gap: 1.5rem;
}

// The settings sit next to the subprojects and wrap below them when there is no room.
.fork-project-overview__main {
	display: flex;
	flex-direction: column;
	gap: 1.5rem;
	flex: 999 1 24rem;
	min-inline-size: 0;
}

.fork-project-overview__settings {
	flex: 1 1 18rem;
}

.fork-project-overview__description {
	margin: .5rem 0 0;
	color: var(--text-muted);
}

.fork-project-overview__section-header {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: .5rem 1rem;
	margin-block-end: .75rem;
}

.fork-project-overview__empty {
	padding: 2rem 1rem;
	border: 1px dashed var(--grey-300);
	border-radius: var(--fork-radius-card);
	color: var(--text-muted);
	text-align: center;
}
</style>
