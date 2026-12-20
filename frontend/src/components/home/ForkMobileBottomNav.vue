<template>
	<nav
		v-if="isMobile"
		class="fork-bottom-nav d-print-none"
		:class="{'is-hidden': hidden || menuActive}"
		:style="{'--fork-bottom-nav-offset': `${bannersOffset}px`}"
		:aria-label="$t('fork.bottomNav.label')"
		:aria-hidden="hidden || menuActive ? 'true' : undefined"
		:inert="hidden || menuActive ? true : undefined"
		data-cy="forkBottomNav"
	>
		<BaseButton
			class="fork-bottom-nav__item"
			:aria-expanded="menuActive"
			data-cy="forkBottomNavMenu"
			@click="baseStore.toggleMenu()"
		>
			<Icon icon="bars" />
			<span>{{ $t('fork.bottomNav.menu') }}</span>
		</BaseButton>
		<RouterLink
			class="fork-bottom-nav__item"
			:to="{name: 'home'}"
			exact-active-class="is-active"
			data-cy="forkBottomNavHome"
		>
			<Icon icon="house" />
			<span>{{ $t('fork.bottomNav.home') }}</span>
		</RouterLink>
		<RouterLink
			class="fork-bottom-nav__item"
			:to="{name: 'projects.index'}"
			exact-active-class="is-active"
			data-cy="forkBottomNavProjects"
		>
			<Icon icon="layer-group" />
			<span>{{ $t('fork.bottomNav.projects') }}</span>
		</RouterLink>
	</nav>
</template>

<script lang="ts" setup>
import {computed, watch} from 'vue'
import {useRoute} from 'vue-router'
import {useWindowSize} from '@vueuse/core'

import BaseButton from '@/components/base/BaseButton.vue'
import {useBaseStore} from '@/stores/base'
import {useIsMobile} from '@/composables/useIsMobile'
import {useHideOnScroll} from '@/composables/useHideOnScroll'
import {useBottomBannersOffset} from '@/composables/useBottomBanners'

const baseStore = useBaseStore()
const menuActive = computed(() => baseStore.menuActive)
const isMobile = useIsMobile()

const {hidden, show} = useHideOnScroll()

// Show the bar again on every page change.
const route = useRoute()
watch(() => route.fullPath, show)

// Stay above banners such as "update available".
const {width: viewportWidth} = useWindowSize()
const bannersOffset = useBottomBannersOffset(() => ({left: 0, right: viewportWidth.value}))
</script>

<style lang="scss" scoped>
.fork-bottom-nav {
	position: fixed;
	inset-inline: 0;
	inset-block-end: calc(var(--fork-bottom-nav-offset, 0px) + 0.75rem + env(safe-area-inset-bottom, 0px));
	margin-inline: auto;
	inline-size: max-content;
	max-inline-size: calc(100vw - 1.5rem);
	z-index: 15;

	display: flex;
	gap: 0.25rem;
	padding: 0.375rem;
	border-radius: 999px;
	background: var(--fork-shell-background);
	box-shadow: 0 8px 24px rgba(20, 25, 50, .28);

	transition: transform $transition-duration ease, opacity $transition-duration ease;

	&.is-hidden {
		transform: translateY(calc(100% + 1.5rem));
		opacity: 0;
		pointer-events: none;
	}

	@media print {
		display: none;
	}
}

.fork-bottom-nav__item {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 0.125rem;
	min-inline-size: 4.5rem;
	padding: 0.375rem 0.75rem;
	border-radius: 999px;
	color: var(--fork-shell-text-muted);
	font-size: 0.75rem;
	font-weight: 600;
	line-height: 1.2;

	:deep(svg),
	svg {
		font-size: 1.125rem;
	}

	&:hover,
	&:focus-visible {
		color: var(--fork-shell-text);
		background: var(--fork-shell-hover);
	}

	&.is-active {
		color: var(--fork-shell-text);
		background: var(--fork-shell-active);
	}
}
</style>
