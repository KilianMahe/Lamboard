<template>
	<div
		class="kanban fork-lanes loader-container"
		:aria-busy="dragCells !== null"
	>
		<div
			class="fork-lanes__content"
			:style="contentStyle"
		>
			<div class="fork-lanes__row fork-lanes__header">
				<div
					v-for="bucket in buckets"
					:key="bucket.id"
					class="fork-lanes__column"
					:class="{'is-collapsed': isCollapsed(bucket)}"
					:data-bucket-id="bucket.id"
					@dragenter="emit('dragOverBucket', bucket)"
				>
					<BaseButton
						v-tooltip="isCollapsed(bucket) ? bucket.title : ''"
						class="fork-lanes__toggle"
						:aria-expanded="!isCollapsed(bucket)"
						:aria-label="$t('fork.kanban.lanes.toggleColumn', {column: bucket.title})"
						@click="emit('toggleBucket', bucket)"
					>
						<Icon
							icon="chevron-down"
							:class="{'is-folded': isCollapsed(bucket)}"
						/>
					</BaseButton>
					<template v-if="!isCollapsed(bucket)">
						<h2 class="fork-lanes__column-title">
							{{ bucket.title }}
						</h2>
						<span
							v-if="view.done_bucket_id === bucket.id"
							v-tooltip="$t('project.kanban.doneBucketHint')"
							class="icon is-small has-text-success"
						>
							<Icon icon="check-double" />
						</span>
						<span
							v-if="bucket.limit > 0 || alwaysShowCount"
							v-tooltip="isBucketFull(bucket) ? $t('project.kanban.bucketLimitReached') : ''"
							class="fork-lanes__count"
							:class="{'is-max': isBucketFull(bucket)}"
						>
							{{ bucket.limit > 0 ? `${bucket.count}/${bucket.limit}` : bucket.count }}
						</span>
					</template>
				</div>
			</div>

			<section
				v-for="lane in lanes"
				:key="lane.id"
				class="fork-lanes__lane"
				:aria-label="lane.title"
				:data-lane-id="lane.id"
				@dragenter="expandWhileDragging(lane)"
			>
				<h3 class="fork-lanes__lane-header">
					<BaseButton
						class="fork-lanes__lane-toggle"
						:aria-expanded="!isLaneCollapsed(lane)"
						@click="toggleLane(lane)"
					>
						<Icon
							icon="chevron-down"
							:class="{'is-folded': isLaneCollapsed(lane)}"
						/>
						<Label
							v-if="lane.label"
							:label="lane.label"
						/>
						<PriorityLabel
							v-else-if="group === 'priority' && lane.id > 0"
							:priority="lane.id"
							show-all
						/>
						<span v-else>{{ lane.title }}</span>
						<span
							v-tooltip="isPartial ? $t('fork.kanban.lanes.partialCount') : ''"
							class="fork-lanes__count"
						>{{ laneCount(lane) }}{{ isPartial ? '+' : '' }}</span>
					</BaseButton>
				</h3>

				<div
					v-if="!isLaneCollapsed(lane)"
					class="fork-lanes__row"
				>
					<div
						v-for="bucket in buckets"
						:key="bucket.id"
						class="fork-lanes__cell"
						:class="{'is-collapsed': isCollapsed(bucket)}"
						@dragenter="emit('dragOverBucket', bucket)"
					>
						<template v-if="!isCollapsed(bucket)">
							<TaskDraggable
								v-bind="dragOptions"
								:handle="isTouchDevice ? '.handle' : undefined"
								:delay="isTouchDevice ? 300 : 1000"
								:model-value="cells[cellKey(lane.id, bucket.id)]"
								:group="{
									name: 'tasks',
									put: (_to: unknown, _from: unknown, item: HTMLElement) => canDrop(lane, bucket, item),
								}"
								:disabled="!canWrite"
								:sort="isManualSort"
								:data-lane-id="lane.id"
								:data-bucket-id="bucket.id"
								tag="ul"
								:item-key="(task: TaskResponse) => laneCardId(lane.id, task.id)"
								:component-data="{
									type: 'transition-group',
									name: isDragging ? null : 'move-card',
									class: ['tasks', {'dragging-disabled': !canWrite}],
									'aria-label': $t('fork.kanban.lanes.cell', {column: bucket.title, lane: lane.title}),
								}"
								@update:modelValue="tasks => updateCell(lane, bucket, tasks)"
								@start="startDrag"
								@end="drop"
							>
								<template #item="{element: task}">
									<li
										class="task-item"
										:class="{'is-peeked': peekedCardId === laneCardId(lane.id, task.id)}"
										:data-task-id="task.id"
										:data-card-id="laneCardId(lane.id, task.id)"
									>
										<span
											v-if="canWrite && isTouchDevice"
											class="handle"
											@click="emit('openTask', task)"
											@touchstart.passive="startTouchScroll"
											@touchmove.passive="touchScroll"
										/>
										<KanbanCard
											class="kanban-card"
											:task="task"
											:project-id="projectId"
											@taskCompletedRecurring="emit('taskCompletedRecurring')"
										/>
									</li>
								</template>

								<template #footer>
									<li
										v-if="canCreateTasks"
										class="fork-lanes__new"
									>
										<input
											v-if="newTaskCell === cellKey(lane.id, bucket.id)"
											v-model="newTaskText"
											v-focus.always
											class="input fork-lanes__new-task"
											:readonly="isCreating"
											:aria-label="$t('project.kanban.addTaskPlaceholder')"
											:placeholder="$t('project.kanban.addTaskPlaceholder')"
											type="text"
											@blur="closeNewTask"
											@keydown.enter="!$event.isComposing && createTask(lane, bucket)"
											@keyup.esc="closeNewTask"
										>
										<BaseButton
											v-else-if="!isBucketFull(bucket)"
											class="fork-lanes__add"
											:aria-label="$t('fork.kanban.lanes.addTask', {column: bucket.title, lane: lane.title})"
											@click="newTaskCell = cellKey(lane.id, bucket.id)"
										>
											<Icon icon="plus" />
										</BaseButton>
									</li>
								</template>
							</TaskDraggable>
						</template>
					</div>
				</div>
			</section>

			<div
				v-if="isPartial"
				class="fork-lanes__row fork-lanes__more"
			>
				<div
					v-for="bucket in buckets"
					:key="bucket.id"
				>
					<XButton
						v-if="bucketHasMore(bucket) && !isCollapsed(bucket)"
						variant="secondary"
						:shadow="false"
						class="is-fullwidth"
						@click="emit('loadMore', bucket.id)"
					>
						{{ $t('fork.kanban.lanes.loadMore', {loaded: bucket.tasks.length, total: bucket.count}) }}
					</XButton>
				</div>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
