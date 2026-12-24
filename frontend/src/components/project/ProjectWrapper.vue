<template>
	<div
		class="loader-container"
		:class="{
			'is-loading': isLoadingProject,
			'is-archived': currentProject.is_archived,
		}"
	>
		<h1 class="project-title-print">
			{{ getProjectTitle(currentProject) }}
		</h1>

		<div
			ref="switchViewContainerRef"
			class="switch-view-container d-print-none"
			:class="{'is-justify-content-flex-end': !hasTabs}"
		>
			<!-- Dropdown mode when buttons overflow -->
			<Dropdown
				v-if="isOverflowing && hasTabs"
				class="switch-view-dropdown"
			>
				<template #trigger="{ toggleOpen, open }">
					<SwitchView
						:is="BaseButton"
						class="switch-view-dropdown-trigger"
						:aria-expanded="open"
						@click="toggleOpen"
					>
						{{ activeViewTitle }}
						<Icon
							icon="chevron-down"
							class="dropdown-icon"
						/>
					</SwitchView>
				</template>
				<template #default="{ close }">
					<div @click="close">
						<DropdownItem
							v-for="view in views"
							:key="view.id"
							:to="getViewRoute(view)"
							:class="{'is-active': view.id === viewId}"
						>
							{{ getViewTitle(view) }}
						</DropdownItem>
						<!-- Fork: calendar, available in every project -->
						<DropdownItem
							v-if="showCalendarTab"
							:to="calendarRoute"
							:class="{'is-active': isCalendar}"
						>
							{{ $t('fork.calendar.view') }}
						</DropdownItem>
					</div>
				</template>
			</Dropdown>

			<!-- Inline buttons, hidden when overflowing but kept in DOM for width measurement -->
			<SwitchView
				v-if="hasTabs"
				ref="switchViewRef"
				:class="{'switch-view--hidden': isOverflowing || !overflowChecked}"
				:aria-hidden="isOverflowing || undefined"
			>
				<BaseButton
					v-for="view in views"
					:key="view.id"
					class="switch-view-button"
					:class="{'is-active': view.id === viewId}"
					:to="getViewRoute(view)"
					:tabindex="isOverflowing ? -1 : undefined"
				>
					{{ getViewTitle(view) }}
				</BaseButton>
				<!-- Fork: calendar, available in every project -->
				<BaseButton
					v-if="showCalendarTab"
					class="switch-view-button"
					:class="{'is-active': isCalendar}"
					:to="calendarRoute"
					:tabindex="isOverflowing ? -1 : undefined"
					data-cy="forkProjectCalendar"
				>
					{{ $t('fork.calendar.view') }}
				</BaseButton>
			</SwitchView>
			<slot name="header" />
			<!-- Fork: view actions (e.g. "Create a column") sit right next to the "New task" button -->
			<div class="fork-header-actions">
				<slot name="actions" />
				<XButton
					v-if="(currentProject.max_permission ?? 0) >= PERMISSIONS.READ_WRITE && !currentProject.is_archived"
					:to="{name: 'project.task.new', params: {projectId}}"
					icon="plus"
					class="fork-new-task-button"
				>
					{{ $t('fork.newTask.button') }}
				</XButton>
			</div>
		</div>
		<CustomTransition name="fade">
			<Message
				v-if="currentProject.is_archived"
				variant="warning"
				class="mbe-4"
			>
				{{ $t('project.archivedMessage') }}
			</Message>
		</CustomTransition>

		<slot v-if="!isLoadingProject" />
	</div>
</template>

<script setup lang="ts">
import {computed, ref, watch, nextTick, onMounted} from 'vue'
import {unrefElement, useResizeObserver} from '@vueuse/core'
import {useI18n} from 'vue-i18n'
import {useRoute} from 'vue-router'

import BaseButton from '@/components/base/BaseButton.vue'
import Dropdown from '@/components/misc/Dropdown.vue'
import DropdownItem from '@/components/misc/DropdownItem.vue'
import Icon from '@/components/misc/Icon'
import Message from '@/components/misc/Message.vue'
import CustomTransition from '@/components/misc/CustomTransition.vue'
import SwitchView from '@/components/misc/SwitchView.vue'

import {getProjectTitle} from '@/helpers/getProjectTitle'
import {PERMISSIONS} from '@/constants/permissions'
import {useTitle} from '@/composables/useTitle'

import {useViewFiltersStore} from '@/stores/viewFilters'
import {useCurrentProject} from '@/composables/useCurrentProject'
import {useForkProjectPreferences} from '@/composables/useForkProjectPreferences'

