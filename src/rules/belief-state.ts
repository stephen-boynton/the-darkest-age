import { clonePlain } from './clone.js';
import { nextRandom, shuffle } from './rng.js';
import type { BattleState } from './types.js';

/**
 * What the active combatant could legitimately know of the battle: the real state with every combatant's
 * draw pile replaced by a reshuffle of its card multiset, and `rngState` replaced. Both come from an
 * AI-private RNG seeded from public state only, so a plan made on the belief state is deterministic,
 * replay-safe, and the same whatever the hidden deck order and RNG state are. A `draw` during planning
 * therefore draws from the belief state, never the real deck.
 *
 * Other combatants' hands are empty during the active combatant's MAIN phase by rule (each turn ends by
 * discarding the hand). If one isn't, its cards are hidden by folding them into that combatant's draw pile.
 */
export function beliefState(state: BattleState): BattleState {
  const belief = clonePlain(state);
  belief.combatants.forEach((combatant, index) => {
    if (index === belief.activeIndex || combatant.hand.length === 0) return;
    combatant.deck.push(...combatant.hand);
    combatant.hand = [];
  });
  for (const combatant of belief.combatants) combatant.deck.sort();
  let rng = publicSeed(belief);
  for (const combatant of belief.combatants) {
    const reshuffled = shuffle(combatant.deck, rng);
    combatant.deck = reshuffled.items;
    rng = reshuffled.state;
  }
  belief.rngState = nextRandom(rng).state;
  return belief;
}

/**
 * Seeds the private RNG from what every seat can see (plus the active combatant's own hand, which it knows):
 * FNV-1a over the public projection. Decks enter only as sorted multisets, and rngState not at all.
 */
function publicSeed(belief: BattleState): number {
  const projection = JSON.stringify([
    belief.turnNumber, belief.activeIndex, belief.synergySlots, belief.initiative,
    belief.combatants.map(c => [c.alive, c.hp, c.block, c.energy, c.statuses, c.deck, c.hand, c.discard, c.exhaust])
  ]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < projection.length; i++) {
    hash ^= projection.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}
