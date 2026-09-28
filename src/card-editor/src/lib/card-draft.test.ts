import { describe, expect, it } from 'vitest'
import {
	addActionEffect,
	blankCard,
	canonicalCardToDraft,
	draftToCanonicalCard,
	moveActionEffect,
	removeActionEffect,
	validateDraft,
} from './card-draft'
import type { CanonicalCard } from './canonical-card'
import type { CardDraft, ConditionDraft, EffectDraft } from './card-draft'

/** The plain effect at `index` in the draft's Action list. */
function effectAt(draft: CardDraft, index: number): EffectDraft {
	const item = draft.action.effects[index]
	if (item?.kind !== 'effect') throw new Error(`action.effects[${index}] is not a plain effect`)
	return item
}

/** A valid Synergy-only draft: fallback attack 10, combo attack_all 8. */
function gatedDraft() {
	const draft = blankCard()
	draft.name = 'Fireball'
	draft.id = 'fireball'
	draft.actionEnabled = false
	draft.synergyEnabled = true
	draft.synergy = { ...draft.synergy, effectType: 'attack', params: { damage: 10 }, comboEnabled: true, comboEffectType: 'attack_all', comboParams: { damage: 8 } }
	return draft
}

describe('blankCard', () => {
	it('starts with Action mode enabled, cost 1, attack, red colour, empty name/id', () => {
		const draft = blankCard()
		expect(draft.actionEnabled).toBe(true)
		expect(draft.synergyEnabled).toBe(false)
		expect(draft.action.cost).toBe(1)
		expect(effectAt(draft, 0).effectType).toBe('attack')
		expect(effectAt(draft, 0).params.damage).toBe(1)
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
		expect(effectAt(draft, 0).params.damage).toBe(6)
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
		expect(effectAt(draft, 0).effectType).toBe('apply_status')
		expect(effectAt(draft, 0).params.status_type).toBe('poison')
		expect(effectAt(draft, 0).params.duration).toBe(2)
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
		expect(effectAt(draft, 0).params.magnitude).toBe(-2)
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
		expect(effectAt(draft, 0).effectType).toBe('shield_team')
		const { card: out } = draftToCanonicalCard(draft)
		expect(out).toEqual(card)
	})

	it('preserves a defend-other action', () => {
		const card: CanonicalCard = {
			id: 'interpose',
			name: 'Interpose',
			colour: 'blue',
			actionCost: 1,
			synergyCost: 1,
			action: [{ kind: 'defendOther', amount: 6 }],
		}
		const draft = canonicalCardToDraft(card)
		expect(effectAt(draft, 0).effectType).toBe('defend_other')
		expect(effectAt(draft, 0).params).toEqual({ block: 6 })
		const { card: out } = draftToCanonicalCard(draft)
		expect(out).toEqual(card)
	})
})

