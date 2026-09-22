// @vitest-environment jsdom
// Representative DeckBuilder component test: clicking a pool card adds one
// copy; clicking again increments the count (per ticket 07).
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte'
import { describe, expect, it, afterEach } from 'vitest'
import { tick } from 'svelte'
import DeckBuilder from './DeckBuilder.svelte'

afterEach(cleanup)

describe('DeckBuilder', () => {
	it('clicking a pool card increments its deck count', async () => {
		render(DeckBuilder, {
			props: {
				cards: [{ id: 'attack', name: 'Attack', colour: 'red', actionCost: 1, synergyCost: 1, art_family: 'Attack_Card', art_tier: 1 }],
				draft: {
				id: '',
				idEdited: false,
				displayName: '',
				deckType: 'player',
				description: '',
					entries: [],
				},
				onupdate: () => {},
			},
		})
		const add = screen.getByTitle('Add Attack to deck')
		expect(screen.queryByTestId('count-attack')).toBeNull()
		fireEvent.click(add)
		await tick()
		expect(screen.getByTestId('count-attack').textContent).toBe('×1')
		fireEvent.click(add)
		await tick()
		expect(screen.getByTestId('count-attack').textContent).toBe('×2')
	})
})
