import { checkBattleCompletion, die } from './defeat.js';
import { shuffle } from './rng.js';
import { STATUS_BEHAVIOURS, blockGain, countDownStatuses, outgoingDamage, runStatusHooks, type StatusBehaviours } from './statuses.js';
import { defaultComboScope } from './types.js';
import type { BattleEvent, BattleState, CardDefinition, CardRow, Combatant, ComboScope, Effect, Intent, RejectReason, RulesConfig, SynergySlot } from './types.js';

/**
 * Pure rules seam: callers receive a new state and events; the input is never mutated. `behaviours` is
 * the status behaviour table, defaulting to the shipped one.
 */
export function resolve(state: BattleState, intent: Intent | null, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig = {}, behaviours: StatusBehaviours = STATUS_BEHAVIOURS): { state: BattleState; events: BattleEvent[] } {
  const draft = structuredClone(state); const events: BattleEvent[] = [];
  if (draft.phase === 'BATTLE_OVER') return { state: draft, events };
  if (checkBattleCompletion(draft, events)) return { state: draft, events };
  const comboScope = defaultComboScope(config);

  if (intent === null) return { state: advanceAutomatic(draft, events, cards, comboScope, behaviours), events };

  if (intent.kind === 'END_TURN') {
    if (draft.phase === 'MAIN') draft.phase = 'TURN_END';
    return { state: draft, events };
  }

  if (draft.phase !== 'MAIN') return { state: draft, events };
  // Normalise broken staged combos before evaluating the intent, so blocked-pairing rejections and
  // hand-built states still clean up dead slots; pairable slots are never fizzled, so this is
  // idempotent and never removes a slot the intent could pair with.
  fizzleBrokenCombos(draft, comboScope, events);
  const actor = draft.combatants[draft.activeIndex]!;
  const cardId = actor.hand[intent.cardIndex];
  const card = Number.isInteger(intent.cardIndex) && cardId ? cards.get(cardId) : undefined;
  if (!card || !rowAvailable(card, intent.row) || actor.energy < rowCost(card, intent.row)) {
    return { state: draft, events };
  }
  if (intent.row === 'synergy' && pairingBlocked(draft, actor, card, comboScope)) {
    return { state: draft, events };
  }
  actor.hand.splice(intent.cardIndex, 1);
  actor.energy -= rowCost(card, intent.row);
  const destination: 'discard' | 'exhaust' = intent.row === 'synergy' || card.exhaust ? 'exhaust' : 'discard';
  (destination === 'discard' ? actor.discard : actor.exhaust).push(card.id);
  events.push({ type: 'CardPlayed', combatantIndex: draft.activeIndex, cardId: card.id, row: intent.row, destination });
  if (intent.row === 'synergy') {
    const held = findPairableSlot(draft, actor, card.colour, comboScope);
    if (held) {
      if (draft.synergySlots[draft.activeIndex]) emitSynergyExpired(draft.synergySlots[draft.activeIndex]!, events);
      draft.synergySlots[draft.activeIndex] = null;
      fireCombo(draft, held, cards, behaviours, events);
    } else stageSynergySlot(draft, card.id, card.colour, events);
  }
  if (intent.row === 'action') applyEffects(draft, actor, card.action!, intent.targetIndex, behaviours, events);
  fizzleBrokenCombos(draft, comboScope, events);
  checkBattleCompletion(draft, events);
  return { state: draft, events };
}

/** Cost of playing a card in a row; synergy costs are the exhaust-row price. */
export function rowCost(card: CardDefinition, row: 'action' | 'synergy'): number {
  return row === 'action' ? card.actionCost : card.synergyCost;
}
/** Whether the card defines the given row's play. */
export function rowAvailable(card: CardDefinition, row: 'action' | 'synergy'): boolean {
  return row === 'action' ? card.action !== undefined : card.synergy !== undefined;
}
/** Governing condition for playing `card` in `row` with `energy`: undefined when playable, else the rejection reason. */
export function rowGate(card: CardDefinition | undefined, row: CardRow, energy: number): RejectReason | undefined {
  if (!card || !rowAvailable(card, row)) return 'row_unavailable';
  return energy < rowCost(card, row) ? 'insufficient_resource' : undefined;
}

/**
 * Stages the played card in the actor's synergy slot. Staging while already holding a slot replaces
 * it, emitting SynergyExpired for the old slot before the new one is recorded.
 */function stageSynergySlot(state: BattleState, cardId: string, colour: string, events: BattleEvent[]): void {
  const ownerIndex = state.activeIndex;
  const existing = state.synergySlots[ownerIndex];
  if (existing) emitSynergyExpired(existing, events);
  state.synergySlots[ownerIndex] = { cardId, ownerIndex, colour, stagedTurn: state.turnNumber };
}

