import { shuffle } from './rng.js';
import { defaultComboScope } from './types.js';
import type { BattleEvent, BattleState, CardDefinition, CardRow, Combatant, ComboScope, Effect, Intent, RejectReason, RulesConfig, SynergySlot } from './types.js';

/** Pure rules seam: callers receive a new state and events; the input is never mutated. */
export function resolve(state: BattleState, intent: Intent | null, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig = {}): { state: BattleState; events: BattleEvent[] } {
  const draft = structuredClone(state); const events: BattleEvent[] = [];
  if (draft.phase === 'BATTLE_OVER') return { state: draft, events };
  if (checkBattleCompletion(draft, events)) return { state: draft, events };
  const comboScope = defaultComboScope(config);

  if (intent === null) return { state: advanceAutomatic(draft, events, cards, comboScope), events };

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
      fireCombo(draft, held, cards, events);
    } else stageSynergySlot(draft, card.id, card.colour, events);
  }
  if (intent.row === 'action') applyEffects(draft, actor, card.action!, intent.targetIndex, events);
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
function fireCombo(state: BattleState, held: SynergySlot, cards: ReadonlyMap<string, CardDefinition>, events: BattleEvent[]): void {
  const owner = state.combatants[held.ownerIndex]!;
  state.synergySlots[held.ownerIndex] = null;
  events.push({ type: 'ComboFired', ownerIndex: held.ownerIndex, cardId: held.cardId });
  const card = cards.get(held.cardId);
  if (card?.synergy) applyEffects(state, owner, [card.synergy.effect], undefined, events);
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
function advanceAutomatic(draft: BattleState, events: BattleEvent[], cards: ReadonlyMap<string, CardDefinition>, comboScope: ComboScope): BattleState {
  if (draft.phase === 'TURN_START') {
    draft.phase = 'MAIN';
  } else if (draft.phase === 'TURN_END') {
    const previous = draft.activeIndex;
    draft.activeIndex = nextLivingIndex(draft);
    if (draft.activeIndex <= previous) draft.turnNumber++;
    expireSynergySlots(draft, cards, events);
    const next = draft.combatants[draft.activeIndex]!;
    next.energy = next.maxEnergy;
    draft.phase = 'TURN_START';
    events.push({ type: 'TurnStarted', turnNumber: draft.turnNumber, activeIndex: draft.activeIndex });
    tickStatuses(draft, next, events);
    fizzleBrokenCombos(draft, comboScope, events);
    checkBattleCompletion(draft, events);
  }
  return draft;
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

/**
 * Applies status effects at the owner's turn start: poison ticks (bypassing block), then every status's
 * duration decrements and exhausted statuses are removed. Statuses applied this same turn are not yet
 * activated, so a poison just applied never ticks on the applying turn's own turn start.
 */
function tickStatuses(state: BattleState, owner: Combatant, events: BattleEvent[]): void {
  for (const [name, status] of Object.entries(owner.statuses)) {
    status.activated = true;
    if (name === 'poison' && status.amount > 0) {
      // Poison ticks bypass block: the magnitude comes straight off HP.
      const loss = Math.min(status.amount, Math.max(owner.hp, 0));
      owner.hp -= loss;
      events.push({ type: 'DamageDealt', sourceIndex: state.combatants.indexOf(owner), targetIndex: state.combatants.indexOf(owner), amount: loss, blocked: 0 });
      if (owner.hp <= 0) die(state, owner, events);
    }
  }
  for (const [name, status] of Object.entries(owner.statuses)) {
    status.duration--;
    if (status.duration <= 0) delete owner.statuses[name];
  }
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

/** Sums the owner's amounts for a status kind, regardless of activation. */
function statusAmount(owner: Combatant, kind: 'strength' | 'frail'): number {
  return owner.statuses[kind]?.amount ?? 0;
}

/** Stacks a status onto a combatant, clamping the total amount at ±99. */
function applyStatus(target: Combatant, kind: 'poison' | 'strength' | 'frail', amount: number, duration: number): void {
  const existing = target.statuses[kind];
  const total = Math.max(-99, Math.min(99, (existing?.amount ?? 0) + amount));
  target.statuses[kind] = { amount: total, duration: Math.max(existing?.duration ?? 0, duration), activated: existing?.activated ?? false };
}
/** Transitions a combatant to dead exactly once, emitting ActorDied on the transition. */
function die(state: BattleState, combatant: Combatant, events: BattleEvent[]): void {
  if (!combatant.alive) return;
  combatant.alive = false;
  combatant.hp = Math.max(0, combatant.hp);
  events.push({ type: 'ActorDied', combatantIndex: state.combatants.indexOf(combatant) });
}

/** Ends the battle when fewer than two teams remain living; emits BattleEnded at most once. */
export function checkBattleCompletion(state: BattleState, events: BattleEvent[]): boolean {
  if (state.phase === 'BATTLE_OVER') return false;
  const livingTeams = new Set(state.combatants.filter(c => c.alive).map(c => c.team));
  if (livingTeams.size >= 2) return false;
  const winnerTeam = livingTeams.size === 1 ? livingTeams.values().next().value! : -1;
  state.phase = 'BATTLE_OVER';
  state.winnerTeam = winnerTeam;
  events.push({ type: 'BattleEnded', winnerTeam });
  return true;
}

function applyEffects(state: BattleState, actor: Combatant, effects: readonly Effect[], targetIndex: number | undefined, events: BattleEvent[]): void {
  for (const effect of effects) {
    switch (effect.kind) {
      case 'damage': {
        const target = resolveEnemyTarget(state, actor, targetIndex);
        if (!target) break;
        dealDamage(state, actor, target, Math.max(0, effect.amount + statusAmount(actor, 'strength')), events);
        break;
      }
      case 'defend': {
        const gain = Math.max(0, effect.amount - statusAmount(actor, 'frail'));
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