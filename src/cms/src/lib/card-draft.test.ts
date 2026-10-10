import { describe, expect, it } from 'vitest'
import {
	addActionEffect,
	actionItemTypeOptions,
	addActionRoll,
	BRANCH_EFFECT_TYPES,
	blankCard,
	canAddRoll,
	rollOddsHint,
	setActionItemType,
	COMBO_EFFECT_TYPES,
	COMBO_KEY_OPTIONS,
	canonicalCardToDraft,
	draftToCanonicalCard,
	moveActionEffect,
	removeActionEffect,
	validateDraft,
	DAMAGE_TYPE_OPTIONS,
	derivedTags,
	setTag,
	VULNERABLE_TAG_OPTIONS,
} from './card-draft'
import type { CanonicalCard, CanonicalRoll } from './canonical-card'
import type { CardDraft, ConditionDraft, EffectDraft, RollDraft } from './card-draft'

/** The plain effect at `index` in the draft's Action list. */
function effectAt(draft: CardDraft, index: number): EffectDraft {
	const item = draft.action.effects[index]
	if (item?.kind !== 'effect') throw new Error(`action.effects[${index}] is not a plain effect`)
	return item
}

/** The Roll at `index` in the draft's Action list. */
function rollAt(draft: CardDraft, index: number): RollDraft {
	const item = draft.action.effects[index]
	if (item?.kind !== 'roll') throw new Error(`action.effects[${index}] is not a Roll`)
	return item
}

/** A valid draft with a combo version: action attack 10, combo attack_all 8. */
function gatedDraft() {
	const draft = blankCard()
	draft.name = 'Fireball'
	draft.id = 'fireball'
	effectAt(draft, 0).params = { damage: 10 }
	draft.comboEnabled = true
	draft.combo = { ...draft.combo, effectType: 'attack_all', params: { damage: 8 } }
	return draft
}

describe('blankCard', () => {
	it('starts with cost 1, a melee attack effect, no combo version, red colour, empty name/id', () => {
		const draft = blankCard()
		expect(draft.comboEnabled).toBe(false)
		expect(draft.cost).toBe(1)
		expect(effectAt(draft, 0).effectType).toBe('attack')
		expect(effectAt(draft, 0).params.damage).toBe(1)
		expect(draft.tags).toEqual(['melee'])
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
			action: [{ kind: 'damage', amount: 6 }],
			art_family: 'Attack_Card',
			art_tier: 1,
		}
		const draft = canonicalCardToDraft(card)
		expect(draft.comboEnabled).toBe(false)
		expect(draft.colour).toBe('red')
		expect(effectAt(draft, 0).params.damage).toBe(6)
		expect(draft.cost).toBe(1)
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
			action: [{ kind: 'frail', amount: -2, duration: 1 }],
		}
		const draft = canonicalCardToDraft(card)
		expect(effectAt(draft, 0).params.magnitude).toBe(-2)
		const { card: out } = draftToCanonicalCard(draft)
		expect(out).toEqual(card)
	})

	it('preserves a combo version beside the action', () => {
		const card: CanonicalCard = {
			id: 'mend',
			name: 'Mend',
			colour: 'green',
			actionCost: 1,
			action: [{ kind: 'heal', amount: 2 }],
			combo: { key: 'strike', effect: { kind: 'heal', amount: 5 }, expiresAfterTurn: 1 },
		}
		const draft = canonicalCardToDraft(card)
		expect(draft.comboEnabled).toBe(true)
		expect(draft.combo.key).toBe('strike')
		expect(draft.cost).toBe(1)
		const { card: out } = draftToCanonicalCard(draft)
		expect(out).toEqual(card)
	})

	it('preserves expiresAfterTurn', () => {
		const card: CanonicalCard = {
			id: 'warding',
			name: 'Warding',
			colour: 'blue',
			actionCost: 1,
			action: [{ kind: 'defend', amount: 1 }],
			combo: { key: 'strike', effect: { kind: 'defend', amount: 2 }, expiresAfterTurn: 3 },
		}
		const draft = canonicalCardToDraft(card)
		expect(draft.combo.expires).toBe(3)
		const { card: out } = draftToCanonicalCard(draft)
		expect(out.combo).toEqual(card.combo)
	})

	it('preserves a team shield action', () => {
		const card: CanonicalCard = {
			id: 'bulwark',
			name: 'Bulwark',
			colour: 'blue',
			actionCost: 2,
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
			action: [{ kind: 'defendOther', amount: 6 }],
		}
		const draft = canonicalCardToDraft(card)
		expect(effectAt(draft, 0).effectType).toBe('defend_other')
		expect(effectAt(draft, 0).params).toEqual({ block: 6 })
		const { card: out } = draftToCanonicalCard(draft)
		expect(out).toEqual(card)
	})
})