// Fork: the kanban board as a grid, lanes (priority, label or project) crossing the columns (ticket #81).
import {computed, ref} from 'vue'
import {useI18n} from 'vue-i18n'
import {useLocalStorage} from '@vueuse/core'
import {useQueryClient, type QueryKey} from '@tanstack/vue-query'
import type {SortableEvent} from 'sortablejs'

import BaseButton from '@/components/base/BaseButton.vue'
import {draggableFor} from '@/components/base/Draggable'
import Label from '@/components/tasks/partials/Label.vue'
import KanbanCard from '@/components/tasks/partials/KanbanCard.vue'
import PriorityLabel from '@/components/tasks/partials/PriorityLabel.vue'

import type {ProjectView} from '@/client/generated'
import {bucketHasMore, type BucketResponse} from '@/client/queries/kanban'
import {removeTaskFromBoard} from '@/client/queries/taskCache'
import {
	useAddTaskLabelMutation,
	useMoveTaskMutation,
	useRemoveTaskLabelMutation,
	useUpdateTaskMutation,
	useUpdateTaskPositionMutation,
} from '@/client/queries/taskMutations'
import type {TaskResponse} from '@/client/queries/tasks'
import type {PeekCards} from '@/composables/useForkTaskPeek'
import {useProjects} from '@/composables/useProjects'
import {useQuickAddTask} from '@/composables/useQuickAddTask'
import {useTaskDragState} from '@/composables/useTaskDragState'
import {useTaskDragToProject} from '@/composables/useTaskDragToProject'
import {
	buildCells,
	buildLanes,
	cellKey,
	laneCardId,
	positionInCell,
	type ActiveLaneGroup,
	type KanbanLane,
	type LaneCells,
} from '@/helpers/forkKanbanLanes'
import {getProjectTitle} from '@/helpers/getProjectTitle'
import {success} from '@/message'

