// Card/Deck/Class type definitions for the cms web tool.
// Generated from survey of data/cards/*.json, data/decks/*.json, and src/content/ load/validate logic.
import type { CanonicalClass } from "../../../content/classes.js";
import { CARD_TAGS, DAMAGE_TYPES } from "../../../rules/tags.js";

// ---------------------------------------------------------------------------
// Effect types
// ---------------------------------------------------------------------------

export type ActionEffectType =
  | "attack"
  | "defend"
  | "defend_other"
  | "apply_status"
  | "draw"
  | "lose_hp"
  | "disarm"
  | "taunt"
  | "taunt_all"
  | "vulnerable";
export type ComboEffectType =
  | "attack_all"
  | "debuff_all"
  | "heal_team"
  | "shield_team";
export type EffectType = ActionEffectType | ComboEffectType;

export const ACTION_EFFECT_TYPES: ActionEffectType[] = [
  "attack",
  "defend",
  "defend_other",
  "apply_status",
  "draw",
  "lose_hp",
  "disarm",
  "taunt",
  "taunt_all",
  "vulnerable",
];
export const COMBO_EFFECT_TYPES: ComboEffectType[] = [
  "attack_all",
  "debuff_all",
  "heal_team",
  "shield_team",
];
export const ALL_EFFECT_TYPES: EffectType[] = [
  ...ACTION_EFFECT_TYPES,
  ...COMBO_EFFECT_TYPES,
];

// ---------------------------------------------------------------------------
// Effect params (type-specific)
// ---------------------------------------------------------------------------

export interface AttackParams {
  damage: number; // integer, > 0
}

export interface DefendParams {
  block: number; // integer, > 0
}

/** Block for one chosen ally other than the player. */
export interface DefendOtherParams {
  block: number; // integer, > 0
}

export interface ApplyStatusParams {
  status_type: string; // non-empty
  magnitude: number; // integer, non-zero (can be negative)
  duration: number; // integer, > 0
  target?: "self" | "enemy"; // optional, defaults to self in engine
}

/** Cards drawn by the player. */
export interface DrawParams {
  amount: number; // integer, > 0
}

/** HP the player loses (not damage: Block doesn't stop it). */
export interface LoseHpParams {
  amount: number; // integer, >= 1
}

/** Turns an enemy is disarmed for: it can't play cards that deal damage. */
export interface DisarmParams {
  duration: number; // integer, >= 1
}

/** Turns an enemy (or every enemy, for taunt_all) is taunted for. */
export interface TauntParams {
  duration: number; // integer, >= 1
}

/** Vulnerable on one enemy: hits from cards with `tag` deal more damage per stack, for `duration` turns. */
export interface VulnerableParams {
  tag: string; // a card tag: a damage type, or the derived "damage" (all damage)
  amount: number; // integer, >= 1 (stacks)
  duration: number; // integer, >= 1
}

export interface AttackAllParams {
  damage: number; // integer, > 0
}

export interface DebuffAllParams {
  status_type: string;
  magnitude: number;
  duration: number;
  target?: "self" | "enemy";
}

export interface HealTeamParams {
  health: number; // integer, > 0
}

export interface ShieldTeamParams {
  block: number; // integer, > 0
}

export type EffectParams =
  | AttackParams
  | DefendParams
  | DefendOtherParams
  | ApplyStatusParams
  | DrawParams
  | LoseHpParams
  | DisarmParams
  | TauntParams
  | VulnerableParams
  | AttackAllParams
  | DebuffAllParams
  | HealTeamParams
  | ShieldTeamParams;

// Discriminated union helpers
export function effectParamsForType(type: "attack"): AttackParams;
export function effectParamsForType(type: "defend"): DefendParams;
export function effectParamsForType(type: "defend_other"): DefendOtherParams;
export function effectParamsForType(type: "apply_status"): ApplyStatusParams;
export function effectParamsForType(type: "draw"): DrawParams;
export function effectParamsForType(type: "lose_hp"): LoseHpParams;
export function effectParamsForType(type: "disarm"): DisarmParams;
export function effectParamsForType(type: "taunt" | "taunt_all"): TauntParams;
export function effectParamsForType(type: "vulnerable"): VulnerableParams;
export function effectParamsForType(type: "attack_all"): AttackAllParams;
export function effectParamsForType(type: "debuff_all"): DebuffAllParams;
export function effectParamsForType(type: "heal_team"): HealTeamParams;
export function effectParamsForType(type: "shield_team"): ShieldTeamParams;
export function effectParamsForType(type: EffectType): EffectParams {
  switch (type) {
    case "attack":
      return { damage: 1 };
    case "defend":
    case "defend_other":
      return { block: 1 };
    case "apply_status":
      return { status_type: "", magnitude: 1, duration: 1 };
    case "draw":
    case "lose_hp":
      return { amount: 1 };
    case "disarm":
    case "taunt":
    case "taunt_all":
      return { duration: 1 };
    case "vulnerable":
      return { tag: DAMAGE_TYPES[0], amount: 1, duration: 1 };
    case "attack_all":
      return { damage: 1 };
    case "debuff_all":
      return { status_type: "", magnitude: 1, duration: 1 };
    case "heal_team":
      return { health: 1 };
    case "shield_team":
      return { block: 1 };
  }
}