describe('Combo key, conditions and effect round-trip', () => {
	const fireball: CanonicalCard = {
		id: 'fireball',
		name: 'Fireball',
		colour: 'red',
		actionCost: 1,
		tags: ['fire'],
		action: [{ kind: 'damage', amount: 10 }],
		combo: {
			key: 'strike',
			conditions: [{ type: 'selfHpBelow', threshold: 0.5 }],
			effect: { kind: 'damageAll', amount: 8 },
			expiresAfterTurn: 1,
		},
	}

	it('loads the combo key, conditions and effect into the draft', () => {
		const draft = canonicalCardToDraft(fireball)
		expect(draft.comboEnabled).toBe(true)
		expect(draft.combo.key).toBe('strike')
		expect(draft.combo.conditions).toEqual([{ type: 'self_hp_below', threshold: 0.5 }])
		expect(effectAt(draft, 0).effectType).toBe('attack')
		expect(effectAt(draft, 0).params.damage).toBe(10)
		expect(draft.combo.effectType).toBe('attack_all')
		expect(draft.combo.params.damage).toBe(8)
	})

	it('is lossless for key, conditions, action and combo effect', () => {
		const sharpshot: CanonicalCard = {
			...fireball,
			id: 'sharpshot',
			name: 'Sharpshot',
			action: [{ kind: 'poison', amount: 2, duration: 3 }],
			combo: {
				key: 'strike',
				conditions: [{ type: 'didNotDefendLastTurn' }, { type: 'selfHpBelow', threshold: 1 }],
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

	it('keeps a combo card with no conditions as it was', () => {
		const ember: CanonicalCard = {
			id: 'ember',
			name: 'Ember',
			colour: 'red',
			actionCost: 1,
			tags: ['melee'],
			action: [{ kind: 'damage', amount: 2 }],
			combo: { key: 'strike', effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 },
		}
		expect(draftToCanonicalCard(canonicalCardToDraft(ember)).card).toEqual(ember)
	})

	it('converts attack_all to damageAll in the action and the combo effect', () => {
		const draft = gatedDraft()
		effectAt(draft, 0).effectType = 'attack_all'
		effectAt(draft, 0).params = { damage: 4 }
		const { card } = draftToCanonicalCard(draft)
		expect(card.action).toEqual([{ kind: 'damageAll', amount: 4 }])
		expect(card.combo).toMatchObject({ effect: { kind: 'damageAll', amount: 8 } })
	})

	it('converts the editor condition types to the canonical kinds', () => {
		const draft = gatedDraft()
		draft.combo.conditions = [{ type: 'did_not_defend_last_turn' }, { type: 'self_hp_below', threshold: 0.3 }]
		expect(draftToCanonicalCard(draft).card.combo?.conditions).toEqual([{ type: 'didNotDefendLastTurn' }, { type: 'selfHpBelow', threshold: 0.3 }])
	})

	it('writes no combo while the combo version is switched off, and keeps what was authored for switching back on', () => {
		const draft = canonicalCardToDraft(fireball)
		draft.comboEnabled = false
		expect('combo' in draftToCanonicalCard(draft).card).toBe(false)
		expect(validateDraft(draft)).toEqual([])
		draft.comboEnabled = true
		expect(draftToCanonicalCard(draft).card).toEqual(fireball)
	})
})

describe('draftToCanonicalCard', () => {
	it('writes one cost and always the action effects', () => {
		const draft = blankCard()
		draft.name = 'Song'
		draft.id = 'song'
		draft.cost = 2
		const { card } = draftToCanonicalCard(draft)
		expect(card).toMatchObject({ actionCost: 2, action: [{ kind: 'damage', amount: 1 }] })
		expect('synergyCost' in card).toBe(false)
		expect('combo' in card).toBe(false)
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

	it('requires at least one effect', () => {
		const draft = blankCard()
		draft.name = 'X'
		draft.id = 'x'
		removeActionEffect(draft, 0)
		expect(validateDraft(draft)).toContainEqual({ field: 'action.effects', message: 'A card needs at least one effect' })
	})

	it('checks the cost on its own field', () => {
		const draft = blankCard()
		draft.name = 'X'
		draft.id = 'x'
		draft.cost = -1
		expect(validateDraft(draft)).toContainEqual({ field: 'cost', message: 'cost must be non-negative' })
		draft.cost = 1.5
		expect(validateDraft(draft)).toContainEqual({ field: 'cost', message: 'cost must be an integer' })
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
			draft.combo.conditions = [{ type: 'self_hp_below', threshold: 0.5 }, condition as ConditionDraft]
			const errors = validateDraft(draft)
			expect(errors, `condition ${i}`).toContainEqual({
				field: 'combo.conditions[1].type',
				message: expect.stringMatching(new RegExp(`${condition.type}.*not supported yet`)),
			})
			expect(errors.filter((e) => e.field.startsWith('combo.conditions[0]'))).toEqual([])
		}
	})

	it('no longer rejects supported conditions wholesale', () => {
		const draft = gatedDraft()
		draft.combo.conditions = [{ type: 'self_hp_below', threshold: 0.5 }, { type: 'did_not_defend_last_turn' }]
		expect(validateDraft(draft)).toEqual([])
	})

	it('rejects a self_hp_below threshold outside (0, 1] on its field', () => {
		for (const threshold of [0, -0.5, 1.5]) {
			const draft = gatedDraft()
			draft.combo.conditions = [{ type: 'self_hp_below', threshold }]
			expect(validateDraft(draft), `threshold ${threshold}`).toContainEqual({
				field: 'combo.conditions[0].params.threshold',
				message: expect.stringMatching(/threshold/),
			})
		}
	})

	it('maps combo effect param errors to the combo fields', () => {
		const draft = gatedDraft()
		draft.combo.params = { damage: 0 }
		expect(validateDraft(draft)).toContainEqual({
			field: 'combo.params.damage',
			message: expect.stringContaining('damage'),
		})
	})

	it('rejects a combo effect type the canonical contract cannot express on the combo field', () => {
		const draft = gatedDraft()
		draft.combo.effectType = 'debuff_all'
		draft.combo.params = { status_type: 'poison', magnitude: 1, duration: 1 }
		expect(validateDraft(draft)).toContainEqual({
			field: 'combo.effect_type',
			message: expect.stringMatching(/not supported by the canonical card contract/),
		})
	})

	it('rejects a combo key outside the closed list on its field', () => {
		const draft = gatedDraft()
		draft.combo.key = 'red'
		expect(validateDraft(draft)).toContainEqual({ field: 'combo.key', message: expect.stringContaining(COMBO_KEY_OPTIONS.join(', ')) })
	})

	it('rejects an expiry that is not a whole number of rounds, 0 or more', () => {
		for (const expires of [-1, 1.5]) {
			const draft = gatedDraft()
			draft.combo.expires = expires
			expect(validateDraft(draft).map((e) => e.field), `expires ${expires}`).toContain('combo.expires')
		}
	})

	it('ignores a broken combo while the combo version is switched off', () => {
		const draft = gatedDraft()
		draft.combo.key = 'red'
		draft.comboEnabled = false
		expect(validateDraft(draft)).toEqual([])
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
		tags: ['melee'],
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
		expect(validateDraft(draft)).toContainEqual({ field: 'action.effects', message: 'A card needs at least one effect' })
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
	it('keeps an action effect of a kind the editor cannot show, in place, with an error on its item', () => {
		const card = {
			id: 'odd',
			name: 'Odd',
			colour: 'red',
			actionCost: 1,
			tags: ['melee'],
			action: [{ kind: 'defend', amount: 2 }, { kind: 'mystery', amount: 1 }, { kind: 'damage', amount: 4 }],
		} as unknown as CanonicalCard
		const draft = canonicalCardToDraft(card)
		expect(draft.action.effects[1]).toEqual({ kind: 'unsupported', effect: { kind: 'mystery', amount: 1 } })
		expect(validateDraft(draft)).toEqual([{ field: 'action.effects[1]', message: expect.stringMatching(/"mystery".*Remove it/) }])
		expect(draftToCanonicalCard(draft).card).toEqual(card)
		removeActionEffect(draft, 1)
		expect(validateDraft(draft)).toEqual([])
	})

	it('holds a combo effect of a kind the editor cannot show, with an error on the combo effect', () => {
		const card = {
			id: 'twin_ember', name: 'Twin Ember', colour: 'red', actionCost: 1, tags: ['melee'],
			action: [{ kind: 'damage', amount: 3 }],
			combo: { key: 'strike', effect: { kind: 'mystery', amount: 1 }, expiresAfterTurn: 1 },
		} as unknown as CanonicalCard
		const draft = canonicalCardToDraft(card)
		expect(draft.comboEnabled).toBe(true)
		expect(validateDraft(draft)).toEqual([{ field: 'combo.effect', message: expect.stringMatching(/"mystery".*Discard/) }])
		expect(draftToCanonicalCard(draft).card).toEqual(card)
		delete draft.combo.heldEffect
		expect(validateDraft(draft)).toEqual([])
	})
})

describe('Lose HP (chance cards ticket 17)', () => {
	const bloodPact: CanonicalCard = {
		id: 'blood_pact',
		name: 'Blood Pact',
		colour: 'red',
		actionCost: 0,
		tags: ['melee'],
		action: [{ kind: 'loseHp', amount: 3 }, { kind: 'draw', amount: 2 }],
	}

	it('loads as a Lose HP effect and saves back unchanged', () => {
		const draft = canonicalCardToDraft(bloodPact)
		expect(draft.action.effects[0]).toEqual({ kind: 'effect', effectType: 'lose_hp', params: { amount: 3 } })
		expect(validateDraft(draft)).toEqual([])
		expect(draftToCanonicalCard(draft).card).toEqual(bloodPact)
	})

	it('needs an amount of at least 1', () => {
		const draft = canonicalCardToDraft(bloodPact)
		effectAt(draft, 0).params.amount = 0
		expect(validateDraft(draft)).toContainEqual({ field: 'action.effects[0].params.amount', message: "'amount' must be positive" })
	})
})

describe('Disarm', () => {
	const disarm: CanonicalCard = {
		id: 'disarm',
		name: 'Disarm',
		colour: 'blue',
		actionCost: 1,
		tags: ['melee'],
		action: [{ kind: 'disarm', duration: 1 }],
	}

	it('loads as a disarm effect with only a duration and saves back unchanged', () => {
		const draft = canonicalCardToDraft(disarm)
		expect(draft.action.effects[0]).toEqual({ kind: 'effect', effectType: 'disarm', params: { duration: 1 } })
		expect(validateDraft(draft)).toEqual([])
		expect(draftToCanonicalCard(draft).card).toEqual(disarm)
	})

	it('needs a duration of at least 1', () => {
		const draft = canonicalCardToDraft(disarm)
		effectAt(draft, 0).params.duration = 0
		expect(validateDraft(draft)).toContainEqual({ field: 'action.effects[0].params.duration', message: "'duration' must be positive" })
	})

	it('can be the action or the combo effect', () => {
		const draft = gatedDraft()
		effectAt(draft, 0).effectType = 'disarm'
		effectAt(draft, 0).params = { duration: 2 }
		draft.combo = { ...draft.combo, effectType: 'disarm', params: { duration: 1 } }
		expect(validateDraft(draft)).toEqual([])
		const { card } = draftToCanonicalCard(draft)
		expect(card.action).toEqual([{ kind: 'disarm', duration: 2 }])
		expect(card.combo).toMatchObject({ effect: { kind: 'disarm', duration: 1 } })
	})
})

describe('Taunt', () => {
	for (const [kind, effectType] of [['taunt', 'taunt'], ['tauntAll', 'taunt_all']] as const) {
		const card: CanonicalCard = { id: kind, name: kind, colour: 'blue', actionCost: 1, action: [{ kind, duration: 2 }] }

		it(`${kind} loads with only a duration and saves back unchanged`, () => {
			const draft = canonicalCardToDraft(card)
			expect(draft.action.effects[0]).toEqual({ kind: 'effect', effectType, params: { duration: 2 } })
			expect(validateDraft(draft)).toEqual([])
			expect(draftToCanonicalCard(draft).card).toEqual(card)
		})

		it(`${kind} needs a duration of at least 1`, () => {
			const draft = canonicalCardToDraft(card)
			effectAt(draft, 0).params.duration = 0
			expect(validateDraft(draft)).toContainEqual({ field: 'action.effects[0].params.duration', message: "'duration' must be positive" })
		})

		it(`${kind} can be the combo effect`, () => {
			const draft = gatedDraft()
			draft.combo = { ...draft.combo, effectType, params: { duration: 1 } }
			expect(validateDraft(draft)).toEqual([])
			expect(draftToCanonicalCard(draft).card.combo).toMatchObject({ effect: { kind, duration: 1 } })
		})
	}
})

// Damage types (ADR 0016): a designer authors a Vulnerable effect.
describe('Vulnerable', () => {
	const kindle: CanonicalCard = {
		id: 'kindle',
		name: 'Kindle',
		colour: 'red',
		actionCost: 1,
		tags: ['fire'],
		action: [{ kind: 'vulnerable', tag: 'fire', amount: 2, duration: 2 }],
	}

	it('loads as a vulnerable effect with a tag, amount and duration and saves back unchanged', () => {
		const draft = canonicalCardToDraft(kindle)
		expect(draft.action.effects[0]).toEqual({ kind: 'effect', effectType: 'vulnerable', params: { tag: 'fire', amount: 2, duration: 2 } })
		expect(validateDraft(draft)).toEqual([])
		expect(draftToCanonicalCard(draft).card).toEqual(kindle)
	})

	it('round-trips in a Roll branch and as the combo effect, including vulnerable to all damage', () => {
		const card: CanonicalCard = {
			...kindle,
			action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'vulnerable', tag: 'melee', amount: 1, duration: 3 }] }],
			combo: { key: 'strike', effect: { kind: 'vulnerable', tag: 'damage', amount: 2, duration: 1 }, expiresAfterTurn: 1 },
		}
		const draft = canonicalCardToDraft(card)
		expect(rollAt(draft, 0).success).toEqual([{ effectType: 'vulnerable', params: { tag: 'melee', amount: 1, duration: 3 } }])
		expect(draft.combo).toMatchObject({ effectType: 'vulnerable', params: { tag: 'damage', amount: 2, duration: 1 } })
		expect(validateDraft(draft)).toEqual([])
		expect(draftToCanonicalCard(draft).card).toEqual(card)
	})

	it('starts a newly picked vulnerable effect on the first damage type', () => {
		const draft = canonicalCardToDraft(kindle)
		setActionItemType(draft, 0, 'vulnerable')
		expect(effectAt(draft, 0).params).toEqual({ tag: 'fire', amount: 1, duration: 1 })
		expect(validateDraft(draft)).toEqual([])
	})

	it('pins a bad amount, duration or tag to its field', () => {
		const draft = canonicalCardToDraft(kindle)
		effectAt(draft, 0).params = { tag: 'frost', amount: 0, duration: 1.5 }
		const errors = validateDraft(draft)
		expect(errors).toContainEqual({ field: 'action.effects[0].params.amount', message: "'amount' must be positive" })
		expect(errors).toContainEqual({ field: 'action.effects[0].params.duration', message: "'duration' must be an integer" })
		expect(errors).toContainEqual({ field: 'action.effects[0].params.tag', message: "'tag' must be one of: damage, fire, melee, ranged" })
	})

	it('lists damage types first, then all damage, in the tag menu', () => {
		expect(VULNERABLE_TAG_OPTIONS).toEqual([
			{ value: 'fire', label: 'fire' },
			{ value: 'melee', label: 'melee' },
			{ value: 'ranged', label: 'ranged' },
			{ value: 'damage', label: 'All damage' },
		])
	})
})

describe('Roll items (chance cards ticket 17)', () => {
	const recklessBlow: CanonicalCard = {
		id: 'reckless_blow',
		name: 'Reckless Blow',
		colour: 'red',
		actionCost: 1,
		tags: ['melee'],
		action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 12 }], failure: [{ kind: 'loseHp', amount: 3 }] }],
	}
	const gambitGuard: CanonicalCard = {
		id: 'gambit_guard',
		name: 'Gambit Guard',
		colour: 'blue',
		actionCost: 1,
		tags: ['melee'],
		action: [
			{ kind: 'defend', amount: 4 },
			{ kind: 'roll', sides: 4, hitsOn: 3, success: [{ kind: 'defend', amount: 4 }, { kind: 'draw', amount: 1 }] },
		],
	}

	it('loads a Roll with its die, Hit number and both branches', () => {
		expect(canonicalCardToDraft(recklessBlow).action.effects).toEqual([
			{
				kind: 'roll',
				sides: 6,
				hitsOn: 4,
				success: [{ effectType: 'attack', params: { damage: 12 } }],
				failure: [{ effectType: 'lose_hp', params: { amount: 3 } }],
				failureEnabled: true,
			},
		])
	})

	it('saves Rolls in their list place and loads back to what was saved', () => {
		for (const card of [recklessBlow, gambitGuard]) {
			const draft = canonicalCardToDraft(card)
			expect(validateDraft(draft)).toEqual([])
			expect(draftToCanonicalCard(draft).card).toEqual(card)
		}
		expect(canonicalCardToDraft(gambitGuard).action.effects[1]).toMatchObject({ kind: 'roll', failure: [], failureEnabled: false })
	})

	it('adds a new Roll as d6, 4+, success Deal 6 and no failure branch', () => {
		const draft = canonicalCardToDraft(gambitGuard)
		draft.action.effects = [draft.action.effects[0]!]
		addActionRoll(draft)
		expect(draft.action.effects[1]).toEqual({ kind: 'roll', sides: 6, hitsOn: 4, success: [{ effectType: 'attack', params: { damage: 6 } }], failure: [], failureEnabled: false })
		expect(draftToCanonicalCard(draft).card.action?.[1]).toEqual({ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 6 }] })
	})

	it('keeps an unticked failure branch in the draft, omits it on save, and restores it when ticked again', () => {
		const draft = canonicalCardToDraft(recklessBlow)
		rollAt(draft, 0).failureEnabled = false
		expect(validateDraft(draft)).toEqual([])
		expect(draftToCanonicalCard(draft).card.action).toEqual([{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 12 }] }])
		expect(rollAt(draft, 0).failure).toEqual([{ effectType: 'lose_hp', params: { amount: 3 } }])
		rollAt(draft, 0).failureEnabled = true
		expect(draftToCanonicalCard(draft).card).toEqual(recklessBlow)
	})
})

