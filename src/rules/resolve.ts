import { checkBattleCompletion, die } from './defeat.js';
import { shuffle } from './rng.js';
import { STATUS_BEHAVIOURS, blockGain, countDownStatuses, outgoingDamage, runStatusHooks, type StatusBehaviours } from './statuses.js';
import { defaultComboScope } from './types.js';
import type { BattleEvent, BattleState, CardDefinition, CardRow, Combatant, ComboScope, Effect, Intent, RejectReason, RulesConfig, StagingCondition, SynergySlot } from './types.js';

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
  if (!card || playGate(draft, actor, card, intent.row, comboScope)) return { state: draft, events };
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
      fireCombo(draft, held, card, intent.targetIndex, cards, behaviours, events);
    } else stageSynergySlot(draft, card.id, card.colour, livingEnemyIndex(draft, actor, intent.targetIndex), events);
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
/**
 * The single play gate: whether `actor` may play `card` in `row` under the combo `scope`. Undefined when
 * playable, else the first failing reason, in order: row_unavailable, insufficient_resource,
 * condition_unmet (synergy row only), combo_blocked. Rules resolution, valid actions and session intent
 * validation all answer from here.
 */
export function playGate(state: BattleState, actor: Combatant, card: CardDefinition | undefined, row: CardRow, scope: ComboScope): RejectReason | undefined {
  if (!card || !rowAvailable(card, row)) return 'row_unavailable';
  if (actor.energy < rowCost(card, row)) return 'insufficient_resource';
  if (row === 'synergy' && !(card.synergy!.conditions ?? []).every(condition => conditionHolds(actor, condition))) return 'condition_unmet';
  if (row === 'synergy' && pairingBlocked(state, actor, card, scope)) return 'combo_blocked';
  return undefined;
}

/** Whether one staging condition holds for the staging combatant, read from their current state. */
function conditionHolds(actor: Combatant, condition: StagingCondition): boolean {
  switch (condition.type) {
    case 'selfHpBelow': return actor.hp < condition.threshold * actor.maxHp;
    case 'didNotDefendLastTurn': return !actor.defendedLastTurn;
  }
}

/**
 * Stages the played card in the actor's synergy slot, at `targetIndex` when given. Staging while already
 * holding a slot replaces it, emitting SynergyExpired for the old slot (without its fallback) before the
 * new one is recorded.
 */
function stageSynergySlot(state: BattleState, cardId: string, colour: string, targetIndex: number | undefined, events: BattleEvent[]): void {
  const ownerIndex = state.activeIndex;
  const existing = state.synergySlots[ownerIndex];
  if (existing) emitSynergyExpired(existing, events);
  state.synergySlots[ownerIndex] = { cardId, ownerIndex, colour, stagedTurn: state.turnNumber, ...(targetIndex === undefined ? {} : { targetIndex }) };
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
 * Fires a combo between the held slot and the active combatant's pairing card: the held slot clears and
 * ComboFired is emitted. Then both combo effects resolve, each from its own owner: the held card's at the
 * held slot's target, then the pairing card's at `targetIndex`. A single-target effect whose target is
 * dead or absent hits its source's first living enemy. The pairing card has already been exhausted by
 * the play; neither card's fallback fires.
 */
function fireCombo(state: BattleState, held: SynergySlot, pairingCard: CardDefinition, targetIndex: number | undefined, cards: ReadonlyMap<string, CardDefinition>, behaviours: StatusBehaviours, events: BattleEvent[]): void {
  const owner = state.combatants[held.ownerIndex]!;
  const actor = state.combatants[state.activeIndex]!;
  state.synergySlots[held.ownerIndex] = null;
  events.push({ type: 'ComboFired', ownerIndex: held.ownerIndex, cardId: held.cardId, pairedIndex: state.activeIndex, pairedCardId: pairingCard.id });
  const heldCard = cards.get(held.cardId);
  if (heldCard?.synergy) applyEffects(state, owner, [heldCard.synergy.effect], livingEnemyIndex(state, owner, held.targetIndex), behaviours, events);
  applyEffects(state, actor, [pairingCard.synergy!.effect], livingEnemyIndex(state, actor, targetIndex), behaviours, events);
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
 * mis-time it. Emitted before the new turn's TurnStarted event. Each expired slot then fires its
 * card's fallback, if any, from its owner (when alive) at the slot's target, redirected to the first
 * living enemy when that target has died. Slots expire in index order.
 */
function expireSynergySlots(state: BattleState, cards: ReadonlyMap<string, CardDefinition>, behaviours: StatusBehaviours, events: BattleEvent[]): void {
  state.synergySlots.forEach((slot, index) => {
    if (!slot) return;
    const synergy = cards.get(slot.cardId)?.synergy;
    if (synergy === undefined || state.turnNumber <= slot.stagedTurn + synergy.expiresAfterTurn) return;
    emitSynergyExpired(slot, events);
    state.synergySlots[index] = null;
    const owner = state.combatants[slot.ownerIndex]!;
    if (owner.alive && synergy.fallback) {
      applyEffects(state, owner, synergy.fallback, livingEnemyIndex(state, owner, slot.targetIndex), behaviours, events);
    }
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
  ({ state, cards, behaviours, events }) => expireSynergySlots(state, cards, behaviours, events)
];

/** Turn start, for the combatant whose turn is beginning; a combatant who dies here skips the remaining steps. */
const TURN_START: readonly CombatantStep[] = [
  (_turn, combatant) => { combatant.energy = combatant.maxEnergy; },
  // Block lasts until its owner's next turn: it protects them through every other combatant's turn.
  (_turn, combatant) => { combatant.block = 0; },
  // Defend tracking: whether they defended during the turn just gone, for didNotDefendLastTurn.
  (_turn, combatant) => { combatant.defendedLastTurn = combatant.defended; combatant.defended = false; },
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
  // A fallback fired at the boundary can decide the battle before the next turn starts.
  if (checkBattleCompletion(state, events)) return;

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

/** Whether `targetIndex` names a living enemy of `actor`. */
function isLivingEnemy(state: BattleState, actor: Combatant, targetIndex: number): boolean {
  const target = state.combatants[targetIndex];
  return !!target && target.alive && target.team !== actor.team;
}

/** `targetIndex` when it names a living enemy of `actor`, else undefined (effects then fall back to the first living enemy). */
function livingEnemyIndex(state: BattleState, actor: Combatant, targetIndex: number | undefined): number | undefined {
  return targetIndex !== undefined && isLivingEnemy(state, actor, targetIndex) ? targetIndex : undefined;
}

/** Enemy-targeted effects use an explicit living enemy when given, else the first living enemy; else none. */
function resolveEnemyTarget(state: BattleState, actor: Combatant, targetIndex: number | undefined): Combatant | undefined {
  if (targetIndex !== undefined) return isLivingEnemy(state, actor, targetIndex) ? state.combatants[targetIndex] : undefined;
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
      case 'damageAll':
        for (const target of livingEnemies(state, actor)) {
          dealDamage(state, actor, target, outgoingDamage(actor, effect.amount, behaviours), events);
        }
        break;
      case 'defend': {
        const gain = blockGain(actor, effect.amount, behaviours);
        actor.block += gain;
        actor.defended = true;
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