/** Emits the slot-cleared event for one staged slot. */
function emitSynergyExpired(slot: { ownerIndex: number; cardId: string }, events: BattleEvent[]): void {
  events.push({ type: 'SynergyExpired', ownerIndex: slot.ownerIndex, cardId: slot.cardId });
}

/** First held slot (alive owner other than the actor) whose colour matches, in array order from `from`. */
function colourMatchedSlot(state: BattleState, actor: Combatant, colour: string, from = 0): SynergySlot | undefined {
  for (let i = from; i < state.synergySlots.length; i++) {
    const slot = state.synergySlots[i];
    if (!slot) continue;
    const owner = state.combatants[slot.ownerIndex]!;
    if (owner !== actor && owner.alive && slot.colour === colour) return slot;
  }
  return undefined;
}

/**
 * Colour-matching held slot (alive owner other than the actor) that `actor` may pair with under
 * `scope`, in array order: undefined when no such slot is held.
 */
export function findPairableSlot(state: BattleState, actor: Combatant, colour: string, scope: ComboScope): SynergySlot | undefined {
  for (let from = 0; ;) {
    const slot = colourMatchedSlot(state, actor, colour, from);
    if (!slot) return undefined;
    const owner = state.combatants[slot.ownerIndex]!;
    if (scope === 'any' || owner.team === actor.team) return slot;
    from = slot.ownerIndex + 1;
  }
}

/**
 * Whether a pairing with this synergy card is blocked by comboScope: a colour-matching slot is held
 * by a living other combatant, but none of them may pair under the scope. Such plays are shown as
 * synergy-row unavailableReasons by getValidActions and rejected by resolve without consuming
 * anything.
 */
export function pairingBlocked(state: BattleState, actor: Combatant, card: CardDefinition, scope: ComboScope): boolean {
  return !!colourMatchedSlot(state, actor, card.colour) && !findPairableSlot(state, actor, card.colour, scope);}

/**
 * Fires a combo with the held slot: the held slot's synergy effect executes with the slot A owner as
 * source and their first living enemy as target, the held slot clears, and a ComboFired event is
 * emitted. The pairing card has already been exhausted by the play.
 */
function fireCombo(state: BattleState, held: SynergySlot, cards: ReadonlyMap<string, CardDefinition>, behaviours: StatusBehaviours, events: BattleEvent[]): void {
  const owner = state.combatants[held.ownerIndex]!;
  state.synergySlots[held.ownerIndex] = null;
  events.push({ type: 'ComboFired', ownerIndex: held.ownerIndex, cardId: held.cardId });
  const card = cards.get(held.cardId);
  if (card?.synergy) applyEffects(state, owner, [card.synergy.effect], undefined, behaviours, events);
}

/**
 * Cleans up staged combos whose pairing condition has stopped holding before pairing: a slot whose
 * owner is dead, or a slot that is colour-matched with another held slot (any owner, alive or not)
 * but has no pairable one under `scope`. Slots are evaluated simultaneously against the incoming
 * slots, so a mutually blocked pair fizzles both of its slots while a slot that still has a valid
 * partner survives; a slot with no colour match at all (freshly staged, waiting for a partner) is
 * never fizzled for blocking. Each fizzled slot emits SynergyFizzled and is nulled.
 */
function fizzleBrokenCombos(state: BattleState, scope: ComboScope, events: BattleEvent[]): void {
  const fizzled = state.synergySlots.map((slot, index) => {
    if (!slot) return false;
    if (!state.combatants[slot.ownerIndex]!.alive) return true;
    const matched = state.synergySlots.some((other, otherIndex) =>
      otherIndex !== index && other && other.ownerIndex !== slot.ownerIndex && other.colour === slot.colour);
    if (!matched) return false;
    return !findPairableSlot(state, state.combatants[slot.ownerIndex]!, slot.colour, scope);
  });
  state.synergySlots = state.synergySlots.map((slot, index) => {
    if (slot && fizzled[index]) {
      events.push({ type: 'SynergyFizzled', ownerIndex: slot.ownerIndex, cardId: slot.cardId });
      return null;
    }
    return slot;
  });
}

/**
 * Expires staged slots whose time has run out. A slot staged on turn T with expiresAfterTurn E
 * survives through turn T+E and expires at that turn's boundary, i.e. when the turn number next
 * exceeds T+E. Expiry keys off turn numbers only, so index wraps from dead combatants cannot
 * mis-time it. Emitted before the new turn's TurnStarted event.
 */
