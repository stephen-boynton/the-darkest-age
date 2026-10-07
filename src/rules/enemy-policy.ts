import { aiProfileOf } from './ai-profiles.js';
import { findPairableSlot } from './resolve.js';
import { planTurn } from './turn-planner.js';
import { computeValidActions } from './valid-actions.js';
import { defaultComboScope } from './types.js';
import type { BattleState, CardDefinition, Intent, RulesConfig } from './types.js';

/**
 * Pure AI decision function: inspects the battle state and returns exactly one intent per call, played the
 * way the active combatant's AI profile says. Deterministic: same seed and state produce the same intent.
 */
export function chooseEnemyIntent(state: BattleState, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig = {}): Intent {
  const profile = aiProfileOf(state.combatants[state.activeIndex]!, config.aiProfiles);
  switch (profile.search) {
    case 'passOrder': return passOrderIntent(state, cards, config);
    case 'turnPlan': return planTurn(state, cards, config, profile);
  }
}

/**
 * The `rules` profile's fixed pass order: close an existing pairable combo (stage an affordable card whose
 * combo key matches a pairable slot, an ally's or its own from earlier this turn), stage a combo-capable card
 * if possible (so a second one this turn self-combos), play an affordable card with a valid target, end turn.
 */
function passOrderIntent(state: BattleState, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig): Intent {
  const comboScope = defaultComboScope(config);
  const actor = state.combatants[state.activeIndex]!;
  const actions = computeValidActions(state, cards, comboScope, state.activeIndex);
  for (const available of actions) {
    const card = cards.get(actor.hand[available.cardIndex]!)!;
    if (available.availableRows.includes('stage') && findPairableSlot(state, actor, card.combo!.key, comboScope)) {
      return { kind: 'PLAY_CARD', cardIndex: available.cardIndex, row: 'stage' };
    }
  }
  for (const available of actions) {
    if (available.availableRows.includes('stage')) {
      return { kind: 'PLAY_CARD', cardIndex: available.cardIndex, row: 'stage' };
    }
  }
  for (const available of actions) {
    if (available.availableRows.includes('action')) {
      return { kind: 'PLAY_CARD', cardIndex: available.cardIndex, row: 'action', ...firstTarget(available.targetIndices.action) };
    }
  }
  return { kind: 'END_TURN' };
}

/** Explicit target: the play's first valid target (its first living enemy, or first other living ally), if it takes one. */
function firstTarget(targetIndices: readonly number[]): { targetIndex?: number } {
  return targetIndices.length === 0 ? {} : { targetIndex: targetIndices[0]! };
}
