export type Mode = 'pve' | 'coop' | 'pvp';
export type Phase = 'TURN_START' | 'MAIN' | 'TURN_END' | 'BATTLE_OVER';
export type CardRow = 'action' | 'synergy';
export type ComboScope = 'team' | 'any';
export type Controller = 'human' | 'ai';

export interface CardDefinition {
  id: string;
  name: string;
  colour: string;
  actionCost: number;
  synergyCost: number;
  /** When true, playing the card sends it to the exhaust pile instead of discard. */
  exhaust?: boolean;
  action?: Effect[];
  synergy?: SynergyDefinition;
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
  | { kind: 'shieldTeam'; amount: number };
export interface SynergyDefinition { effect: Effect; expiresAfterTurn: number; }

export interface Combatant {
  id: string; name: string; team: number; controller: Controller; alive: boolean;
  hp: number; maxHp: number; energy: number; maxEnergy: number; block: number;
  deck: string[]; hand: string[]; discard: string[]; exhaust: string[];
  statuses: Record<string, Status>;
  defended: boolean;
}
/** A status held by a combatant; what each kind does lives in the status behaviour table (statuses.ts). */
export interface Status { amount: number; duration: number; }
export interface SynergySlot { cardId: string; ownerIndex: number; colour: string; stagedTurn: number; }
export interface BattleState {
  phase: Phase; turnNumber: number; activeIndex: number; rngState: number;
  combatants: Combatant[]; synergySlots: Array<SynergySlot | null>; winnerTeam: number | null;
}
export type Intent = { kind: 'PLAY_CARD'; cardIndex: number; row: CardRow; targetIndex?: number } | { kind: 'END_TURN' };
export type RejectReason = 'battle_over' | 'out_of_turn' | 'invalid_card_index' | 'row_unavailable' | 'insufficient_resource' | 'invalid_target' | 'combo_blocked';

/** Rules configuration; absent fields fall back to their defaults (comboScope: 'team'). */
export interface RulesConfig { comboScope?: ComboScope }
/** Resolves a config's comboScope to its default ('team'). */
export function defaultComboScope(config: RulesConfig | undefined): ComboScope {
  return config?.comboScope ?? 'team';
}
export interface ValidAction { cardIndex: number; availableRows: CardRow[]; unavailableReasons: Partial<Record<CardRow, RejectReason>>; targetIndices: number[]; }

export type BattleEvent =
  | { type: 'TurnStarted'; turnNumber: number; activeIndex: number }
  | { type: 'CardPlayed'; combatantIndex: number; cardId: string; row: CardRow; destination: 'discard' | 'exhaust' }
  | { type: 'DamageDealt'; sourceIndex: number; targetIndex: number; amount: number; blocked: number }
  | { type: 'BlockGained'; targetId: string; amount: number }
  | { type: 'CardsDrawn'; combatantIndex: number; cardIds: string[] | null; count: number }
  | { type: 'SynergyExpired'; ownerIndex: number; cardId: string }
  | { type: 'SynergyFizzled'; ownerIndex: number; cardId: string }
  | { type: 'ComboFired'; ownerIndex: number; cardId: string }
  | { type: 'ActorDied'; combatantIndex: number }
  | { type: 'BattleEnded'; /** The sole surviving team, or -1 when all teams were eliminated simultaneously. */ winnerTeam: number };

export interface CombatantSpec { id: string; name: string; team: number; controller: Controller; maxHp: number; energy: number; deck: string; }