// ---------------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------------

export type ConditionType =
  | "self_hp_below"
  | "target_hp_below"
  | "self_has_status"
  | "did_not_defend_last_turn"
  | "ally_has_synergy_staged";

export const CONDITION_TYPES: ConditionType[] = [
  "self_hp_below",
  "target_hp_below",
  "self_has_status",
  "did_not_defend_last_turn",
  "ally_has_synergy_staged",
];

export interface SelfHpBelowCondition {
  type: "self_hp_below";
  threshold: number; // 0.0 to 1.0
}

export interface TargetHpBelowCondition {
  type: "target_hp_below";
  threshold: number; // 0.0 to 1.0
}

export interface SelfHasStatusCondition {
  type: "self_has_status";
  status: string; // non-empty
}

export interface DidNotDefendLastTurnCondition {
  type: "did_not_defend_last_turn";
}

export interface AllyHasSynergyStagedCondition {
  type: "ally_has_synergy_staged";
  color?: string; // optional color filter
}

export type Condition =
  | SelfHpBelowCondition
  | TargetHpBelowCondition
  | SelfHasStatusCondition
  | DidNotDefendLastTurnCondition
  | AllyHasSynergyStagedCondition;

// ---------------------------------------------------------------------------
// Card mode (Action or Synergy)
// ---------------------------------------------------------------------------

export interface CardMode {
  cost: number; // integer, >= 0
  effect_type: EffectType;
  effect_params: EffectParams;
  conditions?: Condition[]; // optional, default []
  combo_effect?: { effect_type: EffectType; effect_params: EffectParams }; // optional
}

// ---------------------------------------------------------------------------
// Shared validation
// ---------------------------------------------------------------------------

export interface FieldError {
  field: string;
  message: string;
}

// ---------------------------------------------------------------------------
// Card definition
// ---------------------------------------------------------------------------

export interface CardDefinition {
  id: string; // non-empty, becomes filename
  name: string; // non-empty, display name

  // Action mode (top-level legacy shape)
  // Required UNLESS the card is synergy-only (has 'synergy' block but no top-level cost/effect_type/effect_params)
  cost?: number; // integer, >= 0
  effect_type?: EffectType;
  effect_params?: EffectParams;

  // Optional card properties
  exhaust?: boolean; // default false
  art_family?: string; // e.g. "Attack_Card", defaults ""
  art_tier?: number; // integer, default 1

  // Synergy mode block (optional)
  synergy?: CardMode;

  // Optional top-level combo_effect (engine validates and parses it in any
  // mode block — ticket 09 parity)
  combo_effect?: { effect_type: EffectType; effect_params: EffectParams };
}

// ---------------------------------------------------------------------------
// Deck definition
// ---------------------------------------------------------------------------

/** One canonical deck as decks.json stores it, keyed by its id. */
export interface CanonicalDeckEntry {
  name: string;
  description: string;
  cards: string[]; // card IDs, duplicates allowed
}

/** A canonical deck with its id: the document the editor loads and saves. */
export interface DeckDefinition extends CanonicalDeckEntry {
  id: string;
}

// ---------------------------------------------------------------------------
// Class definition
// ---------------------------------------------------------------------------

/** One canonical class as classes.json stores it, keyed by its id (the game's own shape). */
export type CanonicalClassEntry = CanonicalClass;

/** A canonical class with its id: the document the editor loads and saves. */
export type ClassDefinition = CanonicalClassEntry & { id: string };

// ---------------------------------------------------------------------------
// Art mapping
// ---------------------------------------------------------------------------

export type ArtFamily =
  | "Attack"
  | "Bleeding"
  | "Charm"
  | "Cloud"
  | "Defense"
  | "Demon"
  | "Earth"
  | "Fire"
  | "Heal"
  | "Light"
  | "Moon"
  | "Plant"
  | "Poison"
  | "Slime"
  | "Soul"
  | "Sound"
  | "Sun"
  | "Thunder"
  | "Void"
  | "Water";

export const ART_FAMILIES: ArtFamily[] = [
  "Attack",
  "Bleeding",
  "Charm",
  "Cloud",
  "Defense",
  "Demon",
  "Earth",
  "Fire",
  "Heal",
  "Light",
  "Moon",
  "Plant",
  "Poison",
  "Slime",
  "Soul",
  "Sound",
  "Sun",
  "Thunder",
  "Void",
  "Water",
];

