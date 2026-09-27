import { playGate } from './resolve.js';
import type { BattleState, CardDefinition, CardRow, ComboScope, Effect, RejectReason, ValidAction } from './types.js';

/**
 * Pure per-card action availability for `combatantIndex`: per-row availability, rejection reasons,
 * and valid target indices. Shared by the human-facing getValidActions gate and the AI policy, so
 * both validation paths answer from one code path. No turn/controller gating happens here.
 */
export function computeValidActions(state: BattleState, cards: ReadonlyMap<string, CardDefinition>, comboScope: ComboScope, combatantIndex: number): ValidAction[] {
  const actor = state.combatants[combatantIndex];
  if (!actor) return [];
  const enemyIndices = state.combatants
    .map((c, i) => (c.alive && c.team !== actor.team ? i : -1)).filter(i => i >= 0);
  return actor.hand.map((cardId, cardIndex) => {
    const card = cards.get(cardId);
    const availableRows: CardRow[] = [];
    const unavailableReasons: Partial<Record<CardRow, RejectReason>> = {};
    const targetIndices: number[] = [];
    for (const row of ['action', 'synergy'] as const) {
      const rejection = playGate(state, actor, card, row, comboScope);
      if (rejection) {
        unavailableReasons[row] = rejection;
      } else {
        const playCard = card as CardDefinition;
        availableRows.push(row);
        // A staged card's target is where its fallback lands, and where its combo effect aims.
        const effects = row === 'action'
          ? playCard.action!
          : [...(playCard.synergy!.fallback ?? []), playCard.synergy!.effect];
        const targetsEnemies = effects.some(targetsAnEnemy);
        if (targetsEnemies && targetIndices.length === 0) {
          targetIndices.push(...enemyIndices);
        }
      }
    }
    return { cardIndex, availableRows, unavailableReasons, targetIndices };
  });
}

/** Whether an effect lands on a single chosen enemy. */
function targetsAnEnemy(effect: Effect): boolean {
  return effect.kind === 'damage' || effect.kind === 'poison';
}
