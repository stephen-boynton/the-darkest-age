import cardsJson from './cards.json' with { type: 'json' };
import type { CardDefinition } from '../../rules/types.js';

/** Shipped card definitions, validated by the content catalog at load. */
export const cards: CardDefinition[] = cardsJson as CardDefinition[];