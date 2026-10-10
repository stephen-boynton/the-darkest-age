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
	tags: ['melee'],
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
		expect(screen.getByTestId('action-effects-error').textContent).toBe('A card needs at least one effect')
	})

	it('offers Draw as an effect type', () => {
		renderForm(bracing)
		const options = [...(screen.getByLabelText('Effect 3 type') as HTMLSelectElement).options].map((o) => o.value)
		expect(options).toContain('draw')
		expect(screen.getByLabelText('amount')).toHaveProperty('value', '1')
	})

	it('shows a held combo effect with its error, and discarding it restores the combo effect field', async () => {
		const held = { kind: 'warp', amount: 2 } as unknown as CanonicalCard['action'][number]
		const { draft } = renderForm({
			id: 'twin_ember',
			name: 'Twin Ember',
			colour: 'red',
			actionCost: 1,
			tags: ['fire'],
			action: [{ kind: 'damage', amount: 3 }],
			combo: { key: 'strike', effect: held, expiresAfterTurn: 1 },
		})
		expect(within(screen.getByTestId('held-combo')).getByText(/warp/)).toBeTruthy()
		expect(screen.queryByLabelText('Combo effect type')).toBeNull()
		expect(validateDraft(draft).map((e) => e.field)).toContain('combo.effect')
		await fireEvent.click(screen.getByRole('button', { name: 'Discard loaded combo effect' }))
		expect(screen.queryByTestId('held-combo')).toBeNull()
		expect(screen.getByLabelText('Combo effect type')).toBeTruthy()
		expect(validateDraft(draft)).toEqual([])
	})

	it('shows the combo section only while the card has a combo version, with a key from the closed list', async () => {
		const { draft } = renderForm(bracing)
		expect(screen.queryByTestId('combo-section')).toBeNull()
		await fireEvent.click(screen.getByLabelText(/Combo version/))
		await tick()
		expect(screen.getByTestId('combo-section')).toBeTruthy()
		expect([...(screen.getByLabelText('Combo key') as HTMLSelectElement).options].map((o) => o.value)).toEqual(['strike'])
		expect(draftToCanonicalCard(draft).card.combo).toEqual({ key: 'strike', effect: { kind: 'damage', amount: 1 }, expiresAfterTurn: 1 })
		await fireEvent.click(screen.getByLabelText(/Combo version/))
		await tick()
		expect(draftToCanonicalCard(draft).card).not.toHaveProperty('combo')
	})

	it('edits the combo version: effect, expiry and a staging condition', async () => {
		const { draft } = renderForm({ ...bracing, combo: { key: 'strike', effect: { kind: 'damageAll', amount: 4 }, expiresAfterTurn: 2 } })
		expect((screen.getByLabelText('Combo effect type') as HTMLSelectElement).value).toBe('attack_all')
		expect((screen.getByLabelText('Expires after turn') as HTMLInputElement).value).toBe('2')
		await fireEvent.click(screen.getByRole('button', { name: '+ Add condition' }))
		await tick()
		expect(draftToCanonicalCard(draft).card.combo).toEqual({
			key: 'strike', conditions: [{ type: 'selfHpBelow', threshold: 0.5 }], effect: { kind: 'damageAll', amount: 4 }, expiresAfterTurn: 2,
		})
	})
})

// Chance cards ticket 17: a designer authors a Roll in the form.
describe('CardForm Roll authoring', () => {
	const options = (label: string | RegExp) => [...(screen.getByLabelText(label) as HTMLSelectElement).options].map((o) => o.value)

	it('adds a Roll with die size, Hit number and odds, and offers Roll only while the card has none', async () => {
		const { draft } = renderForm({ ...bracing, action: [{ kind: 'defend', amount: 3 }] })
		expect(options('Effect 1 type')).toContain('roll')
		await fireEvent.click(screen.getByRole('button', { name: '+ Add Roll' }))
		expect(screen.queryByRole('button', { name: '+ Add Roll' })).toBeNull()
		expect(options('Effect 1 type')).not.toContain('roll')
		expect(options('Effect 1 type')).toContain('lose_hp')
		expect(options('Die size')).toEqual(['4', '6', '8', '10', '12', '20'])
		expect((screen.getByLabelText('Die size') as HTMLSelectElement).value).toBe('6')
		expect((screen.getByLabelText('Hit number') as HTMLInputElement).value).toBe('4')
		expect(screen.getByTestId('roll-odds').textContent).toBe('hits on 4+ · 50%')
		expect(options('Success 1 type')).not.toContain('roll')
		expect(options('Success 1 type')).toContain('lose_hp')
		expect(draftToCanonicalCard(draft).card.action).toEqual([
			{ kind: 'defend', amount: 3 },
			{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 6 }] },
		])
	})

	it('keeps the Hit number when the die shrinks and shows the error under it', async () => {
		const { draft } = renderForm({ ...bracing, action: [{ kind: 'roll', sides: 6, hitsOn: 5, success: [{ kind: 'damage', amount: 6 }] }] })
		await fireEvent.change(screen.getByLabelText('Die size'), { target: { value: '4' } })
		await tick()
		expect((screen.getByLabelText('Hit number') as HTMLInputElement).value).toBe('5')
		expect(screen.getByTestId('roll-hits-on-error').textContent).toBe('Hit number must be between 2 and 4')
		expect(draft.action.effects[0]).toMatchObject({ sides: 4, hitsOn: 5 })
	})

	it('ticks a failure branch, adds a backfire, and keeps it when unticked', async () => {
		const { draft } = renderForm({ ...bracing, action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 12 }] }] })
		await fireEvent.click(screen.getByLabelText('Failure branch (weaker effect or backfire)'))
		await tick()
		expect(screen.getByTestId('roll-failure-error').textContent).toBe('Add a failure effect or untick the failure branch')
		await fireEvent.click(screen.getByRole('button', { name: '+ Add failure effect' }))
		await fireEvent.change(screen.getByLabelText('Failure 1 type'), { target: { value: 'lose_hp' } })
		expect(draftToCanonicalCard(draft).card.action?.[0]).toEqual({
			kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 12 }], failure: [{ kind: 'loseHp', amount: 1 }],
		})
		await fireEvent.click(screen.getByLabelText('Failure branch (weaker effect or backfire)'))
		expect(screen.queryByLabelText('Failure 1 type')).toBeNull()
		expect(draftToCanonicalCard(draft).card.action?.[0]).not.toHaveProperty('failure')
		await fireEvent.click(screen.getByLabelText('Failure branch (weaker effect or backfire)'))
		expect((screen.getByLabelText('Failure 1 type') as HTMLSelectElement).value).toBe('lose_hp')
	})

	it('offers neither Roll nor Lose HP in the combo effect menu', () => {
		renderForm({
			id: 'ember', name: 'Ember', colour: 'red', actionCost: 1,
			action: [{ kind: 'damage', amount: 3 }],
			combo: { key: 'strike', effect: { kind: 'damageAll', amount: 4 }, expiresAfterTurn: 1 },
		})
		expect(options('Combo effect type')).not.toContain('lose_hp')
		expect(options('Combo effect type')).not.toContain('roll')
	})
})

