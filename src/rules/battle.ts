import { shuffle } from './rng.js';
import { drawCards } from './resolve.js';
import type { BattleState, Combatant, CombatantSpec, Mode } from './types.js';

export interface BattleFactory {
  modeSpecs: Readonly<Record<Mode, readonly CombatantSpec[]>>;
  /** Only a deck's cards matter to Rules; content carries the player-facing metadata. */
  decks: ReadonlyMap<string, { readonly cards: readonly string[] }>;
}

/**
 * Cards dealt into each combatant's hand at battle start, via the same deck->hand draw the `draw`
 * card effect uses. Shipped decks run 6-7 cards; 4 leaves a couple of cards in reserve while still
 * giving every combatant an immediately playable hand from turn one. Dealt once at battle start only
 * -- per-turn refills already have a dedicated mechanism (the `draw` card effect), so an automatic
 * per-turn deal isn't needed just to close the empty-hand gap.
 */
const STARTING_HAND_SIZE = 4;

/**
 * Constructs a deterministic initial battle state for a mode from a seed. Decks shuffle in specification order,
 * chaining the battle rng. Combatant `i` is dealt from `deckIds[i]`, defaulting to its mode spec's deck; the mode
 * spec stays the source of stats, teams, and controllers.
 */
export function createBattle(mode: Mode, seed: number, catalog: BattleFactory, deckIds?: readonly string[]): BattleState {
  const specs = catalog.modeSpecs[mode];
  if (!specs || specs.length === 0) throw new Error(`Unknown mode: ${mode}`);
  let rngState = seed >>> 0;
  const combatants: Combatant[] = specs.map((spec, index) => {
    const deckId = deckIds?.[index] ?? spec.deck;
    // A guard only: the room runtime validates chosen deck ids when they are selected.
    const deck = catalog.decks.get(deckId);
    if (!deck) throw new Error(`Mode ${mode} combatant ${spec.id} references unknown deck: ${deckId}`);
    const shuffled = shuffle(deck.cards, rngState);
    rngState = shuffled.state;
    return {
      id: spec.id, name: spec.name, team: spec.team, controller: spec.controller, alive: true,
      hp: spec.maxHp, maxHp: spec.maxHp, energy: spec.energy, maxEnergy: spec.energy, block: 0,
      deck: shuffled.items, hand: [], discard: [], exhaust: [], statuses: {}, defended: false
    };
  });
  const state: BattleState = {
    phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState,
    combatants, synergySlots: combatants.map(() => null), winnerTeam: null
  };
  // CardsDrawn events aren't surfaced here: createBattle returns only a BattleState,
  // and BattleSession.openingEvents (session/battle-session.ts) synthesizes its own
  // opening event list from that state rather than threading deal-time events through.
  for (const combatant of state.combatants) drawCards(state, combatant, STARTING_HAND_SIZE, []);
  return state;
}
