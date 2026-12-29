import type {IconProp} from '@fortawesome/fontawesome-svg-core'
import type {ShortcutDisplay} from '@/helpers/shortcut'

// Fork: commands of the search palette (ticket #82).
export interface PaletteCommand {
	id: string
	title: string
	icon: IconProp
	shortcut?: ShortcutDisplay
	/** Other words that find the command. */
	keywords?: string[]
	/** Left out until the user types something. */
	searchOnly?: boolean
	/** Never the one Enter runs from the search field. */
	danger?: boolean
	/** Runs once the palette is gone, for commands that move the focus. */
	afterClose?: boolean
	run: () => unknown
}

type Searchable = Pick<PaletteCommand, 'title'> & Partial<Pick<PaletteCommand, 'keywords' | 'searchOnly'>>

function words(text: string): string[] {
	return text
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter(word => word !== '')
}

function matches(searched: string[], candidates: string[]): boolean {
	return searched.every(word => candidates.some(candidate =>
		// Scripts such as Chinese or Japanese do not put spaces between words.
		/\p{Script=Latin}|\p{N}/u.test(word) ? candidate.startsWith(word) : candidate.includes(word)))
}

/** Every word of the query must start a word of the title or keywords; title matches come first. */
export function searchCommands<T extends Searchable>(commands: T[], query: string): T[] {
	if (query.trim() === '') return commands.filter(command => !command.searchOnly)

	const searched = words(query)
	if (searched.length === 0) return []

	const byTitle: T[] = []
	const byKeyword: T[] = []
	for (const command of commands) {
		const title = words(command.title)
		if (matches(searched, title)) {
			byTitle.push(command)
		} else if (matches(searched, [...title, ...(command.keywords ?? []).flatMap(words)])) {
			byKeyword.push(command)
		}
	}
	return [...byTitle, ...byKeyword]
}
