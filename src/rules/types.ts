import type { AiProfile } from './ai-profiles.js';
import type { DieSides } from './roll.js';
import type { CardTag } from './tags.js';
import type { Trait, TraitKind } from './traits.js';

export type { Trait, TraitKind } from './traits.js';

export type Mode = 'pve' | 'coop' | 'pvp';
export type Phase = 'TURN_START' | 'MAIN' | 'TURN_END' | 'BATTLE_OVER';
/** How a card is used: played for its action, or staged (pairing with a key-matching slot when one is pairable). */
export type CardRow = 'action' | 'stage';
/** Every combo key: a closed list, so a card's key is always one the rules know (ADR 0014). Two cards match when they share one. */
export const COMBO_KEYS = ['strike'] as const;
export type ComboKey = typeof COMBO_KEYS[number];
export type ComboScope = 'team' | 'any';
export type Controller = 'human' | 'ai';

export interface CardDefinition {
  id: string;
  name: string;
  colour: string;
  actionCost: number;
  /** When true, playing the card sends it to the exhaust pile instead of discard. */
  exhaust?: boolean;
  /** Authored tags; derived tags such as `damage` come from the effects and are never authored (tags.ts). */
  tags?: CardTag[];
  /** The card's normal play; also what fires when a staged slot expires unpaired. */
  action: Effect[];
  /** The amplified form of this card, which lets it stage and pair with a card sharing its combo key. */
  combo?: ComboDefinition;
  /** Authored art family/tier (see src/content/art.ts, ADR 0002); absent falls back to the card back. */
  art_family?: string;
  art_tier?: number;
}
export type Effect =
  | { kind: 'damage'; amount: number }
  | { kind: 'defend'; amount: number }
  | { kind: 'heal'; amount: number }
  | { kind: 'draw'; amount: number }
  | { kind: 'poison'; amount: number; duration: number }
  | { kind: 'strength' | 'frail'; amount: number; duration: number }
  /** Disarms one enemy for its next `duration` turns: it can't play damage-tagged cards (tags.ts). */
  | { kind: 'disarm'; duration: number }
  /** Taunts one enemy for its next `duration` turns: its enemy-aimed effects must target the taunter, and it can't play attack-all cards. */
  | { kind: 'taunt'; duration: number }
  /** Taunts every living enemy of the source for `duration` of their turns. */
  | { kind: 'tauntAll'; duration: number }
  /** Makes one enemy Vulnerable to `tag` for its next `duration` turns: `amount` stacks, each amplifying hits from cards with that tag. */
  | { kind: 'vulnerable'; tag: CardTag; amount: number; duration: number }
  | { kind: 'shieldTeam'; amount: number }
  /** Grants block, scaled by the source's statuses, to one chosen living ally other than the source. */
  | { kind: 'defendOther'; amount: number }
  /** Damages every living enemy of the source, snapshotted before the first hit. */
  | { kind: 'damageAll'; amount: number }
  /** HP loss: the source loses `amount` HP directly, skipping block and every status. Action lists only. */
  | { kind: 'loseHp'; amount: number }
  | RollEffect;
/**
 * A Roll: one die of `sides` against the Hit number `hitsOn`. A face ≥ hitsOn fires `success`; any other fires
 * `failure`, or nothing when absent. Action lists only, at most one per card, never nested (validateContent).
 */
export interface RollEffect { kind: 'roll'; sides: DieSides; hitsOn: number; success: Effect[]; failure?: Effect[] }
/** Which way a Roll lands. */
export type RollOutcome = 'success' | 'failure';
/** A predicate on the staging combatant, checked at play time; a card's conditions must all hold to stage it. */
export type StagingCondition =
  /** Holds when hp < threshold × maxHp; threshold is a fraction of max HP in (0, 1]. */
  | { type: 'selfHpBelow'; threshold: number }
  /** Holds when the combatant did not apply a defend effect during their previous own turn. */
  | { type: 'didNotDefendLastTurn' };
export interface ComboDefinition {
  key: ComboKey;
  /** Staging conditions, gating staging and pairing but never a normal play; absent or empty means none. */
  conditions?: StagingCondition[];
  /** The combo version: fires in place of the card's action when the card pairs. */
  effect: Effect;
  expiresAfterTurn: number;
}

export interface Combatant {
  id: string; name: string; team: number; controller: Controller; alive: boolean;
  /** The class this combatant plays as: opaque to rules, which never read class content. */
  classId: string;
  /** How this combatant plays when AI-controlled: an AI profile id (ai-profiles.ts); absent means the default profile. Human seats ignore it. */
  aiProfile?: string;
  hp: number; maxHp: number; energy: number; maxEnergy: number; block: number;
  /** The part of `block` gained before the current round: it clears at this combatant's next turn start, and damage spends it first. */
  expiringBlock: number;
  /** Cards drawn at the start of each of this combatant's own turns. */
  handDraw: number;
  /** Added to this combatant's d20 when initiative is rolled each round (initiative.ts). */
  initiativeBonus: number;
  /** Its class's trait (traits.ts), fixed for the battle; absent means none. */
  trait?: Trait;
  /** Whether a one-shot trait has fired this battle; present exactly when `trait` is. */
  traitSpent?: boolean;
  deck: string[]; hand: string[]; discard: string[]; exhaust: string[];
  /** Statuses keyed by kind, except Vulnerable, which holds one entry per tag (statuses.ts `vulnerableKey`). */
  statuses: Record<string, Status>;
  /** Whether the combatant applied a defend effect during their current own turn (shieldTeam and defendOther do not count). */
  defended: boolean;
  /** `defended` as it stood when the combatant's previous own turn ended. */
  defendedLastTurn: boolean;
}
/** A status held by a combatant; what each kind does lives in the status behaviour table (statuses.ts). */
export interface Status {
  amount: number; duration: number;
  /** Index of the combatant who applied the status; only Taunt carries one. */
  source?: number;
}
export interface ComboSlot {
  cardId: string; ownerIndex: number; key: ComboKey; stagedTurn: number;
  /** The living enemy, or living ally other than the owner, targeted when staging; absent when none was named. */
  targetIndex?: number;
}
/** One combatant's initiative roll for the round: the d20 face, its bonus, and their sum. */
export interface InitiativeEntry { combatantIndex: number; roll: number; bonus: number; total: number }
export interface BattleState {
  phase: Phase; turnNumber: number; activeIndex: number; rngState: number;
  combatants: Combatant[];
  /** Staged slots, at most one per owner and combo key, ordered by owner index. */
  comboSlots: ComboSlot[];
  winnerTeam: number | null;
  /** This round's turn order, highest first: every combatant alive when the round's initiative was rolled. */
  initiative: InitiativeEntry[];
}
export type Intent = { kind: 'PLAY_CARD'; cardIndex: number; row: CardRow; targetIndex?: number } | { kind: 'END_TURN' };
export type RejectReason = 'battle_over' | 'out_of_turn' | 'invalid_card_index' | 'row_unavailable' | 'insufficient_resource' | 'invalid_target' | 'condition_unmet' | 'combo_blocked' | 'disarmed' | 'taunted';

