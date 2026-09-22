import { shuffle } from './rng.js';
import type { BattleEvent, BattleState, CardDefinition, Combatant, Effect, Intent } from './types.js';

/** Pure rules seam: callers receive a new state and events; the input is never mutated. */
export function resolve(state: BattleState, intent: Intent | null, cards: ReadonlyMap<string, CardDefinition>): { state: BattleState; events: BattleEvent[] } {
  const draft = structuredClone(state); const events: BattleEvent[] = [];
  if (draft.phase === 'BATTLE_OVER') return { state: draft, events };

  if (intent === null) return { state: advanceAutomatic(draft, events), events };

  if (intent.kind === 'END_TURN') {
    if (draft.phase === 'MAIN') draft.phase = 'TURN_END';
    return { state: draft, events };
  }

  if (draft.phase !== 'MAIN') return { state: draft, events };
  const actor = draft.combatants[draft.activeIndex]!;
  const cardId = actor.hand[intent.cardIndex];
  const card = Number.isInteger(intent.cardIndex) && cardId ? cards.get(cardId) : undefined;
  if (!card || !rowAvailable(card, intent.row) || actor.energy < rowCost(card, intent.row)) {
    return { state: draft, events };
  }
  actor.hand.splice(intent.cardIndex, 1);
  actor.energy -= rowCost(card, intent.row);
  const destination: 'discard' | 'exhaust' = intent.row === 'synergy' || card.exhaust ? 'exhaust' : 'discard';
  (destination === 'discard' ? actor.discard : actor.exhaust).push(card.id);
  events.push({ type: 'CardPlayed', combatantIndex: draft.activeIndex, cardId: card.id, row: intent.row, destination });
  if (intent.row === 'action') applyEffects(draft, actor, card.action!, intent.targetIndex, events);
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

/** Advances one automatic phase transition: TURN_START -> MAIN, or TURN_END -> next combatant's TURN_START. */
function advanceAutomatic(draft: BattleState, events: BattleEvent[]): BattleState {
  if (draft.phase === 'TURN_START') {
    draft.phase = 'MAIN';
  } else if (draft.phase === 'TURN_END') {
    const previous = draft.activeIndex;
    draft.activeIndex = nextLivingIndex(draft);
    if (draft.activeIndex <= previous) draft.turnNumber++;
    const next = draft.combatants[draft.activeIndex]!;
    next.energy = next.maxEnergy;
    draft.phase = 'TURN_START';
    events.push({ type: 'TurnStarted', turnNumber: draft.turnNumber, activeIndex: draft.activeIndex });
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

function applyEffects(state: BattleState, actor: Combatant, effects: readonly Effect[], targetIndex: number | undefined, events: BattleEvent[]): void {
  for (const effect of effects) {
    switch (effect.kind) {
      case 'damage': {
        const target = targetIndex !== undefined ? state.combatants[targetIndex] : undefined;
        if (!target || !target.alive) break;
        target.hp -= effect.amount;
        events.push({ type: 'DamageDealt', sourceIndex: state.combatants.indexOf(actor), targetIndex: targetIndex!, amount: effect.amount, blocked: 0 });
        break;
      }
      case 'defend':
        actor.block += effect.amount;
        events.push({ type: 'BlockGained', targetId: actor.id, amount: effect.amount });
        break;
      case 'heal':
        actor.hp = Math.min(actor.maxHp, actor.hp + effect.amount);
        break;
      case 'draw':
        drawCards(state, actor, effect.amount, events);
        break;
      case 'poison':
      case 'strength':
      case 'frail': {
        // Poison targets enemies; default targeting is resolved by the targeting issue — no-op without an explicit target.
        const target = effect.kind === 'poison' ? (targetIndex !== undefined ? state.combatants[targetIndex] : undefined) : actor;
        if (!target || (target !== actor && !target.alive)) break;
        const existing = target.statuses[effect.kind];
        target.statuses[effect.kind] = existing
          ? { amount: existing.amount + effect.amount, duration: Math.max(existing.duration, effect.duration) }
          : { amount: effect.amount, duration: effect.duration };
        break;
      }
      case 'shieldTeam':
        for (const ally of state.combatants) {
          if (ally.alive && ally !== actor && ally.team === actor.team) {
            ally.block += effect.amount;
            events.push({ type: 'BlockGained', targetId: ally.id, amount: effect.amount });
          }
        }
        break;
    }
  }
}

/** Draws from the deck, reshuffling the discard pile into the deck (chaining the battle rng) when it runs out. */
function drawCards(state: BattleState, actor: Combatant, amount: number, events: BattleEvent[]): void {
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