import { clonePlain } from './clone.js';
import { battleDecided, checkBattleCompletion, die } from './defeat.js';
import { applyInitiative } from './initiative.js';
import { nextRandom, shuffle } from './rng.js';
import { rollFace } from './roll.js';
import { cardTags, hasTag } from './tags.js';
import { negateDamageByTrait } from './traits.js';
import { STATUS_BEHAVIOURS, blockGain, countDownStatuses, outgoingDamage, incomingDamage, runStatusHooks, vulnerableKey, type StatusBehaviours, type VulnerableKey } from './statuses.js';
import { defaultComboScope } from './types.js';
import type { BattleEvent, BattleState, CardDefinition, CardRow, Combatant, ComboKey, ComboScope, ComboSlot, Effect, Intent, RejectReason, RollEffect, RollOutcome, RulesConfig, StagingCondition } from './types.js';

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

  if (intent === null) return { state: advanceAutomatic(draft, events, cards, comboScope, behaviours, config), events };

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
  actor.energy -= card.actionCost;
  const destination: 'discard' | 'exhaust' = card.exhaust ? 'exhaust' : 'discard';
  (destination === 'discard' ? actor.discard : actor.exhaust).push(card.id);
  events.push({ type: 'CardPlayed', combatantIndex: draft.activeIndex, cardId: card.id, row: intent.row, destination });
  if (intent.row === 'stage') {
    const combo = card.combo!;
    const held = findPairableSlot(draft, actor, combo.key, comboScope);
    if (held) fireCombo(draft, held, card, intent.targetIndex, cards, config, behaviours, events);
    else stageComboSlot(draft, card.id, combo.key, aimedTargetIndex(draft, actor, stageEffects(card), intent.targetIndex), events);
  } else applyEffects(draft, actor, card.action, intent.targetIndex, behaviours, events, { card, config, play: { forcedRoll } });
  fizzleBrokenCombos(draft, comboScope, events);
  checkBattleCompletion(draft, events);
  // A player whose own card killed them has no more turn: the next automatic step passes it on.
  if (!actor.alive && draft.phase === 'MAIN') draft.phase = 'TURN_END';
  return { state: draft, events };
}

/** Whether the card can be used in the given row: every card can be played, and a card with a combo version can also be staged. */
export function rowAvailable(card: CardDefinition, row: CardRow): boolean {
  return row === 'action' || card.combo !== undefined;
}
/**
 * The single play gate: whether `actor` may use `card` in `row` under the combo `scope`. Undefined when
 * usable, else the first failing reason, in order: row_unavailable, disarmed, insufficient_resource,
 * condition_unmet (stage row only), combo_blocked (stage row only). Both rows cost the card's actionCost. Rules
 * resolution, valid actions and session intent validation all answer from here.
 */
