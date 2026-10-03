import { isAiProfileId } from './ai-profiles.js';
import { applyOpening } from './initiative.js';
import { shuffle } from './rng.js';
import { drawCards } from './resolve.js';
import { applyBattleStartTrait } from './traits.js';
import type { BattleState, Combatant, CombatantSpec, RulesConfig } from './types.js';

/** Only a deck's cards matter to Rules; content carries the player-facing metadata. */
export type BattleDecks = ReadonlyMap<string, { readonly cards: readonly string[] }>;

/**
 * Constructs a deterministic initial battle state from flat combatant specs, each dealt from its own `deck`.
 * Decks shuffle in specification order, chaining the battle rng, then round 1's order is rolled from it
 * under `config.opening` (a plain initiative roll by default) and its first entry opens. Rules never sees modes: turning a mode into specs is the session's job (`createBattleSession`).
 */
export function createBattleFromSpecs(specs: readonly CombatantSpec[], seed: number, decks: BattleDecks, config: RulesConfig = {}): BattleState {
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
      hp: spec.maxHp, maxHp: spec.maxHp, energy: spec.energy, maxEnergy: spec.energy, block: 0, handDraw: spec.handDraw, initiativeBonus: spec.initiativeBonus,
      ...(spec.trait === undefined ? {} : { trait: { ...spec.trait }, traitSpent: false }),
      deck: shuffled.items, hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0
    };
  });
  // Traits act before round 1's initiative, so the opening block is ordinary round-1 block.
  for (const combatant of combatants) applyBattleStartTrait(combatant);
  const state: BattleState = {
    phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState,
    combatants, synergySlots: combatants.map(() => null), winnerTeam: null, initiative: []
  };
  state.activeIndex = applyOpening(state, config.initiativeDie, config.opening)[0]!.combatantIndex;
  // There is no separate opening hand: round 1's first entry opens in MAIN, so it is dealt its turn-1
  // draw now, and everyone else draws on their own first turn. Neither the roll nor the draw is surfaced as an
  // event here: createBattleFromSpecs returns only a BattleState, and BattleSession.openingEvents
  // (session/battle-session.ts) synthesizes its own opening event list from that state.
  const first = state.combatants[state.activeIndex]!;
  drawCards(state, first, first.handDraw, []);
  return state;
}
