import type { CardDefinition } from '../../rules/types.js';

export const cards: CardDefinition[] = [
  { id: 'attack', name: 'Attack', colour: 'red', actionCost: 1, synergyCost: 1, action: [{ kind: 'damage', amount: 6 }] },
  { id: 'defend', name: 'Defend', colour: 'blue', actionCost: 1, synergyCost: 1, action: [{ kind: 'defend', amount: 5 }] },
  { id: 'ember', name: 'Ember', colour: 'red', actionCost: 1, synergyCost: 1, synergy: { effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } },
  { id: 'mend', name: 'Mend', colour: 'green', actionCost: 1, synergyCost: 1, synergy: { effect: { kind: 'heal', amount: 5 }, expiresAfterTurn: 1 } }
];
