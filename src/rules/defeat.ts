import type { BattleEvent, BattleState, Combatant } from './types.js';

/** Transitions a combatant to dead exactly once, emitting ActorDied on the transition. */
export function die(state: BattleState, combatant: Combatant, events: BattleEvent[]): void {
  if (!combatant.alive) return;
  combatant.alive = false;
  combatant.hp = Math.max(0, combatant.hp);
  events.push({ type: 'ActorDied', combatantIndex: state.combatants.indexOf(combatant) });
}

function livingTeams(state: BattleState): Set<number> {
  return new Set(state.combatants.filter(c => c.alive).map(c => c.team));
}

/** Whether the battle is decided: one team or none is left alive, whether or not BattleEnded has been emitted yet. */
export function battleDecided(state: BattleState): boolean {
  return livingTeams(state).size < 2;
}

/** Ends the battle when fewer than two teams remain living; emits BattleEnded at most once. */
export function checkBattleCompletion(state: BattleState, events: BattleEvent[]): boolean {
  if (state.phase === 'BATTLE_OVER' || !battleDecided(state)) return false;
  const teams = livingTeams(state);
  const winnerTeam = teams.size === 1 ? teams.values().next().value! : -1;
  state.phase = 'BATTLE_OVER';
  state.winnerTeam = winnerTeam;
  events.push({ type: 'BattleEnded', winnerTeam });
  return true;
}
