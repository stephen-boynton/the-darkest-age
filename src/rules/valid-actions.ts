import { pairingBlocked, rowAvailable, rowCost } from './resolve.js';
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
      const rejection = rowGate(card, row, actor.energy)
        ?? (row === 'synergy' && card && pairingBlocked(state, actor, card, comboScope)
          ? 'combo_blocked' : undefined);
      if (rejection) {
        unavailableReasons[row] = rejection;
      } else {
        const playCard = card as CardDefinition;
        availableRows.push(row);
        const targetsEnemies = row === 'action'
          ? (playCard.action as readonly Effect[]).some(e => e.kind === 'damage' || e.kind === 'poison')
          : playCard.synergy !== undefined && (playCard.synergy.effect.kind === 'damage' || playCard.synergy.effect.kind === 'poison');
        if (targetsEnemies && targetIndices.length === 0) {
          targetIndices.push(...enemyIndices);
        }
      }
    }
    return { cardIndex, availableRows, unavailableReasons, targetIndices };
  });
}

/** Governing condition for playing `card` in `row` with `energy`: undefined when playable, else the rejection reason. */
function rowGate(card: CardDefinition | undefined, row: CardRow, energy: number): RejectReason | undefined {
  if (!card || !rowAvailable(card, row)) return 'row_unavailable';
  return energy < rowCost(card, row) ? 'insufficient_resource' : undefined;
}