describe('Roll validation mirrors validateContent at list-index paths (chance cards ticket 17)', () => {
	/** A valid card: Block 3, then a Roll d6 4+ for Deal 12 / Lose 3 HP. */
	function chanceDraft(): CardDraft {
		return canonicalCardToDraft({
			id: 'chance',
			name: 'Chance',
			colour: 'red',
			actionCost: 1,
			tags: ['melee'],
			action: [
				{ kind: 'defend', amount: 3 },
				{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 12 }], failure: [{ kind: 'loseHp', amount: 3 }] },
			],
		})
	}

	it('starts valid', () => {
		expect(validateDraft(chanceDraft())).toEqual([])
	})

	it('needs at least one success effect', () => {
		const draft = chanceDraft()
		rollAt(draft, 1).success = []
		expect(validateDraft(draft)).toEqual([{ field: 'action.effects[1].success', message: 'A Roll needs at least one success effect' }])
	})

	it('needs a Hit number that is an integer between 2 and the die size', () => {
		for (const hitsOn of [1, 7, 3.5]) {
			const draft = chanceDraft()
			rollAt(draft, 1).hitsOn = hitsOn
			expect(validateDraft(draft)).toEqual([{ field: 'action.effects[1].hitsOn', message: 'Hit number must be between 2 and 6' }])
		}
	})

	it('keeps the Hit number when the die shrinks below it, and reports it instead of clamping', () => {
		const draft = chanceDraft()
		rollAt(draft, 1).hitsOn = 5
		rollAt(draft, 1).sides = 4
		expect(validateDraft(draft)).toEqual([{ field: 'action.effects[1].hitsOn', message: 'Hit number must be between 2 and 4' }])
		expect(rollAt(draft, 1).hitsOn).toBe(5)
		expect(draftToCanonicalCard(draft).card.action?.[1]).toMatchObject({ sides: 4, hitsOn: 5 })
	})

	it('needs a die of an allowed size', () => {
		const draft = chanceDraft()
		rollAt(draft, 1).sides = 7
		expect(validateDraft(draft)).toEqual([{ field: 'action.effects[1].sides', message: 'Die size must be d4, d6, d8, d10, d12 or d20' }])
	})

	it('allows only one Roll on a card', () => {
		const draft = chanceDraft()
		addActionRoll(draft)
		expect(validateDraft(draft)).toEqual([{ field: 'action.effects[2]', message: 'A card may have only one Roll' }])
	})

	it('needs a failure effect while the failure branch is ticked', () => {
		const draft = chanceDraft()
		rollAt(draft, 1).failure = []
		expect(validateDraft(draft)).toEqual([{ field: 'action.effects[1].failure', message: 'Add a failure effect or untick the failure branch' }])
		rollAt(draft, 1).failureEnabled = false
		expect(validateDraft(draft)).toEqual([])
	})

	it('pins branch effect errors under the branch item', () => {
		const draft = chanceDraft()
		rollAt(draft, 1).success[0]!.params.damage = 0
		rollAt(draft, 1).failure[0]!.params.amount = 0
		expect(validateDraft(draft)).toEqual([
			{ field: 'action.effects[1].success[0].params.damage', message: "'damage' must be positive" },
			{ field: 'action.effects[1].failure[0].params.amount', message: "'amount' must be positive" },
		])
	})

	it('skips branch checks for an unticked failure branch', () => {
		const draft = chanceDraft()
		rollAt(draft, 1).failure[0]!.params.amount = 0
		rollAt(draft, 1).failureEnabled = false
		expect(validateDraft(draft)).toEqual([])
	})

	it('reports a loaded nested Roll on its branch item and keeps it unchanged', () => {
		const card = {
			id: 'nested',
			name: 'Nested',
			colour: 'red',
			actionCost: 1,
			tags: ['melee'],
			action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 2 }, { kind: 'roll', sides: 4, hitsOn: 2, success: [{ kind: 'draw', amount: 1 }] }] }],
		} as CanonicalCard
		const draft = canonicalCardToDraft(card)
		expect(validateDraft(draft)).toEqual([{ field: 'action.effects[0].success[1]', message: "Rolls can't be nested" }])
		expect(draftToCanonicalCard(draft).card).toEqual(card)
	})
})