describe('Synergy conditions, fallback and combo round-trip', () => {
	const fireball: CanonicalCard = {
		id: 'fireball',
		name: 'Fireball',
		colour: 'red',
		actionCost: 1,
		synergyCost: 2,
		synergy: {
			conditions: [{ type: 'selfHpBelow', threshold: 0.5 }],
			fallback: [{ kind: 'damage', amount: 10 }],
			effect: { kind: 'damageAll', amount: 8 },
			expiresAfterTurn: 1,
		},
	}

	it('loads conditions, fallback and combo effect into the draft', () => {
		const draft = canonicalCardToDraft(fireball)
		expect(draft.synergyEnabled).toBe(true)
		expect(draft.actionEnabled).toBe(false)
		expect(draft.synergy.conditions).toEqual([{ type: 'self_hp_below', threshold: 0.5 }])
		expect(draft.synergyFallbackEnabled).toBe(true)
		expect(draft.synergy.effectType).toBe('attack')
		expect(draft.synergy.params.damage).toBe(10)
		expect(draft.synergy.comboEnabled).toBe(true)
		expect(draft.synergy.comboEffectType).toBe('attack_all')
		expect(draft.synergy.comboParams.damage).toBe(8)
	})

	it('is lossless for conditions, fallback and combo effect', () => {
		const sharpshot: CanonicalCard = {
			...fireball,
			id: 'sharpshot',
			name: 'Sharpshot',
			synergyCost: 1,
			synergy: {
				conditions: [{ type: 'didNotDefendLastTurn' }, { type: 'selfHpBelow', threshold: 1 }],
				fallback: [{ kind: 'poison', amount: 2, duration: 3 }],
				effect: { kind: 'damage', amount: 6 },
				expiresAfterTurn: 2,
			},
		}
		for (const card of [fireball, sharpshot]) {
			const { card: out, errors } = draftToCanonicalCard(canonicalCardToDraft(card))
			expect(errors).toEqual([])
			expect(out).toEqual(card)
			expect(validateDraft(canonicalCardToDraft(card))).toEqual([])
		}
	})

	it('keeps a Synergy card with no fallback and no conditions as it was', () => {
		const ember: CanonicalCard = {
			id: 'ember',
			name: 'Ember',
			colour: 'red',
			actionCost: 1,
			synergyCost: 1,
			synergy: { effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 },
		}
		const draft = canonicalCardToDraft(ember)
		expect(draft.synergyFallbackEnabled).toBe(false)
		expect(draftToCanonicalCard(draft).card).toEqual(ember)
	})

	it('converts attack_all to damageAll in any effect slot', () => {
		const draft = gatedDraft()
		draft.synergy.effectType = 'attack_all'
		draft.synergy.params = { damage: 4 }
		expect(draftToCanonicalCard(draft).card.synergy).toMatchObject({ fallback: [{ kind: 'damageAll', amount: 4 }], effect: { kind: 'damageAll', amount: 8 } })
	})

	it('converts the editor condition types to the canonical kinds', () => {
		const draft = gatedDraft()
		draft.synergy.conditions = [{ type: 'did_not_defend_last_turn' }, { type: 'self_hp_below', threshold: 0.3 }]
		expect(draftToCanonicalCard(draft).card.synergy?.conditions).toEqual([{ type: 'didNotDefendLastTurn' }, { type: 'selfHpBelow', threshold: 0.3 }])
	})
})