const props = defineProps<{
	group: ActiveLaneGroup,
	buckets: BucketResponse[],
	projectId: number,
	view: ProjectView,
	boardKey: QueryKey,
	collapsedBucketIds: number[],
	canWrite: boolean,
	canCreateTasks: boolean,
	isManualSort: boolean,
	isTouchDevice: boolean,
	dragOptions: Record<string, unknown>,
	acceptsDrop: (bucket: BucketResponse) => boolean,
	isBucketFull: (bucket: BucketResponse) => boolean,
	alwaysShowCount: boolean,
	peekedCardId: string | null,
}>()

const emit = defineEmits<{
	dragStart: [bucket: BucketResponse],
	drop: [],
	/** The writes that follow a drop are over. */
	settled: [],
	toggleBucket: [bucket: BucketResponse],
	dragOverBucket: [bucket: BucketResponse],
	loadMore: [bucketId: number],
	openTask: [task: TaskResponse],
	taskCompletedRecurring: [],
}>()

const COLUMN_WIDTH = 280
const COLLAPSED_COLUMN_WIDTH = 48
const COLUMN_GAP = 12

const TaskDraggable = draggableFor<TaskResponse>()

const {t} = useI18n({useScope: 'global'})
const queryClient = useQueryClient()
const projectList = useProjects()
const {setDraggedTask} = useTaskDragState()
const {handleTaskDropToProject} = useTaskDragToProject()
const updateTask = useUpdateTaskMutation()
const addLabel = useAddTaskLabelMutation()
const removeLabel = useRemoveTaskLabelMutation()
const moveTask = useMoveTaskMutation()
const updatePosition = useUpdateTaskPositionMutation()
const {createNewTask, isLoading: isCreating} = useQuickAddTask()

const isCollapsed = (bucket: BucketResponse) => props.collapsedBucketIds.includes(bucket.id)

const contentStyle = computed(() => {
	const widths = props.buckets.map(bucket => isCollapsed(bucket) ? COLLAPSED_COLUMN_WIDTH : COLUMN_WIDTH)
	const total = widths.reduce((sum, width) => sum + width, COLUMN_GAP * (widths.length - 1))
	return {
		'--fork-lanes-columns': props.buckets
			.map(bucket => isCollapsed(bucket) ? `${COLLAPSED_COLUMN_WIDTH}px` : `minmax(${COLUMN_WIDTH}px, 1fr)`)
			.join(' '),
		'--fork-lanes-gap': `${COLUMN_GAP}px`,
		'inline-size': `max(100%, ${total}px)`,
	}
})

const PRIORITY_TITLES = ['unset', 'low', 'medium', 'high', 'urgent', 'doNow']

function laneTitle(id: number): string {
	if (props.group === 'priority') return t(`task.priority.${PRIORITY_TITLES[id] ?? 'doNow'}`)
	if (props.group === 'label') return t('fork.kanban.lanes.noLabel')
	const project = projectList.projects[id]
	if (!project) return `#${id}`
	return projectList.getAncestors(project).map(getProjectTitle).join(' › ')
}

const lanes = computed(() => buildLanes(props.group, props.buckets.flatMap(({tasks}) => tasks), laneTitle))

