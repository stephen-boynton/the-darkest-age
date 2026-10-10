import type { CardDefinition, Effect } from './types.js';

/** Every card tag: a closed list, so a rule can ask "does this card have tag X?" (ADR 0010). */
export const CARD_TAGS = ['damage', 'fire', 'melee', 'ranged'] as const;
export type CardTag = typeof CARD_TAGS[number];

/** The authored tags that say what kind of damage a card deals; every damage card carries at least one (ADR 0016). */
export const DAMAGE_TYPES = ['fire', 'melee', 'ranged'] as const satisfies readonly CardTag[];
export type DamageType = typeof DAMAGE_TYPES[number];

/**
 * Tags computed from a card's effects, never authored: a card deals damage when a `damage` or `damageAll`
 * effect appears anywhere on it (its action, either Roll branch or its combo effect).
 */
export const DERIVED_TAGS: readonly CardTag[] = ['damage'];

/** A card's tags: those derived from its effects plus those authored on it. */
export function cardTags(card: CardDefinition): ReadonlySet<CardTag> {
  const tags = new Set<CardTag>(card.tags ?? []);
  if (allEffects(card).some(effect => effect.kind === 'damage' || effect.kind === 'damageAll')) tags.add('damage');
  return tags;
}

export function hasTag(card: CardDefinition, tag: CardTag): boolean {
  return cardTags(card).has(tag);
}

/** Every effect on a card, Roll branches flattened in. */
export function allEffects(card: CardDefinition): Effect[] {
  const top = [...card.action, ...(card.combo ? [card.combo.effect] : [])];
  return top.flatMap(effect => (effect.kind === 'roll' ? [...effect.success, ...(effect.failure ?? [])] : [effect]));
}
