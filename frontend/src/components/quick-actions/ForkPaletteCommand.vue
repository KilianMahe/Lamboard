<script setup lang="ts">
// Fork: one command of the search palette (ticket #82).
import Icon from '@/components/misc/Icon'
import Shortcut from '@/components/misc/Shortcut.vue'
import type {PaletteCommand} from '@/helpers/forkPalette'

defineProps<{
	command: Pick<PaletteCommand, 'title' | 'icon'> & Partial<Pick<PaletteCommand, 'shortcut' | 'danger'>>
}>()
</script>

<template>
	<span
		class="fork-palette-command"
		:class="{'is-danger': command.danger}"
		data-cy="forkPaletteCommand"
	>
		<span class="fork-palette-command__icon">
			<Icon :icon="command.icon" />
		</span>
		<span class="fork-palette-command__title">{{ command.title }}</span>
		<Shortcut
			is="span"
			v-if="command.shortcut"
			class="fork-palette-command__shortcut"
			:keys="command.shortcut.keys"
			:combination="command.shortcut.combination && $t(`keyboardShortcuts.${command.shortcut.combination}`)"
		/>
	</span>
</template>

<style lang="scss" scoped>
.fork-palette-command {
	display: flex;
	align-items: center;
	gap: .65rem;

	&.is-danger {
		color: var(--danger-text);
	}
}

.fork-palette-command__icon {
	display: inline-flex;
	justify-content: center;
	flex-shrink: 0;
	inline-size: 1.1rem;
	color: var(--grey-500);

	.is-danger & {
		color: inherit;
	}
}

.fork-palette-command__title {
	flex: 1;
	min-inline-size: 0;
}

.fork-palette-command__shortcut {
	flex-shrink: 0;
	font-size: .75rem;
	color: var(--grey-500);

	// There is no keyboard to press them on.
	@media (hover: none) {
		display: none;
	}
}
</style>
