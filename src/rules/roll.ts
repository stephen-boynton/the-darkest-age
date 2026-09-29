/**
 * The Roll's die arithmetic: which dice exist, what a Hit number means and how a random step becomes a
 * face. Pure and dependency-free, so content validation, the card editor, the balance run and the client
 * can mirror the rules from this one place.
 */

import type { CardDefinition, RollEffect } from './types.js';

/** The die sizes a Roll may use, smallest first. */
export const DIE_SIDES = [4, 6, 8, 10, 12, 20] as const;
export type DieSides = typeof DIE_SIDES[number];

/** Whether `value` is an allowed die size. */
export function isDieSides(value: unknown): value is DieSides {
  return (DIE_SIDES as readonly unknown[]).includes(value);
}

/** Whether `hitsOn` is a valid Hit number for a die of `sides`: an integer with 2 ≤ hitsOn ≤ sides. */
export function isValidHitsOn(sides: number, hitsOn: unknown): hitsOn is number {
  return typeof hitsOn === 'number' && Number.isInteger(hitsOn) && hitsOn >= 2 && hitsOn <= sides;
}

/** The exact chance a roll hits: the share of faces at or above the Hit number, (sides − hitsOn + 1) / sides. */
export function hitChance(sides: number, hitsOn: number): number {
  return (sides - hitsOn + 1) / sides;
}

/** The face a random step in [0, 1) rolls on a die of `sides`: floor(value × sides) + 1. */
export function rollFace(value: number, sides: number): number {
  return Math.floor(value * sides) + 1;
}

/** The card's Roll, when its action list holds one (at most one per card): a play of it in the action row is a chance play. */
export function rollOf(card: CardDefinition | null | undefined): RollEffect | undefined {
  return card?.action?.find((effect): effect is RollEffect => effect.kind === 'roll');
}
