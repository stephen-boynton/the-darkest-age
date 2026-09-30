// Turn order for hand-built battle states. Rules roll initiative each round;
// tests that build a state directly pick the round's order here instead.
import type { BattleState, Combatant, InitiativeEntry } from '../src/rules/types.js';

/** This round's initiative in seat order: every living combatant, index order, with placeholder rolls. */
export function seatOrder(combatants: readonly Combatant[]): InitiativeEntry[] {
  return combatantOrder(...combatants.flatMap((combatant, index) => combatant.alive ? [index] : []));
}

/** This round's initiative in the given order, first to last, with placeholder rolls. */
export function combatantOrder(...indices: number[]): InitiativeEntry[] {
  return indices.map((combatantIndex, position) => ({ combatantIndex, roll: 20 - position, bonus: 0, total: 20 - position }));
}

/** A state whose round runs in seat order unless it names its own initiative. */
export function withSeatOrder(state: Omit<BattleState, 'initiative'> & { initiative?: InitiativeEntry[] }): BattleState {
  return { ...state, initiative: state.initiative ?? seatOrder(state.combatants) };
}

/**
 * Pins turn order to seat order for every round, for tests that span rounds but are not about turn order: this
 * round runs in seat order, and each seat's bonus beats the next seat's by 20, more than any d20 can make up, so
 * every re-roll keeps index order. Sets the combatants' bonuses in place.
 */
export function pinSeatOrder(state: Omit<BattleState, 'initiative'> & { initiative?: InitiativeEntry[] }): BattleState {
  state.combatants.forEach((combatant, index) => { combatant.initiativeBonus = (state.combatants.length - index) * 20; });
  return { ...state, initiative: seatOrder(state.combatants) };
}