function expireSynergySlots(state: BattleState, cards: ReadonlyMap<string, CardDefinition>, events: BattleEvent[]): void {
  state.synergySlots = state.synergySlots.map(slot => {
    if (!slot) return null;
    const expiresAfterTurn = cards.get(slot.cardId)?.synergy?.expiresAfterTurn;
    if (expiresAfterTurn !== undefined && state.turnNumber > slot.stagedTurn + expiresAfterTurn) {
      emitSynergyExpired(slot, events);
      return null;
    }
    return slot;
  });
}

/** Advances one automatic phase transition: TURN_START -> MAIN, or TURN_END -> next combatant's TURN_START. */
function advanceAutomatic(draft: BattleState, events: BattleEvent[], cards: ReadonlyMap<string, CardDefinition>, comboScope: ComboScope, behaviours: StatusBehaviours): BattleState {
  if (draft.phase === 'TURN_START') {
    draft.phase = 'MAIN';
  } else if (draft.phase === 'TURN_END') {
    changeTurn({ state: draft, events, cards, comboScope, behaviours });
  }
  return draft;
}

/** Everything a turn-change step reads or writes. */
interface TurnChange {
  state: BattleState;
  events: BattleEvent[];
  cards: ReadonlyMap<string, CardDefinition>;
  comboScope: ComboScope;
  behaviours: StatusBehaviours;
}
/** A turn-lifecycle step acting on one combatant: the outgoing one in turn end, the incoming one in turn start. */
type CombatantStep = (turn: TurnChange, combatant: Combatant) => void;
type TurnStep = (turn: TurnChange) => void;

/** Turn end, for the combatant whose turn is ending. */
const TURN_END: readonly CombatantStep[] = [
  ({ state, events, behaviours }, combatant) => runStatusHooks(state, combatant, 'onTurnEnd', events, behaviours)
];

/** Turn boundary: runs once the turn has passed, before TurnStarted. */
const TURN_BOUNDARY: readonly TurnStep[] = [
  ({ state, cards, events }) => expireSynergySlots(state, cards, events)
];

/** Turn start, for the combatant whose turn is beginning; a combatant who dies here skips the remaining steps. */
const TURN_START: readonly CombatantStep[] = [
  (_turn, combatant) => { combatant.energy = combatant.maxEnergy; },
  // Block lasts until its owner's next turn: it protects them through every other combatant's turn.
  (_turn, combatant) => { combatant.block = 0; },
  ({ state, events, behaviours }, combatant) => runStatusHooks(state, combatant, 'onTurnStart', events, behaviours),
  (_turn, combatant) => countDownStatuses(combatant),
  ({ state, events }, combatant) => dealEmptyHand(state, combatant, events)
];

/** After the phases: clean up combos the turn change broke, then check whether the battle is over. */
const AFTER_PHASES: readonly TurnStep[] = [
  ({ state, comboScope, events }) => fizzleBrokenCombos(state, comboScope, events),
  ({ state, events }) => { checkBattleCompletion(state, events); }
];

/** Passes the turn from the active combatant to the next living one, running the lifecycle phases in order. */
function changeTurn(turn: TurnChange): void {
  const { state, events } = turn;
  const outgoing = state.combatants[state.activeIndex]!;
  for (const step of TURN_END) step(turn, outgoing);

  const previous = state.activeIndex;
  state.activeIndex = nextLivingIndex(state);
  if (state.activeIndex <= previous) state.turnNumber++;
  for (const step of TURN_BOUNDARY) step(turn);

  state.phase = 'TURN_START';
  events.push({ type: 'TurnStarted', turnNumber: state.turnNumber, activeIndex: state.activeIndex });
  const incoming = state.combatants[state.activeIndex]!;
  for (const step of TURN_START) {
    if (!incoming.alive) break;
    step(turn, incoming);
  }

  for (const step of AFTER_PHASES) step(turn);
}

function nextLivingIndex(state: BattleState): number {
  for (let offset = 1; offset <= state.combatants.length; offset++) {
    const index = (state.activeIndex + offset) % state.combatants.length;
    if (state.combatants[index]!.alive) return index;
  }
  return state.activeIndex;
}

/** Living combatants hostile to `actor`, in array order. */
export function livingEnemies(state: BattleState, actor: Combatant): Combatant[] {
  return state.combatants.filter(c => c.alive && c.team !== actor.team);
}
/** Living combatants allied with `actor`, in array order, including the actor itself. */
export function livingAllies(state: BattleState, actor: Combatant): Combatant[] {
  return state.combatants.filter(c => c.alive && c.team === actor.team);
}

