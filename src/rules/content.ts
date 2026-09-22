import type { CardDefinition } from './types.js';

export function validateCards(cards: readonly CardDefinition[]): void {
  const ids = new Set<string>();
  for (const card of cards) {
    if (!card.id || ids.has(card.id)) throw new Error(`Invalid or duplicate card id: ${card.id}`);
    if (card.actionCost < 0 || card.synergyCost < 0) throw new Error(`Negative card cost: ${card.id}`);
    ids.add(card.id);
  }
}
export function cardIndex(cards: readonly CardDefinition[]): ReadonlyMap<string, CardDefinition> {
  validateCards(cards); return new Map(cards.map(card => [card.id, card]));
}
