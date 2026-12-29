<script setup lang="ts">
// Fork: the user's task and project templates.
import {computed, ref} from 'vue'
import {useI18n} from 'vue-i18n'

import BaseButton from '@/components/base/BaseButton.vue'
import Message from '@/components/misc/Message.vue'
import Modal from '@/components/misc/Modal.vue'

import {useDeleteTemplateMutation} from '@/client/queries/forkTemplates'
import {useDelayedLoading} from '@/composables/useDelayedLoading'
import {useForkDuration} from '@/composables/useForkEstimates'
import {useForkTemplates} from '@/composables/useForkTemplates'
import {useTitle} from '@/composables/useTitle'
import type {Template} from '@/helpers/forkTemplates'

const {t} = useI18n({useScope: 'global'})
useTitle(() => t('fork.templates.title'))

const {templates, ofKind, isPending, isError} = useForkTemplates()
const loading = useDelayedLoading(isPending)
const duration = useForkDuration()
const deleteTemplate = useDeleteTemplateMutation()

const sections = computed(() => [
	{
		kind: 'project' as const,
		title: t('fork.templates.projects'),
		hint: t('fork.templates.projectsEmpty'),
		icon: 'layer-group' as const,
		templates: ofKind('project'),
	},
	{
		kind: 'task' as const,
		title: t('fork.templates.tasks'),
		hint: t('fork.templates.tasksEmpty'),
		icon: 'list-check' as const,
		templates: ofKind('task'),
	},
])

const toDelete = ref<Template | null>(null)
async function confirmDelete() {
	const template = toDelete.value
	toDelete.value = null
	if (template) await deleteTemplate.mutateAsync(template.id)
}
</script>

<template>
	<div
		class="fork-templates loader-container has-text-start"
		:class="{'is-loading': loading}"
		data-cy="forkTemplates"
	>
		<header>
			<h2 class="title">
				{{ $t('fork.templates.title') }}
			</h2>
			<p class="fork-templates__intro">
				{{ $t('fork.templates.description') }}
			</p>
		</header>

		<Message
			v-if="isError"
			variant="danger"
		>
			{{ $t('error.error') }}
		</Message>
		<template v-else-if="!isPending || templates.length > 0">
			<section
				v-for="section in sections"
				:key="section.kind"
				:data-cy="`forkTemplates-${section.kind}`"
			>
				<h3>{{ section.title }}</h3>
				<p
					v-if="section.templates.length === 0"
					class="fork-templates__empty"
				>
					{{ section.hint }}
				</p>
				<ul
					v-else
					class="fork-templates__grid"
				>
					<li
						v-for="template in section.templates"
						:key="template.id"
						class="fork-templates__card"
					>
						<span
							class="fork-templates__badge"
							:style="template.hex_color ? {'background-color': `#${template.hex_color}`, color: 'white'} : undefined"
							aria-hidden="true"
						>
							<Icon :icon="section.icon" />
						</span>
						<div class="fork-templates__text">
							<h4>{{ template.title }}</h4>
							<p>
								{{ $t('fork.templates.taskCount', {count: template.task_count}, template.task_count) }}
								<template v-if="template.estimate_minutes > 0">
									· {{ duration(template.estimate_minutes) }}
								</template>
							</p>
						</div>
						<div class="fork-templates__actions">
							<XButton
								:to="{name: 'templates.use', params: {templateId: template.id}}"
								icon="plus"
							>
								{{ $t('fork.templates.use') }}
							</XButton>
							<BaseButton
								v-tooltip="$t('menu.edit')"
								class="fork-templates__icon"
								:to="{name: 'templates.edit', params: {templateId: template.id}}"
								:aria-label="$t('fork.templates.editNamed', {title: template.title})"
							>
								<Icon icon="pen" />
							</BaseButton>
							<BaseButton
								v-tooltip="$t('misc.delete')"
								class="fork-templates__icon"
								:aria-label="$t('fork.templates.deleteNamed', {title: template.title})"
								@click="toDelete = template"
							>
								<Icon icon="trash-alt" />
							</BaseButton>
						</div>
					</li>
				</ul>
			</section>
		</template>

		<Modal
			:enabled="toDelete !== null"
			@close="toDelete = null"
			@submit="confirmDelete"
		>
			<template #header>
				<span>{{ $t('fork.templates.delete') }}</span>
			</template>
			<template #text>
				<p>{{ $t('fork.templates.deleteText', {title: toDelete?.title ?? ''}) }}</p>
			</template>
		</Modal>
	</div>
</template>

<style lang="scss" scoped>
.fork-templates {
	display: flex;
	flex-direction: column;
	gap: 1.75rem;

	.title {
		margin-block-end: .25rem;
	}

	h3 {
		margin-block-end: .75rem;
		font-size: 1.1rem;
		font-weight: 600;
	}
}

.fork-templates__intro {
	max-inline-size: 42rem;
	color: var(--text-muted);
}

.fork-templates__empty {
	padding: 1.5rem 1rem;
	border: 1px dashed var(--grey-300);
	border-radius: var(--fork-radius-card);
	color: var(--text-muted);
	text-align: center;
}

.fork-templates__grid {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(min(100%, 19rem), 1fr));
	gap: 1rem;
	margin: 0;
	list-style: none;
}

.fork-templates__card {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr);
	gap: .9rem;
	margin: 0;
	padding: 1rem;
	background: var(--white);
	border-radius: var(--fork-radius-card);
	box-shadow: var(--fork-card-shadow);
}

.fork-templates__badge {
	display: flex;
	align-items: center;
	justify-content: center;
	inline-size: 2.75rem;
	block-size: 2.75rem;
	border-radius: var(--fork-radius-control);
	background: var(--grey-200);
	color: var(--grey-700);
}

.fork-templates__text {
	h4 {
		margin: 0;
		font-size: 1rem;
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	p {
		color: var(--text-muted);
		font-size: .875rem;
	}
}

.fork-templates__actions {
	display: flex;
	grid-column: 1 / -1;
	align-items: center;
	gap: .25rem;

	:deep(.button) {
		margin-inline-end: auto;
	}
}

.fork-templates__icon {
	padding: .5rem;
	border-radius: var(--fork-radius-control);
	color: var(--grey-500);

	&:hover {
		background: var(--grey-100);
		color: var(--text);
	}
}
</style>
