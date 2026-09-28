import { isAiProfileId } from './ai-profiles.js';
import { shuffle } from './rng.js';
import { drawCards } from './resolve.js';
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
    if (spec.aiProfile !== undefined && !isAiProfileId(spec.aiProfile)) throw new Error(`Combatant ${spec.id} references unknown AI profile: ${spec.aiProfile}`);
    const shuffled = shuffle(deck.cards, rngState);
    rngState = shuffled.state;
    return {
      id: spec.id, name: spec.name, team: spec.team, controller: spec.controller, classId: spec.classId,
      ...(spec.aiProfile === undefined ? {} : { aiProfile: spec.aiProfile }), alive: true,
      hp: spec.maxHp, maxHp: spec.maxHp, energy: spec.energy, maxEnergy: spec.energy, block: 0, handDraw: spec.handDraw,
      deck: shuffled.items, hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0
    };
  });
  const state: BattleState = {
    phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState,
    combatants, synergySlots: combatants.map(() => null), winnerTeam: null
  };
  // There is no separate opening hand: combatant 0 opens in MAIN, so it is dealt its turn-1 draw
  // now, and everyone else draws on their own first turn. The CardsDrawn event isn't surfaced here:
  // createBattleFromSpecs returns only a BattleState, and BattleSession.openingEvents
  // (session/battle-session.ts) synthesizes its own opening event list from that state.
  const first = state.combatants[0]!;
  drawCards(state, first, first.handDraw, []);
  return state;
}