/** How round 1's turn order is formed; later rounds always roll plain initiative. */
export type BattleOpening = { kind: 'initiative' } | { kind: 'teamFirst'; team: number } | { kind: 'surprise'; team: number };
/**
 * Rules configuration; absent fields fall back to their defaults (comboScope: 'team', initiativeDie: 20, opening: a plain
 * initiative roll, the built-in AI profiles, vulnerablePercentPerStack: 25). `aiProfiles` overrides entries of `AI_PROFILES` by id.
 */
export interface RulesConfig {
  comboScope?: ComboScope;
  /** Sides of the die each combatant rolls for initiative. */
  initiativeDie?: number;
  /** Round 1's order (absent means a plain initiative roll). Read only when the battle is built: its result lives in `BattleState.initiative`. */
  opening?: BattleOpening;
  aiProfiles?: Readonly<Partial<Record<AiProfileId, AiProfile>>>;
  /** How much more damage, in percent, each Vulnerable stack makes a matching hit deal. */
  vulnerablePercentPerStack?: number;
}
/** Resolves a config's comboScope to its default ('team'). */
export function defaultComboScope(config: RulesConfig | undefined): ComboScope {
  return config?.comboScope ?? 'team';
}
/** Resolves a config's vulnerablePercentPerStack to its default (25). */
export function defaultVulnerablePercentPerStack(config: RulesConfig | undefined): number {
  return config?.vulnerablePercentPerStack ?? 25;
}
/** `targetIndices` lists, per row, the valid targets of playing the card that way: empty when the row takes none or is unavailable. */
export interface ValidAction { cardIndex: number; availableRows: CardRow[]; unavailableReasons: Partial<Record<CardRow, RejectReason>>; targetIndices: Record<CardRow, number[]>; }

export type DamageCause = 'damage' | 'poison' | 'hpLoss';

export type BattleEvent =
  /** A round's turn order, rolled before its first TurnStarted. Public: every roll is. */
  | { type: 'InitiativeRolled'; turnNumber: number; order: InitiativeEntry[] }
  | { type: 'TurnStarted'; turnNumber: number; activeIndex: number }
  | { type: 'CardPlayed'; combatantIndex: number; cardId: string; row: CardRow; destination: 'discard' | 'exhaust' }
  /** Why the HP went: `damage` from a card (through block), `poison` from a tick, `hpLoss` self-inflicted by a card. */
  | { type: 'DamageDealt'; sourceIndex: number; targetIndex: number; amount: number; blocked: number; cause: DamageCause }
  | { type: 'BlockGained'; targetId: string; amount: number }
  | { type: 'CardsDrawn'; combatantIndex: number; cardIds: string[] | null; count: number }
  /** A combatant's unplayed hand going to discard at its turn end. Public: the discard pile is. */
  | { type: 'HandDiscarded'; combatantIndex: number; cardIds: string[] }
  | { type: 'ComboExpired'; ownerIndex: number; cardId: string }
  | { type: 'ComboFizzled'; ownerIndex: number; cardId: string }
  /** A pairing: the held slot's owner and card, and the combatant (an ally, or the owner again for a self-combo) and card that paired with it. */
  | { type: 'ComboFired'; ownerIndex: number; cardId: string; pairedIndex: number; pairedCardId: string }
  /** A Roll: the face `value` rolled on a die of `sides` against the Hit number, and whether it hit. Public. */
  | { type: 'DieRolled'; combatantIndex: number; cardId: string; sides: number; hitsOn: number; value: number; success: boolean }
  /** A trait acting: `amount` is the block a startingBlock granted or the damage a firstDamageImmunity negated. Public. */
  | { type: 'TraitTriggered'; combatantIndex: number; kind: TraitKind; amount: number }
  | { type: 'ActorDied'; combatantIndex: number }
  | { type: 'BattleEnded'; /** The sole surviving team, or -1 when all teams were eliminated simultaneously. */ winnerTeam: number };

/** A combatant flattened from its seat, class, and chosen deck: everything rules need to build it. */
export interface CombatantSpec { id: string; name: string; team: number; controller: Controller; classId: string; aiProfile?: string; maxHp: number; energy: number; handDraw: number; initiativeBonus: number; trait?: Trait; deck: string; }

/** The named AI profiles: a closed set, defined as data in ai-profiles.ts. */
export type AiProfileId = 'rules' | 'planner';

