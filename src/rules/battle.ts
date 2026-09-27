import { shuffle } from './rng.js';
import { HAND_SIZE, drawCards } from './resolve.js';
import type { BattleState, Combatant, CombatantSpec } from './types.js';

/** Only a deck's cards matter to Rules; content carries the player-facing metadata. */
export type BattleDecks = ReadonlyMap<string, { readonly cards: readonly string[] }>;

/**
 * Constructs a deterministic initial battle state from flat combatant specs, each dealt from its own `deck`.
 * Decks shuffle in specification order, chaining the battle rng. Rules never sees modes: turning a mode into
 * specs is the session's job (`createBattleSession`).
 */
export function createBattleFromSpecs(specs: readonly CombatantSpec[], seed: number, decks: BattleDecks): BattleState {
  if (specs.length === 0) throw new Error('A battle needs at least one combatant');
  let rngState = seed >>> 0;
  const combatants: Combatant[] = specs.map(spec => {
    // A guard only: callers validate chosen deck ids before battle creation.
    const deck = decks.get(spec.deck);
    if (!deck) throw new Error(`Combatant ${spec.id} references unknown deck: ${spec.deck}`);
    const shuffled = shuffle(deck.cards, rngState);
    rngState = shuffled.state;
    return {
      id: spec.id, name: spec.name, team: spec.team, controller: spec.controller, classId: spec.classId, alive: true,
      hp: spec.maxHp, maxHp: spec.maxHp, energy: spec.energy, maxEnergy: spec.energy, block: 0, handDraw: spec.handDraw,
      deck: shuffled.items, hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false
    };
  });
  const state: BattleState = {
    phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState,
    combatants, synergySlots: combatants.map(() => null), winnerTeam: null
  };
  // CardsDrawn events aren't surfaced here: createBattleFromSpecs returns only a BattleState,
  // and BattleSession.openingEvents (session/battle-session.ts) synthesizes its own
  // opening event list from that state rather than threading deal-time events through.
  for (const combatant of state.combatants) drawCards(state, combatant, HAND_SIZE, []);
  return state;
}
