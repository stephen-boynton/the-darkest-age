import { describe, expect, it } from 'vitest'
import {
	blankCard,
	canonicalCardToDraft,
	draftToCanonicalCard,
	validateDraft,
} from './card-draft'
import type { CanonicalCard } from './canonical-card'

describe('blankCard', () => {
	it('starts with Action mode enabled, cost 1, attack, red colour, empty name/id', () => {
		const draft = blankCard()
		expect(draft.actionEnabled).toBe(true)
		expect(draft.synergyEnabled).toBe(false)
		expect(draft.action.cost).toBe(1)
		expect(draft.action.effectType).toBe('attack')
		expect(draft.action.params.damage).toBe(1)
		expect(draft.colour).toBe('red')
		expect(draft.name).toBe('')
		expect(draft.id).toBe('')
	})
})

describe('canonicalCardToDraft round-trips', () => {
	it('preserves an attack card with identity, colour, costs and art metadata', () => {
		const card: CanonicalCard = {
			id: 'attack',
			name: 'Attack',
			colour: 'red',
			actionCost: 1,
			synergyCost: 1,
			action: [{ kind: 'damage', amount: 6 }],
			art_family: 'Attack_Card',
			art_tier: 1,
		}
		const draft = canonicalCardToDraft(card)
		expect(draft.actionEnabled).toBe(true)
		expect(draft.synergyEnabled).toBe(false)
		expect(draft.colour).toBe('red')
		expect(draft.action.params.damage).toBe(6)
		expect(draft.action.cost).toBe(1)
		expect(draft.artFamily).toBe('Attack_Card')
		const { card: out } = draftToCanonicalCard(draft)
		expect(out).toEqual(card)
	})

	it('preserves a status card with exhaust', () => {
		const card: CanonicalCard = {
			id: 'poison_dart',
			name: 'Poison Dart',
			colour: 'green',
			actionCost: 1,
			synergyCost: 1,
			exhaust: true,
			action: [{ kind: 'poison', amount: 3, duration: 2 }],
		}
		const draft = canonicalCardToDraft(card)
		expect(draft.action.effectType).toBe('apply_status')
		expect(draft.action.params.status_type).toBe('poison')
		expect(draft.action.params.duration).toBe(2)
		expect(draft.exhaust).toBe(true)
		const { card: out } = draftToCanonicalCard(draft)
		expect(out).toEqual(card)
	})

	it('preserves negative magnitude (frail)', () => {
		const card: CanonicalCard = {
			id: 'terrify',
			name: 'Terrify',
			colour: 'blue',
			actionCost: 1,
			synergyCost: 1,
			action: [{ kind: 'frail', amount: -2, duration: 1 }],
		}
		const draft = canonicalCardToDraft(card)
		expect(draft.action.params.magnitude).toBe(-2)
		const { card: out } = draftToCanonicalCard(draft)
		expect(out).toEqual(card)
	})

	it('preserves a synergy block with both costs', () => {
		const card: CanonicalCard = {
			id: 'mend',
			name: 'Mend',
			colour: 'green',
			actionCost: 1,
			synergyCost: 2,
			synergy: { effect: { kind: 'heal', amount: 5 }, expiresAfterTurn: 1 },
		}
		const draft = canonicalCardToDraft(card)
		expect(draft.actionEnabled).toBe(false)
		expect(draft.synergyEnabled).toBe(true)
		expect(draft.synergy.cost).toBe(2)
		const { card: out } = draftToCanonicalCard(draft)
		expect(out).toEqual(card)
	})

	it('preserves expiresAfterTurn', () => {
		const card: CanonicalCard = {
			id: 'warding',
			name: 'Warding',
			colour: 'blue',
			actionCost: 1,
			synergyCost: 1,
			synergy: { effect: { kind: 'defend', amount: 2 }, expiresAfterTurn: 3 },
		}
		const draft = canonicalCardToDraft(card)
		expect(draft.synergyExpires).toBe(3)
		const { card: out } = draftToCanonicalCard(draft)
		expect(out.synergy).toEqual(card.synergy)
	})

	it('preserves a team shield action', () => {
		const card: CanonicalCard = {
			id: 'bulwark',
			name: 'Bulwark',
			colour: 'blue',
			actionCost: 2,
			synergyCost: 1,
			action: [{ kind: 'shieldTeam', amount: 4 }],
		}
		const draft = canonicalCardToDraft(card)
		expect(draft.action.effectType).toBe('shield_team')
		const { card: out } = draftToCanonicalCard(draft)
		expect(out).toEqual(card)
	})
})