// What the user sees between the drop and the end of the writes.
const dragCells = ref<LaneCells | null>(null)
const cells = computed(() => dragCells.value ?? buildCells(props.group, lanes.value, props.buckets))
const isPartial = computed(() => props.buckets.some(bucketHasMore))

const laneCount = (lane: KanbanLane) => props.buckets
	.reduce((sum, {id}) => sum + (cells.value[cellKey(lane.id, id)]?.length ?? 0), 0)

// Folded lanes, per view and grouping, on this device.
const foldedLanes = useLocalStorage<Record<string, number[]>>('forkFoldedLanes', {})
const foldedKey = computed(() => `${props.view.id}:${props.group}`)
const dragExpandedLanes = ref(new Set<number>())

const isLaneFolded = (lane: KanbanLane) => foldedLanes.value[foldedKey.value]?.includes(lane.id) ?? false
const isLaneCollapsed = (lane: KanbanLane) => isLaneFolded(lane) && !dragExpandedLanes.value.has(lane.id)

function toggleLane(lane: KanbanLane) {
	const folded = foldedLanes.value[foldedKey.value] ?? []
	foldedLanes.value = {
		...foldedLanes.value,
		[foldedKey.value]: isLaneFolded(lane) ? folded.filter(id => id !== lane.id) : [...folded, lane.id],
	}
}

const isDragging = ref(false)

function expandWhileDragging(lane: KanbanLane) {
	if (isDragging.value && isLaneCollapsed(lane)) dragExpandedLanes.value.add(lane.id)
}

const peekColumns = computed<PeekCards[]>(() => props.buckets.filter(bucket => !isCollapsed(bucket)).map(bucket => ({
	id: bucket.id,
	bucket,
	tasks: lanes.value
		.filter(lane => !isLaneCollapsed(lane))
		.flatMap(lane => (cells.value[cellKey(lane.id, bucket.id)] ?? []).map(task => ({
			id: laneCardId(lane.id, task.id),
			lane: lane.id,
			task,
		}))),
})))
defineExpose({peekColumns})

function canDrop(lane: KanbanLane, bucket: BucketResponse, item: HTMLElement) {
	// A task with several labels can already have a card there.
	const isThere = cells.value[cellKey(lane.id, bucket.id)]?.some(({id}) => id === Number(item.dataset.taskId))
	return !isThere && props.acceptsDrop(bucket)
}

function findBucket(list: HTMLElement) {
	return props.buckets.find(({id}) => id === Number(list.dataset.bucketId))
}

// A drop can still be writing when the next drag starts.
let currentDrag = 0

function startDrag(e: SortableEvent) {
	const bucket = findBucket(e.from)
	const task = bucket?.tasks.find(({id}) => id === Number(e.item.dataset.taskId))
	if (!bucket || !task) return
	currentDrag++
	isDragging.value = true
	dragCells.value = {...cells.value}
	setDraggedTask(task)
	emit('dragStart', bucket)
}

function updateCell(lane: KanbanLane, bucket: BucketResponse, tasks: TaskResponse[]) {
	dragCells.value = {
		...cells.value,
		[cellKey(lane.id, bucket.id)]: tasks,
	}
}

/** Resolves to the task as it is afterwards, so that the next write doesn't restore the old values. */
async function changeLane(task: TaskResponse, from: number, to: number): Promise<TaskResponse> {
	if (props.group === 'priority') {
		await updateTask.mutateAsync({
			id: task.id,
			priority: to,
		})
		return {
			...task,
			priority: to,
		}
	}
	if (props.group === 'project') {
		await updateTask.mutateAsync({
			id: task.id,
			project_id: to,
		})
		success({message: t('task.movedToProject', {project: laneTitle(to)})})
		return {
			...task,
			project_id: to,
		}
	}

	let labels = task.labels
	const label = lanes.value.find(({id}) => id === to)?.label
	if (label && !labels.some(({id}) => id === to)) {
		await addLabel.mutateAsync({
			taskId: task.id,
			label: {
				...label,
				id: to,
			},
		})
		labels = [...labels, label]
	}
	const oldLabel = labels.find(({id}) => id === from)
	if (oldLabel) {
		await removeLabel.mutateAsync({
			taskId: task.id,
			label: {
				...oldLabel,
				id: from,
			},
		})
		labels = labels.filter(({id}) => id !== from)
	}
	return {
		...task,
		labels,
	}
}

