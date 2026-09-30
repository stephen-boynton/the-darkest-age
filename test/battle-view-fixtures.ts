// Shared server-view fixtures for the battle view-model tests and the
// battle-screen tests. Deliberately imports nothing from the battle screen, so
// the view-model tests keep loading whatever the screen comes to depend on.
import { fixtureCatalog } from './content-fixture.js';
import type { BattleView, PublicCombatantView, OwnCombatantView } from '../src/session/battle-session.js';

export const catalog = fixtureCatalog;
export const cards = new Map(catalog.cards.map(card => [card.id, card]));
export const classes = catalog.classes;

export function combatant(overrides: Partial<PublicCombatantView> & { id: string; name: string }): PublicCombatantView {
	return {
		team: 0, controller: 'human', alive: true, classId: 'starter',
		hp: 30, maxHp: 30, energy: 3, maxEnergy: 3, block: 0,
		hand: null, deckCount: 10, handCount: 5, discard: [], exhaust: [],
		statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0,
		...overrides
	} as PublicCombatantView;
}

export function makeView(seat: number, overrides: Partial<BattleView> = {}): BattleView {
	return {
		phase: 'MAIN', turnNumber: 2, activeIndex: seat, winnerTeam: null,
		synergySlots: [null, null],
		initiative: [
			{ combatantIndex: 0, roll: 12, bonus: 0, total: 12 },
			{ combatantIndex: 1, roll: 7, bonus: 0, total: 7 }
		],
		combatants: [
			combatant({ id: 'hero', name: 'Hero', team: 0, controller: 'human' }),
			combatant({ id: 'goblin', name: 'Goblin', team: 1, controller: 'ai' })
		],
		...overrides
	};
}

export function ownHand(handIds: string[]): OwnCombatantView {
	const view = makeView(0);
	return { ...view.combatants[0]!, hand: handIds } as OwnCombatantView;
}

export function viewWithHand(handIds: string[], seat = 0): BattleView {
	return {
		...makeView(seat),
		combatants: [
			{ ...ownHand(handIds), energy: 9 },
			makeView(0).combatants[1]!
		]
	} as BattleView;
}
