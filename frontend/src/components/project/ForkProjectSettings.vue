<template>
	<!-- Fork: the entries of ProjectSettingsDropdown, laid out on the project's overview page.
	     Keep both in sync when upstream adds an entry. -->
	<ul class="fork-project-settings">
		<li
			v-for="entry in entries"
			:key="entry.route"
		>
			<DropdownItem
				v-tooltip="entry.disabledReason ?? ''"
				:to="{name: entry.route, params: {projectId: project.id}}"
				:icon="entry.icon"
				:disabled="entry.disabledReason !== undefined"
				:class="{'has-text-danger': entry.danger}"
			>
				{{ entry.label }}
			</DropdownItem>
		</li>
		<li v-if="!isSavedFilterProject(project) && !project.is_archived">
			<Subscription
				entity="project"
				:entity-id="project.id"
				:model-value="project.subscription ?? null"
				type="dropdown"
				@toggle="subscribed => subscriptionMutation.mutateAsync({projectId: project.id, subscribed})"
			/>
		</li>
	</ul>
</template>

<script setup lang="ts">
import {computed} from 'vue'
import {useI18n} from 'vue-i18n'
import type {IconProp} from '@fortawesome/fontawesome-svg-core'

import DropdownItem from '@/components/misc/DropdownItem.vue'
import Subscription from '@/components/misc/Subscription.vue'

import {
	isSavedFilterProject,
	useSetProjectSubscriptionMutation,
	type ProjectResponse,
} from '@/client/queries/projects'
import {useConfigStore} from '@/stores/config'
import {useAuthStore} from '@/stores/auth'
import {PERMISSIONS} from '@/constants/permissions'

const props = defineProps<{
	project: ProjectResponse
}>()

interface Entry {
	route: string
	icon: IconProp
	label: string
	danger?: boolean
	disabledReason?: string
}

const {t} = useI18n()
const configStore = useConfigStore()
const authStore = useAuthStore()
const subscriptionMutation = useSetProjectSubscriptionMutation()

const filterEntries = computed<Entry[]>(() => [
	{
		route: 'filter.settings.edit',
		icon: 'pen',
		label: t('menu.edit'),
	},
	{
		route: 'project.settings.views',
		icon: 'eye',
		label: t('menu.views'),
	},
	{
		route: 'filter.settings.delete',
		icon: 'trash-alt',
		label: t('misc.delete'),
		danger: true,
	},
])

const archivedEntries = computed<Entry[]>(() => [{
	route: 'project.settings.archive',
	icon: 'archive',
	label: t('menu.unarchive'),
}])

const projectEntries = computed<Entry[]>(() => {
	const isDefault = props.project.id === authStore.settings.default_project_id
	const entries: Entry[] = [
		{
			route: 'project.settings.edit',
			icon: 'pen',
			label: t('menu.edit'),
		},
		{
			route: 'project.settings.views',
			icon: 'eye',
			label: t('menu.views'),
		},
		{
			route: 'project.settings.share',
			icon: 'share-alt',
			label: t('menu.share'),
		},
		{
			route: 'project.settings.notifications',
			icon: 'bell',
			label: t('fork.notifications.project.title'),
		},
	]
	if (configStore.enabled_background_providers?.length > 0) {
		entries.push({
			route: 'project.settings.background',
			icon: 'image',
			label: t('menu.setBackground'),
		})
	}
	entries.push(
		{
			route: 'project.settings.duplicate',
			icon: 'paste',
			label: t('menu.duplicate'),
		},
		{
			route: 'project.settings.archive',
			icon: 'archive',
			label: t('menu.archive'),
			disabledReason: isDefault ? t('menu.cantArchiveIsDefault') : undefined,
		},
	)
	if (props.project.max_permission === PERMISSIONS.ADMIN) {
		entries.push({
			route: 'project.settings.delete',
			icon: 'trash-alt',
			label: t('menu.delete'),
			danger: true,
			disabledReason: isDefault ? t('menu.cantDeleteIsDefault') : undefined,
		})
	}
	return entries
})

const entries = computed(() => {
	if (isSavedFilterProject(props.project)) {
		return filterEntries.value
	}
	return props.project.is_archived ? archivedEntries.value : projectEntries.value
})
</script>

<style lang="scss" scoped>
.fork-project-settings {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(min(200px, 45%), 1fr));
	gap: .25rem;
	margin: 0;
	padding: 0;
	list-style: none;

	li {
		margin: 0;
	}

	:deep(.dropdown-item) {
		padding: .6rem .75rem;
		border-radius: var(--fork-radius-control);
		font-size: .95rem;
		white-space: normal;

		&.is-disabled {
			opacity: .5;
		}
	}

	:deep(.icon) {
		color: var(--grey-500);
	}
}
</style>
