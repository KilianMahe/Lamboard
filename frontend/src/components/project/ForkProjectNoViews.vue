<script setup lang="ts">
// Fork: shown instead of a blank page when a project has no view left to open.
import ProjectWrapper from '@/components/project/ProjectWrapper.vue'
import XButton from '@/components/input/Button.vue'

defineProps<{
	projectId: number
}>()
</script>

<template>
	<ProjectWrapper
		:is-loading-project="false"
		:project-id="projectId"
		:view-id="0"
	>
		<div
			class="fork-no-views"
			data-cy="forkProjectNoViews"
		>
			<p class="fork-no-views__title">
				{{ $t('fork.projectPreferences.noViews') }}
			</p>
			<p>{{ $t('fork.projectPreferences.noViewsHelp') }}</p>
			<XButton
				:to="{name: 'project.settings.views', params: {projectId}}"
				variant="secondary"
			>
				{{ $t('fork.projectPreferences.manageViews') }}
			</XButton>
		</div>
	</ProjectWrapper>
</template>

<style scoped>
.fork-no-views {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: .75rem;
	padding: 3rem 1rem;
	text-align: center;
}

.fork-no-views__title {
	font-weight: 700;
}
</style>
