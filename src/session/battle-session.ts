import { aimOf, playGate, resolve, stageEffects } from '../rules/resolve.js';
import { createBattleFromSpecs } from '../rules/battle.js';
import { chooseEnemyIntent } from '../rules/enemy-policy.js';
import { defaultComboScope } from '../rules/types.js';
import { computeValidActions } from '../rules/valid-actions.js';
import type { BattleEvent, BattleState, CardDefinition, CombatantSpec, InitiativeEntry, Intent, Mode, Phase, RejectReason, RulesConfig, ComboSlot, Status, ValidAction } from '../rules/types.js';
import type { RecordedIntent } from './replay.js';
import { combatantSpecFor, type CanonicalClass } from '../content/classes.js';
import { MODE_OPENINGS, type ModeSeat } from '../content/modes.js';

/** Public, per-combatant view fields every seat may see (SPEC hidden-information table). */
export interface PublicCombatantView {
  id: string; name: string; team: number; controller: string; alive: boolean;
  /** Opaque: the client resolves the class's name, energy name and images from bundled content. */
  classId: string;
  hp: number; maxHp: number; energy: number; maxEnergy: number; block: number;
  hand: string[] | null; deckCount: number; handCount: number;
  discard: string[]; exhaust: string[];
  statuses: Record<string, Status>;
  defended: boolean;
  defendedLastTurn: boolean;
  /** Whether its class's one-shot trait has fired; present exactly when it has a trait. The trait itself is class content. */
  traitSpent?: boolean;
}
/** The viewer's own combatant: identical to public plus the hand card ids. */
export interface OwnCombatantView extends PublicCombatantView { hand: string[] }/** Allow-list battle view: public combat state + combo slots; never deck order, seed, or rng state. */
export interface BattleView {
  phase: Phase; turnNumber: number; activeIndex: number; winnerTeam: number | null;
  comboSlots: ComboSlot[];
  /** This round's initiative order, highest first. Public: identical for every viewer. */
  initiative: InitiativeEntry[];
  combatants: Array<OwnCombatantView | PublicCombatantView>;
}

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

/** The rules seam signature; a test-only override can substitute its own implementation. */
type ResolveFn = (state: BattleState, intent: Intent | null, cards: ReadonlyMap<string, CardDefinition>, config?: RulesConfig) => { state: BattleState; events: BattleEvent[] };

export interface SessionOptions {
  /** Test-only resolve override; production sessions always use the rules seam. */
  resolve?: ResolveFn;
}

/** Content needed to construct a session from a mode: seats, classes, decks, and cards. */
export interface BattleCatalog {
  modeSpecs: Readonly<Record<Mode, readonly ModeSeat[]>>;
  classes: ReadonlyMap<string, CanonicalClass>;
  decks: ReadonlyMap<string, { readonly cards: readonly string[] }>;
  cards: readonly CardDefinition[];
}

/**
 * Session construction from a mode and a server-generated seed: the one seam
 * transport code uses to start a battle, so rooms never call Rules directly.
 * Each seat plays its mode-spec class; `deckIds` holds one chosen deck id per
 * combatant index, and the class's default deck applies when omitted. Round 1 opens as the mode's
 * `MODE_OPENINGS` entry unless `config.opening` names another.
 */
export function createBattleSession(mode: Mode, seed: number, catalog: BattleCatalog, cards?: ReadonlyMap<string, CardDefinition>, deckIds?: readonly string[], config: RulesConfig = {}): BattleSession {
  const seats = catalog.modeSpecs[mode];
  if (!seats || seats.length === 0) throw new Error(`Unknown mode: ${mode}`);
  const specs = seats.map((seat, index) => {
    const klass = catalog.classes.get(seat.classId);
    if (!klass) throw new Error(`Mode ${mode} combatant ${seat.id} references unknown class: ${seat.classId}`);
    return combatantSpecFor(seat, seat.classId, klass, deckIds?.[index]);
  });
  return createBattleSessionFromSpecs(specs, seed, catalog, cards, { opening: MODE_OPENINGS[mode], ...config });
}

/**
 * Session construction from a room's own combatant specs (each carrying its
 * chosen deck), for rooms whose seats differ from the mode spec.
 */
export function createBattleSessionFromSpecs(specs: readonly CombatantSpec[], seed: number, catalog: Pick<BattleCatalog, 'decks' | 'cards'>, cards?: ReadonlyMap<string, CardDefinition>, config: RulesConfig = {}): BattleSession {
  const cardMap = cards ?? new Map(catalog.cards.map(card => [card.id, card]));
  return new BattleSession(createBattleFromSpecs(specs, seed, catalog.decks, config), cardMap, config);
}