export const ART_TIERS: Record<ArtFamily, number[]> = {
  Attack: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Bleeding: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Charm: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Cloud: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Defense: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Demon: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Earth: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Fire: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Heal: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Light: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Moon: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Plant: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Poison: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Slime: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Soul: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Sound: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Sun: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Thunder: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Void: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Water: [1, 2, 3, 4, 5, 6, 7, 8, 9],
};

// ---------------------------------------------------------------------------
// Validation helpers (mirrors ContentValidator rules)
// ---------------------------------------------------------------------------

export function validateCardDefinition(card: CardDefinition): string[] {
  const errors: string[] = [];

  if (!card.id || card.id.trim() === "")
    errors.push("id is required and must be non-empty");
  if (!card.name || card.name.trim() === "")
    errors.push("name is required and must be non-empty");

  const hasAction =
    card.cost !== undefined ||
    card.effect_type !== undefined ||
    card.effect_params !== undefined;
  const hasSynergy = card.synergy !== undefined;

  if (!hasSynergy) {
    // Action mode required when no synergy block
    if (card.cost === undefined)
      errors.push("cost is required for Action mode");
    if (card.effect_type === undefined)
      errors.push("effect_type is required for Action mode");
    if (card.effect_params === undefined)
      errors.push("effect_params is required for Action mode");
  } else if (hasAction) {
    // Partial top-level block alongside synergy — all three must be present
    if (card.cost === undefined)
      errors.push("cost is required when Action fields are present");
    if (card.effect_type === undefined)
      errors.push("effect_type is required when Action fields are present");
    if (card.effect_params === undefined)
      errors.push("effect_params is required when Action fields are present");
  }

  if (card.cost !== undefined) {
    if (!Number.isInteger(card.cost)) errors.push("cost must be an integer");
    else if (card.cost < 0) errors.push("cost must be non-negative");
  }

  if (card.effect_type !== undefined) {
    if (!ALL_EFFECT_TYPES.includes(card.effect_type))
      errors.push(`effect_type must be one of: ${ALL_EFFECT_TYPES.join(", ")}`);
    else {
      const epErrors = validateEffectParams(
        card.effect_type,
        card.effect_params ?? {},
      );
      errors.push(...epErrors.map((e) => `effect_params: ${e}`));
    }
  }

  if (card.synergy) {
    errors.push(...validateCardMode(card.synergy, "synergy"));
  }

  // Ticket 09: top-level combo_effect is part of the engine surface; the tool
  // must express and validate it in the Action mode too.
  if (card.combo_effect !== undefined) {
    const ce = card.combo_effect;
    if (!ALL_EFFECT_TYPES.includes(ce.effect_type)) {
      errors.push(
        `combo_effect.effect_type must be one of: ${ALL_EFFECT_TYPES.join(", ")}`,
      );
    }
    if (ce.effect_params === undefined) {
      errors.push("combo_effect.effect_params is required");
    } else {
      const ceErrors = validateEffectParams(ce.effect_type, ce.effect_params);
      errors.push(...ceErrors.map((e) => `combo_effect.effect_params: ${e}`));
    }
  }

  return errors;
}

export function validateCardMode(mode: CardMode, prefix: string): string[] {
  const errors: string[] = [];

  if (!Number.isInteger(mode.cost))
    errors.push(`${prefix}.cost must be an integer`);
  else if (mode.cost < 0) errors.push(`${prefix}.cost must be non-negative`);

  if (!ALL_EFFECT_TYPES.includes(mode.effect_type))
    errors.push(
      `${prefix}.effect_type must be one of: ${ALL_EFFECT_TYPES.join(", ")}`,
    );

  const epErrors = validateEffectParams(mode.effect_type, mode.effect_params);
  errors.push(...epErrors.map((e) => `${prefix}.effect_params: ${e}`));

  if (mode.conditions) {
    mode.conditions.forEach((cond, i) => {
      const cErrors = validateCondition(cond);
      errors.push(...cErrors.map((e) => `${prefix}.conditions[${i}].${e}`));
    });
  }

  // Ticket 09: combo_effect must be validated, never silently accepted.
  if (mode.combo_effect !== undefined) {
    const ce = mode.combo_effect;
    if (!ALL_EFFECT_TYPES.includes(ce.effect_type)) {
      errors.push(
        `${prefix}.combo_effect.effect_type must be one of: ${ALL_EFFECT_TYPES.join(", ")}`,
      );
    }
    if (ce.effect_params === undefined) {
      errors.push(`${prefix}.combo_effect.effect_params is required`);
    } else {
      const ceErrors = validateEffectParams(ce.effect_type, ce.effect_params);
      errors.push(
        ...ceErrors.map((e) => `${prefix}.combo_effect.effect_params: ${e}`),
      );
    }
  }

  return errors;
}

