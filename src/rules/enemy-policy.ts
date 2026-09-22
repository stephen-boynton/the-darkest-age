import { findPairableSlot, livingEnemies } from './resolve.js';
import { computeValidActions } from './valid-actions.js';
import { defaultComboScope } from './types.js';
import type { BattleState, CardDefinition, Intent, RulesConfig } from './types.js';

/**
 * Pure AI decision function: inspects the battle state and returns exactly one intent per call, in
 * this fixed pass order: close an existing pairable combo (play an affordable synergy card whose
 * colour matches a pairable held slot), stage a synergy slot if possible, play an affordable action
 * card with a valid target, end turn. Deterministic: same seed and state produce the same intent.
 */
export function chooseEnemyIntent(state: BattleState, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig = {}): Intent {
  const comboScope = defaultComboScope(config);
  const actor = state.combatants[state.activeIndex]!;
  const actions = computeValidActions(state, cards, comboScope, state.activeIndex);
  for (const available of actions) {
    const card = cards.get(actor.hand[available.cardIndex]!)!;
    if (available.availableRows.includes('synergy') && findPairableSlot(state, actor, card.colour, comboScope)) {
      return { kind: 'PLAY_CARD', cardIndex: available.cardIndex, row: 'synergy' };
    }
  }
  for (const available of actions) {
    if (available.availableRows.includes('synergy')) {
      return { kind: 'PLAY_CARD', cardIndex: available.cardIndex, row: 'synergy' };
    }
  }
  for (const available of actions) {
    if (available.availableRows.includes('action')) {
      return { kind: 'PLAY_CARD', cardIndex: available.cardIndex, row: 'action', ...enemyTarget(state, actor, available.targetIndices.length > 0) };    }
  }
  return { kind: 'END_TURN' };
}

/** Explicit target index of the actor's first living enemy when the play targets enemies. */
function enemyTarget(state: BattleState, actor: BattleState['combatants'][number], targetsEnemies: boolean): { targetIndex?: number } {
  if (!targetsEnemies) return {};
  const first = livingEnemies(state, actor)[0];
  return { targetIndex: state.combatants.indexOf(first!) };
}
