import { die } from './defeat.js';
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
  /** Adjusts damage the owner deals; the total is clamped at zero after every modifier. */
  modifyOutgoingDamage?(amount: number, status: Status): number;
  /** Adjusts block the owner gains; the total is clamped at zero after every modifier. */
  modifyBlockGain?(amount: number, status: Status): number;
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
  strength: { modifyOutgoingDamage: (amount, status) => amount + status.amount },
  frail: { modifyBlockGain: (amount, status) => amount - status.amount }
};

/** Runs one turn hook for each of the owner's statuses, in status order, stopping once the owner dies. */
export function runStatusHooks(state: BattleState, owner: Combatant, hook: 'onTurnStart' | 'onTurnEnd', events: BattleEvent[], behaviours: StatusBehaviours): void {
  for (const [kind, status] of Object.entries(owner.statuses)) {
    if (!owner.alive) return;
    behaviours[kind]?.[hook]?.(owner, status, { state, events });
  }
}

/** Counts every status down by one turn, removing those that run out. */
export function countDownStatuses(owner: Combatant): void {
  for (const [kind, status] of Object.entries(owner.statuses)) {
    status.duration--;
    if (status.duration <= 0) delete owner.statuses[kind];
  }
}

/** Damage the owner deals from a base amount, after their status modifiers, clamped at zero. */
export function outgoingDamage(owner: Combatant, amount: number, behaviours: StatusBehaviours): number {
  return applyModifiers(owner, amount, (behaviour, total, status) => behaviour.modifyOutgoingDamage?.(total, status) ?? total, behaviours);
}

/** Block the owner gains from a base amount, after their status modifiers, clamped at zero. */
export function blockGain(owner: Combatant, amount: number, behaviours: StatusBehaviours): number {
  return applyModifiers(owner, amount, (behaviour, total, status) => behaviour.modifyBlockGain?.(total, status) ?? total, behaviours);
}

/** Folds a base amount through one modifier hook of each of the owner's statuses, clamping the result at zero. */
function applyModifiers(owner: Combatant, amount: number, modify: (behaviour: StatusBehaviour, total: number, status: Status) => number, behaviours: StatusBehaviours): number {
  let total = amount;
  for (const [kind, status] of Object.entries(owner.statuses)) {
    const behaviour = behaviours[kind];
    if (behaviour) total = modify(behaviour, total, status);
  }
  return Math.max(0, total);
}
