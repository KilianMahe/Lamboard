<script lang="ts" setup>
// Fork: Settings › Notifications — ntfy configuration (webhooks have their own settings page).
import {computed, ref, watch} from 'vue'
import {useI18n} from 'vue-i18n'
import {useQuery} from '@tanstack/vue-query'

import Card from '@/components/misc/Card.vue'
import FormField from '@/components/input/FormField.vue'
import FormInput from '@/components/input/FormInput.vue'
import FormSelect from '@/components/input/FormSelect.vue'
import FormCheckbox from '@/components/input/FormCheckbox.vue'
import {useTitle} from '@/composables/useTitle'
import {useConfigStore} from '@/stores/config'
import {
	ntfySettingsQuery,
	useSaveNtfySettingsMutation,
	useTestNtfyMutation,
} from '@/client/queries/forkNotifications'

defineOptions({name: 'UserSettingsNotifications'})

const {t} = useI18n({useScope: 'global'})
useTitle(() => `${t('fork.notifications.title')} - ${t('user.settings.title')}`)

const configStore = useConfigStore()
const {data: stored, isPending} = useQuery(ntfySettingsQuery())
const saveMutation = useSaveNtfySettingsMutation()
const testMutation = useTestNtfyMutation()

const form = ref({
	enabled: false,
	server_url: 'https://ntfy.sh',
	topic: '',
	token: '',
	default_priority: 3,
})
const clearToken = ref(false)
const topicError = ref<string | null>(null)

watch(stored, (value) => {
	if (!value) return
	form.value = {
		enabled: value.enabled ?? false,
		server_url: value.server_url ?? 'https://ntfy.sh',
		topic: value.topic ?? '',
		token: '',
		default_priority: value.default_priority ?? 3,
	}
	clearToken.value = false
}, {immediate: true})

const hasToken = computed(() => stored.value?.has_token ?? false)
const priorityOptions = computed(() => [1, 2, 3, 4, 5].map(value => ({
	value,
	label: t(`fork.notifications.ntfy.priorities.p${value}`),
})))
const topicUrl = computed(() => form.value.topic
	? `${form.value.server_url.replace(/\/+$/, '')}/${form.value.topic}`
	: '')

function validTopic(topic: string) {
	return /^[-_A-Za-z0-9]{0,64}$/.test(topic)
}

async function save() {
	topicError.value = null
	if (!validTopic(form.value.topic) || (form.value.enabled && form.value.topic === '')) {
		topicError.value = t('fork.notifications.ntfy.topicInvalid')
		return
	}
	await saveMutation.mutateAsync({
		...form.value,
		clear_token: clearToken.value,
	})
	form.value.token = ''
}

async function sendTest() {
	await save()
	if (topicError.value) return
	await testMutation.mutateAsync()
}
</script>

<template>
	<Card
		:title="$t('fork.notifications.ntfy.title')"
		:loading="isPending || saveMutation.isPending.value"
	>
		<p class="mbe-4">
			{{ $t('fork.notifications.ntfy.description') }}
		</p>
		<form
			class="field-group"
			@submit.prevent="save"
		>
			<FormCheckbox
				v-model="form.enabled"
				:label="$t('fork.notifications.ntfy.enabled')"
			/>
			<FormField
				:label="$t('fork.notifications.ntfy.server')"
				layout="two-col"
			>
				<FormInput
					v-model="form.server_url"
					type="url"
					placeholder="https://ntfy.sh"
				/>
			</FormField>
			<FormField
				:label="$t('fork.notifications.ntfy.topic')"
				:error="topicError"
				layout="two-col"
			>
				<FormInput
					v-model="form.topic"
					type="text"
					placeholder="vikunja-kilian"
					@input="topicError = null"
				/>
			</FormField>
			<p
				v-if="topicUrl"
				class="help"
			>
				{{ $t('fork.notifications.ntfy.subscribeHint', {url: topicUrl}) }}
			</p>
			<FormField
				:label="$t('fork.notifications.ntfy.token')"
				layout="two-col"
			>
				<FormInput
					v-model="form.token"
					type="password"
					autocomplete="off"
					:placeholder="hasToken ? $t('fork.notifications.ntfy.tokenStored') : $t('fork.notifications.ntfy.tokenOptional')"
				/>
			</FormField>
			<FormCheckbox
				v-if="hasToken"
				v-model="clearToken"
				:label="$t('fork.notifications.ntfy.clearToken')"
			/>
			<FormField
				:label="$t('fork.notifications.ntfy.priority')"
				layout="two-col"
			>
				<FormSelect
					v-model.number="form.default_priority"
					:options="priorityOptions"
				/>
			</FormField>
			<div class="fork-notification-actions">
				<XButton
					type="submit"
					:loading="saveMutation.isPending.value"
				>
					{{ $t('misc.save') }}
				</XButton>
				<XButton
					variant="secondary"
					:disabled="!form.topic"
					:loading="testMutation.isPending.value"
					@click="sendTest"
				>
					{{ $t('fork.notifications.ntfy.test') }}
				</XButton>
			</div>
		</form>
	</Card>

	<p
		v-if="configStore.webhooks_enabled"
		class="help section-block"
	>
		{{ $t('fork.notifications.webhooks.moved') }}
		<RouterLink :to="{name: 'user.settings.webhooks'}">
			{{ $t('fork.notifications.webhooks.title') }}
		</RouterLink>
	</p>
</template>

<style lang="scss" scoped>
.fork-notification-actions {
	display: flex;
	gap: .5rem;
	margin-block-start: 1rem;
}

.section-block {
	margin-block-start: 1.5rem;
}
</style>
