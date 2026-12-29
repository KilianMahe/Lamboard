import {describe, expect, it} from 'vitest'
import {dayFilter, dayLoad, estimateParts, parseEstimate, trackedMinutes} from './forkEstimate'

const at = (day: number, hours = 0, minutes = 0) => new Date(2026, 11, day, hours, minutes)

describe('parseEstimate', () => {
	it.each([
		['1h30', 90],
		['1 h 30 min', 90],
		['1h 05m', 65],
		['1:30', 90],
		['1,5h', 90],
		['0.25 h', 15],
		['2 heures', 120],
		['2 hours', 120],
		['45', 45],
		['45min', 45],
		['  ', 0],
		['0', 0],
	])('reads %j as %d minutes', (text, minutes) => {
		expect(parseEstimate(text)).toBe(minutes)
	})

	it.each(['abc', '1:75', '-5', '1.5', '30m2h', '1001h'])('refuses %j', text => {
		expect(parseEstimate(text)).toBeNull()
	})

	it('reads back what is displayed', () => {
		for (const [text, minutes] of [['2 h 30', 150], ['2h 30m', 150], ['4 h', 240], ['15 min', 15], ['1 h 05', 65]] as const) {
			expect(parseEstimate(text)).toBe(minutes)
		}
	})
})

describe('estimateParts', () => {
	it('leaves out what is zero and pads the minutes after hours', () => {
		expect(estimateParts(0)).toMatchObject({key: 'minutes', minutes: '0'})
		expect(estimateParts(45)).toMatchObject({key: 'minutes', minutes: '45'})
		expect(estimateParts(120)).toMatchObject({key: 'hours', hours: 2})
		expect(estimateParts(125)).toEqual({key: 'hoursMinutes', hours: 2, minutes: '05'})
	})
})

describe('dayLoad', () => {
	it('adds up the tasks of the day, done or not', () => {
		const load = dayLoad([
			{id: 1, due_date: at(28, 17)},
			{id: 2, start_date: at(28, 9), end_date: at(28, 10), done: true},
			{id: 3, due_date: at(28, 12)},
			{id: 4, due_date: at(29, 12)},
			{id: 5},
		], {1: 90, 2: 60, 4: 500, 5: 500}, at(28))
		expect(load).toEqual({
			tasks: 3,
			done: 1,
			minutes: 150,
			doneMinutes: 60,
			missing: 1,
		})
	})

	it('spreads a task over the days it covers', () => {
		const task = {id: 1, start_date: at(28, 9), end_date: at(31, 18)}
		expect(dayLoad([task], {1: 480}, at(28)).minutes).toBe(120)
		expect(dayLoad([task], {1: 480}, at(31)).minutes).toBe(120)
		expect(dayLoad([task], {1: 480}, at(27)).tasks).toBe(0)
	})
})

describe('trackedMinutes', () => {
	it('counts a running entry until now', () => {
		expect(trackedMinutes([
			{start_time: at(28, 9).toISOString(), end_time: at(28, 9, 30).toISOString()},
			{start_time: at(28, 10).toISOString(), end_time: null},
		], at(28, 10, 15))).toBe(45)
		expect(trackedMinutes([], at(28))).toBe(0)
	})
})

describe('dayFilter', () => {
	it('covers any date in the day and tasks running through it', () => {
		const filter = dayFilter(at(28, 15))
		expect(filter).toContain(`due_date >= '${at(28).toISOString()}' && due_date < '${at(29).toISOString()}'`)
		expect(filter).toContain(`start_date < '${at(28).toISOString()}' && end_date >= '${at(29).toISOString()}'`)
	})
})
