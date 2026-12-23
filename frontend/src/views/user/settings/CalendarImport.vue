<script lang="ts" setup>
// Fork: Settings › Imported calendars — one-way iCal import, e.g. Google Calendar (ticket #48).
import {computed, ref} from 'vue'
import {useI18n} from 'vue-i18n'
import {useQuery} from '@tanstack/vue-query'

import Card from '@/components/misc/Card.vue'
import Modal from '@/components/misc/Modal.vue'
import FormField from '@/components/input/FormField.vue'
import FormInput from '@/components/input/FormInput.vue'
import FormSelect from '@/components/input/FormSelect.vue'
import FormCheckbox from '@/components/input/FormCheckbox.vue'
import {useTitle} from '@/composables/useTitle'
import {useProjects} from '@/composables/useProjects'
import {PERMISSIONS} from '@/constants/permissions'
import {formatDateSince, formatDisplayDate} from '@/helpers/time/formatDate'
import {success, error as notifyError} from '@/message'
import type {CalendarSource} from '@/client/generated'
import {
	calendarSourcesQuery,
	useDeleteCalendarSourceMutation,
	useSaveCalendarSourceMutation,
	useSyncCalendarSourceMutation,
} from '@/client/queries/forkCalendarImport'

defineOptions({name: 'UserSettingsCalendarImport'})

const {t} = useI18n({useScope: 'global'})
useTitle(() => `${t('fork.calendarImport.title')} - ${t('user.settings.title')}`)

const {data: sources, isPending} = useQuery(calendarSourcesQuery())
const saveMutation = useSaveCalendarSourceMutation()
const syncMutation = useSyncCalendarSourceMutation()
const deleteMutation = useDeleteCalendarSourceMutation()

const projectList = useProjects()
const writableProjects = computed(() => Object.values(projectList.projects)
	.filter(project => project.id > 0 && !project.is_archived && (project.max_permission ?? 0) >= PERMISSIONS.READ_WRITE)
	.sort((a, b) => a.title.localeCompare(b.title)))
const projectOptions = computed(() => writableProjects.value.map(project => ({value: project.id, label: project.title})))
function projectTitle(id: number | undefined) {
	return Object.values(projectList.projects).find(project => project.id === id)?.title ?? `#${id}`
}

// null: no form; 0: new calendar; otherwise the edited calendar's id.
const editing = ref<number | null>(null)
const form = ref({title: '', url: '', project_id: 0, enabled: true})
const urlError = ref<string | null>(null)

function startCreate() {
	editing.value = 0
	urlError.value = null
	form.value = {title: '', url: '', project_id: writableProjects.value[0]?.id ?? 0, enabled: true}
}

function startEdit(source: CalendarSource) {
	editing.value = source.id ?? null
	urlError.value = null
	form.value = {title: source.title ?? '', url: '', project_id: source.project_id ?? 0, enabled: source.enabled ?? true}
}

function validUrl(value: string) {
	return /^(https?|webcal):\/\/[^/\s]+/i.test(value.trim())
}

async function save() {
	urlError.value = null
	const isNew = editing.value === 0
	if ((isNew || form.value.url !== '') && !validUrl(form.value.url)) {
		urlError.value = t('fork.calendarImport.urlInvalid')
		return
	}
	const saved = await saveMutation.mutateAsync({id: editing.value || undefined, body: {...form.value}})
	editing.value = null
	if (isNew && saved) reportSync(saved)
}

function reportSync(source: CalendarSource) {
	if (source.last_error) {
		notifyError({message: t('fork.calendarImport.syncFailed', {error: source.last_error})})
		return
	}
	success({message: t('fork.calendarImport.synced', {
		created: source.last_created ?? 0,
		updated: source.last_updated ?? 0,
		removed: source.last_removed ?? 0,
	})})
}

async function syncNow(source: CalendarSource) {
	if (!source.id) return
	reportSync(await syncMutation.mutateAsync(source.id))
}

async function toggle(source: CalendarSource, enabled: boolean) {
	if (!source.id) return
	await saveMutation.mutateAsync({id: source.id, body: {
		title: source.title ?? '',
		url: '',
		project_id: source.project_id ?? 0,
		enabled,
	}})
}

const toDelete = ref<CalendarSource | null>(null)
async function doDelete() {
	const id = toDelete.value?.id
	toDelete.value = null
	if (id) await deleteMutation.mutateAsync(id)
}
</script>

