<script lang="ts" setup>
import {useI18n} from 'vue-i18n'
import Card from '@/components/misc/Card.vue'
import WebhookManager from '@/components/misc/WebhookManager.vue'
import {useTitle} from '@/composables/useTitle'

defineOptions({name: 'UserSettingsWebhooks'})
const {t} = useI18n({useScope: 'global'})
useTitle(() => `${t('fork.notifications.webhooks.title')} - ${t('user.settings.title')}`)
</script>

<template>
	<Card
		:title="$t('fork.notifications.webhooks.title')"
	>
		<p class="mb-4">
			{{ $t('fork.notifications.webhooks.description') }}
		</p>

		<WebhookManager :scope="{kind: 'user'}" />
	</Card>
</template>
