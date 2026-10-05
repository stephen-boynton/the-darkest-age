import { describe, expect, it } from 'vitest';
import type { CanonicalCard } from './canonical-card';
import { cardStatLines, effectSummary } from './card-stats';

const base = { id: 'c', name: 'C', colour: 'red', actionCost: 2, synergyCost: 1 };

describe('cardStatLines', () => {
	it('lists a plain action card as kind amount', () => {
		const card: CanonicalCard = { ...base, action: [{ kind: 'damage', amount: 6 }, { kind: 'defend', amount: 3 }] };
		expect(cardStatLines(card)).toEqual({ header: 'red · action 2 · synergy 1', lines: ['damage 6', 'defend 3'] });
	});

	it('adds a duration to statuses and disarm', () => {
		const card: CanonicalCard = { ...base, action: [{ kind: 'poison', amount: 2, duration: 3 }, { kind: 'disarm', duration: 1 }] };
		expect(cardStatLines(card).lines).toEqual(['poison 2 (3t)', 'disarm (1t)']);
	});

	it('flags exhaust in the header', () => {
		const card: CanonicalCard = { ...base, exhaust: true, action: [{ kind: 'draw', amount: 2 }] };
		expect(cardStatLines(card).header).toBe('red · action 2 · synergy 1 · exhaust');
	});

	it('shows a Roll with its success and failure branches', () => {
		const card: CanonicalCard = {
			...base,
			action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 8 }], failure: [{ kind: 'loseHp', amount: 2 }] }],
		};
		expect(cardStatLines(card).lines).toEqual(['roll d6 ≥4: damage 8 | else: loseHp 2']);
	});

	it('omits the else branch when a Roll has no failure', () => {
		const card: CanonicalCard = { ...base, action: [{ kind: 'roll', sides: 20, hitsOn: 15, success: [{ kind: 'damage', amount: 9 }, { kind: 'heal', amount: 1 }] }] };
		expect(cardStatLines(card).lines).toEqual(['roll d20 ≥15: damage 9, heal 1']);
	});

	it('shows a Synergy card: combo effect and expiry, conditions as a percentage, then fallback', () => {
		const card: CanonicalCard = {
			...base,
			synergy: {
				effect: { kind: 'strength', amount: 2, duration: 2 },
				expiresAfterTurn: 3,
				conditions: [{ type: 'selfHpBelow', threshold: 0.5 }, { type: 'didNotDefendLastTurn' }],
				fallback: [{ kind: 'defend', amount: 2 }],
			},
		};
		expect(cardStatLines(card).lines).toEqual([
			'combo: strength 2 (2t) · expires after turn 3',
			'needs: selfHpBelow 50%, didNotDefendLastTurn',
			'fallback: defend 2',
		]);
	});

	it('leaves out needs and fallback when a Synergy card has none', () => {
		const card: CanonicalCard = { ...base, synergy: { effect: { kind: 'damage', amount: 4 }, expiresAfterTurn: 1 } };
		expect(cardStatLines(card).lines).toEqual(['combo: damage 4 · expires after turn 1']);
	});
});

describe('effectSummary', () => {
	it('joins the action effects', () => {
		expect(effectSummary({ ...base, action: [{ kind: 'damage', amount: 6 }, { kind: 'poison', amount: 1, duration: 2 }] })).toBe('damage 6, poison 1 (2t)');
	});

	it('falls back to the combo effect for a Synergy card', () => {
		expect(effectSummary({ ...base, synergy: { effect: { kind: 'heal', amount: 3 }, expiresAfterTurn: 2 } })).toBe('syn: heal 3');
	});
});
