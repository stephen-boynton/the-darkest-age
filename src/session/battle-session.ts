import { pairingBlocked, resolve, rowGate } from '../rules/resolve.js';
import { chooseEnemyIntent } from '../rules/enemy-policy.js';
import { defaultComboScope } from '../rules/types.js';
import { computeValidActions } from '../rules/valid-actions.js';
import type { BattleEvent, BattleState, CardDefinition, Intent, RejectReason, RulesConfig, ValidAction } from '../rules/types.js';

/**
 * Produces the per-viewer event view for a seat: CardsDrawn keeps the full
 * cardIds array only for the drawing combatant; every other viewer (opponents,
 * other seats, spectators with viewerIndex -1) sees cardIds: null with count
 * preserved. Rules stays seat-agnostic — redaction is a Session concern.
 * submitIntent and playAiTurn apply this when given a viewerIndex; the raw
 * rules events (and replay logs) keep the full array.
 */
export function redactEventsForViewer(events: readonly BattleEvent[], viewerIndex: number): BattleEvent[] {
  return events.map(event => {
    if (event.type !== 'CardsDrawn' || event.combatantIndex === viewerIndex) return event;
    return { ...event, cardIds: null };
  });
}

/** Pure session seam: owns validation, intent history, and rules advancement. */
export class BattleSession {
  readonly intentLog: Intent[] = [];
  readonly openingEvents: BattleEvent[];
  private stateValue: BattleState;
  private readonly cards: ReadonlyMap<string, CardDefinition>;
  private readonly config: RulesConfig;
  constructor(initial: BattleState, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig = {}) {
    this.stateValue = structuredClone(initial); this.cards = cards; this.config = config;
    this.openingEvents = [{ type: 'TurnStarted', turnNumber: initial.turnNumber, activeIndex: initial.activeIndex }];
    if (this.stateValue.phase === 'TURN_START') this.autoAdvance([]);
  }
  get state(): BattleState { return structuredClone(this.stateValue); }
  submitIntent(combatantIndex: number, intent: Intent, viewerIndex?: number): { events: BattleEvent[]; rejection?: RejectReason } {
    const auto: BattleEvent[] = [];
    this.autoAdvance(auto);
    const rejection = this.validate(combatantIndex, intent);
    if (rejection) return { events: viewerIndex === undefined ? auto : redactEventsForViewer(auto, viewerIndex), rejection };
    const events: BattleEvent[] = [...auto];
    const result = resolve(this.stateValue, intent, this.cards, this.config);
    this.stateValue = result.state; events.push(...result.events);
    this.autoAdvance(events);
    this.intentLog.push(structuredClone(intent));
    return { events: viewerIndex === undefined ? events : redactEventsForViewer(events, viewerIndex) };
  }
  /**
   * Plays AI combatants' turns by repeatedly choosing intents through
   * chooseEnemyIntent and feeding them back through submitIntent, until control returns to a
   * non-AI combatant or the battle is over.
   */
  playAiTurn(viewerIndex?: number): { events: BattleEvent[] } {
    const events: BattleEvent[] = [];
    while (this.stateValue.phase === 'MAIN' && !this.stateValue.winnerTeam
      && this.stateValue.combatants[this.stateValue.activeIndex]?.controller === 'ai') {
      const index = this.stateValue.activeIndex;
      const intent = chooseEnemyIntent(this.stateValue, this.cards, this.config);
      const result = this.submitIntent(index, intent, viewerIndex);
      events.push(...result.events);
      if (result.rejection !== undefined) throw new Error(`AI intent rejected: ${result.rejection}`);
    }
    return { events };
  }
  /** Runs automatic phase transitions until the battle rests on a player-facing phase (MAIN or BATTLE_OVER). */
  private autoAdvance(events: BattleEvent[]): void {
    while (this.stateValue.phase === 'TURN_START' || this.stateValue.phase === 'TURN_END') {
      const result = resolve(this.stateValue, null, this.cards, this.config);
      this.stateValue = result.state; events.push(...result.events);
    }
  }
  /** Every card in the active human's hand with per-row availability, rejection reasons, and valid targets. */
  getValidActions(combatantIndex: number): ValidAction[] {
    const state = this.stateValue;
    const actor = state.combatants[combatantIndex];
    if (state.phase !== 'MAIN' || !actor || !actor.alive || actor.controller !== 'human'
      || combatantIndex !== state.activeIndex) return [];
    return computeValidActions(state, this.cards, defaultComboScope(this.config), combatantIndex);
  }
  private validate(index: number, intent: Intent): RejectReason | undefined {
    const state = this.stateValue;
    const actor = state.combatants[index];
    if (state.phase === 'BATTLE_OVER') return 'battle_over';
    if (state.phase !== 'MAIN' || index !== state.activeIndex
      || !actor || !actor.alive || (actor.controller !== 'human' && actor.controller !== 'ai')) return 'out_of_turn';
    if (intent.kind === 'END_TURN') return undefined;
    if (!Number.isInteger(intent.cardIndex) || !actor.hand[intent.cardIndex]) return 'invalid_card_index';
    const card = this.cards.get(actor.hand[intent.cardIndex]!);
    const rowRejection = rowGate(card, intent.row, actor.energy)
      ?? (intent.row === 'synergy' && pairingBlocked(state, actor, card!, defaultComboScope(this.config))
        ? 'combo_blocked' : undefined);
    if (rowRejection) return rowRejection;
    if (intent.targetIndex !== undefined) {
      const target = Number.isInteger(intent.targetIndex) ? state.combatants[intent.targetIndex] : undefined;
      if (!target || !target.alive || target.team === actor.team) return 'invalid_target';
    }
    return undefined;
  }
}
