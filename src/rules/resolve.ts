import type { BattleEvent, BattleState, CardDefinition, Intent } from './types.js';

/** Pure rules seam: callers receive a new state and events; the input is never mutated. */
export function resolve(state: BattleState, intent: Intent | null, cards: ReadonlyMap<string, CardDefinition>): { state: BattleState; events: BattleEvent[] } {
  const draft = structuredClone(state); const events: BattleEvent[] = [];
  if (draft.phase === 'BATTLE_OVER') return { state: draft, events };
  if (intent?.kind === 'END_TURN') {
    draft.combatants[draft.activeIndex]!.energy = draft.combatants[draft.activeIndex]!.maxEnergy;
    draft.activeIndex = nextLivingIndex(draft);
    if (draft.activeIndex <= state.activeIndex) draft.turnNumber++;
    events.push({ type: 'TurnStarted', turnNumber: draft.turnNumber, activeIndex: draft.activeIndex });
  } else if (intent?.kind === 'PLAY_CARD') {
    const actor = draft.combatants[draft.activeIndex]!;
    const cardId = actor.hand[intent.cardIndex]; const card = cardId ? cards.get(cardId) : undefined;
    if (card) {
      actor.hand.splice(intent.cardIndex, 1);
      actor.energy -= intent.row === 'action' ? card.actionCost : card.synergyCost;
      const destination = intent.row === 'action' ? 'discard' : 'exhaust';
      (destination === 'discard' ? actor.discard : actor.exhaust).push(card.id);
      events.push({ type: 'CardPlayed', combatantIndex: draft.activeIndex, cardId: card.id, row: intent.row, destination });
    }
  }
  return { state: draft, events };
}
function nextLivingIndex(state: BattleState): number {
  for (let offset = 1; offset <= state.combatants.length; offset++) {
    const index = (state.activeIndex + offset) % state.combatants.length;
    if (state.combatants[index]!.alive) return index;
  }
  return state.activeIndex;
}
