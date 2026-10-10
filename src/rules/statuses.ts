import { die } from './defeat.js';
import type { CardTag } from './tags.js';
import type { BattleEvent, BattleState, Combatant, Status } from './types.js';

/** The battle a status hook acts on. */
export interface StatusHookContext { state: BattleState; events: BattleEvent[]; }

/**
 * How one status kind behaves. Every hook is optional; a kind declares only the ones it needs. Behaviour
 * lives here in code, never in battle state, so state stays plain structured-cloneable data.
 */
export interface StatusBehaviour {
  /** Effects when the owner's turn starts, before status durations count down. */
  onTurnStart?(owner: Combatant, status: Status, battle: StatusHookContext): void;
  /** Effects when the owner's turn ends. */
  onTurnEnd?(owner: Combatant, status: Status, battle: StatusHookContext): void;
  /** Adjusts damage the owner deals with a card carrying `tags`; the total is clamped at zero after every modifier. */
  modifyOutgoingDamage?(amount: number, status: Status, tags: ReadonlySet<CardTag>): number;
  /** Adjusts block the owner gains; the total is clamped at zero after every modifier. */
  modifyBlockGain?(amount: number, status: Status): number;
  /** When the status's duration counts down: at the owner's turn start (the default) or turn end. */
  countsDown?: 'turnStart' | 'turnEnd';
}
/** Behaviour for each status kind; a kind with no entry has no behaviour. */
export type StatusBehaviours = Readonly<Record<string, StatusBehaviour>>;

/** The shipped status behaviours: the single place individual status kinds are defined. */
export const STATUS_BEHAVIOURS: StatusBehaviours = {
  poison: {
    onTurnStart(owner, status, { state, events }) {
      if (status.amount <= 0) return;
      // Poison bypasses block: the magnitude comes straight off HP.
      const loss = Math.min(status.amount, Math.max(owner.hp, 0));
      owner.hp -= loss;
      const index = state.combatants.indexOf(owner);
      events.push({ type: 'DamageDealt', sourceIndex: index, targetIndex: index, amount: loss, blocked: 0, cause: 'poison' });
      if (owner.hp <= 0) die(state, owner, events);
    }
  },
  // Strength is physical power: it boosts only melee hits (ADR 0016).
  strength: { modifyOutgoingDamage: (amount, status, tags) => (tags.has('melee') ? amount + status.amount : amount) },
  frail: { modifyBlockGain: (amount, status) => amount - status.amount },
  // Gating lives in the play gate; counting down at turn end makes a duration count the victim's own turns.
  disarm: { countsDown: 'turnEnd' },
  // The restriction lives in valid actions, the play gate and target resolution; like disarm it counts the owner's own turns.
  taunt: { countsDown: 'turnEnd' }
};

/** The behaviour for a status key, or undefined when it has none: the single place status keys are looked up in a behaviour table. */
export function statusBehaviour(kind: string, behaviours: StatusBehaviours): StatusBehaviour | undefined {
  return behaviours[kind];
}

/** Runs one turn hook for each of the owner's statuses, in status order, stopping once the owner dies. */
export function runStatusHooks(state: BattleState, owner: Combatant, hook: 'onTurnStart' | 'onTurnEnd', events: BattleEvent[], behaviours: StatusBehaviours): void {
  for (const [kind, status] of Object.entries(owner.statuses)) {
    if (!owner.alive) return;
    statusBehaviour(kind, behaviours)?.[hook]?.(owner, status, { state, events });
  }
}

/** Counts down by one turn every status that counts down at `when`, removing those that run out. */
export function countDownStatuses(owner: Combatant, when: 'turnStart' | 'turnEnd', behaviours: StatusBehaviours): void {
  for (const [kind, status] of Object.entries(owner.statuses)) {
    if ((statusBehaviour(kind, behaviours)?.countsDown ?? 'turnStart') !== when) continue;
    status.duration--;
    if (status.duration <= 0) delete owner.statuses[kind];
  }
}

/** Damage the owner deals from a base amount with a card carrying `tags`, after their status modifiers, clamped at zero. */
export function outgoingDamage(owner: Combatant, amount: number, tags: ReadonlySet<CardTag>, behaviours: StatusBehaviours): number {
  return applyModifiers(owner, amount, (behaviour, total, status) => behaviour.modifyOutgoingDamage?.(total, status, tags) ?? total, behaviours);
}

/** Block the owner gains from a base amount, after their status modifiers, clamped at zero. */
export function blockGain(owner: Combatant, amount: number, behaviours: StatusBehaviours): number {
  return applyModifiers(owner, amount, (behaviour, total, status) => behaviour.modifyBlockGain?.(total, status) ?? total, behaviours);
}

/** Folds a base amount through one modifier hook of each of the owner's statuses, clamping the result at zero. */
function applyModifiers(owner: Combatant, amount: number, modify: (behaviour: StatusBehaviour, total: number, status: Status) => number, behaviours: StatusBehaviours): number {
  let total = amount;
  for (const [kind, status] of Object.entries(owner.statuses)) {
    const behaviour = statusBehaviour(kind, behaviours);
    if (behaviour) total = modify(behaviour, total, status);
  }
  return Math.max(0, total);
}