describe('Roll and Lose HP are not combo effects (chance cards ticket 17)', () => {
	const message = "Roll / Lose HP can't be a combo effect — it belongs in the card's action"

	it('rejects Lose HP as the combo effect, on its type field', () => {
		const combo = gatedDraft()
		combo.combo = { ...combo.combo, effectType: 'lose_hp', params: { amount: 2 } }
		expect(validateDraft(combo)).toEqual([{ field: 'combo.effect_type', message }])
	})

	it('holds a loaded Roll combo effect unchanged, with the error on it', () => {
		const roll: CanonicalRoll = { kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 6 }] }
		const inCombo: CanonicalCard = { id: 'x', name: 'X', colour: 'red', actionCost: 1, tags: ['melee'], action: [{ kind: 'damage', amount: 1 }], combo: { key: 'strike', effect: roll, expiresAfterTurn: 1 } }
		expect(validateDraft(canonicalCardToDraft(inCombo))).toEqual([{ field: 'combo.effect', message }])
		expect(draftToCanonicalCard(canonicalCardToDraft(inCombo)).card).toEqual(inCombo)
	})
})

describe('effect menus are filtered (chance cards ticket 17)', () => {
	it('offers Roll in the Action list only while the card has none', () => {
		const draft = blankCard()
		expect(canAddRoll(draft)).toBe(true)
		expect(actionItemTypeOptions(draft, 0)).toContain('roll')
		addActionRoll(draft)
		expect(canAddRoll(draft)).toBe(false)
		expect(actionItemTypeOptions(draft, 0)).not.toContain('roll')
		// The Roll's own menu still lists Roll, as its current type.
		expect(actionItemTypeOptions(draft, 1)).toContain('roll')
	})

	it('offers Lose HP in the Action list and in Roll branches, never Roll in a branch', () => {
		expect(actionItemTypeOptions(blankCard(), 0)).toContain('lose_hp')
		expect(BRANCH_EFFECT_TYPES).toContain('lose_hp')
		expect(BRANCH_EFFECT_TYPES).not.toContain('roll')
	})

	it('offers neither Roll nor Lose HP in the combo effect menu', () => {
		expect(COMBO_EFFECT_TYPES).not.toContain('lose_hp')
		expect(COMBO_EFFECT_TYPES).not.toContain('roll')
		expect(COMBO_EFFECT_TYPES).toContain('attack_all')
	})

	it('turns an Action item into a new Roll and back into a plain effect', () => {
		const draft = blankCard()
		setActionItemType(draft, 0, 'roll')
		expect(draft.action.effects[0]).toEqual({ kind: 'roll', sides: 6, hitsOn: 4, success: [{ effectType: 'attack', params: { damage: 6 } }], failure: [], failureEnabled: false })
		setActionItemType(draft, 0, 'lose_hp')
		expect(draft.action.effects[0]).toEqual({ kind: 'effect', effectType: 'lose_hp', params: { amount: 1 } })
	})
})