export function playGate(state: BattleState, actor: Combatant, card: CardDefinition | undefined, row: CardRow, scope: ComboScope): RejectReason | undefined {
  if (!card || !rowAvailable(card, row)) return 'row_unavailable';
  if (actor.statuses.disarm && hasTag(card, 'damage')) return 'disarmed';
  if (tauntedBy(state, actor) && containsAttackAll(row === 'action' ? card.action : stageEffects(card))) return 'taunted';
  if (actor.energy < card.actionCost) return 'insufficient_resource';
  if (row === 'stage' && !(card.combo!.conditions ?? []).every(condition => conditionHolds(actor, condition))) return 'condition_unmet';
  if (row === 'stage' && pairingBlocked(state, actor, card, scope)) return 'combo_blocked';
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
 * Stages the played card in the actor's slot for its combo key, at `targetIndex` when given. Staging a key the
 * actor already holds replaces that slot, emitting ComboExpired for the old one (without playing its action)
 * before the new one is recorded.
 */
function stageComboSlot(state: BattleState, cardId: string, key: ComboKey, targetIndex: number | undefined, events: BattleEvent[]): void {
  const ownerIndex = state.activeIndex;
  const existing = state.comboSlots.find(slot => slot.ownerIndex === ownerIndex && slot.key === key);
  if (existing) {
    emitComboExpired(existing, events);
    state.comboSlots = state.comboSlots.filter(slot => slot !== existing);
  }
  state.comboSlots.push({ cardId, ownerIndex, key, stagedTurn: state.turnNumber, ...(targetIndex === undefined ? {} : { targetIndex }) });
  state.comboSlots.sort((a, b) => a.ownerIndex - b.ownerIndex);
}

/** Emits the slot-cleared event for one staged slot. */
function emitComboExpired(slot: { ownerIndex: number; cardId: string }, events: BattleEvent[]): void {
  events.push({ type: 'ComboExpired', ownerIndex: slot.ownerIndex, cardId: slot.cardId });
}

/** First slot for `key` held by a living combatant other than `actor`, in slot order. */
function keyMatchedSlot(state: BattleState, actor: Combatant, key: ComboKey, from = 0): ComboSlot | undefined {
  for (let i = from; i < state.comboSlots.length; i++) {
    const slot = state.comboSlots[i]!;
    const owner = state.combatants[slot.ownerIndex]!;
    if (owner !== actor && owner.alive && slot.key === key) return slot;
  }
  return undefined;
}

/** The slot of a living partner (not `actor`) for `key` that `actor` may pair with under `scope`, in slot order. */
function partnerSlot(state: BattleState, actor: Combatant, key: ComboKey, scope: ComboScope): ComboSlot | undefined {
  for (let from = 0; ;) {
    const slot = keyMatchedSlot(state, actor, key, from);
    if (!slot) return undefined;
    const owner = state.combatants[slot.ownerIndex]!;
    if (scope === 'any' || owner.team === actor.team) return slot;
    from = state.comboSlots.indexOf(slot) + 1;
  }
}

/**
 * The slot `actor` may pair a card of `key` with, or undefined when none: a partner's slot first (see
 * `partnerSlot`), else the actor's own slot for the key if it was staged earlier this turn. An older own slot waits for an ally.
 */
export function findPairableSlot(state: BattleState, actor: Combatant, key: ComboKey, scope: ComboScope): ComboSlot | undefined {
  const partner = partnerSlot(state, actor, key, scope);
  if (partner) return partner;
  const actorIndex = state.combatants.indexOf(actor);
  return state.comboSlots.find(slot => slot.ownerIndex === actorIndex && slot.key === key && slot.stagedTurn === state.turnNumber);
}

/**
 * Whether staging this card is blocked by comboScope: a slot for its key is held by a living other combatant,
 * but none of them may pair under the scope and the actor has no pairable slot of their own. Such plays are shown
 * as stage-row unavailableReasons by getValidActions and rejected by resolve without consuming anything.
 */
export function pairingBlocked(state: BattleState, actor: Combatant, card: CardDefinition, scope: ComboScope): boolean {
  const key = card.combo!.key;
  return !!keyMatchedSlot(state, actor, key) && !findPairableSlot(state, actor, key, scope);
}

/**
 * Fires a combo between the held slot and the active combatant's pairing card: the held slot clears and
 * ComboFired is emitted. Then both cards resolve as their combo versions, each from its own owner (the same
 * combatant for a self-combo): the held card's at the held slot's target, then the pairing card's at
 * `targetIndex`. A single-target effect whose target is dead or absent hits its source's first living enemy
 * (defendOther: its first other living ally). The pairing card has already left the hand with the play.
 */
function fireCombo(state: BattleState, held: ComboSlot, pairingCard: CardDefinition, targetIndex: number | undefined, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig, behaviours: StatusBehaviours, events: BattleEvent[]): void {
  const owner = state.combatants[held.ownerIndex]!;
  const actor = state.combatants[state.activeIndex]!;
  state.comboSlots = state.comboSlots.filter(slot => slot !== held);
  events.push({ type: 'ComboFired', ownerIndex: held.ownerIndex, cardId: held.cardId, pairedIndex: state.activeIndex, pairedCardId: pairingCard.id });
  const heldCard = cards.get(held.cardId);
  if (heldCard?.combo) applyEffects(state, owner, [heldCard.combo.effect], aimedTargetIndex(state, owner, stageEffects(heldCard), held.targetIndex), behaviours, events, { card: heldCard, config });
  applyEffects(state, actor, [pairingCard.combo!.effect], aimedTargetIndex(state, actor, stageEffects(pairingCard), targetIndex), behaviours, events, { card: pairingCard, config });
}

/**
 * Cleans up staged combos whose pairing condition has stopped holding before pairing: a slot whose
 * owner is dead, or a slot that shares its key with another owner's held slot (alive or not)
 * but has no pairable partner under `scope`. Slots are evaluated simultaneously against the incoming
 * slots, so a mutually blocked pair fizzles both of its slots while a slot that still has a valid
 * partner survives; a slot no other owner shares a key with (freshly staged, waiting for a partner) is
 * never fizzled for blocking. Each fizzled slot emits ComboFizzled and is dropped.
 */
function fizzleBrokenCombos(state: BattleState, scope: ComboScope, events: BattleEvent[]): void {
  const fizzled = state.comboSlots.map(slot => {
    if (!state.combatants[slot.ownerIndex]!.alive) return true;
    const matched = state.comboSlots.some(other => other.ownerIndex !== slot.ownerIndex && other.key === slot.key);
    if (!matched) return false;
    return !partnerSlot(state, state.combatants[slot.ownerIndex]!, slot.key, scope);
  });
  state.comboSlots = state.comboSlots.filter((slot, index) => {
    if (!fizzled[index]) return true;
    events.push({ type: 'ComboFizzled', ownerIndex: slot.ownerIndex, cardId: slot.cardId });
    return false;
  });
}

/**
 * Expires staged slots whose time has run out. A slot staged on turn T with expiresAfterTurn E
 * survives through turn T+E and expires at that turn's boundary, i.e. when the turn number next
 * exceeds T+E. Expiry keys off turn numbers only, so index wraps from dead combatants cannot
 * mis-time it. Emitted before the new turn's TurnStarted event. Each expired slot then plays its
 * card's normal action from its owner (when alive) at the slot's target, redirected to the first
 * living enemy (defendOther: other living ally) when that target has died. Slots expire in slot order.
 */
function expireComboSlots(state: BattleState, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig, behaviours: StatusBehaviours, events: BattleEvent[]): void {
  for (const slot of [...state.comboSlots]) {
    const card = cards.get(slot.cardId);
    const combo = card?.combo;
    if (combo === undefined || state.turnNumber <= slot.stagedTurn + combo.expiresAfterTurn) continue;
    emitComboExpired(slot, events);
    state.comboSlots = state.comboSlots.filter(other => other !== slot);
    const owner = state.combatants[slot.ownerIndex]!;
    // An attack-all action stays illegal while its owner is taunted: the expired card fizzles instead of playing.
    if (owner.alive && !(tauntedBy(state, owner) && containsAttackAll(card!.action))) {
      applyEffects(state, owner, card!.action, aimedTargetIndex(state, owner, stageEffects(card!), slot.targetIndex), behaviours, events, { card: card!, config, play: { forcedRoll: undefined } });
    }
  }
}

/** Advances one automatic phase transition: TURN_START -> MAIN, or TURN_END -> next combatant's TURN_START. */
function advanceAutomatic(draft: BattleState, events: BattleEvent[], cards: ReadonlyMap<string, CardDefinition>, comboScope: ComboScope, behaviours: StatusBehaviours, config: RulesConfig): BattleState {
  if (draft.phase === 'TURN_START') {
    draft.phase = 'MAIN';
  } else if (draft.phase === 'TURN_END') {
    changeTurn({ state: draft, events, cards, comboScope, behaviours, config });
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
  /** The battle's rules config: unpaired actions resolve under it, and its initiativeDie is rolled when a round wraps. */
  config: RulesConfig;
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
  ({ state, cards, config, behaviours, events }) => expireComboSlots(state, cards, config, behaviours, events)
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
    // the boundary so block from an unpaired action played there counts as this round's.
    for (const combatant of state.combatants) combatant.expiringBlock = combatant.block;
  }
  for (const step of TURN_BOUNDARY) step(turn);
  // An unpaired action played at the boundary can decide the battle before the next turn starts.
  if (checkBattleCompletion(state, events)) return;
  if (next === undefined) {
    // Rolled after the boundary, so a combatant its unpaired actions killed is not rolled.
    events.push({ type: 'InitiativeRolled', turnNumber: state.turnNumber, order: clonePlain(applyInitiative(state, turn.config.initiativeDie)) });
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

/** The living opposing-team combatant whose Taunt `actor` is under, or undefined when untaunted or the taunter is gone. */
export function tauntedBy(state: BattleState, actor: Combatant): Combatant | undefined {
  const source = actor.statuses.taunt?.source;
  const taunter = source === undefined ? undefined : state.combatants[source];
  return taunter && taunter.alive && taunter.team !== actor.team ? taunter : undefined;
}

function containsAttackAll(effects: readonly Effect[]): boolean {
  return effects.some(effect => effect.kind === 'damageAll' || (effect.kind === 'roll' && containsAttackAll([...effect.success, ...(effect.failure ?? [])])));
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
  if (all.some(effect => effect.kind === 'damage' || effect.kind === 'poison' || effect.kind === 'disarm' || effect.kind === 'taunt' || effect.kind === 'vulnerable')) return 'enemy';
  if (all.some(effect => effect.kind === 'defendOther')) return 'ally';
  return undefined;
}

/** A staged card's aim covers both where its action lands if it expires unpaired and where its combo effect aims. */
export function stageEffects(card: CardDefinition): Effect[] {
  return [...card.action, card.combo!.effect];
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
  const taunter = tauntedBy(state, actor);
  if (taunter) return taunter;
  if (targetIndex !== undefined) return isLivingEnemy(state, actor, targetIndex) ? state.combatants[targetIndex] : undefined;
  return livingEnemies(state, actor)[0];
}

/**
 * A damage hit's amount before trait immunity and block: the base amount through the attacker's outgoing
 * modifiers (clamped at zero), then the target's incoming modifiers for the source card's tags, rounded half up.
 */
function hitAmount(actor: Combatant, target: Combatant, amount: number, behaviours: StatusBehaviours, source: EffectSource): number {
  const tags = cardTags(source.card);
  return incomingDamage(target, outgoingDamage(actor, amount, tags, behaviours), tags, source.config, behaviours);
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

/** Stacks a status onto a combatant under its status key, clamping the total amount at ±99; the longer duration wins. */
function applyStatus(target: Combatant, key: 'poison' | 'strength' | 'frail' | 'disarm' | VulnerableKey, amount: number, duration: number): void {
  const existing = target.statuses[key];
  const total = Math.max(-99, Math.min(99, (existing?.amount ?? 0) + amount));
  target.statuses[key] = { amount: total, duration: Math.max(existing?.duration ?? 0, duration) };
}

/** Taunts `target` on behalf of the combatant at `sourceIndex`: the longer duration wins and the newer taunter becomes the source. */
function applyTaunt(target: Combatant, sourceIndex: number, duration: number): void {
  target.statuses.taunt = { amount: 0, duration: Math.max(target.statuses.taunt?.duration ?? 0, duration), source: sourceIndex };
}

/** An action play: the outcome its Roll is forced to (planner only), undefined for a real roll. */
interface ActionPlay { forcedRoll: RollOutcome | undefined }

/**
 * Where resolving effects come from: the card they belong to (for a combo version, that version's own card)
 * and the battle's rules config. `play` is present only when the effects are the card's action being played,
 * the one place a Roll resolves.
 */
interface EffectSource { card: CardDefinition; config: RulesConfig; play?: ActionPlay | undefined }

/**
 * Resolves effects from `actor` in list order. Two stop rules end the list early: once the battle is decided
 * (one team or none left alive), and once the actor is dead, the remaining effects never fire. A Roll resolves
 * only within an action play; a Roll's branch is itself resolved here, so the stop rules hold inside it too.
 */
function applyEffects(state: BattleState, actor: Combatant, effects: readonly Effect[], targetIndex: number | undefined, behaviours: StatusBehaviours, events: BattleEvent[], source: EffectSource): void {
  for (const effect of effects) {
    applyEffect(state, actor, effect, targetIndex, behaviours, events, source);
    if (battleDecided(state) || !actor.alive) return;
  }
}

/**
 * Rolls the die with one step of the battle rng, whatever the outcome, and announces it. A forced outcome
 * still takes the step and shows the Hit number on a hit, 1 on a miss.
 */
function rollDie(state: BattleState, actor: Combatant, roll: RollEffect, cardId: string, play: ActionPlay, events: BattleEvent[]): boolean {
  const random = nextRandom(state.rngState);
  state.rngState = random.state;
  const value = play.forcedRoll === undefined ? rollFace(random.value, roll.sides) : play.forcedRoll === 'success' ? roll.hitsOn : 1;
  const success = value >= roll.hitsOn;
  events.push({ type: 'DieRolled', combatantIndex: state.combatants.indexOf(actor), cardId, sides: roll.sides, hitsOn: roll.hitsOn, value, success });
  return success;
}

function applyEffect(state: BattleState, actor: Combatant, effect: Effect, targetIndex: number | undefined, behaviours: StatusBehaviours, events: BattleEvent[], source: EffectSource): void {
  switch (effect.kind) {
    case 'damage': {
      const target = resolveEnemyTarget(state, actor, targetIndex);
      if (!target) break;
      dealDamage(state, actor, target, hitAmount(actor, target, effect.amount, behaviours, source), events);
      break;
    }
    case 'damageAll':
      for (const target of livingEnemies(state, actor)) {
        dealDamage(state, actor, target, hitAmount(actor, target, effect.amount, behaviours, source), events);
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
    case 'vulnerable': {
      const target = resolveEnemyTarget(state, actor, targetIndex);
      if (target) applyStatus(target, vulnerableKey(effect.tag), effect.amount, effect.duration);
      break;
    }
    case 'taunt': {
      const target = resolveEnemyTarget(state, actor, targetIndex);
      if (target) applyTaunt(target, state.combatants.indexOf(actor), effect.duration);
      break;
    }
    case 'tauntAll':
      for (const target of livingEnemies(state, actor)) applyTaunt(target, state.combatants.indexOf(actor), effect.duration);
      break;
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
      if (!source.play) break;
      const branch = rollDie(state, actor, effect, source.card.id, source.play, events) ? effect.success : effect.failure ?? [];
      // The branch resolves from the same card, outside the action play, so it never rolls again.
      applyEffects(state, actor, branch, targetIndex, behaviours, events, { card: source.card, config: source.config });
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