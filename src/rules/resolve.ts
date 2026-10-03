import { clonePlain } from './clone.js';
import { battleDecided, checkBattleCompletion, die } from './defeat.js';
import { applyInitiative } from './initiative.js';
import { nextRandom, shuffle } from './rng.js';
import { rollFace } from './roll.js';
import { hasTag } from './tags.js';
import { negateDamageByTrait } from './traits.js';
import { STATUS_BEHAVIOURS, blockGain, countDownStatuses, outgoingDamage, runStatusHooks, type StatusBehaviours } from './statuses.js';
import { defaultComboScope } from './types.js';
import type { BattleEvent, BattleState, CardDefinition, CardRow, Combatant, ComboScope, Effect, Intent, RejectReason, RollEffect, RollOutcome, RulesConfig, StagingCondition, SynergySlot } from './types.js';

/**
 * Pure rules seam: callers receive a new state and events; the input is never mutated. `behaviours` is
 * the status behaviour table, defaulting to the shipped one.
 */
export function resolve(state: BattleState, intent: Intent | null, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig = {}, behaviours: StatusBehaviours = STATUS_BEHAVIOURS): { state: BattleState; events: BattleEvent[] } {
  return resolveStep(state, intent, cards, config, behaviours, undefined);
}

/**
 * `resolve` with the played card's Roll forced to `outcome`: the Turn planner's chance-node seam (ADR 0007),
 * rules-internal and never on the wire. The forced roll still takes its one rng step, so both outcomes leave
 * identical `rngState` and deck state, and its `DieRolled` shows a representative face: the Hit number on a
 * hit, 1 on a miss. For any other step it is exactly `resolve`.
 */
export function resolveForcedRoll(state: BattleState, intent: Intent | null, cards: ReadonlyMap<string, CardDefinition>, outcome: RollOutcome, config: RulesConfig = {}, behaviours: StatusBehaviours = STATUS_BEHAVIOURS): { state: BattleState; events: BattleEvent[] } {
  return resolveStep(state, intent, cards, config, behaviours, outcome);
}

function resolveStep(state: BattleState, intent: Intent | null, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig, behaviours: StatusBehaviours, forcedRoll: RollOutcome | undefined): { state: BattleState; events: BattleEvent[] } {
  const draft = clonePlain(state); const events: BattleEvent[] = [];
  if (draft.phase === 'BATTLE_OVER') return { state: draft, events };
  if (checkBattleCompletion(draft, events)) return { state: draft, events };
  const comboScope = defaultComboScope(config);

  if (intent === null) return { state: advanceAutomatic(draft, events, cards, comboScope, behaviours, config.initiativeDie), events };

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
    } else stageSynergySlot(draft, card.id, card.colour, aimedTargetIndex(draft, actor, synergyEffects(card), intent.targetIndex), events);
  }
  if (intent.row === 'action') applyEffects(draft, actor, card.action!, intent.targetIndex, behaviours, events, { cardId: card.id, forcedRoll });
  fizzleBrokenCombos(draft, comboScope, events);
  checkBattleCompletion(draft, events);
  // A player whose own card killed them has no more turn: the next automatic step passes it on.
  if (!actor.alive && draft.phase === 'MAIN') draft.phase = 'TURN_END';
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
  if (actor.statuses.disarm && hasTag(card, 'damage')) return 'disarmed';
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
 * dead or absent hits its source's first living enemy (defendOther: its first other living ally). The
 * pairing card has already been exhausted by the play; neither card's fallback fires.
 */
