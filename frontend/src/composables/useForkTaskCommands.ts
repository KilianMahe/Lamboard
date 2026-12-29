import {computed, onBeforeUnmount, onMounted, shallowReactive, toValue, type MaybeRefOrGetter} from 'vue'
import {useI18n} from 'vue-i18n'
import {useRouter} from 'vue-router'

import type {Task} from '@/client/generated'
import {useCopyToClipboard} from '@/composables/useCopyToClipboard'
import {PRIORITIES} from '@/constants/priorities'
import {SHORTCUTS} from '@/constants/shortcuts'
import type {PaletteCommand} from '@/helpers/forkPalette'
import {parseDateOrNull} from '@/helpers/parseDateOrNull'
import {shortcutBindingToDisplay} from '@/helpers/shortcut'
import {buildDateShortcuts} from '@/helpers/time/dateShortcuts'
import {getDateWithTime} from '@/helpers/time/getDateWithTime'
import {success} from '@/message'

type Field = 'assignees' | 'labels' | 'priority' | 'dueDate' | 'reminders' | 'moveProject' | 'color' | 'timeTracking'

interface OpenTask {
	task: MaybeRefOrGetter<Task>
	/** The task is loaded and shown. */
	ready: MaybeRefOrGetter<boolean>
	canWrite: MaybeRefOrGetter<boolean>
	canTrackTime: MaybeRefOrGetter<boolean>
	openField: (field: Field) => void
	openAttachments: () => void
	openRelatedTasks: () => void
	toggleDone: () => unknown
	toggleFavorite: () => unknown
	toggleSubscription: (subscribed: boolean) => unknown
	setPriority: (priority: number) => unknown
	setDueDate: (date: Date | null) => unknown
	duplicate: () => unknown
	saveAsTemplate: () => unknown
	remove: () => unknown
}

// The task page can be behind a task opened in a modal: the last one opened is the one on screen.
const openTasks = shallowReactive<OpenTask[]>([])

/** Fork: lets the search palette act on the task shown by the calling component (ticket #82). */
export function useForkProvideTaskCommands(openTask: OpenTask) {
	onMounted(() => openTasks.push(openTask))
	onBeforeUnmount(() => {
		const index = openTasks.indexOf(openTask)
		if (index !== -1) openTasks.splice(index, 1)
	})
}

const PRIORITY_LABELS = [
	[PRIORITIES.UNSET, 'unset'],
	[PRIORITIES.LOW, 'low'],
	[PRIORITIES.MEDIUM, 'medium'],
	[PRIORITIES.HIGH, 'high'],
	[PRIORITIES.URGENT, 'urgent'],
	[PRIORITIES.DO_NOW, 'doNow'],
] as const

