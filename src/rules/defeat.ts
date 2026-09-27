import type { BattleEvent, BattleState, Combatant } from './types.js';

/** Transitions a combatant to dead exactly once, emitting ActorDied on the transition. */
export function die(state: BattleState, combatant: Combatant, events: BattleEvent[]): void {
  if (!combatant.alive) return;
  combatant.alive = false;
  combatant.hp = Math.max(0, combatant.hp);
  events.push({ type: 'ActorDied', combatantIndex: state.combatants.indexOf(combatant) });
}

/** Ends the battle when fewer than two teams remain living; emits BattleEnded at most once. */
export function checkBattleCompletion(state: BattleState, events: BattleEvent[]): boolean {
  if (state.phase === 'BATTLE_OVER') return false;
  const livingTeams = new Set(state.combatants.filter(c => c.alive).map(c => c.team));
  if (livingTeams.size >= 2) return false;
  const winnerTeam = livingTeams.size === 1 ? livingTeams.values().next().value! : -1;
  state.phase = 'BATTLE_OVER';
  state.winnerTeam = winnerTeam;
  events.push({ type: 'BattleEnded', winnerTeam });
  return true;
}