function fireCombo(state: BattleState, held: SynergySlot, pairingCard: CardDefinition, targetIndex: number | undefined, cards: ReadonlyMap<string, CardDefinition>, behaviours: StatusBehaviours, events: BattleEvent[]): void {
  const owner = state.combatants[held.ownerIndex]!;
  const actor = state.combatants[state.activeIndex]!;
  state.synergySlots[held.ownerIndex] = null;
  events.push({ type: 'ComboFired', ownerIndex: held.ownerIndex, cardId: held.cardId, pairedIndex: state.activeIndex, pairedCardId: pairingCard.id });
  const heldCard = cards.get(held.cardId);
  if (heldCard?.synergy) applyEffects(state, owner, [heldCard.synergy.effect], aimedTargetIndex(state, owner, synergyEffects(heldCard), held.targetIndex), behaviours, events);
  applyEffects(state, actor, [pairingCard.synergy!.effect], aimedTargetIndex(state, actor, synergyEffects(pairingCard), targetIndex), behaviours, events);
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
 * living enemy (defendOther: other living ally) when that target has died. Slots expire in index order.
 */
function expireSynergySlots(state: BattleState, cards: ReadonlyMap<string, CardDefinition>, behaviours: StatusBehaviours, events: BattleEvent[]): void {
  state.synergySlots.forEach((slot, index) => {
    if (!slot) return;
    const card = cards.get(slot.cardId);
    const synergy = card?.synergy;
    if (synergy === undefined || state.turnNumber <= slot.stagedTurn + synergy.expiresAfterTurn) return;
    emitSynergyExpired(slot, events);
    state.synergySlots[index] = null;
    const owner = state.combatants[slot.ownerIndex]!;
    if (owner.alive && synergy.fallback) {
      applyEffects(state, owner, synergy.fallback, aimedTargetIndex(state, owner, synergyEffects(card!), slot.targetIndex), behaviours, events);
    }
  });
}

/** Advances one automatic phase transition: TURN_START -> MAIN, or TURN_END -> next combatant's TURN_START. */
function advanceAutomatic(draft: BattleState, events: BattleEvent[], cards: ReadonlyMap<string, CardDefinition>, comboScope: ComboScope, behaviours: StatusBehaviours, initiativeDie?: number): BattleState {
  if (draft.phase === 'TURN_START') {
    draft.phase = 'MAIN';
  } else if (draft.phase === 'TURN_END') {
    changeTurn({ state: draft, events, cards, comboScope, behaviours, initiativeDie });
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
  /** Sides of the initiative die rolled when a round wraps; absent: the default. */
  initiativeDie?: number | undefined;
}
/** A turn-lifecycle step acting on one combatant: the outgoing one in turn end, the incoming one in turn start. */
type CombatantStep = (turn: TurnChange, combatant: Combatant) => void;
type TurnStep = (turn: TurnChange) => void;

/** Turn end, for the combatant whose turn is ending. */
const TURN_END: readonly CombatantStep[] = [
  ({ state, events, behaviours }, combatant) => runStatusHooks(state, combatant, 'onTurnEnd', events, behaviours),
  ({ behaviours }, combatant) => countDownStatuses(combatant, 'turnEnd', behaviours),
  ({ state, events }, combatant) => discardHand(state, combatant, events)
];

/** Turn boundary: runs once the turn has passed, before TurnStarted. */
const TURN_BOUNDARY: readonly TurnStep[] = [
  ({ state, cards, behaviours, events }) => expireSynergySlots(state, cards, behaviours, events)
];

/** Turn start, for the combatant whose turn is beginning; a combatant who dies here skips the remaining steps. */
const TURN_START: readonly CombatantStep[] = [
  (_turn, combatant) => { combatant.energy = combatant.maxEnergy; },
  // Block lasts until its owner's turn start in the following round: block gained this round, even from an ally before this turn, stays.
  (_turn, combatant) => { combatant.block -= combatant.expiringBlock; combatant.expiringBlock = 0; },
  // Defend tracking: whether they defended during the turn just gone, for didNotDefendLastTurn.
  (_turn, combatant) => { combatant.defendedLastTurn = combatant.defended; combatant.defended = false; },
  ({ state, events, behaviours }, combatant) => runStatusHooks(state, combatant, 'onTurnStart', events, behaviours),
  ({ behaviours }, combatant) => countDownStatuses(combatant, 'turnStart', behaviours),
  ({ state, events }, combatant) => drawCards(state, combatant, combatant.handDraw, events)
];

/** After the phases: clean up combos the turn change broke, then check whether the battle is over. */
const AFTER_PHASES: readonly TurnStep[] = [
  ({ state, comboScope, events }) => fizzleBrokenCombos(state, comboScope, events),
  ({ state, events }) => { checkBattleCompletion(state, events); }
];

/**
 * Passes the turn from the active combatant to the next living one in this round's initiative order, running the
 * lifecycle phases in order. Past the end of the order the round wraps and initiative is rolled afresh.
 */
function changeTurn(turn: TurnChange): void {
  const { state, events } = turn;
  const outgoing = state.combatants[state.activeIndex]!;
  for (const step of TURN_END) step(turn, outgoing);

  const next = nextInOrder(state);
  if (next === undefined) {
    state.turnNumber++;
    // All block held now was gained last round, so it expires at each owner's next turn start. Marked before
    // the boundary so block from a fallback fired there counts as this round's.
    for (const combatant of state.combatants) combatant.expiringBlock = combatant.block;
  }
  for (const step of TURN_BOUNDARY) step(turn);
  // A fallback fired at the boundary can decide the battle before the next turn starts.
  if (checkBattleCompletion(state, events)) return;
  if (next === undefined) {
    // Rolled after the boundary, so a combatant its fallbacks killed is not rolled.
    events.push({ type: 'InitiativeRolled', turnNumber: state.turnNumber, order: clonePlain(applyInitiative(state, turn.initiativeDie)) });
  }
  state.activeIndex = next ?? state.initiative[0]!.combatantIndex;

  state.phase = 'TURN_START';
  events.push({ type: 'TurnStarted', turnNumber: state.turnNumber, activeIndex: state.activeIndex });
  const incoming = state.combatants[state.activeIndex]!;
  for (const step of TURN_START) {
    if (!incoming.alive) break;
    step(turn, incoming);
  }

  for (const step of AFTER_PHASES) step(turn);
  // A combatant who died at their own turn start has no turn: it passes straight on to the next living entry.
  if (!incoming.alive && state.winnerTeam === null) state.phase = 'TURN_END';
}

/**
 * The next combatant in this round's order after the active one that is still alive, or undefined once the order
 * is spent. A combatant appears once per round, so its own entry marks where the round has reached.
 */
function nextInOrder(state: BattleState): number | undefined {
  const position = state.initiative.findIndex(entry => entry.combatantIndex === state.activeIndex);
  return state.initiative.slice(position + 1).find(entry => state.combatants[entry.combatantIndex]!.alive)?.combatantIndex;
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

/** Whether `targetIndex` names a living ally of `actor` other than `actor` itself. */
function isLivingOtherAlly(state: BattleState, actor: Combatant, targetIndex: number): boolean {
  const target = state.combatants[targetIndex];
  return !!target && target !== actor && target.alive && target.team === actor.team;
}

/**
 * What a play of these effects aims at: 'enemy' when any lands on a single chosen enemy, else 'ally' when
 * any lands on a single chosen ally other than its source (defendOther), else nothing. A Roll's success and
 * failure branches count alongside the unconditional effects: whichever fires uses the one chosen target.
 */
export function aimOf(effects: readonly Effect[]): 'enemy' | 'ally' | undefined {
  const all = effects.flatMap(effect => effect.kind === 'roll' ? [...effect.success, ...(effect.failure ?? [])] : [effect]);
  if (all.some(effect => effect.kind === 'damage' || effect.kind === 'poison' || effect.kind === 'disarm')) return 'enemy';
  if (all.some(effect => effect.kind === 'defendOther')) return 'ally';
  return undefined;
}

/** A staged card's aim covers both where its fallback lands and where its combo effect aims. */
export function synergyEffects(card: CardDefinition): Effect[] {
  return [...(card.synergy!.fallback ?? []), card.synergy!.effect];
}

/** `targetIndex` when it names a living combatant of the kind `effects` aim at, else undefined (effects then fall back to their default target). */
function aimedTargetIndex(state: BattleState, actor: Combatant, effects: readonly Effect[], targetIndex: number | undefined): number | undefined {
  if (targetIndex === undefined) return undefined;
  switch (aimOf(effects)) {
    case 'enemy': return isLivingEnemy(state, actor, targetIndex) ? targetIndex : undefined;
    case 'ally': return isLivingOtherAlly(state, actor, targetIndex) ? targetIndex : undefined;
    default: return undefined;
  }
}

/** Ally-targeted effects use an explicit living ally other than the actor when given, else the first such ally; else none. */
function resolveAllyTarget(state: BattleState, actor: Combatant, targetIndex: number | undefined): Combatant | undefined {
  if (targetIndex !== undefined && isLivingOtherAlly(state, actor, targetIndex)) return state.combatants[targetIndex];
  return livingAllies(state, actor).find(ally => ally !== actor);
}

/** Enemy-targeted effects use an explicit living enemy when given, else the first living enemy; else none. */
function resolveEnemyTarget(state: BattleState, actor: Combatant, targetIndex: number | undefined): Combatant | undefined {
  if (targetIndex !== undefined) return isLivingEnemy(state, actor, targetIndex) ? state.combatants[targetIndex] : undefined;
  return livingEnemies(state, actor)[0];
}

/** Applies damage through the target's block first; emits the hp loss and blocked amounts. */
function dealDamage(state: BattleState, source: Combatant, target: Combatant, amount: number, events: BattleEvent[]): void {
  if (negateDamageByTrait(state, target, amount, events)) return;
  const blocked = Math.min(Math.max(target.block, 0), Math.max(amount, 0));
  const hpLoss = Math.max(amount, 0) - blocked;
  target.block -= blocked;
  target.expiringBlock = Math.max(target.expiringBlock - blocked, 0);
  target.hp -= hpLoss;
  events.push({ type: 'DamageDealt', sourceIndex: state.combatants.indexOf(source), targetIndex: state.combatants.indexOf(target), amount: hpLoss, blocked, cause: 'damage' });
  if (target.hp <= 0) die(state, target, events);
}

/** HP loss: the source loses `amount` HP straight off, skipping block and every status; it can kill them. */
function loseHp(state: BattleState, source: Combatant, amount: number, events: BattleEvent[]): void {
  source.hp -= amount;
  const index = state.combatants.indexOf(source);
  events.push({ type: 'DamageDealt', sourceIndex: index, targetIndex: index, amount, blocked: 0, cause: 'hpLoss' });
  if (source.hp <= 0) die(state, source, events);
}

/** Stacks a status onto a combatant, clamping the total amount at ±99. */
function applyStatus(target: Combatant, kind: 'poison' | 'strength' | 'frail' | 'disarm', amount: number, duration: number): void {
  const existing = target.statuses[kind];
  const total = Math.max(-99, Math.min(99, (existing?.amount ?? 0) + amount));
  target.statuses[kind] = { amount: total, duration: Math.max(existing?.duration ?? 0, duration) };
}

/** The action play whose effects are resolving: the card, and the outcome its Roll is forced to (planner only). */
interface ActionPlay { cardId: string; forcedRoll: RollOutcome | undefined }

/**
 * Resolves effects from `actor` in list order. Two stop rules end the list early: once the battle is decided
 * (one team or none left alive), and once the actor is dead, the remaining effects never fire. A Roll resolves
 * only within an action `play`; a Roll's branch is itself resolved here, so the stop rules hold inside it too.
 */
function applyEffects(state: BattleState, actor: Combatant, effects: readonly Effect[], targetIndex: number | undefined, behaviours: StatusBehaviours, events: BattleEvent[], play?: ActionPlay): void {
  for (const effect of effects) {
    applyEffect(state, actor, effect, targetIndex, behaviours, events, play);
    if (battleDecided(state) || !actor.alive) return;
  }
}

/**
 * Rolls the die with one step of the battle rng, whatever the outcome, and announces it. A forced outcome
 * still takes the step and shows the Hit number on a hit, 1 on a miss.
 */
function rollDie(state: BattleState, actor: Combatant, roll: RollEffect, play: ActionPlay, events: BattleEvent[]): boolean {
  const random = nextRandom(state.rngState);
  state.rngState = random.state;
  const value = play.forcedRoll === undefined ? rollFace(random.value, roll.sides) : play.forcedRoll === 'success' ? roll.hitsOn : 1;
  const success = value >= roll.hitsOn;
  events.push({ type: 'DieRolled', combatantIndex: state.combatants.indexOf(actor), cardId: play.cardId, sides: roll.sides, hitsOn: roll.hitsOn, value, success });
  return success;
}

function applyEffect(state: BattleState, actor: Combatant, effect: Effect, targetIndex: number | undefined, behaviours: StatusBehaviours, events: BattleEvent[], play: ActionPlay | undefined): void {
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
    case 'defendOther': {
      // Unlike defend, this never marks the actor as having defended.
      const target = resolveAllyTarget(state, actor, targetIndex);
      if (!target) break;
      const gain = blockGain(actor, effect.amount, behaviours);
      target.block += gain;
      events.push({ type: 'BlockGained', targetId: target.id, amount: gain });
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
    case 'disarm': {
      const target = resolveEnemyTarget(state, actor, targetIndex);
      if (target) applyStatus(target, 'disarm', 0, effect.duration);
      break;
    }
    case 'shieldTeam':
      for (const ally of livingAllies(state, actor)) {
        ally.block += effect.amount;
        events.push({ type: 'BlockGained', targetId: ally.id, amount: effect.amount });
      }
      break;
    case 'loseHp':
      loseHp(state, actor, effect.amount, events);
      break;
    case 'roll': {
      // validateContent keeps Rolls to action lists and out of branches, so outside a play there is none to roll.
      if (!play) break;
      const branch = rollDie(state, actor, effect, play, events) ? effect.success : effect.failure ?? [];
      applyEffects(state, actor, branch, targetIndex, behaviours, events);
      break;
    }
  }
}

/**
 * Moves a combatant's whole unplayed hand to discard as its turn ends, so every turn starts fresh from
 * its draw. Nothing moves, and no event fires, for an empty hand, a dead actor, or a finished battle.
 */
function discardHand(state: BattleState, actor: Combatant, events: BattleEvent[]): void {
  if (!actor.alive || state.phase === 'BATTLE_OVER' || actor.hand.length === 0) return;
  const cardIds = actor.hand;
  actor.discard.push(...cardIds);
  actor.hand = [];
  events.push({ type: 'HandDiscarded', combatantIndex: state.combatants.indexOf(actor), cardIds: [...cardIds] });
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