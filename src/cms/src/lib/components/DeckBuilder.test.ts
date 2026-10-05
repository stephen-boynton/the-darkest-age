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
				name: '',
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

	const cards = [
		{ id: 'attack', name: 'Attack', colour: 'red', actionCost: 1, synergyCost: 1, action: [{ kind: 'damage' as const, amount: 6 }] },
		{ id: 'defend', name: 'Defend', colour: 'blue', actionCost: 1, synergyCost: 1, action: [{ kind: 'defend' as const, amount: 5 }] },
	]
	const draft = (entries: { cardId: string; count: number }[] = []) => ({ id: '', idEdited: false, name: '', description: '', entries })

	it('shows each row\'s hand odds, states the hand size, and updates as cards are added', async () => {
		render(DeckBuilder, { props: { cards, draft: draft([{ cardId: 'attack', count: 1 }, { cardId: 'defend', count: 5 }]), onupdate: () => {} } })
		expect(screen.getByTestId('hand-size').textContent).toContain('4-card hand')
		expect(screen.getByTestId('odds-attack').textContent).toContain('67%')
		fireEvent.click(screen.getByTestId('pool-card-defend'))
		await tick()
		expect(screen.getByTestId('odds-attack').textContent).toContain('57%')
	})

	it('shows 100% for every card in a deck of 4 or fewer', () => {
		render(DeckBuilder, { props: { cards, draft: draft([{ cardId: 'attack', count: 2 }, { cardId: 'defend', count: 2 }]), onupdate: () => {} } })
		expect(screen.getByTestId('odds-attack').textContent).toContain('100%')
		expect(screen.getByTestId('odds-defend').textContent).toContain('100%')
	})

	it('shows the card stat panel on pointer enter and hides it on leave', async () => {
		render(DeckBuilder, { props: { cards, draft: draft(), onupdate: () => {} } })
		const tile = screen.getByTestId('pool-card-attack').parentElement!
		expect(screen.queryByTestId('card-hover')).toBeNull()
		await fireEvent.pointerEnter(tile)
		expect(screen.getByTestId('card-hover').textContent).toContain('damage 6')
		await fireEvent.pointerLeave(tile)
		expect(screen.queryByTestId('card-hover')).toBeNull()
	})

	it('hides the stat panel on scroll', async () => {
		render(DeckBuilder, { props: { cards, draft: draft(), onupdate: () => {} } })
		await fireEvent.pointerEnter(screen.getByTestId('pool-card-attack').parentElement!)
		await fireEvent.scroll(window)
		expect(screen.queryByTestId('card-hover')).toBeNull()
	})

	it('shows the stat panel on a composition row', async () => {
		render(DeckBuilder, { props: { cards, draft: draft([{ cardId: 'defend', count: 1 }]), onupdate: () => {} } })
		await fireEvent.pointerEnter(screen.getByTestId('count-defend').closest('li')!)
		expect(screen.getByTestId('card-hover').textContent).toContain('defend 5')
	})

	it('edit links open the card in a new tab without adding a copy', async () => {
		render(DeckBuilder, { props: { cards, draft: draft([{ cardId: 'attack', count: 1 }]), onupdate: () => {} } })
		const links = screen.getAllByTestId('edit-card-attack')
		expect(links).toHaveLength(2) // pool + composition row
		for (const link of links) {
			expect(link.getAttribute('href')).toBe('?card=attack')
			expect(link.getAttribute('target')).toBe('_blank')
		}
		fireEvent.click(links[0])
		await tick()
		expect(screen.getByTestId('count-attack').textContent).toBe('×1')
	})
})