/** Pure session seam: owns validation, intent history, and rules advancement. */
export class BattleSession {
  readonly intentLog: RecordedIntent[] = [];
  readonly openingEvents: BattleEvent[];
  private stateValue: BattleState;
  private readonly cards: ReadonlyMap<string, CardDefinition>;
  private readonly config: RulesConfig;
  private readonly resolveOverride?: ResolveFn;
  constructor(initial: BattleState, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig = {}, options: SessionOptions = {}) {
    this.stateValue = structuredClone(initial); this.cards = cards; this.config = config;
    if (options.resolve) this.resolveOverride = options.resolve;
    // Battle-start traits acted while the state was built, before round 1's roll; surface them first.
    this.openingEvents = [
      ...initial.combatants.flatMap((combatant, combatantIndex): BattleEvent[] => combatant.trait?.kind === 'startingBlock'
        ? [{ type: 'TraitTriggered', combatantIndex, kind: 'startingBlock', amount: combatant.trait.amount }]
        : []),
      { type: 'InitiativeRolled', turnNumber: initial.turnNumber, order: structuredClone(initial.initiative) },
      { type: 'TurnStarted', turnNumber: initial.turnNumber, activeIndex: initial.activeIndex }
    ];
    if (this.stateValue.phase === 'TURN_START') this.autoAdvance([]);
  }
  get state(): BattleState { return structuredClone(this.stateValue); }
  submitIntent(combatantIndex: number, intent: Intent, viewerIndex?: number): { events: BattleEvent[]; rejection?: RejectReason } {
    const controller = this.stateValue.combatants[combatantIndex]?.controller;
    const auto: BattleEvent[] = [];
    this.autoAdvance(auto);
    const rejection = this.validate(combatantIndex, intent);
    if (rejection) return { events: viewerIndex === undefined ? auto : redactEventsForViewer(auto, viewerIndex), rejection };
    const events: BattleEvent[] = [...auto];
    const result = this.resolveCall(this.stateValue, intent);
    this.stateValue = result.state; events.push(...result.events);
    this.autoAdvance(events);
    // SPEC: the session records human intents only in intentLog; the AI is
    // deterministic, so seed plus the human log replays the battle.
    if (controller === 'human') this.intentLog.push({ combatantIndex, intent: structuredClone(intent) });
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
  private resolveCall(state: BattleState, intent: Intent | null) {
    return (this.resolveOverride ?? resolve)(state, intent, this.cards, this.config);
  }
  /** Runs automatic phase transitions until the battle rests on a player-facing phase (MAIN or BATTLE_OVER). */
  private autoAdvance(events: BattleEvent[]): void {
    // Guard against non-terminating phase loops: a broken resolve that never
    // leaves TURN_START/TURN_END must surface as an error, not a hang.
    for (let hops = 0; this.stateValue.phase === 'TURN_START' || this.stateValue.phase === 'TURN_END'; hops++) {
      if (hops >= 10_000) throw new Error(`Phase loop did not terminate after 10,000 hops (phase: ${this.stateValue.phase})`);
      const result = this.resolveCall(this.stateValue, null);
      this.stateValue = result.state; events.push(...result.events);
    }
  }
  /**
   * Per-seat allow-list view of the battle state (SPEC hidden-information table):
   * public combat state and combo slots for everyone, the viewer's own hand
   * card ids, other hands as handCount only, deck counts instead of deck order,
   * and never the seed or rngState. Spectator is viewerIndex -1.
   */
  viewForSeat(viewerIndex: number): BattleView {
    const state = this.stateValue;
    return {
      phase: state.phase,
      turnNumber: state.turnNumber,
      activeIndex: state.activeIndex,
      winnerTeam: state.winnerTeam,
      comboSlots: structuredClone(state.comboSlots),
      initiative: structuredClone(state.initiative),
      combatants: state.combatants.map((combatant, index): OwnCombatantView | PublicCombatantView => {
        const own = index === viewerIndex;
        const base: PublicCombatantView = {
          id: combatant.id, name: combatant.name, team: combatant.team, controller: combatant.controller,
          alive: combatant.alive, classId: combatant.classId, hp: combatant.hp, maxHp: combatant.maxHp,
          energy: combatant.energy, maxEnergy: combatant.maxEnergy, block: combatant.block,
          hand: own ? [...combatant.hand] : null, deckCount: combatant.deck.length, handCount: combatant.hand.length,
          discard: [...combatant.discard], exhaust: [...combatant.exhaust],
          statuses: structuredClone(combatant.statuses), defended: combatant.defended, defendedLastTurn: combatant.defendedLastTurn,
          ...(combatant.traitSpent === undefined ? {} : { traitSpent: combatant.traitSpent })
        };
        return own ? { ...base, hand: [...combatant.hand] } : base;
      })
    };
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
    const rowRejection = playGate(state, actor, card, intent.row, defaultComboScope(this.config));
    if (rowRejection) return rowRejection;
    if (intent.targetIndex !== undefined) {
      const target = Number.isInteger(intent.targetIndex) ? state.combatants[intent.targetIndex] : undefined;
      if (!target || !target.alive) return 'invalid_target';
      const isEnemy = target.team !== actor.team;
      const validTargets = computeValidActions(state, this.cards, defaultComboScope(this.config), index)[intent.cardIndex]!.targetIndices[intent.row];
      // An ally is a valid target only for a play that aims at an ally.
      if (!isEnemy && !validTargets.includes(intent.targetIndex)) return 'invalid_target';
      // An enemy target is accepted for any play (a card with no enemy aim ignores it), except that a play aiming
      // at enemies, while Taunt restricts it, may only name the taunter.
      const card = this.cards.get(actor.hand[intent.cardIndex]!)!;
      const aimsAtEnemies = aimOf(intent.row === 'action' ? card.action : stageEffects(card)) === 'enemy';
      if (isEnemy && aimsAtEnemies && !validTargets.includes(intent.targetIndex)) return 'invalid_target';
    }
    return undefined;
  }
}
