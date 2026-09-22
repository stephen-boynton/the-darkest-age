import { resolve, rowAvailable, rowCost } from '../rules/resolve.js';
import type { BattleEvent, BattleState, CardDefinition, Intent, RejectReason, ValidAction } from '../rules/types.js';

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
  getValidActions(combatantIndex: number): ValidAction[] {
    if (this.stateValue.phase !== 'MAIN' || combatantIndex !== this.stateValue.activeIndex) return [];
    const actor = this.stateValue.combatants[combatantIndex]!;
    const livingEnemyIndices = this.stateValue.combatants
      .map((c, i) => (c.alive && c.team !== actor.team ? i : -1)).filter(i => i >= 0);
    const enemyTargets = (card: CardDefinition | undefined): number[] =>
      card?.action?.some(e => e.kind === 'damage' || e.kind === 'poison') ? livingEnemyIndices : [];
    return actor.hand.map((cardId, cardIndex) => {
      const card = this.cards.get(cardId); const availableRows = card && actor.energy >= card.actionCost ? ['action' as const] : [];
      return { cardIndex, availableRows, unavailableReasons: availableRows.length ? {} : { action: 'insufficient_resource' as const }, targetIndices: availableRows.length ? enemyTargets(card) : [] };
    });
  }
  private validate(index: number, intent: Intent): RejectReason | undefined {
    if (this.stateValue.phase === 'BATTLE_OVER') return 'battle_over';
    if (this.stateValue.phase !== 'MAIN' || index !== this.stateValue.activeIndex || !this.stateValue.combatants[index]?.alive) return 'out_of_turn';
    if (intent.kind === 'END_TURN') return undefined;
    const actor = this.stateValue.combatants[index]!; const cardId = actor.hand[intent.cardIndex];
    if (!Number.isInteger(intent.cardIndex) || !cardId) return 'invalid_card_index';
    const card = this.cards.get(cardId); if (!card || !rowAvailable(card, intent.row)) return 'row_unavailable';
    if (actor.energy < rowCost(card, intent.row)) return 'insufficient_resource';
    if (intent.targetIndex !== undefined && (!this.stateValue.combatants[intent.targetIndex]?.alive || this.stateValue.combatants[intent.targetIndex]!.team === actor.team)) return 'invalid_target';
    return undefined;
  }
}
