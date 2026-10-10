import { BattleSession } from './battle-session.js';
import type { BattleEvent, BattleState, CardDefinition, Intent, RulesConfig } from '../rules/types.js';

export interface RecordedIntent {
  combatantIndex: number;
  intent: Intent;
}

export interface ReplayResult {
  state: BattleState;
  events: BattleEvent[];
}

/**
 * Replays a battle from an initial state and a recorded human intent log
 * (the same log BattleSession.intentLog produces: human intents only).
 * The deterministic AI is re-driven at the same points it played in the
 * original session, so replaying the same initial state and log produces
 * byte-identical state and event sequences. The events include the session's
 * opening InitiativeRolled and TurnStarted events. Throws if any recorded intent is rejected, since
 * a replayable log is accepted-only. `config` is the rules config the battle was played under (initiative die, AI
 * profiles, Vulnerable percentage); replaying under a different one replays a different battle.
 */
export function replay(initial: BattleState, cards: ReadonlyMap<string, CardDefinition>, intents: readonly RecordedIntent[], config: RulesConfig = {}): ReplayResult {
  const session = new BattleSession(initial, cards, config);
  const events: BattleEvent[] = [...session.openingEvents];
  for (const { combatantIndex, intent } of intents) {
    // The AI played between human intents wherever it was active; re-drive it.
    events.push(...session.playAiTurn().events);
    const { events: submitted, rejection } = session.submitIntent(combatantIndex, intent);
    if (rejection !== undefined) throw new Error(`Replay intent rejected: ${rejection}`);
    events.push(...submitted);
  }
  // AI turns that happened after the last recorded human intent.
  events.push(...session.playAiTurn().events);
  return { state: session.state, events };
}