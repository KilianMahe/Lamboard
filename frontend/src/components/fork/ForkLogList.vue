<script setup lang="ts" generic="T extends {id: string | number}">
// Fork: toolbar, rows and paging shared by the server logs and the audit log.
import {computed} from 'vue'

import FormInput from '@/components/input/FormInput.vue'
import Message from '@/components/misc/Message.vue'
import {useDelayedLoading} from '@/composables/useDelayedLoading'
import {useTimeFormat} from '@/composables/useTimeFormat'
import {TIME_FORMAT} from '@/constants/timeFormat'
import {formatDate} from '@/helpers/time/formatDate'

const props = defineProps<{
	items: (T & {time?: string})[]
	loading: boolean
	error: boolean
	hasMore: boolean
	loadingMore: boolean
	downloading: boolean
}>()

defineEmits<{
	loadMore: [],
	download: [],
}>()

defineSlots<{
	filters(): unknown
	status(): unknown
	summary(props: {item: T}): unknown
	details(props: {item: T}): unknown
}>()

const search = defineModel<string>('search', {required: true})

const {store: timeFormat} = useTimeFormat()
const dateFormat = computed(() => `L ${timeFormat.value === TIME_FORMAT.HOURS_24 ? 'HH:mm:ss' : 'hh:mm:ss A'}`)
const showLoading = useDelayedLoading(computed(() => props.loading))
</script>

<template>
	<div class="fork-logs">
		<div class="fork-logs__toolbar">
			<div class="fork-logs__search">
				<FormInput
					v-model="search"
					type="search"
					:placeholder="$t('fork.logs.search')"
					:aria-label="$t('fork.logs.search')"
				/>
			</div>
			<slot name="filters" />
			<XButton
				variant="secondary"
				icon="download"
				:loading="downloading"
				@click="$emit('download')"
			>
				{{ $t('misc.download') }}
			</XButton>
		</div>
		<div class="fork-logs__status">
			<slot name="status" />
		</div>

		<Message
			v-if="error"
			variant="danger"
		>
			{{ $t('fork.logs.loadError') }}
		</Message>
		<div
			v-else
			class="loader-container"
			:class="{'is-loading': showLoading}"
			:aria-busy="loading"
		>
			<p
				v-if="items.length === 0 && !loading"
				class="fork-logs__empty"
			>
				{{ $t('fork.logs.empty') }}
			</p>
			<ul
				v-else
				class="fork-logs__list"
				data-cy="forkLogs"
			>
				<li
					v-for="item in items"
					:key="item.id"
				>
					<details>
						<summary>
							<time :datetime="item.time">{{ formatDate(item.time, dateFormat) }}</time>
							<slot
								name="summary"
								:item="item"
							/>
						</summary>
						<dl>
							<slot
								name="details"
								:item="item"
							/>
						</dl>
					</details>
				</li>
			</ul>
			<XButton
				v-if="hasMore"
				variant="secondary"
				class="mbs-4"
				:loading="loadingMore"
				@click="$emit('loadMore')"
			>
				{{ $t('fork.logs.loadMore') }}
			</XButton>
		</div>
	</div>
</template>

<style lang="scss" scoped>
.fork-logs__toolbar,
.fork-logs__status {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: .5rem;
	margin-block-end: .75rem;
}

.fork-logs__status {
	min-block-size: 2rem;
	color: var(--grey-600);
	font-size: .9rem;

	// As specific as the margin FormCheckbox sets on itself.
	:deep(label.checkbox:not(:last-child)) {
		margin-block-end: 0;
	}
}

.fork-logs__search {
	flex: 1 1 14rem;
}

@media screen and (max-width: $tablet) {
	.fork-logs__toolbar > :deep(*) {
		flex: 1 1 100%;
	}
}

.fork-logs__empty {
	padding-block: 2rem;
	color: var(--grey-600);
	text-align: center;
}

.fork-logs__list {
	margin: 0;
	list-style: none;

	li {
		margin: 0;
		border-block-end: 1px solid var(--grey-200);
	}
}

summary {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	gap: .15rem .75rem;
	padding: .5rem;
	cursor: pointer;
	font-size: .9rem;
	overflow-wrap: anywhere;

	&:hover {
		background: var(--grey-100);
	}

	&:focus-visible {
		@include focus-ring;
	}
}

time {
	flex-shrink: 0;
	color: var(--grey-600);
	font-variant-numeric: tabular-nums;
}

dl {
	display: grid;
	grid-template-columns: minmax(6rem, max-content) 1fr;
	gap: .25rem 1rem;
	margin: 0;
	padding: .25rem .5rem .75rem;
	font-size: .85rem;

	:deep(dt) {
		color: var(--grey-600);
	}

	:deep(dd) {
		margin: 0;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}
}
</style>
