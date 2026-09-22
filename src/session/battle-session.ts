import { resolve, rowAvailable, rowCost } from '../rules/resolve.js';
import type { BattleEvent, BattleState, CardDefinition, CardRow, Effect, Intent, RejectReason, ValidAction } from '../rules/types.js';

/** Pure session seam: owns validation, intent history, and rules advancement. */
export class BattleSession {
  readonly intentLog: Intent[] = [];
  readonly openingEvents: BattleEvent[];
  private stateValue: BattleState;
  private readonly cards: ReadonlyMap<string, CardDefinition>;
  constructor(initial: BattleState, cards: ReadonlyMap<string, CardDefinition>) {
    this.stateValue = structuredClone(initial); this.cards = cards;
    this.openingEvents = [{ type: 'TurnStarted', turnNumber: initial.turnNumber, activeIndex: initial.activeIndex }];
    if (this.stateValue.phase === 'TURN_START') this.autoAdvance([]);
  }
  get state(): BattleState { return structuredClone(this.stateValue); }
  submitIntent(combatantIndex: number, intent: Intent): { events: BattleEvent[]; rejection?: RejectReason } {
    const auto: BattleEvent[] = [];
    this.autoAdvance(auto);
    const rejection = this.validate(combatantIndex, intent);
    if (rejection) return { events: auto, rejection };
    const events: BattleEvent[] = [...auto];
    const result = resolve(this.stateValue, intent, this.cards);
    this.stateValue = result.state; events.push(...result.events);
    this.autoAdvance(events);
    this.intentLog.push(structuredClone(intent)); return { events };
  }
  /** Runs automatic phase transitions until the battle rests on a player-facing phase (MAIN or BATTLE_OVER). */
  private autoAdvance(events: BattleEvent[]): void {
    while (this.stateValue.phase === 'TURN_START' || this.stateValue.phase === 'TURN_END') {
      const result = resolve(this.stateValue, null, this.cards);
      this.stateValue = result.state; events.push(...result.events);
    }
  }
  /** Every card in the active human's hand with per-row availability, rejection reasons, and valid targets. */
  getValidActions(combatantIndex: number): ValidAction[] {
    const state = this.stateValue;
    const actor = state.combatants[combatantIndex];
    if (state.phase !== 'MAIN' || !actor || !actor.alive || actor.controller !== 'human'
      || combatantIndex !== state.activeIndex) return [];
    const enemyIndices = state.combatants
      .map((c, i) => (c.alive && c.team !== actor.team ? i : -1)).filter(i => i >= 0);
    return actor.hand.map((cardId, cardIndex) => {
      const card = this.cards.get(cardId);
      const availableRows: CardRow[] = [];
      const unavailableReasons: Partial<Record<CardRow, RejectReason>> = {};
      const targetIndices: number[] = [];
      for (const row of ['action', 'synergy'] as const) {
        if (!card || !rowAvailable(card, row)) {
          unavailableReasons[row] = 'row_unavailable';
        } else if (actor.energy < rowCost(card, row)) {
          unavailableReasons[row] = 'insufficient_resource';
        } else {
          availableRows.push(row);
          const targetsEnemies = row === 'action'
            ? (card.action as readonly Effect[]).some(e => e.kind === 'damage' || e.kind === 'poison')
            : card.synergy !== undefined && (card.synergy.effect.kind === 'damage' || card.synergy.effect.kind === 'poison');
          if (targetsEnemies && targetIndices.length === 0) {
            targetIndices.push(...enemyIndices);
          }
        }
      }
      return { cardIndex, availableRows, unavailableReasons, targetIndices };
    });
  }
  private validate(index: number, intent: Intent): RejectReason | undefined {
    const state = this.stateValue;
    const actor = state.combatants[index];
    if (state.phase === 'BATTLE_OVER') return 'battle_over';
    if (state.phase !== 'MAIN' || index !== state.activeIndex
      || !actor || !actor.alive || actor.controller !== 'human') return 'out_of_turn';
    if (intent.kind === 'END_TURN') return undefined;
    if (!Number.isInteger(intent.cardIndex) || !actor.hand[intent.cardIndex]) return 'invalid_card_index';
    const card = this.cards.get(actor.hand[intent.cardIndex]!);
    if (!card || !rowAvailable(card, intent.row)) return 'row_unavailable';
    if (actor.energy < rowCost(card, intent.row)) return 'insufficient_resource';
    if (intent.targetIndex !== undefined) {
      const target = Number.isInteger(intent.targetIndex) ? state.combatants[intent.targetIndex] : undefined;
      if (!target || !target.alive || target.team === actor.team) return 'invalid_target';
    }
    return undefined;
  }
}