describe('draftToCanonicalCard', () => {
	it('drops the action effect when Action mode is disabled', () => {
		const draft = blankCard()
		draft.actionEnabled = false
		draft.synergyEnabled = true
		draft.name = 'Song'
		draft.id = 'song'
		draft.synergy = { ...draft.synergy, cost: 2, effectType: 'heal_team', params: { health: 3 }, comboEnabled: true, comboEffectType: 'shield_team', comboParams: { block: 4 } }
		const { card } = draftToCanonicalCard(draft)
		expect('action' in card).toBe(false)
		expect(card.synergy).toEqual({ fallback: [{ kind: 'heal', amount: 3 }], effect: { kind: 'shieldTeam', amount: 4 }, expiresAfterTurn: 1 })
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
		effectAt(draft, 0).effectType = 'shield_team'
		effectAt(draft, 0).params = { block: 7 }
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
		effectAt(draft, 0).params.damage = 0
		const errors = validateDraft(draft)
		expect(errors).toContainEqual({
			field: 'action.effects[0].params.damage',
			message: expect.stringContaining('damage'),
		})
	})

	it('rejects unsupported effect types with an actionable message', () => {
		const draft = blankCard()
		draft.name = 'X'
		draft.id = 'x'
		effectAt(draft, 0).effectType = 'debuff_all'
		effectAt(draft, 0).params = { status_type: 'poison', magnitude: 1, duration: 1 }
		const errors = validateDraft(draft)
		expect(errors).toContainEqual({
			field: 'action.effects[0].effect_type',
			message: expect.stringMatching(/not supported by the canonical card contract/),
		})
	})

	it('rejects unsupported statuses naming the supported list', () => {
		const draft = blankCard()
		draft.name = 'X'
		draft.id = 'x'
		effectAt(draft, 0).effectType = 'apply_status'
		effectAt(draft, 0).params = { status_type: 'terrified', magnitude: 1, duration: 2 }
		const errors = validateDraft(draft)
		expect(errors).toContainEqual({
			field: 'action.effects[0].params.status_type',
			message: expect.stringMatching(/Supported statuses: poison, strength, frail/),
		})
	})

	it('maps each unsupported condition type to a "not supported yet" error on that condition', () => {
		for (const [i, condition] of [
			{ type: 'target_hp_below', threshold: 0.5 },
			{ type: 'self_has_status', status: 'poison' },
			{ type: 'ally_has_synergy_staged' },
		].entries()) {
			const draft = gatedDraft()
			draft.synergy.conditions = [{ type: 'self_hp_below', threshold: 0.5 }, condition as ConditionDraft]
			const errors = validateDraft(draft)
			expect(errors, `condition ${i}`).toContainEqual({
				field: 'synergy.conditions[1].type',
				message: expect.stringMatching(new RegExp(`${condition.type}.*not supported yet`)),
			})
			expect(errors.filter((e) => e.field.startsWith('synergy.conditions[0]'))).toEqual([])
		}
	})

	it('no longer rejects supported conditions wholesale', () => {
		const draft = gatedDraft()
		draft.synergy.conditions = [{ type: 'self_hp_below', threshold: 0.5 }, { type: 'did_not_defend_last_turn' }]
		expect(validateDraft(draft)).toEqual([])
	})

	it('rejects a self_hp_below threshold outside (0, 1] on its field', () => {
		for (const threshold of [0, -0.5, 1.5]) {
			const draft = gatedDraft()
			draft.synergy.conditions = [{ type: 'self_hp_below', threshold }]
			expect(validateDraft(draft), `threshold ${threshold}`).toContainEqual({
				field: 'synergy.conditions[0].params.threshold',
				message: expect.stringMatching(/threshold/),
			})
		}
	})

	it('requires a combo effect when Synergy is enabled', () => {
		const draft = gatedDraft()
		draft.synergy.comboEnabled = false
		expect(validateDraft(draft)).toContainEqual({
			field: 'synergy.combo',
			message: expect.stringMatching(/combo effect/i),
		})
	})

	it('maps combo effect param errors to the combo fields', () => {
		const draft = gatedDraft()
		draft.synergy.comboParams = { damage: 0 }
		expect(validateDraft(draft)).toContainEqual({
			field: 'synergy.combo.params.damage',
			message: expect.stringContaining('damage'),
		})
	})

	it('rejects a combo effect type the canonical contract cannot express on the combo field', () => {
		const draft = gatedDraft()
		draft.synergy.comboEffectType = 'debuff_all'
		draft.synergy.comboParams = { status_type: 'poison', magnitude: 1, duration: 1 }
		expect(validateDraft(draft)).toContainEqual({
			field: 'synergy.combo.effect_type',
			message: expect.stringMatching(/not supported by the canonical card contract/),
		})
	})

	it('rejects combo effects and conditions in Action mode', () => {
		const draft = blankCard()
		draft.name = 'X'
		draft.id = 'x'
		draft.action.comboEnabled = true
		draft.action.conditions = [{ type: 'did_not_defend_last_turn' }]
		const fields = validateDraft(draft).map((e) => e.field)
		expect(fields).toContain('action.combo')
		expect(fields).toContain('action.conditions')
	})

	it('rejects a card with both Action and Synergy enabled', () => {
		const draft = gatedDraft()
		draft.actionEnabled = true
		expect(validateDraft(draft)).toContainEqual({
			field: 'modes',
			message: expect.stringMatching(/Action or Synergy/),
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

describe('Action effect list (chance cards ticket 16)', () => {
	const bracing: CanonicalCard = {
		id: 'bracing_strike',
		name: 'Bracing Strike',
		colour: 'blue',
		actionCost: 2,
		synergyCost: 1,
		action: [{ kind: 'defend', amount: 3 }, { kind: 'damage', amount: 5 }, { kind: 'draw', amount: 1 }],
	}

	it('loads every canonical action effect into the list, in order', () => {
		const draft = canonicalCardToDraft(bracing)
		expect(draft.action.effects).toEqual([
			{ kind: 'effect', effectType: 'defend', params: { block: 3 } },
			{ kind: 'effect', effectType: 'attack', params: { damage: 5 } },
			{ kind: 'effect', effectType: 'draw', params: { amount: 1 } },
		])
	})

	it('saves the list in order and loads back to what was saved', () => {
		const draft = canonicalCardToDraft(bracing)
		expect(validateDraft(draft)).toEqual([])
		expect(draftToCanonicalCard(draft).card).toEqual(bracing)
	})

	it('adds a Deal 1 to the end, removes by index and reorders', () => {
		const draft = canonicalCardToDraft(bracing)
		addActionEffect(draft)
		expect(draft.action.effects.map((e) => e.kind === 'effect' && e.effectType)).toEqual(['defend', 'attack', 'draw', 'attack'])
		expect(effectAt(draft, 3).params).toEqual({ damage: 1 })
		removeActionEffect(draft, 1)
		expect(draft.action.effects.map((e) => e.kind === 'effect' && e.effectType)).toEqual(['defend', 'draw', 'attack'])
		moveActionEffect(draft, 2, 0)
		expect(draft.action.effects.map((e) => e.kind === 'effect' && e.effectType)).toEqual(['attack', 'defend', 'draw'])
		moveActionEffect(draft, 0, 3) // out of range: nothing moves
		expect(draftToCanonicalCard(draft).card.action).toEqual([{ kind: 'damage', amount: 1 }, { kind: 'defend', amount: 3 }, { kind: 'draw', amount: 1 }])
	})

	it('errors on an Action card with no effects', () => {
		const draft = canonicalCardToDraft(bracing)
		for (let i = 0; i < 3; i++) removeActionEffect(draft, 0)
		expect(validateDraft(draft)).toContainEqual({ field: 'action.effects', message: 'An Action card needs at least one effect' })
	})

	it('pins item errors to list-index paths', () => {
		const draft = canonicalCardToDraft(bracing)
		effectAt(draft, 1).params.damage = 0
		effectAt(draft, 2).params.amount = 0
		const errors = validateDraft(draft)
		expect(errors).toContainEqual({ field: 'action.effects[1].params.damage', message: expect.stringContaining('damage') })
		expect(errors).toContainEqual({ field: 'action.effects[2].params.amount', message: expect.stringContaining('amount') })
		expect(errors.filter((e) => e.field.startsWith('action.effects[0]'))).toEqual([])
	})
})

describe('loading never silently drops content (chance cards ticket 16)', () => {
	const twinFallback: CanonicalCard = {
		id: 'twin_ember',
		name: 'Twin Ember',
		colour: 'red',
		actionCost: 1,
		synergyCost: 1,
		synergy: { fallback: [{ kind: 'damage', amount: 3 }, { kind: 'draw', amount: 1 }], effect: { kind: 'damageAll', amount: 4 }, expiresAfterTurn: 1 },
	}

	it('holds a multi-effect Synergy fallback with an actionable error and saves it unchanged', () => {
		const draft = canonicalCardToDraft(twinFallback)
		expect(validateDraft(draft)).toEqual([
			{ field: 'synergy.fallback', message: expect.stringMatching(/2 effects.*Discard the loaded fallback/) },
		])
		expect(draftToCanonicalCard(draft).card).toEqual(twinFallback)
	})

	it('saves the fallback field once the held fallback is discarded', () => {
		const draft = canonicalCardToDraft(twinFallback)
		delete draft.synergy.heldFallback
		expect(validateDraft(draft)).toEqual([])
		expect(draftToCanonicalCard(draft).card.synergy?.fallback).toEqual([{ kind: 'damage', amount: 1 }])
	})

	it('keeps an action effect of a kind the editor cannot show, in place, with an error on its item', () => {
		const card = {
			id: 'odd',
			name: 'Odd',
			colour: 'red',
			actionCost: 1,
			synergyCost: 1,
			action: [{ kind: 'defend', amount: 2 }, { kind: 'mystery', amount: 1 }, { kind: 'damage', amount: 4 }],
		} as unknown as CanonicalCard
		const draft = canonicalCardToDraft(card)
		expect(draft.action.effects[1]).toEqual({ kind: 'unsupported', effect: { kind: 'mystery', amount: 1 } })
		expect(validateDraft(draft)).toEqual([{ field: 'action.effects[1]', message: expect.stringMatching(/"mystery".*Remove it/) }])
		expect(draftToCanonicalCard(draft).card).toEqual(card)
		removeActionEffect(draft, 1)
		expect(validateDraft(draft)).toEqual([])
	})

	it('holds a combo effect of a kind the editor cannot show, with an error on the combo', () => {
		const card = { ...twinFallback, synergy: { effect: { kind: 'mystery', amount: 1 }, expiresAfterTurn: 1 } } as unknown as CanonicalCard
		const draft = canonicalCardToDraft(card)
		expect(draft.synergyEnabled).toBe(true)
		expect(validateDraft(draft)).toEqual([{ field: 'synergy.combo', message: expect.stringMatching(/"mystery".*Discard/) }])
		expect(draftToCanonicalCard(draft).card).toEqual(card)
	})
})
