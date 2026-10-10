// Player-experience settings (settings.json) shared by the server, the client, and the card editor.
// Pure: no JSON imports and no DOM, so every surface can bundle it. `src/content/data/settings.ts`
// loads the canonical file.
import { DEFAULT_PLANNER_PROFILE, type ScoringWeights, type TurnPlanProfile } from '../rules/ai-profiles.js';
import { DEFAULT_INITIATIVE_DIE } from '../rules/initiative.js';
import { DIE_SIDES } from '../rules/roll.js';
import { defaultVulnerablePercentPerStack, type RulesConfig } from '../rules/types.js';

/** The planner AI's tunables: its per-decision node budget and its end-of-turn scoring weights. */
export interface PlannerSettings {
  readonly nodeBudget: number;
  readonly weights: ScoringWeights;
}

/** Everything a player feels that is not card or class content. Times are milliseconds. */
export interface Settings {
  /** How long a player has to act on their turn before it is ended for them. */
  readonly turnMs: number;
  /** How long each replayed battle event is held on screen. */
  readonly eventMs: number;
  /** How long a rolled die is held, so it reads before its outcome plays. */
  readonly dieRolledMs: number;
  /** How long the client pauses at the start of an AI seat's turn before its first play. */
  readonly aiThinkMs: number;
  /** Sides of the die each combatant rolls for initiative. */
  readonly initiativeDie: number;
  /** The extra damage, in percent, each stack of a Vulnerable status adds to hits from matching cards. */
  readonly vulnerablePercentPerStack: number;
  readonly planner: PlannerSettings;
}

/** The numeric fields of `Settings` a form edits directly, with their allowed ranges. */
export interface NumericSettingSpec {
  readonly min: number;
  readonly max: number;
  readonly integer: boolean;
}

/**
 * The allowed range of each scalar setting. `eventMs` has a floor because the battle stage's feedback tweens
 * (up to 500 ms) must finish inside the shortest event hold.
 */
export const SETTING_RANGES = {
  turnMs: { min: 5_000, max: 600_000, integer: true },
  eventMs: { min: 500, max: 5_000, integer: true },
  dieRolledMs: { min: 500, max: 10_000, integer: true },
  aiThinkMs: { min: 0, max: 10_000, integer: true },
  vulnerablePercentPerStack: { min: 1, max: 100, integer: true },
  nodeBudget: { min: 1, max: 100_000, integer: true },
  weight: { min: 0, max: 1_000, integer: false }
} as const satisfies Record<string, NumericSettingSpec>;

export const SCORING_WEIGHT_KEYS: readonly (keyof ScoringWeights)[] = [
  'enemyHpLost', 'enemiesKilled', 'ownHp', 'alliesLost', 'blockStanding', 'statusValue', 'stagedSynergy', 'unspentEnergy'
];

/** The settings the game plays with when `settings.json` is absent: today's behaviour, unchanged. */
export const DEFAULT_SETTINGS: Settings = {
  turnMs: 60_000,
  eventMs: 600,
  dieRolledMs: 900,
  aiThinkMs: 0,
  initiativeDie: DEFAULT_INITIATIVE_DIE,
  vulnerablePercentPerStack: defaultVulnerablePercentPerStack(undefined),
  planner: { nodeBudget: DEFAULT_PLANNER_PROFILE.nodeBudget, weights: { ...DEFAULT_PLANNER_PROFILE.weights } }
};

const TOP_FIELDS: ReadonlySet<string> = new Set(['turnMs', 'eventMs', 'dieRolledMs', 'aiThinkMs', 'initiativeDie', 'vulnerablePercentPerStack', 'planner']);
const PLANNER_FIELDS: ReadonlySet<string> = new Set(['nodeBudget', 'weights']);

/**
 * Validates a raw `settings.json` value, throwing on the first problem. The one copy of the settings rules:
 * the server, the client and the card editor's store all use it. Every field is required, so a saved file is
 * always complete, except `vulnerablePercentPerStack`, which defaults when absent.
 */
export function validateSettings(raw: unknown): Settings {
  const fail = (problem: string): never => { throw new Error(`Settings ${problem}`); };
  const object = (value: unknown, where: string): Record<string, unknown> => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return fail(`${where} is not an object`);
    return value as Record<string, unknown>;
  };
  const number = (value: unknown, name: string, range: NumericSettingSpec): number => {
    const ok = typeof value === 'number' && Number.isFinite(value) && (!range.integer || Number.isInteger(value)) && value >= range.min && value <= range.max;
    if (!ok) fail(`has an invalid ${name} (${range.integer ? 'an integer' : 'a number'} from ${range.min} to ${range.max}): ${String(value)}`);
    return value as number;
  };

  const entry = object(raw, 'value');
  const extra = Object.keys(entry).find(key => !TOP_FIELDS.has(key));
  if (extra !== undefined) fail(`has an unexpected field: ${extra}`);
  const planner = object(entry.planner, 'planner');
  const extraPlanner = Object.keys(planner).find(key => !PLANNER_FIELDS.has(key));
  if (extraPlanner !== undefined) fail(`planner has an unexpected field: ${extraPlanner}`);
  const weights = object(planner.weights, 'planner.weights');
  const extraWeight = Object.keys(weights).find(key => !(SCORING_WEIGHT_KEYS as readonly string[]).includes(key));
  if (extraWeight !== undefined) fail(`planner.weights has an unexpected field: ${extraWeight}`);

  const initiativeDie = entry.initiativeDie;
  if (!(DIE_SIDES as readonly unknown[]).includes(initiativeDie)) fail(`has an invalid initiativeDie (one of ${DIE_SIDES.join(', ')}): ${String(initiativeDie)}`);

  const validated = {} as Record<keyof ScoringWeights, number>;
  for (const key of SCORING_WEIGHT_KEYS) validated[key] = number(weights[key], `planner.weights.${key}`, SETTING_RANGES.weight);
  return {
    turnMs: number(entry.turnMs, 'turnMs', SETTING_RANGES.turnMs),
    eventMs: number(entry.eventMs, 'eventMs', SETTING_RANGES.eventMs),
    dieRolledMs: number(entry.dieRolledMs, 'dieRolledMs', SETTING_RANGES.dieRolledMs),
    aiThinkMs: number(entry.aiThinkMs, 'aiThinkMs', SETTING_RANGES.aiThinkMs),
    initiativeDie: initiativeDie as number,
    vulnerablePercentPerStack: entry.vulnerablePercentPerStack === undefined
      ? DEFAULT_SETTINGS.vulnerablePercentPerStack
      : number(entry.vulnerablePercentPerStack, 'vulnerablePercentPerStack', SETTING_RANGES.vulnerablePercentPerStack),
    planner: { nodeBudget: number(planner.nodeBudget, 'planner.nodeBudget', SETTING_RANGES.nodeBudget), weights: validated }
  };
}

/** The rules-facing part of the settings: what `BattleSession`, `chooseEnemyIntent` and `resolve` read (ADR 0009). */
export function rulesConfigFor(settings: Settings): RulesConfig {
  const planner: TurnPlanProfile = { search: 'turnPlan', nodeBudget: settings.planner.nodeBudget, weights: { ...settings.planner.weights } };
  return { initiativeDie: settings.initiativeDie, vulnerablePercentPerStack: settings.vulnerablePercentPerStack, aiProfiles: { planner } };
}
