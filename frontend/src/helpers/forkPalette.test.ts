import {describe, expect, it} from 'vitest'
import {searchCommands} from './forkPalette'

const titles = (query: string, commands: Parameters<typeof searchCommands>[0]) =>
	searchCommands(commands, query).map(({title}) => title)

describe('searchCommands', () => {
	const commands = [
		{title: 'Paramètres généraux', keywords: ['Langue', 'Fuseau horaire']},
		{title: 'Modifier l’échéance'},
		{title: 'Échéance : Demain', searchOnly: true},
		{title: 'Langue des signes'},
	]

	it('leaves the search-only commands out until something is typed', () => {
		expect(titles('', commands)).not.toContain('Échéance : Demain')
		expect(titles('  ', commands)).toHaveLength(3)
		expect(titles('demain', commands)).toEqual(['Échéance : Demain'])
	})

	it('ignores accents, case and the order of the words', () => {
		expect(titles('ECHEANCE', commands)).toEqual(['Modifier l’échéance', 'Échéance : Demain'])
		expect(titles('demain eche', commands)).toEqual(['Échéance : Demain'])
	})

	it('only matches the start of a word', () => {
		expect(titles('ance', commands)).toEqual([])
	})

	it('puts title matches before keyword matches', () => {
		expect(titles('langue', commands)).toEqual(['Langue des signes', 'Paramètres généraux'])
	})

	it('needs every word', () => {
		expect(titles('fuseau gener', commands)).toEqual(['Paramètres généraux'])
		expect(titles('fuseau demain', commands)).toEqual([])
	})

	it('matches inside a word for scripts without spaces', () => {
		expect(titles('任务', [{title: '新建任务'}])).toEqual(['新建任务'])
	})

	it('finds nothing for punctuation alone', () => {
		expect(titles('+', commands)).toEqual([])
	})
})