async function savePosition(task: TaskResponse, bucket: BucketResponse, cell: TaskResponse[], changedColumn: boolean) {
	// With another sort, the place of the drop means nothing: keep the manual order and re-read the board.
	if (!props.isManualSort) {
		await queryClient.invalidateQueries({queryKey: props.boardKey})
		return
	}
	const index = cell.findIndex(({id}) => id === task.id)
	const position = positionInCell(bucket.tasks, cell, index, changedColumn)
	if (position === null) return
	await updatePosition.mutateAsync({
		taskId: task.id,
		project_view_id: props.view.id!,
		position,
	})
}

async function saveDrop(e: SortableEvent) {
	const fromBucket = findBucket(e.from)
	const bucket = findBucket(e.to)
	const task = fromBucket?.tasks.find(({id}) => id === Number(e.item.dataset.taskId))
	if (!fromBucket || !bucket || !task) return
	const fromLane = Number(e.from.dataset.laneId)
	const toLane = Number(e.to.dataset.laneId)
	const cell = cells.value[cellKey(toLane, bucket.id)] ?? []
	const changedLane = fromLane !== toLane
	// A change of project makes the server forget the column and the position of the task.
	const changedColumn = bucket.id !== fromBucket.id || (changedLane && props.group === 'project')

	if (!changedColumn && !changedLane && e.oldIndex === e.newIndex) return

	const updated = changedLane ? await changeLane(task, fromLane, toLane) : task
	if (changedColumn) {
		const result = await moveTask.mutateAsync({
			project: props.projectId,
			view: props.view.id!,
			bucket: bucket.id,
			task: updated,
		})
		// A recurring task dropped on the done column goes back to the first one.
		if (result.bucket_id !== undefined && result.bucket_id !== bucket.id) return
	}
	await savePosition(updated, bucket, cell, changedColumn)
}

async function drop(e: SortableEvent & {originalEvent?: MouseEvent}) {
	const drag = currentDrag
	const {boardKey, projectId} = props
	isDragging.value = false
	dragExpandedLanes.value.clear()
	emit('drop')
	try {
		const {moved} = await handleTaskDropToProject(e, task => {
			// A moved task stays in a pseudo-project board (favorites, saved filters) until the board is re-read.
			if (projectId < 0) removeTaskFromBoard(queryClient, boardKey, task.id)
		})
		if (!moved) await saveDrop(e)
	} catch { /* Mutations report the error. */ } finally {
		if (drag === currentDrag) {
			dragCells.value = null
			emit('settled')
		}
	}
}

const newTaskCell = ref<string | null>(null)
const newTaskText = ref('')

function closeNewTask() {
	if (isCreating.value) return
	newTaskCell.value = null
	newTaskText.value = ''
}

async function createTask(lane: KanbanLane, bucket: BucketResponse) {
	const title = newTaskText.value.trim()
	if (title === '' || isCreating.value) return
	try {
		const task = await createNewTask({
			title,
			bucket_id: bucket.id,
			project_id: props.projectId,
		})
		newTaskText.value = ''
		// A priority typed in the title ("!4") wins over the one of the lane.
		if (props.group === 'priority' && !task.priority && lane.id > 0) {
			await updateTask.mutateAsync({
				id: task.id!,
				priority: lane.id,
			})
		}
		if (lane.label && !task.labels?.some(({id}) => id === lane.id)) {
			await addLabel.mutateAsync({
				taskId: task.id!,
				label: {
					...lane.label,
					id: lane.id,
				},
			})
		}
	} catch { /* Mutations report the error. */ }
	if (props.isBucketFull(bucket)) closeNewTask()
}

// The handle covers the card and blocks native scrolling, or a drag would be cancelled by it.
let lastTouch = {
	x: 0,
	y: 0,
}