/** Enemy-targeted effects use an explicit living enemy when given, else the first living enemy; else none. */
function resolveEnemyTarget(state: BattleState, actor: Combatant, targetIndex: number | undefined): Combatant | undefined {
  if (targetIndex !== undefined) {
    const target = state.combatants[targetIndex];
    return target && target.alive && target.team !== actor.team ? target : undefined;
  }
  return livingEnemies(state, actor)[0];
}

/** Applies damage through the target's block first; emits the hp loss and blocked amounts. */
function dealDamage(state: BattleState, source: Combatant, target: Combatant, amount: number, events: BattleEvent[]): void {
  const blocked = Math.min(Math.max(target.block, 0), Math.max(amount, 0));
  const hpLoss = Math.max(amount, 0) - blocked;
  target.block -= blocked;
  target.hp -= hpLoss;
  events.push({ type: 'DamageDealt', sourceIndex: state.combatants.indexOf(source), targetIndex: state.combatants.indexOf(target), amount: hpLoss, blocked });
  if (target.hp <= 0) die(state, target, events);
}

/** Stacks a status onto a combatant, clamping the total amount at ±99. */
function applyStatus(target: Combatant, kind: 'poison' | 'strength' | 'frail', amount: number, duration: number): void {
  const existing = target.statuses[kind];
  const total = Math.max(-99, Math.min(99, (existing?.amount ?? 0) + amount));
  target.statuses[kind] = { amount: total, duration: Math.max(existing?.duration ?? 0, duration) };
}

function applyEffects(state: BattleState, actor: Combatant, effects: readonly Effect[], targetIndex: number | undefined, behaviours: StatusBehaviours, events: BattleEvent[]): void {
  for (const effect of effects) {
    switch (effect.kind) {
      case 'damage': {
        const target = resolveEnemyTarget(state, actor, targetIndex);
        if (!target) break;
        dealDamage(state, actor, target, outgoingDamage(actor, effect.amount, behaviours), events);
        break;
      }
      case 'defend': {
        const gain = blockGain(actor, effect.amount, behaviours);
        actor.block += gain;
        events.push({ type: 'BlockGained', targetId: actor.id, amount: gain });
        break;
      }
      case 'heal':
        actor.hp = Math.min(actor.maxHp, actor.hp + effect.amount);
        break;
      case 'draw':
        drawCards(state, actor, effect.amount, events);
        break;
      case 'poison':
      case 'strength':
      case 'frail': {
        // Poison targets enemies (defaulting to the first living enemy); self-buffs land on the actor.
        const target = effect.kind === 'poison' ? resolveEnemyTarget(state, actor, targetIndex) : actor;
        if (!target) break;
        applyStatus(target, effect.kind, effect.amount, effect.duration);
        break;
      }
      case 'shieldTeam':
        for (const ally of livingAllies(state, actor)) {
          if (ally !== actor) {
            ally.block += effect.amount;
            events.push({ type: 'BlockGained', targetId: ally.id, amount: effect.amount });
          }
        }
        break;
    }
  }
}

/**
 * Cards in a full hand: dealt at battle start, and again at the start of any turn that begins with an
 * empty hand. Shipped decks run 6-7 cards; 4 leaves a couple in reserve while keeping every turn playable.
 */
export const HAND_SIZE = 4;

/**
 * Deals a fresh hand to a combatant starting their turn with none, so playing out a hand cycles the
 * discard pile back in via drawCards' reshuffle. A combatant with no cards left anywhere draws nothing.
 */
function dealEmptyHand(state: BattleState, actor: Combatant, events: BattleEvent[]): void {
  if (actor.hand.length > 0 || actor.deck.length + actor.discard.length === 0) return;
  drawCards(state, actor, HAND_SIZE, events);
}

/** Draws from the deck, reshuffling the discard pile into the deck (chaining the battle rng) when it runs out. */
export function drawCards(state: BattleState, actor: Combatant, amount: number, events: BattleEvent[]): void {
  const drawn: string[] = [];
  for (let i = 0; i < amount; i++) {
    if (actor.deck.length === 0) {
      if (actor.discard.length === 0) break;
      const reshuffled = shuffle(actor.discard, state.rngState);
      state.rngState = reshuffled.state;
      actor.deck = reshuffled.items;
      actor.discard = [];
    }
    drawn.push(actor.deck.pop()!);
  }
  actor.hand.push(...drawn);
  events.push({ type: 'CardsDrawn', combatantIndex: state.combatants.indexOf(actor), cardIds: drawn, count: drawn.length });
}