<template>
	<Card
		:title="$t('fork.calendarImport.title')"
		:loading="isPending"
	>
		<p class="mbe-2">
			{{ $t('fork.calendarImport.description') }}
		</p>
		<p class="help mbe-4">
			{{ $t('fork.calendarImport.googleHint') }}
		</p>

		<ul
			v-if="sources?.length"
			class="fork-calendar-sources"
			data-cy="calendarSources"
		>
			<li
				v-for="source in sources"
				:key="source.id"
				class="fork-calendar-source"
				data-cy="calendarSource"
			>
				<div class="fork-calendar-source__main">
					<strong>{{ source.title }}</strong>
					<span class="fork-calendar-source__meta">
						{{ $t('fork.calendarImport.into', {project: projectTitle(source.project_id)}) }}
						<template v-if="source.url_hint"> · {{ source.url_hint }}</template>
					</span>
					<span
						v-if="source.last_error"
						class="fork-calendar-source__status has-text-danger"
						data-cy="calendarSourceError"
					>
						{{ $t('fork.calendarImport.lastError', {error: source.last_error}) }}
					</span>
					<span
						v-else-if="source.last_synced_at"
						class="fork-calendar-source__status"
						:title="formatDisplayDate(source.last_synced_at)"
					>
						{{ $t('fork.calendarImport.lastSync', {
							when: formatDateSince(source.last_synced_at),
							created: source.last_created ?? 0,
							updated: source.last_updated ?? 0,
							removed: source.last_removed ?? 0,
						}) }}
					</span>
					<span
						v-else
						class="fork-calendar-source__status"
					>
						{{ $t('fork.calendarImport.neverSynced') }}
					</span>
				</div>
				<div class="fork-calendar-source__actions">
					<FormCheckbox
						:model-value="source.enabled ?? false"
						:label="$t('fork.calendarImport.enabled')"
						@update:modelValue="toggle(source, $event)"
					/>
					<XButton
						variant="secondary"
						icon="arrows-rotate"
						:loading="syncMutation.isPending.value && syncMutation.variables.value === source.id"
						data-cy="calendarSourceSync"
						@click="syncNow(source)"
					>
						{{ $t('fork.calendarImport.syncNow') }}
					</XButton>
					<XButton
						variant="tertiary"
						icon="pen"
						@click="startEdit(source)"
					>
						{{ $t('menu.edit') }}
					</XButton>
					<XButton
						variant="tertiary"
						icon="trash-alt"
						class="is-danger"
						@click="toDelete = source"
					>
						{{ $t('misc.delete') }}
					</XButton>
				</div>
			</li>
		</ul>
		<p
			v-else-if="!isPending"
			class="help mbe-4"
		>
			{{ $t('fork.calendarImport.empty') }}
		</p>

		<form
			v-if="editing !== null"
			class="field-group fork-calendar-source-form"
			data-cy="calendarSourceForm"
			@submit.prevent="save"
		>
			<h3 class="title is-5">
				{{ editing === 0 ? $t('fork.calendarImport.add') : $t('fork.calendarImport.edit') }}
			</h3>
			<FormField
				:label="$t('fork.calendarImport.name')"
				layout="two-col"
			>
				<FormInput
					v-model="form.title"
					type="text"
					required
					maxlength="250"
					:placeholder="$t('fork.calendarImport.namePlaceholder')"
					data-cy="calendarSourceTitle"
				/>
			</FormField>
			<FormField
				:label="$t('fork.calendarImport.url')"
				:error="urlError"
				layout="two-col"
			>
				<FormInput
					v-model="form.url"
					type="password"
					autocomplete="off"
					:required="editing === 0"
					:placeholder="editing === 0 ? 'https://calendar.google.com/calendar/ical/…/basic.ics' : $t('fork.calendarImport.urlStored')"
					data-cy="calendarSourceUrl"
					@input="urlError = null"
				/>
			</FormField>
			<FormField
				:label="$t('fork.calendarImport.project')"
				layout="two-col"
			>
				<FormSelect
					v-model.number="form.project_id"
					:options="projectOptions"
					data-cy="calendarSourceProject"
				/>
			</FormField>
			<FormCheckbox
				v-model="form.enabled"
				:label="$t('fork.calendarImport.enabledLong')"
			/>
			<div class="fork-calendar-source-form__actions">
				<XButton
					type="submit"
					:loading="saveMutation.isPending.value"
					:disabled="!form.title.trim() || !form.project_id"
					data-cy="calendarSourceSave"
				>
					{{ editing === 0 ? $t('fork.calendarImport.addAndSync') : $t('misc.save') }}
				</XButton>
				<XButton
					variant="tertiary"
					@click="editing = null"
				>
					{{ $t('misc.cancel') }}
				</XButton>
			</div>
		</form>
		<XButton
			v-else
			icon="plus"
			data-cy="calendarSourceAdd"
			:disabled="projectOptions.length === 0"
			@click="startCreate"
		>
			{{ $t('fork.calendarImport.add') }}
		</XButton>

		<p class="help mbs-4">
			{{ $t('fork.calendarImport.rules') }}
		</p>

		<Modal
			:enabled="toDelete !== null"
			@close="toDelete = null"
			@submit="doDelete()"
		>
			<template #header>
				<span>{{ $t('fork.calendarImport.deleteTitle') }}</span>
			</template>
			<template #text>
				<p>{{ $t('fork.calendarImport.deleteText', {title: toDelete?.title ?? ''}) }}</p>
			</template>
		</Modal>
	</Card>
</template>

<style lang="scss" scoped>
.fork-calendar-sources {
	list-style: none;
	margin: 0 0 1rem;
	padding: 0;
}

.fork-calendar-source {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: .75rem;
	padding-block: .75rem;
	border-block-end: 1px solid var(--grey-200);

	&:first-child {
		border-block-start: 1px solid var(--grey-200);
	}
}

.fork-calendar-source__main {
	display: flex;
	flex-direction: column;
	gap: .15rem;
	min-inline-size: 0;
}

.fork-calendar-source__meta,
.fork-calendar-source__status {
	font-size: .85rem;
	color: var(--grey-500);
	overflow-wrap: anywhere;
}

.fork-calendar-source__actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: .5rem;
}

.fork-calendar-source-form {
	margin-block: 1rem;
	padding: 1rem;
	border-radius: $radius;
	background: var(--grey-50);
}

.fork-calendar-source-form__actions {
	display: flex;
	gap: .5rem;
	margin-block-start: 1rem;
}
</style>