function startTouchScroll({touches: [touch]}: TouchEvent) {
	lastTouch = {
		x: touch.clientX,
		y: touch.clientY,
	}
}

function touchScroll(e: TouchEvent) {
	if (isDragging.value) return
	const {clientX: x, clientY: y} = e.touches[0]
	;(e.target as HTMLElement).closest('.fork-lanes')?.scrollBy(lastTouch.x - x, lastTouch.y - y)
	lastTouch = {
		x,
		y,
	}
}
</script>

<style lang="scss" scoped>
.kanban.fork-lanes {
	overflow: auto;
	scroll-snap-type: none;
	padding-block-end: 1rem;
}

.fork-lanes__row {
	display: grid;
	grid-template-columns: var(--fork-lanes-columns);
	gap: var(--fork-lanes-gap);
}

.fork-lanes__header {
	position: sticky;
	inset-block-start: 0;
	z-index: 4;
	padding-block-end: .25rem;
	background: var(--fork-lanes-surface, var(--site-background));
}

.fork-lanes__column {
	display: flex;
	align-items: center;
	gap: .5rem;
	min-block-size: 2.75rem;
	padding-inline: .5rem .75rem;
	border-radius: 14px;
	background: var(--fork-bucket-background);

	&.is-collapsed {
		justify-content: center;
		padding-inline: 0;
	}
}

.fork-lanes__column-title {
	overflow: hidden;
	flex: 1;
	margin: 0;
	font-size: .95rem;
	font-weight: 600;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.fork-lanes__toggle {
	inline-size: 1.75rem;
	block-size: 1.75rem;
	color: var(--grey-600);
}

.fork-lanes__toggle svg,
.fork-lanes__lane-toggle svg {
	transition: transform $transition;

	&.is-folded {
		transform: rotate(-90deg);

		[dir="rtl"] & {
			transform: rotate(90deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		transition: none;
	}
}

.fork-lanes__count {
	padding: .05rem .5rem;
	border-radius: 999px;
	background: var(--grey-200);
	color: var(--text-muted, var(--grey-600));
	font-size: .75rem;
	font-weight: 600;
	white-space: nowrap;

	&.is-max {
		color: var(--danger-text);
	}
}

.fork-lanes__lane-header {
	display: flex;
	margin: 0;
	padding-block: .5rem .375rem;
	font-size: .875rem;
}

.fork-lanes__lane-toggle {
	position: sticky;
	inset-inline-start: 0;
	display: inline-flex;
	align-items: center;
	gap: .5rem;
	padding: .125rem .5rem;
	border-radius: 8px;
	color: var(--text-strong);
	font-weight: 600;

	&:hover {
		background: var(--grey-200);
	}

	svg:first-child {
		color: var(--grey-600);
	}
}

.fork-lanes__cell {
	display: flex;
	flex-direction: column;
	min-inline-size: 0;
	border-radius: 14px;
	background: var(--fork-bucket-background);

	:deep(.tasks) {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-block-size: 2rem;
		padding-block: .25rem;
		margin: 0;
		list-style: none;
	}
}

.task-item {
	position: relative;
	padding: .25rem .5rem;
}

.handle {
	position: absolute;
	inset: 0;
	z-index: 1;
	opacity: 0;
	touch-action: none;
	-webkit-touch-callout: none;
	user-select: none;
}

// Sortable adds a card dragged into an empty cell after this one in the DOM.
.fork-lanes__new {
	order: 1;
}

.fork-lanes__add {
	inline-size: calc(100% - 1rem);
	margin: 0 .5rem;
	padding: .125rem;
	border-radius: 8px;
	color: var(--grey-500);
	font-size: .75rem;

	&:hover {
		background: var(--white);
		color: var(--text);
	}
}

.fork-lanes__new-task {
	inline-size: calc(100% - 1rem);
	margin: .25rem .5rem;
}

.fork-lanes__more {
	padding-block-start: .75rem;
}
</style>
