import { shuffle } from './rng.js';
import { HAND_SIZE, drawCards } from './resolve.js';
import type { BattleState, Combatant, CombatantSpec, Mode } from './types.js';

export interface BattleFactory {
  modeSpecs: Readonly<Record<Mode, readonly CombatantSpec[]>>;
  /** Only a deck's cards matter to Rules; content carries the player-facing metadata. */
  decks: ReadonlyMap<string, { readonly cards: readonly string[] }>;
}

/**
 * Constructs a deterministic initial battle state for a mode from a seed. Combatant `i` is dealt from `deckIds[i]`,
 * defaulting to its mode spec's deck; the mode spec stays the source of stats, teams, and controllers.
 */
export function createBattle(mode: Mode, seed: number, catalog: BattleFactory, deckIds?: readonly string[]): BattleState {
  const specs = catalog.modeSpecs[mode];
  if (!specs || specs.length === 0) throw new Error(`Unknown mode: ${mode}`);
  return createBattleFromSpecs(specs.map((spec, index) => ({ ...spec, deck: deckIds?.[index] ?? spec.deck })), seed, catalog.decks);
}

/**
 * Constructs a deterministic initial battle state from explicit combatant specs, each dealt from its own `deck`.
 * Decks shuffle in specification order, chaining the battle rng.
 */
export function createBattleFromSpecs(specs: readonly CombatantSpec[], seed: number, decks: BattleFactory['decks']): BattleState {
  if (specs.length === 0) throw new Error('A battle needs at least one combatant');
  let rngState = seed >>> 0;
  const combatants: Combatant[] = specs.map(spec => {
    // A guard only: callers validate chosen deck ids before battle creation.
    const deck = decks.get(spec.deck);
    if (!deck) throw new Error(`Combatant ${spec.id} references unknown deck: ${spec.deck}`);
    const shuffled = shuffle(deck.cards, rngState);
    rngState = shuffled.state;
    return {
      id: spec.id, name: spec.name, team: spec.team, controller: spec.controller, alive: true,
      hp: spec.maxHp, maxHp: spec.maxHp, energy: spec.energy, maxEnergy: spec.energy, block: 0,
      deck: shuffled.items, hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false
    };
  });
  const state: BattleState = {
    phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState,
    combatants, synergySlots: combatants.map(() => null), winnerTeam: null
  };
  // CardsDrawn events aren't surfaced here: createBattle returns only a BattleState,
  // and BattleSession.openingEvents (session/battle-session.ts) synthesizes its own
  // opening event list from that state rather than threading deal-time events through.
  for (const combatant of state.combatants) drawCards(state, combatant, HAND_SIZE, []);
  return state;
}