/** Fork: the commands for the task on screen, null when there is none. */
export function useForkTaskCommands() {
	const {t} = useI18n({useScope: 'global'})
	const router = useRouter()
	const copy = useCopyToClipboard()

	const current = computed(() => {
		const last = openTasks[openTasks.length - 1]
		return last && toValue(last.ready) ? last : null
	})

	async function copyLink(task: Task) {
		const {href} = router.resolve({
			name: 'task.detail',
			params: {id: task.id},
		})
		if (await copy(new URL(href, window.location.href).href)) {
			success({message: t('fork.palette.task.linkCopied')})
		}
	}

	function editCommands(open: OpenTask, task: Task): PaletteCommand[] {
		const keys = SHORTCUTS.taskDetail
		const commands: PaletteCommand[] = [
			{
				id: 'done',
				title: task.done ? t('fork.palette.task.undone') : t('fork.palette.task.done'),
				icon: 'check-double',
				shortcut: shortcutBindingToDisplay(keys.done),
				run: open.toggleDone,
			},
			{
				id: 'assignees',
				title: t('fork.palette.task.assignees'),
				icon: 'users',
				shortcut: shortcutBindingToDisplay(keys.assignees),
				run: () => open.openField('assignees'),
			},
			{
				id: 'labels',
				title: t('fork.palette.task.labels'),
				icon: 'tags',
				shortcut: shortcutBindingToDisplay(keys.labels),
				run: () => open.openField('labels'),
			},
			{
				id: 'priority',
				title: t('fork.palette.task.priority'),
				icon: 'exclamation-circle',
				shortcut: shortcutBindingToDisplay(keys.priority),
				run: () => open.openField('priority'),
			},
			{
				id: 'dueDate',
				title: t('fork.palette.task.dueDate'),
				icon: 'calendar',
				shortcut: shortcutBindingToDisplay(keys.dueDate),
				run: () => open.openField('dueDate'),
			},
			{
				id: 'reminders',
				title: t('fork.palette.task.reminders'),
				icon: ['far', 'clock'],
				shortcut: shortcutBindingToDisplay(keys.reminder),
				run: () => open.openField('reminders'),
			},
			{
				id: 'move',
				title: t('fork.palette.task.move'),
				icon: 'list',
				shortcut: shortcutBindingToDisplay(keys.moveProject),
				run: () => open.openField('moveProject'),
			},
			{
				id: 'relatedTasks',
				title: t('task.detail.actions.relatedTasks'),
				icon: 'sitemap',
				shortcut: shortcutBindingToDisplay(keys.relatedTasks),
				run: open.openRelatedTasks,
			},
			{
				id: 'attachments',
				title: t('task.detail.actions.attachments'),
				icon: 'paperclip',
				shortcut: shortcutBindingToDisplay(keys.attachments),
				run: open.openAttachments,
			},
			{
				id: 'color',
				title: t('fork.palette.task.color'),
				icon: 'fill-drip',
				shortcut: shortcutBindingToDisplay(keys.color),
				run: () => open.openField('color'),
			},
			{
				id: 'favorite',
				title: task.is_favorite ? t('task.detail.actions.unfavorite') : t('task.detail.actions.favorite'),
				icon: task.is_favorite ? 'star' : ['far', 'star'],
				shortcut: shortcutBindingToDisplay(keys.favorite),
				run: open.toggleFavorite,
			},
			{
				id: 'subscription',
				title: task.subscription ? t('fork.palette.task.unsubscribe') : t('fork.palette.task.subscribe'),
				icon: task.subscription ? ['far', 'bell-slash'] : 'bell',
				run: () => open.toggleSubscription(!task.subscription),
			},
		]
		if (toValue(open.canTrackTime)) {
			commands.push({
				id: 'timeTracking',
				title: t('task.detail.actions.timeTracking'),
				icon: ['far', 'clock'],
				run: () => open.openField('timeTracking'),
			})
		}
		commands.push({
			id: 'duplicate',
			title: t('fork.palette.task.duplicate'),
			icon: 'copy',
			run: open.duplicate,
		}, {
			id: 'saveAsTemplate',
			title: t('fork.templates.save'),
			icon: 'paste',
			run: open.saveAsTemplate,
		})
		return commands
	}

	// One step instead of opening the field: "priority high", "due tomorrow".
	function valueCommands(open: OpenTask, task: Task): PaletteCommand[] {
		const commands: PaletteCommand[] = [
			...buildDateShortcuts().map(({key, date}) => ({
				id: `dueDate.${key}`,
				title: t('fork.palette.task.dueDateTo', {date: t(`input.datepicker.${key}`)}),
				icon: 'calendar' as const,
				searchOnly: true,
				run: () => open.setDueDate(getDateWithTime(date)),
			})),
			...PRIORITY_LABELS.filter(([priority]) => priority !== (task.priority ?? PRIORITIES.UNSET)).map(([priority, label]) => ({
				id: `priority.${label}`,
				title: t('fork.palette.task.priorityTo', {priority: t(`task.priority.${label}`)}),
				icon: 'exclamation-circle' as const,
				searchOnly: true,
				run: () => open.setPriority(priority),
			})),
		]
		if (parseDateOrNull(task.due_date)) {
			commands.push({
				id: 'dueDate.remove',
				title: t('task.detail.removeDueDate'),
				icon: 'times',
				searchOnly: true,
				run: () => open.setDueDate(null),
			})
		}
		return commands
	}

	const commands = computed<PaletteCommand[]>(() => {
		const open = current.value
		if (!open) return []
		const task = toValue(open.task)
		const link: PaletteCommand = {
			id: 'copyLink',
			title: t('fork.palette.task.copyLink'),
			icon: 'link',
			run: () => copyLink(task),
		}
		const all = toValue(open.canWrite)
			? [
				...editCommands(open, task),
				link,
				...valueCommands(open, task),
				{
					id: 'delete',
					title: t('fork.palette.task.delete'),
					icon: 'trash-alt',
					shortcut: shortcutBindingToDisplay(SHORTCUTS.taskDetail.delete),
					danger: true,
					run: open.remove,
				} satisfies PaletteCommand,
			]
			: [link]
		return all.map(command => ({
			...command,
			afterClose: true,
		}))
	})

	return {
		commands,
		task: computed(() => current.value ? toValue(current.value.task) : null),
	}
}
