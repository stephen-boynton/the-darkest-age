import type { BattleEvent, BattleState, Combatant } from './types.js';

/** Every trait kind: a closed list; a class names one and authors its parameters (ADR 0011). */
export const TRAIT_KINDS = ['startingBlock', 'firstDamageImmunity'] as const;
export type TraitKind = typeof TRAIT_KINDS[number];

/** A class's trait as it reaches rules: a kind plus that kind's parameters. */
export type Trait =
  /** The owner opens the battle holding `amount` block: ordinary round-1 block, unscaled by statuses. */
  | { kind: 'startingBlock'; amount: number }
  /** The owner's first damage hit of 1 or more is negated whole, before block. Poison and HP loss are not damage. */
  | { kind: 'firstDamageImmunity' };

export function isTraitKind(value: unknown): value is TraitKind {
  return (TRAIT_KINDS as readonly unknown[]).includes(value);
}

/**
 * How one trait kind behaves. Like status behaviour, it lives here in code, never in battle state; unlike a
 * status, a trait is fixed for the battle: no card applies, removes or re-arms it.
 */
interface TraitBehaviour {
  /** Runs once while the battle is built, before round 1's initiative. */
  onBattleStart?(owner: Combatant, trait: Trait): void;
  /** Whether an incoming damage hit (already ≥ 1) is negated whole; a negating trait is spent by it. */
  negatesDamage?: boolean;
}

const TRAIT_BEHAVIOURS: Readonly<Record<TraitKind, TraitBehaviour>> = {
  startingBlock: {
    onBattleStart(owner, trait) {
      if (trait.kind === 'startingBlock') owner.block += trait.amount;
    }
  },
  firstDamageImmunity: { negatesDamage: true }
};

/** Applies the owner's battle-start trait, if any. */
export function applyBattleStartTrait(owner: Combatant): void {
  if (owner.trait) TRAIT_BEHAVIOURS[owner.trait.kind].onBattleStart?.(owner, owner.trait);
}

/**
 * Whether the target's unspent trait negates this damage hit; if so the trait is spent and `TraitTriggered`
 * records the prevented amount. A hit below 1 never triggers it.
 */
export function negateDamageByTrait(state: BattleState, target: Combatant, amount: number, events: BattleEvent[]): boolean {
  if (amount < 1 || !target.trait || target.traitSpent || !TRAIT_BEHAVIOURS[target.trait.kind].negatesDamage) return false;
  target.traitSpent = true;
  events.push({ type: 'TraitTriggered', combatantIndex: state.combatants.indexOf(target), kind: target.trait.kind, amount });
  return true;
}
