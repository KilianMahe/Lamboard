<script lang="ts" setup>
// Fork: one Account page gathering identity, e-mail, password, avatar and two-factor authentication.
import {computed, ref, watch} from 'vue'
import {useI18n} from 'vue-i18n'

import Card from '@/components/misc/Card.vue'
import FormField from '@/components/input/FormField.vue'
import FormInput from '@/components/input/FormInput.vue'
import {useUpdateSettingsMutation} from '@/client/queries/account'
import UserAvatar from '@/components/misc/UserAvatar.vue'
import EmailUpdate from '@/views/user/settings/EmailUpdate.vue'
import PasswordUpdate from '@/views/user/settings/PasswordUpdate.vue'
import Avatar from '@/views/user/settings/Avatar.vue'
import TOTP from '@/views/user/settings/TOTP.vue'
import {useTitle} from '@/composables/useTitle'
import {useAuthStore} from '@/stores/auth'
import {useConfigStore} from '@/stores/config'

defineOptions({name: 'UserSettingsAccount'})

const {t} = useI18n({useScope: 'global'})
const authStore = useAuthStore()
const configStore = useConfigStore()

const info = computed(() => authStore.info)
const isLocalUser = computed(() => Boolean(info.value?.is_local_user))
const showTotp = computed(() => configStore.totp_enabled && isLocalUser.value)

// Display name: edited only here (General settings no longer shows it for your own account).
const {mutate: updateUserSettings, isPending: isSavingName} = useUpdateSettingsMutation()
const name = ref('')
watch(() => info.value?.name, value => name.value = value ?? '', {immediate: true})
const nameChanged = computed(() => name.value !== (info.value?.name ?? ''))

function saveName() {
	const session = authStore.session
	if (!session || !nameChanged.value || isSavingName.value) return
	updateUserSettings({id: session.id, type: session.type, edits: {name: name.value}})
}

// Declared last so it wins over the titles the embedded settings sections set.
useTitle(() => `${t('fork.account.title')} - ${t('user.settings.title')}`)
</script>

<template>
	<div class="fork-account">
		<Card :title="$t('fork.account.title')">
			<div
				v-if="info"
				class="fork-account__identity"
			>
				<UserAvatar
					:key="info.username"
					:user="info"
					:size="64"
				/>
				<dl class="fork-account__facts">
					<dt>{{ $t('fork.account.username') }}</dt>
					<dd>{{ info.username }}</dd>
					<dt>{{ $t('fork.account.email') }}</dt>
					<dd>{{ info.email || $t('fork.account.noEmail') }}</dd>
				</dl>
			</div>
			<form
				class="fork-account__name"
				@submit.prevent="saveName"
			>
				<FormField
					:label="$t('user.settings.general.name')"
					layout="two-col"
				>
					<FormInput
						v-model="name"
						:disabled="!isLocalUser"
						:placeholder="$t('user.settings.general.newName')"
						type="text"
					/>
				</FormField>
				<XButton
					type="submit"
					:loading="isSavingName"
					:disabled="!isLocalUser || !nameChanged"
				>
					{{ $t('misc.save') }}
				</XButton>
			</form>
			<p
				v-if="!isLocalUser"
				class="help"
			>
				{{ $t('fork.account.externalHint') }}
			</p>
		</Card>

		<EmailUpdate v-if="isLocalUser" />
		<PasswordUpdate v-if="isLocalUser" />
		<Avatar />
		<TOTP v-if="showTotp" />
	</div>
</template>

<style lang="scss" scoped>
.fork-account {
	display: flex;
	flex-direction: column;
	gap: 1.5rem;

	> :deep(.card) {
		margin-block-end: 0;
	}
}

.fork-account__identity {
	display: flex;
	align-items: center;
	gap: 1.25rem;
}

.fork-account__name {
	display: flex;
	align-items: center;
	gap: 1rem;
	margin-block-start: 1.5rem;

	> :first-child {
		flex: 1;
	}
}

.fork-account__facts {
	display: grid;
	grid-template-columns: max-content 1fr;
	gap: .25rem 1rem;
	margin: 0;

	dt {
		color: var(--grey-500);
	}

	dd {
		margin: 0;
		font-weight: 500;
	}
}
</style>
