import { BattleSession } from './battle-session.js';
import type { BattleEvent, BattleState, CardDefinition, Intent } from '../rules/types.js';

export interface RecordedIntent {
  combatantIndex: number;
  intent: Intent;
}

export interface ReplayResult {
  state: BattleState;
  events: BattleEvent[];
}

/**
 * Replays a battle from an initial state and a recorded human intent log.
 * The events include the session's opening TurnStarted event, so two replays of the
 * same initial state and intent log produce byte-identical state and event sequences.
 * Throws if any recorded intent is rejected, since a replayable log is accepted-only.
 */
export function replay(initial: BattleState, cards: ReadonlyMap<string, CardDefinition>, intents: readonly RecordedIntent[]): ReplayResult {
  const session = new BattleSession(initial, cards);
  const events: BattleEvent[] = [...session.openingEvents];
  for (const { combatantIndex, intent } of intents) {
    const { events: submitted, rejection } = session.submitIntent(combatantIndex, intent);
    if (rejection !== undefined) throw new Error(`Replay intent rejected: ${rejection}`);
    events.push(...submitted);
  }
  return { state: session.state, events };
}