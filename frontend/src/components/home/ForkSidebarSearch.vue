<script setup lang="ts">
// Fork: search entry at the top of the sidebar; opens the quick actions (same as Ctrl/⌘+K).
import {computed} from 'vue'
import BaseButton from '@/components/base/BaseButton.vue'
import {useBaseStore} from '@/stores/base'
import {isAppleDevice} from '@/helpers/isAppleDevice'

const baseStore = useBaseStore()
const shortcut = computed(() => isAppleDevice() ? '⌘K' : 'Ctrl K')
</script>

<template>
	<BaseButton
		class="fork-sidebar-search"
		:title="$t('keyboardShortcuts.quickSearch')"
		@click="baseStore.setQuickActionsActive(true)"
	>
		<span class="icon">
			<Icon icon="search" />
		</span>
		<span class="fork-sidebar-search__label">{{ $t('fork.sidebar.search') }}</span>
		<kbd>{{ shortcut }}</kbd>
	</BaseButton>
</template>

<style lang="scss" scoped>
.fork-sidebar-search {
	display: flex;
	align-items: center;
	gap: .5rem;
	inline-size: calc(100% - 1.5rem);
	margin: 0 .75rem 1rem;
	padding: .45rem .75rem;
	border-radius: var(--fork-radius-control, 8px);
	background: rgba(255, 255, 255, .1);
	color: var(--fork-shell-text-muted, var(--grey-500));
	font-size: .9rem;
	transition: background-color .15s ease;

	&:hover {
		background: rgba(255, 255, 255, .16);
	}

	// On mobile the header already has the search button.
	@media screen and (max-width: $tablet) {
		display: none;
	}

	.icon {
		color: inherit;
	}

	&__label {
		flex: 1;
		text-align: start;
	}

	kbd {
		background: rgba(255, 255, 255, .12);
		color: inherit;
		border-radius: 4px;
		padding: 0 .35rem;
		font-family: inherit;
		font-size: .75rem;
	}
}
</style>
