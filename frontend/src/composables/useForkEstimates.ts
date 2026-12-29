import {computed, toValue, type MaybeRefOrGetter} from 'vue'
import {useI18n} from 'vue-i18n'
import {useQuery} from '@tanstack/vue-query'

import {
	taskEstimateQuery,
	taskEstimatesQuery,
	trackedEntriesQuery,
	useSaveTaskEstimateMutation,
} from '@/client/queries/forkTaskEstimates'
import {PRO_FEATURE} from '@/constants/proFeatures'
import {estimateParts, trackedMinutes, type Estimates} from '@/helpers/forkEstimate'
import {useGlobalNow} from '@/composables/useGlobalNow'
import {useAuthStore} from '@/stores/auth'
import {useConfigStore} from '@/stores/config'

const NONE: Estimates = {}

// Fork: estimated duration of tasks.
export function useForkEstimates() {
	const authStore = useAuthStore()
	const query = useQuery(computed(() => ({
		...taskEstimatesQuery(),
		enabled: authStore.authenticated,
	})))
	return {estimates: computed(() => query.data.value ?? NONE)}
}

/** Writes minutes as "2 h 30". */
export function useForkDuration() {
	const {t} = useI18n({useScope: 'global'})
	return (minutes: number) => {
		const {key, ...parts} = estimateParts(minutes)
		return t(`fork.estimate.${key}`, parts)
	}
}

/** Minutes tracked by the entries matching a filter; null when unknown or not available. */
export function useForkTracked(filter: MaybeRefOrGetter<string>, enabled: MaybeRefOrGetter<boolean> = true) {
	const authStore = useAuthStore()
	const configStore = useConfigStore()
	const {now} = useGlobalNow()
	const query = useQuery(computed(() => ({
		...trackedEntriesQuery(
			toValue(filter),
			authStore.settings.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
		),
		enabled: toValue(enabled)
			&& authStore.authenticated
			&& !authStore.isLinkShareAuth
			&& configStore.isProFeatureEnabled(PRO_FEATURE.TIME_TRACKING),
	})))
	return computed(() => query.data.value ? trackedMinutes(query.data.value, now.value) : null)
}

/** The estimate of one task, on its own page. */
export function useForkTaskEstimate(taskId: MaybeRefOrGetter<number>) {
	const authStore = useAuthStore()
	const query = useQuery(computed(() => ({
		...taskEstimateQuery(toValue(taskId)),
		enabled: authStore.authenticated && toValue(taskId) > 0,
	})))
	const save = useSaveTaskEstimateMutation()
	return computed<number>({
		get: () => query.data.value ?? 0,
		set: minutes => save.mutate({
			taskId: toValue(taskId),
			minutes,
		}),
	})
}
