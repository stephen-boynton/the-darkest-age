import { describe, expect, it } from 'vitest';
import type { CanonicalCard } from './canonical-card';
import { cardStatLines, effectSummary } from './card-stats';

const base = { id: 'c', name: 'C', colour: 'red', actionCost: 2 };

describe('cardStatLines', () => {
	it('lists a plain action card as kind amount', () => {
		const card: CanonicalCard = { ...base, action: [{ kind: 'damage', amount: 6 }, { kind: 'defend', amount: 3 }] };
		expect(cardStatLines(card)).toEqual({ header: 'red · cost 2', lines: ['damage 6', 'defend 3'] });
	});

	it('adds a duration to statuses and disarm', () => {
		const card: CanonicalCard = { ...base, action: [{ kind: 'poison', amount: 2, duration: 3 }, { kind: 'disarm', duration: 1 }] };
		expect(cardStatLines(card).lines).toEqual(['poison 2 (3t)', 'disarm (1t)']);
	});

	it('shows taunt and taunt all with a duration', () => {
		const card: CanonicalCard = { ...base, action: [{ kind: 'taunt', duration: 2 }, { kind: 'tauntAll', duration: 1 }] };
		expect(cardStatLines(card).lines).toEqual(['taunt (2t)', 'tauntAll (1t)']);
	});

	it('shows vulnerable with its tag, stacks and duration, and the damage tag as all damage', () => {
		const card: CanonicalCard = {
			...base,
			action: [{ kind: 'vulnerable', tag: 'fire', amount: 2, duration: 2 }],
			combo: { key: 'strike', effect: { kind: 'vulnerable', tag: 'damage', amount: 1, duration: 3 }, expiresAfterTurn: 1 },
		};
		expect(cardStatLines(card).lines).toEqual(['vulnerable fire 2 (2t)', 'combo (strike): vulnerable all damage 1 (3t) · expires after turn 1']);
		expect(effectSummary(card)).toBe('vulnerable fire 2 (2t) · combo: vulnerable all damage 1 (3t)');
	});

	it('flags exhaust in the header', () => {
		const card: CanonicalCard = { ...base, exhaust: true, action: [{ kind: 'draw', amount: 2 }] };
		expect(cardStatLines(card).header).toBe('red · cost 2 · exhaust');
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

	it('shows a combo version after the action: key, effect and expiry, then conditions as a percentage', () => {
		const card: CanonicalCard = {
			...base,
			action: [{ kind: 'damage', amount: 6 }],
			combo: {
				key: 'strike',
				effect: { kind: 'strength', amount: 2, duration: 2 },
				expiresAfterTurn: 3,
				conditions: [{ type: 'selfHpBelow', threshold: 0.5 }, { type: 'didNotDefendLastTurn' }],
			},
		};
		expect(cardStatLines(card).lines).toEqual([
			'damage 6',
			'combo (strike): strength 2 (2t) · expires after turn 3',
			'needs: selfHpBelow 50%, didNotDefendLastTurn',
		]);
	});

	it('leaves out needs when the combo has no conditions', () => {
		const card: CanonicalCard = { ...base, action: [{ kind: 'defend', amount: 2 }], combo: { key: 'strike', effect: { kind: 'damage', amount: 4 }, expiresAfterTurn: 1 } };
		expect(cardStatLines(card).lines).toEqual(['defend 2', 'combo (strike): damage 4 · expires after turn 1']);
	});
});

describe('effectSummary', () => {
	it('joins the action effects', () => {
		expect(effectSummary({ ...base, action: [{ kind: 'damage', amount: 6 }, { kind: 'poison', amount: 1, duration: 2 }] })).toBe('damage 6, poison 1 (2t)');
	});

	it('adds the combo effect after the action for a card with a combo version', () => {
		expect(effectSummary({ ...base, action: [{ kind: 'damage', amount: 5 }], combo: { key: 'strike', effect: { kind: 'heal', amount: 3 }, expiresAfterTurn: 2 } })).toBe('damage 5 · combo: heal 3');
	});
});
