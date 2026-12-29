<template>
	<!-- Fork: overview layout — header with counters, tasks on the left, recent projects on the right -->
	<div class="content fork-overview">
		<ForkOverviewHeader :salutation="salutation" />

		<ForkDayLoad />

		<Message
			v-if="deletionScheduledAt !== null"
			variant="danger"
			class="mbe-4"
		>
			{{
				$t('user.deletion.scheduled', {
					date: formatDisplayDate(deletionScheduledAt),
					dateSince: formatDateSince(deletionScheduledAt),
				})
			}}
			<RouterLink :to="{name: 'user.settings.deletion'}">
				{{ $t('user.deletion.scheduledCancel') }}
			</RouterLink>
		</Message>
		<div
			class="fork-overview__grid"
			:class="{'has-aside': showRecentProjects}"
		>
			<div class="fork-overview__main">
				<AddTask @tasksAdded="updateTaskKey" />
				<ImportHint v-if="tasksLoaded" />
				<ShowTasks
					v-if="projectList.hasProjects && preferencesReady"
					:key="showTasksKey"
					:label-ids="labelIds"
					:exclude-project-ids="overviewExcludedIds"
					group-by-project
					class="show-tasks"
					@tasksLoaded="tasksLoaded = true"
					@clearLabelFilter="handleClearLabelFilter"
				/>
			</div>
			<aside
				v-if="showRecentProjects"
				v-cy="'projectCardGrid'"
				class="fork-overview__aside card"
			>
				<h2>{{ $t('home.lastViewed') }}</h2>
				<ForkRecentProjectItem
					v-for="project in projectHistory"
					:key="project.id"
					:project="project"
				/>
			</aside>
		</div>
	</div>
</template>

<script lang="ts" setup>
import {ref, computed, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import Message from '@/components/misc/Message.vue'
import ShowTasks from '@/views/tasks/ShowTasks.vue'
import ForkOverviewHeader from '@/components/home/ForkOverviewHeader.vue'
import ForkDayLoad from '@/components/fork/ForkDayLoad.vue'
import ForkRecentProjectItem from '@/components/home/ForkRecentProjectItem.vue'
import AddTask from '@/components/tasks/AddTask.vue'
import ImportHint from '@/components/home/ImportHint.vue'

import {getHistory} from '@/modules/projectHistory'
import {parseDateOrNull} from '@/helpers/parseDateOrNull'
import {parseQuickAddPrefill, QUICK_ADD_PREFILL_PARAMS} from '@/helpers/quickAddPrefill'
import {formatDateSince, formatDisplayDate} from '@/helpers/time/formatDate'
import {useDaytimeSalutation} from '@/composables/useDaytimeSalutation'

import {useProjects} from '@/composables/useProjects'
import {useForkProjectPreferences} from '@/composables/useForkProjectPreferences'
import {useAuthStore} from '@/stores/auth'
import {useBaseStore} from '@/stores/base'

const salutation = useDaytimeSalutation()

const authStore = useAuthStore()
const projectList = useProjects()
const {ready: preferencesReady, overviewExcludedIds} = useForkProjectPreferences()
const route = useRoute()
const router = useRouter()
const baseStore = useBaseStore()

watch(() => route.query, query => {
	const prefill = parseQuickAddPrefill(query)
	if (prefill === null) {
		return
	}
	baseStore.setQuickActionsActive(true, prefill)
	// Stripped so a reload doesn't open the dialog again.
	const rest = {...query}
	QUICK_ADD_PREFILL_PARAMS.forEach(param => delete rest[param])
	router.replace({name: 'home', query: rest})
}, {immediate: true})

const projectHistory = computed(() => {
	// If we don't check this, it tries to load the project background right after logging out	
	if(!authStore.authenticated) {
		return []
	}
	
	return getHistory()
		.map(l => projectList.projects[l.id])
		.filter(l => Boolean(l))
		// Fork: projects the user left out of the overview.
		.filter(l => !overviewExcludedIds.value.includes(l.id))
})

const showRecentProjects = computed(() => authStore.settings.frontend_settings.show_last_viewed !== false && projectHistory.value.length > 0)

const tasksLoaded = ref(false)

const deletionScheduledAt = computed(() => parseDateOrNull(authStore.info?.deletion_scheduled_at))

// Extract label IDs from query parameter
const labelIds = computed(() => {
	const labelsParam = route.query.labels
	if (!labelsParam) {
		return undefined
	}
	return Array.isArray(labelsParam) ? labelsParam.filter((id): id is string => id !== null) : [labelsParam]
})

// This is to reload the tasks list after adding a new task through the global task add.
// FIXME: Should use pinia (somehow?)
const showTasksKey = ref(0)

function updateTaskKey() {
	showTasksKey.value++
}

function handleClearLabelFilter() {
	const query = {...route.query}
	delete query.labels
	router.push({
		name: route.name as string,
		query,
	})
}
</script>

<style scoped lang="scss">
.show-tasks {
	margin-block-start: 2rem;
}

.fork-overview {
	max-inline-size: 1200px;
	margin-inline: auto;
}

.fork-overview__grid {
	display: grid;
	gap: 1.5rem;
	align-items: start;

	@media screen and (min-width: $desktop) {
		&.has-aside {
			grid-template-columns: minmax(0, 1fr) 300px;
		}
	}
}

.fork-overview__aside {
	padding: 1rem .5rem;

	h2 {
		margin: 0 .75rem .5rem;
		font-size: 1rem;
	}
}
</style>