describe('rollOddsHint (chance cards ticket 17)', () => {
	it('reads the Hit number and the rounded chance to hit', () => {
		expect(rollOddsHint(6, 4)).toBe('hits on 4+ · 50%')
		expect(rollOddsHint(20, 15)).toBe('hits on 15+ · 30%')
		expect(rollOddsHint(6, 2)).toBe('hits on 2+ · 83%')
	})

	it('is empty while the die or Hit number is invalid', () => {
		expect(rollOddsHint(4, 5)).toBe('')
		expect(rollOddsHint(7, 4)).toBe('')
	})
})

describe('Card tags and damage types', () => {
	const slash: CanonicalCard = { id: 'slash', name: 'Slash', colour: 'red', actionCost: 1, tags: ['melee'], action: [{ kind: 'damage', amount: 5 }] }
	const guard: CanonicalCard = { id: 'guard', name: 'Guard', colour: 'blue', actionCost: 1, action: [{ kind: 'defend', amount: 5 }] }

	it('round-trips authored tags through the draft', () => {
		const draft = canonicalCardToDraft(slash)
		expect(draft.tags).toEqual(['melee'])
		expect(draftToCanonicalCard(draft).card).toEqual(slash)
		expect(validateDraft(draft)).toEqual([])
	})

	it('saves no tags field when the card has no tags', () => {
		expect(draftToCanonicalCard(canonicalCardToDraft(guard)).card).toEqual(guard)
	})

	it('offers the damage types as their own group', () => {
		expect(DAMAGE_TYPE_OPTIONS).toEqual(['fire', 'melee', 'ranged'])
	})

	it('derives the damage tag from damage effects anywhere on the card, never from authored tags', () => {
		expect(derivedTags(canonicalCardToDraft(slash))).toEqual(['damage'])
		expect(derivedTags(canonicalCardToDraft({ ...slash, tags: ['fire'], action: [{ kind: 'poison', amount: 2, duration: 2 }] }))).toEqual([])
		const rolled = canonicalCardToDraft({ ...slash, action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'heal', amount: 1 }], failure: [{ kind: 'damageAll', amount: 2 }] }] })
		expect(derivedTags(rolled)).toEqual(['damage'])
		const combo = canonicalCardToDraft({ ...slash, action: [{ kind: 'defend', amount: 2 }], combo: { key: 'strike', effect: { kind: 'damage', amount: 4 }, expiresAfterTurn: 1 } })
		expect(derivedTags(combo)).toEqual(['damage'])
		combo.comboEnabled = false
		expect(derivedTags(combo)).toEqual([])
	})

	it('toggles a tag on and off, keeping the closed-list order', () => {
		const draft = canonicalCardToDraft(slash)
		setTag(draft, 'fire', true)
		expect(draft.tags).toEqual(['fire', 'melee'])
		setTag(draft, 'melee', false)
		expect(draft.tags).toEqual(['fire'])
	})

	it('flags a damage card without a damage type on the tags field', () => {
		const draft = canonicalCardToDraft({ ...slash, tags: undefined })
		expect(validateDraft(draft)).toEqual([{ field: 'tags', message: 'A card that deals damage needs a damage type: fire, melee or ranged' }])
	})

	it('needs no damage type on a card without damage', () => {
		expect(validateDraft(canonicalCardToDraft(guard))).toEqual([])
	})

	it('flags an unknown or authored derived tag loaded from the file', () => {
		const draft = canonicalCardToDraft({ ...slash, tags: ['melee', 'ice', 'damage'] as CanonicalCard['tags'] })
		expect(validateDraft(draft).filter((e) => e.field === 'tags').map((e) => e.message)).toEqual([
			'Unknown tag "ice". Tags: fire, melee, ranged',
			'The damage tag is derived from the effects; untick it',
		])
	})
})
