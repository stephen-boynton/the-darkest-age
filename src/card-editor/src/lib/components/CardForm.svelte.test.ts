// CardForm component tests for the Action effect list (chance cards ticket
// 16): the designer adds, removes and reorders effects, and loaded content the
// draft can't hold shows with a way to deal with it. `.svelte.test.ts` so the
// draft can be a $state proxy, as App binds it.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { tick } from 'svelte'
import CardForm from './CardForm.svelte'
import { canonicalCardToDraft, draftToCanonicalCard, validateDraft } from '../card-draft'
import type { CanonicalCard } from '../canonical-card'

afterEach(cleanup)

const bracing: CanonicalCard = {
	id: 'bracing_strike',
	name: 'Bracing Strike',
	colour: 'blue',
	actionCost: 2,
	synergyCost: 1,
	action: [{ kind: 'defend', amount: 3 }, { kind: 'damage', amount: 5 }, { kind: 'draw', amount: 1 }],
}

/** Renders the form over a reactive draft, re-validating like App does. */
function renderForm(card: CanonicalCard) {
	const draft = $state(canonicalCardToDraft(card))
	const view = render(CardForm, { props: { draft, get errors() { return validateDraft(draft) } } })
	return { draft, view }
}

const effectTypes = () =>
	screen.getAllByTestId(/^action-effect-\d+$/).map((item) => (within(item).getByLabelText(/Effect \d+ type/) as HTMLSelectElement).value)

describe('CardForm Action effect list', () => {
	it('shows every loaded action effect in order', () => {
		renderForm(bracing)
		expect(effectTypes()).toEqual(['defend', 'attack', 'draw'])
	})

	it('adds, removes and reorders effects, and saves them in the new order', async () => {
		const { draft } = renderForm(bracing)
		await fireEvent.click(screen.getByRole('button', { name: '+ Add effect' }))
		expect(effectTypes()).toEqual(['defend', 'attack', 'draw', 'attack'])
		await fireEvent.click(screen.getByRole('button', { name: 'Remove effect 2' }))
		expect(effectTypes()).toEqual(['defend', 'draw', 'attack'])
		await fireEvent.click(screen.getByRole('button', { name: 'Move effect 2 up' }))
		await fireEvent.click(screen.getByRole('button', { name: 'Move effect 2 down' }))
		expect(effectTypes()).toEqual(['draw', 'attack', 'defend'])
		expect(draftToCanonicalCard(draft).card.action).toEqual([{ kind: 'draw', amount: 1 }, { kind: 'damage', amount: 1 }, { kind: 'defend', amount: 3 }])
	})

	it('shows the no-effects error once the last effect is removed', async () => {
		renderForm({ ...bracing, action: [{ kind: 'damage', amount: 5 }] })
		await fireEvent.click(screen.getByRole('button', { name: 'Remove effect 1' }))
		await tick()
		expect(screen.getByTestId('action-effects-error').textContent).toBe('An Action card needs at least one effect')
	})

	it('offers Draw as an effect type', () => {
		renderForm(bracing)
		const options = [...(screen.getByLabelText('Effect 3 type') as HTMLSelectElement).options].map((o) => o.value)
		expect(options).toContain('draw')
		expect(screen.getByLabelText('amount')).toHaveProperty('value', '1')
	})

	it('shows a held multi-effect fallback with its error, and discarding it restores the fallback field', async () => {
		const { draft } = renderForm({
			id: 'twin_ember',
			name: 'Twin Ember',
			colour: 'red',
			actionCost: 1,
			synergyCost: 1,
			synergy: { fallback: [{ kind: 'damage', amount: 3 }, { kind: 'draw', amount: 1 }], effect: { kind: 'damageAll', amount: 4 }, expiresAfterTurn: 1 },
		})
		expect(within(screen.getByTestId('held-fallback')).getByText(/2 effects/)).toBeTruthy()
		expect(screen.queryByLabelText('Fallback effect type')).toBeNull()
		await fireEvent.click(screen.getByRole('button', { name: 'Discard loaded fallback' }))
		expect(screen.queryByTestId('held-fallback')).toBeNull()
		expect(screen.getByLabelText('Fallback effect type')).toBeTruthy()
		expect(validateDraft(draft)).toEqual([])
	})
})