describe('draftToCanonicalCard', () => {
	it('drops the action effect when Action mode is disabled', () => {
		const draft = blankCard()
		draft.actionEnabled = false
		draft.synergyEnabled = true
		draft.name = 'Song'
		draft.id = 'song'
		draft.synergy = { ...draft.synergy, cost: 2, effectType: 'heal_team', params: { health: 3 } }
		const { card } = draftToCanonicalCard(draft)
		expect('action' in card).toBe(false)
		expect(card.synergy).toEqual({ effect: { kind: 'heal', amount: 3 }, expiresAfterTurn: 1 })
		expect(card.actionCost).toBe(1)
		expect(card.synergyCost).toBe(2)
	})

	it('carries art metadata when a family is chosen and omits it otherwise', () => {
		const draft = blankCard()
		draft.name = 'X'
		draft.id = 'x'
		draft.artFamily = 'Fire_Card'
		draft.artTier = 3
		expect(draftToCanonicalCard(draft).card).toMatchObject({ art_family: 'Fire_Card', art_tier: 3 })
		draft.artFamily = ''
		expect('art_family' in draftToCanonicalCard(draft).card).toBe(false)
	})

	it('maps supported editor effect types to canonical effect kinds', () => {
		const draft = blankCard()
		draft.name = 'X'
		draft.id = 'x'
		draft.action.effectType = 'shield_team'
		draft.action.params = { block: 7 }
		expect(draftToCanonicalCard(draft).card.action).toEqual([{ kind: 'shieldTeam', amount: 7 }])
	})
})

describe('validateDraft (canonical contract)', () => {
	it('passes a valid default card', () => {
		const draft = blankCard()
		draft.name = 'Attack'
		draft.id = 'attack'
		expect(validateDraft(draft)).toEqual([])
	})

	it('flags missing name and id with field keys', () => {
		const draft = blankCard()
		const errors = validateDraft(draft)
		expect(errors.map((e) => e.field)).toContain('name')
		expect(errors.map((e) => e.field)).toContain('id')
	})

	it('rejects unsafe ids', () => {
		const draft = blankCard()
		draft.name = 'X'
		draft.id = '../evil'
		const errors = validateDraft(draft)
		expect(errors.some((e) => e.field === 'id')).toBe(true)
	})

	it('requires at least one mode', () => {
		const draft = blankCard()
		draft.actionEnabled = false
		draft.name = 'X'
		draft.id = 'x'
		const errors = validateDraft(draft)
		expect(errors.map((e) => e.field)).toContain('modes')
	})

	it('maps effect param errors to field keys', () => {
		const draft = blankCard()
		draft.name = 'X'
		draft.id = 'x'
		draft.action.params.damage = 0
		const errors = validateDraft(draft)
		expect(errors).toContainEqual({
			field: 'action.params.damage',
			message: expect.stringContaining('damage'),
		})
	})

	it('rejects unsupported effect types with an actionable message', () => {
		const draft = blankCard()
		draft.name = 'X'
		draft.id = 'x'
		draft.action.effectType = 'attack_all'
		const errors = validateDraft(draft)
		expect(errors).toContainEqual({
			field: 'action.effect_type',
			message: expect.stringMatching(/not supported by the canonical card contract/),
		})
	})

	it('rejects unsupported statuses naming the supported list', () => {
		const draft = blankCard()
		draft.name = 'X'
		draft.id = 'x'
		draft.action.effectType = 'apply_status'
		draft.action.params = { status_type: 'terrified', magnitude: 1, duration: 2 }
		const errors = validateDraft(draft)
		expect(errors).toContainEqual({
			field: 'action.params.status_type',
			message: expect.stringMatching(/Supported statuses: poison, strength, frail/),
		})
	})

	it('rejects conditions with an actionable message', () => {
		const draft = blankCard()
		draft.name = 'X'
		draft.id = 'x'
		draft.synergyEnabled = true
		draft.synergy.conditions = [{ type: 'self_hp_below', threshold: 0.5 }]
		const errors = validateDraft(draft)
		expect(errors).toContainEqual({
			field: 'synergy.conditions',
			message: expect.stringMatching(/Conditions are not supported/),
		})
	})

	it('rejects combo effects with an actionable message', () => {
		const draft = blankCard()
		draft.name = 'X'
		draft.id = 'x'
		draft.synergyEnabled = true
		draft.synergy.comboEnabled = true
		const errors = validateDraft(draft)
		expect(errors).toContainEqual({
			field: 'synergy.combo',
			message: expect.stringMatching(/Combo effects are not supported/),
		})
	})

	it('rejects unsupported colours', () => {
		const draft = blankCard()
		draft.name = 'X'
		draft.id = 'x'
		draft.colour = 'mauve'
		const errors = validateDraft(draft)
		expect(errors).toContainEqual({
			field: 'colour',
			message: expect.stringContaining('red, blue, green'),
		})
	})
})