import type {ProjectView} from '@/client/generated'
import {normalizeProject} from '@/client/queries/projects'

const props = defineProps<{
	isLoadingProject: boolean,
	projectId: number,
	viewId: number,
}>()

const {t} = useI18n()

const viewFiltersStore = useViewFiltersStore()
const {currentProject: queriedProject} = useCurrentProject()

const switchViewContainerRef = ref<HTMLElement>()
const switchViewRef = ref<InstanceType<typeof SwitchView>>()
const isOverflowing = ref(false)
const overflowChecked = ref(false)

function checkOverflow() {
	const switchView = unrefElement(switchViewRef)
	if (!switchView || !switchViewContainerRef.value) {
		return
	}
	const buttonsWidth = switchView.scrollWidth
	const containerWidth = switchViewContainerRef.value.clientWidth
	isOverflowing.value = buttonsWidth > containerWidth
	overflowChecked.value = true
}

onMounted(() => {
	checkOverflow()
})

useResizeObserver(switchViewContainerRef, () => {
	requestAnimationFrame(() => checkOverflow())
})

const currentProject = computed(() => queriedProject.value ?? normalizeProject({id: 0}))
useTitle(() => currentProject.value?.id ? getProjectTitle(currentProject.value) : '')

const views = computed(() => currentProject.value.views)

// Fork: the calendar is a route of its own, not a stored view (see views/project/ProjectCalendar.vue).
const route = useRoute()
const isCalendar = computed(() => route.name === 'project.calendar')
const calendarRoute = computed(() => ({name: 'project.calendar', params: {projectId: props.projectId}}))
// The user can hide the calendar tab in the views settings; it stays while the calendar is open.
const projectPreferences = useForkProjectPreferences()
const showCalendarTab = computed(() => isCalendar.value || !projectPreferences.forProject(props.projectId).hide_calendar)
// Without any stored view left, the calendar is the only tab.
const hasTabs = computed(() => views.value.length > 0 || (currentProject.value.id > 0 && showCalendarTab.value))
watch([showCalendarTab, hasTabs], () => nextTick(() => checkOverflow()))

const activeViewTitle = computed(() => {
	if (isCalendar.value) return t('fork.calendar.view')
	const activeView = views.value.find((view: ProjectView) => view.id === props.viewId)
	return activeView ? getViewTitle(activeView) : ''
})

// Re-check overflow when views change
watch(views, () => {
	nextTick(() => checkOverflow())
})

function getViewTitle(view: ProjectView) {
	switch (view.title) {
		case 'List':
			return t('project.list.title')
		case 'Gantt':
			return t('project.gantt.title')
		case 'Table':
			return t('project.table.title')
		case 'Kanban':
			return t('project.kanban.title')
	}

	return view.title ?? ''
}

function getViewRoute(view: ProjectView) {
	const viewId = view.id ?? 0
	const storedQuery = viewFiltersStore.getViewQuery(viewId)
	return {
		name: 'project.view',
		params: {projectId: props.projectId, viewId},
		query: storedQuery,
	}
}
</script>

<style lang="scss" scoped>
.switch-view-container {
	position: relative;
	min-block-size: $switch-view-height;
	margin-block-end: 1rem;
	
	display: flex;
	justify-content: space-between;
	align-items: center;	
	gap: 1rem;
	// Fork: on narrow screens the actions wrap onto a second line instead of overflowing.
	flex-wrap: wrap;
	
	@media screen and (max-width: $tablet) {
		justify-content: center;
		flex-direction: column;
	}
}

.fork-header-actions {
	display: flex;
	align-items: center;
	gap: .5rem;
	flex-shrink: 0;
	margin-inline-start: auto;

	:deep(.button) {
		white-space: nowrap;
	}

	&:empty {
		display: none;
	}
}

.switch-view--hidden {
	position: absolute;
	visibility: hidden;
	pointer-events: none;
	white-space: nowrap;
	inset-inline-start: 0;
	inset-inline-end: 0;
	overflow: hidden;
}

.switch-view-dropdown-trigger {
	cursor: pointer;
	display: inline-flex;
	align-items: center;
	gap: .25rem;
	font-weight: bold;
	color: var(--switch-view-color);
	background: var(--switch-view-active-background);
}

.dropdown-icon {
	font-size: .6rem;
}

// FIXME: this should be in notification and set via a prop
.is-archived .notification.is-warning {
	margin-block-end: 1rem;
}

.project-title-print {
	display: none;
	font-size: 1.75rem;
	text-align: center;
	margin-block-end: .5rem;

	@media print {
		display: block;
	}
}
</style>
