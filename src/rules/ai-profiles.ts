import type { AiProfileId, Combatant } from './types.js';

/**
 * Weights on the turn planner's end-of-turn score, beneath its lexicographic won / not lost / lost ordering.
 * Every term is read from the state the plan leaves at the planner's own end of turn.
 */
export interface ScoringWeights {
  /** Per point of HP the enemy team lost this turn. */
  enemyHpLost: number;
  /** Per enemy killed this turn. */
  enemiesKilled: number;
  /** Per point of HP the planner's team holds. */
  ownHp: number;
  /** Per ally (the planner included) dead, or expected dead once the enemies have acted. */
  alliesLost: number;
  /** Per point of the planner's team's block that will still stand, and be hit, when the enemies act. */
  blockStanding: number;
  /** Per point of statuses' expected remaining value: poison and Vulnerable left on enemies, strength and frail on allies. */
  statusValue: number;
  /** Discount on the planner's own staged combo slots' expected value (the combo version if an ally may pair, else the normal action). */
  stagedSynergy: number;
  /** Penalty per energy left unspent while an affordable play remained. */
  unspentEnergy: number;
}

/**
 * An AI profile: how an AI seat plays. `passOrder` is the fixed pass order: close a pairable combo, stage a
 * combo-capable card, play the first affordable card at its first valid target, end turn. `turnPlan` is
 * the turn planner: it plans the rest of its turn and plays the first step of the best-scoring plan.
 */
export type AiProfile = { search: 'passOrder' } | TurnPlanProfile;
export interface TurnPlanProfile {
  search: 'turnPlan';
  /** The most `resolve` calls one decision may make: the planner's work is bounded by nodes, never time. */
  nodeBudget: number;
  weights: ScoringWeights;
}

/** The `planner` profile's built-in node budget and weights: the defaults a settings file overrides. */
export const DEFAULT_PLANNER_PROFILE: TurnPlanProfile = {
  search: 'turnPlan',
  nodeBudget: 2000,
  weights: { enemyHpLost: 1, enemiesKilled: 10, ownHp: 1, alliesLost: 25, blockStanding: 0.8, statusValue: 0.6, stagedSynergy: 0.5, unspentEnergy: 0.3 }
};

/** The closed table of AI profiles, keyed by the id a combatant carries in `aiProfile`. */
export const AI_PROFILES: Readonly<Record<AiProfileId, AiProfile>> = {
  rules: { search: 'passOrder' },
  planner: DEFAULT_PLANNER_PROFILE
};

/** The profile a combatant without an `aiProfile` plays. */
export const DEFAULT_AI_PROFILE: AiProfileId = 'planner';

/** Whether `id` names a profile in the table. */
export function isAiProfileId(id: string): id is AiProfileId {
  return Object.hasOwn(AI_PROFILES, id);
}

/**
 * The profile a combatant plays: its own `aiProfile`, else the default. `overrides` (`RulesConfig.aiProfiles`) take
 * precedence over the built-in table. Throws on an unknown id.
 */
export function aiProfileOf(combatant: Pick<Combatant, 'aiProfile'>, overrides?: Readonly<Partial<Record<AiProfileId, AiProfile>>>): AiProfile {
  const id = combatant.aiProfile ?? DEFAULT_AI_PROFILE;
  if (!isAiProfileId(id)) throw new Error(`unknown AI profile: ${id}`);
  return overrides?.[id] ?? AI_PROFILES[id];
}