export function validateEffectParams(
  effectType: EffectType,
  params: unknown,
): string[] {
  const errors: string[] = [];

  switch (effectType) {
    case "attack":
    case "attack_all": {
      const p = params as AttackParams | AttackAllParams;
      if (p.damage === undefined) errors.push("'damage' is required");
      else if (!Number.isInteger(p.damage))
        errors.push("'damage' must be an integer");
      else if (p.damage <= 0) errors.push("'damage' must be positive");
      break;
    }
    case "defend":
    case "defend_other":
    case "shield_team": {
      const p = params as DefendParams | DefendOtherParams | ShieldTeamParams;
      if (p.block === undefined) errors.push("'block' is required");
      else if (!Number.isInteger(p.block))
        errors.push("'block' must be an integer");
      else if (p.block <= 0) errors.push("'block' must be positive");
      break;
    }
    case "apply_status":
    case "debuff_all": {
      const p = params as ApplyStatusParams | DebuffAllParams;
      if (p.status_type === undefined || p.status_type === "")
        errors.push("'status_type' is required and must be non-empty");
      if (p.magnitude === undefined) errors.push("'magnitude' is required");
      else if (!Number.isInteger(p.magnitude))
        errors.push("'magnitude' must be an integer");
      else if (p.magnitude === 0) errors.push("'magnitude' must be non-zero");
      if (p.duration === undefined) errors.push("'duration' is required");
      else if (!Number.isInteger(p.duration))
        errors.push("'duration' must be an integer");
      else if (p.duration <= 0) errors.push("'duration' must be positive");
      if (
        "target" in p &&
        p.target !== undefined &&
        p.target !== "self" &&
        p.target !== "enemy"
      ) {
        errors.push("'target' must be 'self' or 'enemy'");
      }
      break;
    }
    case "draw":
    case "lose_hp": {
      const p = params as DrawParams | LoseHpParams;
      if (p.amount === undefined) errors.push("'amount' is required");
      else if (!Number.isInteger(p.amount))
        errors.push("'amount' must be an integer");
      else if (p.amount <= 0) errors.push("'amount' must be positive");
      break;
    }
    case "disarm":
    case "taunt":
    case "taunt_all": {
      const p = params as DisarmParams;
      if (p.duration === undefined) errors.push("'duration' is required");
      else if (!Number.isInteger(p.duration))
        errors.push("'duration' must be an integer");
      else if (p.duration <= 0) errors.push("'duration' must be positive");
      break;
    }
    case "vulnerable": {
      const p = params as VulnerableParams;
      if (!(CARD_TAGS as readonly string[]).includes(p.tag))
        errors.push(`'tag' must be one of: ${CARD_TAGS.join(", ")}`);
      if (p.amount === undefined) errors.push("'amount' is required");
      else if (!Number.isInteger(p.amount))
        errors.push("'amount' must be an integer");
      else if (p.amount <= 0) errors.push("'amount' must be positive");
      if (p.duration === undefined) errors.push("'duration' is required");
      else if (!Number.isInteger(p.duration))
        errors.push("'duration' must be an integer");
      else if (p.duration <= 0) errors.push("'duration' must be positive");
      break;
    }
    case "heal_team": {
      const p = params as HealTeamParams;
      if (p.health === undefined) errors.push("'health' is required");
      else if (!Number.isInteger(p.health))
        errors.push("'health' must be an integer");
      else if (p.health <= 0) errors.push("'health' must be positive");
      break;
    }
  }

  return errors;
}

export function validateCondition(condition: Condition): string[] {
  const errors: string[] = [];

  if (!CONDITION_TYPES.includes(condition.type)) {
    errors.push(`type must be one of: ${CONDITION_TYPES.join(", ")}`);
    return errors;
  }

  switch (condition.type) {
    case "self_hp_below":
    case "target_hp_below": {
      const c = condition as SelfHpBelowCondition | TargetHpBelowCondition;
      if (c.threshold === undefined) errors.push("'threshold' is required");
      else if (
        typeof c.threshold !== "number" ||
        c.threshold < 0 ||
        c.threshold > 1
      ) {
        errors.push("'threshold' must be a number between 0 and 1");
      }
      break;
    }
    case "self_has_status": {
      const c = condition as SelfHasStatusCondition;
      if (!c.status || c.status === "")
        errors.push("'status' is required and must be non-empty");
      break;
    }
    case "did_not_defend_last_turn":
      // no params
      break;
    case "ally_has_synergy_staged": {
      // color is optional; presence is validated by the consumer
      void (condition as AllyHasSynergyStagedCondition).color;
      break;
    }
  }

  return errors;
}
