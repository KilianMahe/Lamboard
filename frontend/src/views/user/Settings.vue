<template>
	<SideNavShell
		:navigation-items="navigationItems"
		:extra-links="extraSettingsLinks"
	/>
</template>

<script setup lang="ts">
import {computed} from 'vue'
import {useI18n} from 'vue-i18n'
import {useTitle} from '@/composables/useTitle'
import {useAuthStore} from '@/stores/auth'
import {useForkSettingsPages} from '@/composables/useForkSettingsPages'

import SideNavShell from '@/components/misc/SideNavShell.vue'

const {t} = useI18n({useScope: 'global'})
useTitle(() => t('user.settings.title'))

const authStore = useAuthStore()

// Fork: shared with the search palette
const navigationItems = useForkSettingsPages()

const extraSettingsLinks = computed(() => Object.values(authStore.settings.extra_settings_links ?? {}))
</script>