// Damage types (ADR 0016): a designer ticks a card's tags in the form.
describe('CardForm tags', () => {
	const checkbox = (name: string) => within(screen.getByTestId('card-tags')).getByRole('checkbox', { name }) as HTMLInputElement

	it('groups the damage types under a Damage type heading, ticked as loaded', () => {
		renderForm(bracing)
		const group = within(screen.getByRole('group', { name: 'Damage type' }))
		expect(group.getAllByRole('checkbox').map((box) => (box as HTMLInputElement).name)).toEqual(['fire', 'melee', 'ranged'])
		expect(checkbox('melee').checked).toBe(true)
		expect(checkbox('fire').checked).toBe(false)
	})

	it('ticks and unticks tags into the saved card', async () => {
		const { draft } = renderForm(bracing)
		await fireEvent.click(checkbox('fire'))
		expect(draftToCanonicalCard(draft).card.tags).toEqual(['fire', 'melee'])
		await fireEvent.click(checkbox('melee'))
		expect(draftToCanonicalCard(draft).card.tags).toEqual(['fire'])
	})

	it('shows the derived damage tag read-only while the effects deal damage', async () => {
		renderForm(bracing)
		const derived = within(screen.getByTestId('card-tags')).getByRole('checkbox', { name: /damage \(from effects\)/ }) as HTMLInputElement
		expect(derived.checked).toBe(true)
		expect(derived.disabled).toBe(true)
		await fireEvent.click(screen.getByRole('button', { name: 'Remove effect 2' }))
		expect(within(screen.getByTestId('card-tags')).queryByRole('checkbox', { name: /damage \(from effects\)/ })).toBeNull()
	})

	it('shows the missing damage type error under the tags', async () => {
		renderForm(bracing)
		expect(screen.queryByTestId('tags-error')).toBeNull()
		await fireEvent.click(checkbox('melee'))
		await tick()
		expect(screen.getByTestId('tags-error').textContent).toBe('A card that deals damage needs a damage type: fire, melee or ranged')
	})
})

// Damage types (ADR 0016): a designer authors a Vulnerable effect in the form.
describe('CardForm Vulnerable effect', () => {
	const kindle: CanonicalCard = {
		id: 'kindle', name: 'Kindle', colour: 'red', actionCost: 1, tags: ['fire'],
		action: [{ kind: 'vulnerable', tag: 'fire', amount: 2, duration: 2 }],
	}
	const tagMenu = () => screen.getByLabelText('tag') as HTMLSelectElement
	const options = (label: string) => [...(screen.getByLabelText(label) as HTMLSelectElement).options].map((o) => o.value)

	it('shows a loaded vulnerable effect with a tag menu: damage types first, then All damage', () => {
		renderForm(kindle)
		expect(effectTypes()).toEqual(['vulnerable'])
		expect(tagMenu().value).toBe('fire')
		expect([...tagMenu().options].map((o) => [o.value, o.text])).toEqual([['fire', 'fire'], ['melee', 'melee'], ['ranged', 'ranged'], ['damage', 'All damage']])
		expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('2')
		expect((screen.getByLabelText('duration') as HTMLInputElement).value).toBe('2')
	})

	it('saves the picked tag, and shows a bad amount under its field', async () => {
		const { draft } = renderForm(kindle)
		await fireEvent.change(tagMenu(), { target: { value: 'damage' } })
		expect(draftToCanonicalCard(draft).card.action).toEqual([{ kind: 'vulnerable', tag: 'damage', amount: 2, duration: 2 }])
		await fireEvent.input(screen.getByLabelText('amount'), { target: { value: '0' } })
		await tick()
		expect(within(screen.getByLabelText('amount').parentElement!).getByText("'amount' must be positive")).toBeTruthy()
	})

	it('is offered in the action, Roll branch and combo effect menus', () => {
		renderForm({
			...kindle,
			action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 3 }] }],
			combo: { key: 'strike', effect: { kind: 'damage', amount: 4 }, expiresAfterTurn: 1 },
		})
		expect(options('Effect 1 type')).toContain('vulnerable')
		expect(options('Success 1 type')).toContain('vulnerable')
		expect(options('Combo effect type')).toContain('vulnerable')
	})
})
