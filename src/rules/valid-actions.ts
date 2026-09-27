import { aimOf, playGate, synergyEffects } from './resolve.js';
import type { BattleState, CardDefinition, CardRow, ComboScope, RejectReason, ValidAction } from './types.js';

/**
 * Pure per-card action availability for `combatantIndex`: per-row availability, rejection reasons,
 * and valid target indices: living enemies for a card with a single-enemy effect, else living allies
 * other than the actor for one with a single-ally effect. Shared by the human-facing getValidActions
 * gate, intent validation and the AI policy, so every validation path answers from one code path. No
 * turn/controller gating happens here.
 */
export function computeValidActions(state: BattleState, cards: ReadonlyMap<string, CardDefinition>, comboScope: ComboScope, combatantIndex: number): ValidAction[] {
  const actor = state.combatants[combatantIndex];
  if (!actor) return [];
  const enemyIndices = state.combatants
    .map((c, i) => (c.alive && c.team !== actor.team ? i : -1)).filter(i => i >= 0);
  const otherAllyIndices = state.combatants
    .map((c, i) => (c.alive && c !== actor && c.team === actor.team ? i : -1)).filter(i => i >= 0);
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
        // A card that aims at both enemies and an ally aims at enemies; its ally effect lands on the first other ally.
        const aim = aimOf(row === 'action' ? playCard.action! : synergyEffects(playCard));
        if (targetIndices.length === 0) {
          if (aim === 'enemy') targetIndices.push(...enemyIndices);
          else if (aim === 'ally') targetIndices.push(...otherAllyIndices);
        }
      }
    }
    return { cardIndex, availableRows, unavailableReasons, targetIndices };
  });
}
