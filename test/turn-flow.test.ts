import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STATUS_BEHAVIOURS, resolve, type StatusBehaviours } from '../src/rules/index.js';
import { die } from '../src/rules/defeat.js';
import type { BattleEvent, BattleState, CardDefinition } from '../src/rules/types.js';
import { pinSeatOrder, withSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, synergyCost: 1, ...def
} as CardDefinition];
const cards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] }),
  card('defend', { action: [{ kind: 'defend', amount: 5 }] }),
  card('guard', { action: [{ kind: 'defendOther', amount: 5 }] }),
  card('brace', { synergy: { fallback: [{ kind: 'defend', amount: 4 }], effect: { kind: 'heal', amount: 3 }, expiresAfterTurn: 1 } }),
  card('scout', { action: [{ kind: 'draw', amount: 2 }] }),
  card('second_wind', { action: [{ kind: 'heal', amount: 3 }], exhaust: true }),
  card('ember', { synergy: { effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } })
]);

const combatant = (id: string, team: number, overrides: Partial<BattleState['combatants'][number]> = {}): BattleState['combatants'][number] => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null, synergySlots: [null, null],
  combatants: [combatant('a', 0), combatant('b', 1)], ...overrides
});

const eventsOf = (result: { events: BattleEvent[] }) => result.events.map(e => e.type);

test('null intent advances TURN_START to MAIN without events', () => {
  const result = resolve(state({ phase: 'TURN_START' }), null, cards);
  assert.equal(result.state.phase, 'MAIN');
  assert.deepEqual(eventsOf(result), []);
});

test('ending a turn moves to TURN_END, then a null intent advances to the next living combatant', () => {
  const ended = resolve(state(), { kind: 'END_TURN' }, cards);
  assert.equal(ended.state.phase, 'TURN_END');
  assert.deepEqual(eventsOf(ended), []);

  const advanced = resolve(ended.state, null, cards);
  assert.equal(advanced.state.activeIndex, 1);
  assert.equal(advanced.state.phase, 'TURN_START');
  // The turn-start draw is unconditional: with nothing to draw it draws nothing.
  assert.deepEqual(advanced.events, [{ type: 'TurnStarted', turnNumber: 1, activeIndex: 1 }, { type: 'CardsDrawn', combatantIndex: 1, cardIds: [], count: 0 }]);
  // Ending turn does not restore the ending combatant's energy...
  assert.equal(ended.state.combatants[0]!.energy, 3);
  // ...but the next combatant starts their turn at full energy.
  assert.equal(advanced.state.combatants[1]!.energy, 3);
});

test('a null intent from the new TURN_START reaches MAIN', () => {
  const advanced = resolve(resolve(state(), { kind: 'END_TURN' }, cards).state, null, cards);
  const main = resolve(advanced.state, null, cards);
  assert.equal(main.state.phase, 'MAIN');
  assert.equal(main.state.activeIndex, 1);
  assert.deepEqual(eventsOf(main), []);
});

test('ending the last turn in seat-pinned order skips dead combatants and increments the turn when wrapping', () => {
  const s = pinSeatOrder(state({ turnNumber: 4, activeIndex: 2, combatants: [combatant('a', 0), combatant('b', 1, { alive: false }), combatant('c', 1, { energy: 1 })] }));
  s.synergySlots = [null, null, null];
  const advanced = resolve(resolve(s, { kind: 'END_TURN' }, cards).state, null, cards);
  assert.equal(advanced.state.activeIndex, 0);
  assert.equal(advanced.state.turnNumber, 5);
  assert.equal(advanced.state.combatants[0]!.energy, 3);
});

test('playing an action card spends energy, leaves the hand, and lands in discard', () => {
  const s = state({ combatants: [combatant('a', 0, { energy: 2, hand: ['attack', 'defend'] }), combatant('b', 1, { hp: 20 })] });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }, cards);
  const actor = result.state.combatants[0]!;
  assert.equal(actor.energy, 1);
  assert.deepEqual(actor.hand, ['defend']);
  assert.deepEqual(actor.discard, ['attack']);
  assert.deepEqual(actor.exhaust, []);
  assert.equal(result.state.combatants[1]!.hp, 14);
  assert.deepEqual(result.events, [
    { type: 'CardPlayed', combatantIndex: 0, cardId: 'attack', row: 'action', destination: 'discard' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 1, amount: 6, blocked: 0, cause: 'damage' }
  ]);
});

test('defend grants block and heal restores hp without exceeding maxHp', () => {
  const s = state({ combatants: [combatant('a', 0, { hp: 17, hand: ['defend'] }), combatant('b', 1)] });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, cards);
  assert.equal(result.state.combatants[0]!.block, 5);
  const heal = resolve(state({ combatants: [combatant('a', 0, { hp: 19, hand: ['second_wind'] }), combatant('b', 1)] }), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, cards);
  assert.equal(heal.state.combatants[0]!.hp, 20);
});

test('playing an exhausting card moves it to exhaust instead of discard', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['second_wind'] }), combatant('b', 1)] });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, cards);
  assert.deepEqual(result.state.combatants[0]!.discard, []);
  assert.deepEqual(result.state.combatants[0]!.exhaust, ['second_wind']);
  assert.deepEqual(result.events[0], { type: 'CardPlayed', combatantIndex: 0, cardId: 'second_wind', row: 'action', destination: 'exhaust' });
});

test('playing a synergy card exhausts it', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['ember'] }), combatant('b', 1)] });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy', targetIndex: 1 }, cards);
  assert.deepEqual(result.state.combatants[0]!.exhaust, ['ember']);
});

test('drawing cards moves them from deck to hand and emits CardsDrawn', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['scout'], deck: ['attack', 'defend', 'ember'] }), combatant('b', 1)] });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, cards);
  const actor = result.state.combatants[0]!;
  assert.deepEqual(actor.hand, ['ember', 'defend']);
  assert.deepEqual(actor.deck, ['attack']);
  assert.deepEqual(result.events.filter(e => e.type === 'CardsDrawn'), [{ type: 'CardsDrawn', combatantIndex: 0, cardIds: ['ember', 'defend'], count: 2 }]);
});

test('drawing from an empty deck reshuffles the discard pile using the battle rng', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['scout'], deck: [], discard: ['attack', 'defend', 'ember', 'attack'] }), combatant('b', 1)] });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, cards);
  const actor = result.state.combatants[0]!;
  assert.equal(actor.hand.length, 2);
  assert.equal(actor.deck.length, 3);
  assert.deepEqual(actor.discard, []);
  assert.notEqual(result.state.rngState, 7);
  const again = resolve(state({ combatants: [combatant('a', 0, { hand: ['scout'], deck: [], discard: ['attack', 'defend', 'ember', 'attack'] }), combatant('b', 1)] }), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, cards);
  assert.deepEqual(again.state.combatants[0]!.hand, result.state.combatants[0]!.hand);
});

test('drawing with nothing to draw stops cleanly', () => {
  const fleeting: [string, CardDefinition] = card('eager', { action: [{ kind: 'draw', amount: 2 }], exhaust: true });
  const local = new Map(cards); local.set(...fleeting);
  const result = resolve(state({ combatants: [combatant('a', 0, { hand: ['eager'], deck: [], discard: [] }), combatant('b', 1)] }), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, local);
  assert.deepEqual(result.state.combatants[0]!.hand, []);
  assert.deepEqual(result.events.filter(e => e.type === 'CardsDrawn'), [{ type: 'CardsDrawn', combatantIndex: 0, cardIds: [], count: 0 }]);
});

test('status effects land in the combatant status record', () => {
  const poisoner: [string, CardDefinition] = card('venom', { action: [{ kind: 'poison', amount: 2, duration: 3 }, { kind: 'strength', amount: 1, duration: 2 }] });
  const local = new Map(cards); local.set(...poisoner);
  const s = state({ combatants: [combatant('a', 0, { hand: ['venom'] }), combatant('b', 1)] });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }, local);
  assert.deepEqual(result.state.combatants[1]!.statuses.poison, { amount: 2, duration: 3 });
  assert.deepEqual(result.state.combatants[0]!.statuses.strength, { amount: 1, duration: 2 });
});

test('invalid play card leaves the state unchanged', () => {
  const s = state({ combatants: [combatant('a', 0, { energy: 0, hand: ['attack'] }), combatant('b', 1)] });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }, cards);
  assert.deepEqual(result.state, s);
  assert.deepEqual(result.events, []);
});

test('resolve never mutates the input state', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['attack'] }), combatant('b', 1)] });
  resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }, cards);
  resolve(s, { kind: 'END_TURN' }, cards);
  assert.deepEqual(s.combatants[0]!.hand, ['attack']);
  assert.equal(s.phase, 'MAIN');
});
test('playing a card outside MAIN leaves the state unchanged', () => {
  for (const phase of ['TURN_START', 'TURN_END'] as const) {
    const s = state({ phase, combatants: [combatant('a', 0, { hand: ['attack'] }), combatant('b', 1)] });
    const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }, cards);
    assert.deepEqual(result.state, s);
    assert.deepEqual(result.events, []);
  }
});

test('poison without a target is a no-op, not self-poison', () => {
  const poisoner: [string, CardDefinition] = card('venom', { action: [{ kind: 'poison', amount: 2, duration: 3 }] });
  const local = new Map(cards); local.set(...poisoner);
  const s = state({ combatants: [combatant('a', 0, { hand: ['venom'] }), combatant('b', 1)] });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, local);
  assert.deepEqual(result.state.combatants[0]!.statuses, {});
});

test('shieldTeam grants block to living teammates, the source included', () => {
  const shield: [string, CardDefinition] = card('ward', { action: [{ kind: 'shieldTeam', amount: 4 }] });
  const local = new Map(cards); local.set(...shield);
  const s = state({ combatants: [combatant('a', 0, { hand: ['ward'] }), combatant('b', 0), combatant('c', 0, { alive: false }), combatant('d', 1)] });
  s.synergySlots = [null, null, null, null];
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, local);
  assert.equal(result.state.combatants[0]!.block, 4);
  assert.equal(result.state.combatants[1]!.block, 4);
  assert.equal(result.state.combatants[2]!.block, 0);
  assert.equal(result.state.combatants[3]!.block, 0);
});

test('each combatant draws its own hand draw at its turn start, reshuffling its discard when the deck runs out', () => {
  const s = state({ phase: 'TURN_END', combatants: [combatant('a', 0, { handDraw: 2 }), combatant('b', 1, { handDraw: 5, deck: ['attack'], discard: ['defend', 'ember', 'attack', 'defend', 'scout', 'attack'] })] });
  const toB = resolve(s, null, cards);
  const b = toB.state.combatants[1]!;
  assert.equal(b.hand.length, 5);
  assert.equal(b.hand[0], 'attack', 'the deck is drawn out before the reshuffle');
  assert.deepEqual(b.discard, []);
  assert.equal(b.deck.length, 2);
  assert.notEqual(toB.state.rngState, s.rngState);
  assert.deepEqual(eventsOf(toB), ['TurnStarted', 'CardsDrawn']);

  toB.state.phase = 'TURN_END';
  toB.state.combatants[0]!.deck = ['attack', 'defend', 'scout'];
  const toA = resolve(toB.state, null, cards);
  assert.deepEqual(toA.state.combatants[0]!.hand, ['scout', 'defend'], 'a draws its own hand draw of 2');
});

test('a combatant still holding cards at its turn start draws its hand draw anyway', () => {
  const s = state({ phase: 'TURN_END', combatants: [combatant('a', 0), combatant('b', 1, { handDraw: 1, hand: ['attack'], deck: ['defend'], discard: ['ember'] })] });
  const result = resolve(s, null, cards);
  assert.deepEqual(result.state.combatants[1]!.hand, ['attack', 'defend']);
  assert.deepEqual(eventsOf(result), ['TurnStarted', 'CardsDrawn']);
});

test('at turn end the whole unplayed hand, mid-turn draws included, goes to discard with a public HandDiscarded', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['scout', 'defend'], deck: ['ember', 'attack'], discard: ['attack'] }), combatant('b', 1, { deck: ['defend'] })] });
  const drew = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, cards);
  assert.deepEqual(drew.state.combatants[0]!.hand, ['defend', 'attack', 'ember']);
  const ended = resolve(drew.state, { kind: 'END_TURN' }, cards);
  const passed = resolve(ended.state, null, cards);
  const a = passed.state.combatants[0]!;
  assert.deepEqual(a.hand, []);
  assert.deepEqual(a.discard, ['attack', 'scout', 'defend', 'attack', 'ember']);
  assert.deepEqual(passed.events, [
    { type: 'HandDiscarded', combatantIndex: 0, cardIds: ['defend', 'attack', 'ember'] },
    { type: 'TurnStarted', turnNumber: 1, activeIndex: 1 },
    { type: 'CardsDrawn', combatantIndex: 1, cardIds: ['defend'], count: 1 }
  ]);
});

test('ending a turn with an empty hand emits no HandDiscarded', () => {
  const passed = resolve(resolve(state(), { kind: 'END_TURN' }, cards).state, null, cards);
  assert.ok(!eventsOf(passed).includes('HandDiscarded'));
});

test('the turn-end discard follows the turn-end status hooks, and is skipped when the actor dies to them', () => {
  const behaviours: StatusBehaviours = {
    ...STATUS_BEHAVIOURS,
    curse: {
      onTurnEnd(owner, status, { state: battle, events }) {
        owner.hp -= status.amount;
        events.push({ type: 'DamageDealt', sourceIndex: -1, targetIndex: battle.combatants.indexOf(owner), amount: status.amount, blocked: 0, cause: 'poison' });
        if (owner.hp <= 0) die(battle, owner, events);
      }
    }
  };
  const cursed = (hp: number) => state({ phase: 'TURN_END', combatants: [combatant('a', 0, { hp, hand: ['attack'], statuses: { curse: { amount: 3, duration: 2 } } }), combatant('b', 1), combatant('c', 0)] });
  const survived = resolve(cursed(10), null, cards, undefined, behaviours);
  assert.deepEqual(eventsOf(survived), ['DamageDealt', 'HandDiscarded', 'TurnStarted', 'CardsDrawn']);

  const killed = resolve(cursed(2), null, cards, undefined, behaviours);
  assert.deepEqual(killed.state.combatants[0]!.hand, ['attack'], 'a dead actor keeps its hand');
  assert.deepEqual(eventsOf(killed), ['DamageDealt', 'ActorDied', 'TurnStarted', 'CardsDrawn']);
});

test('a combatant killed at their turn start is not dealt a hand, and the battle ends in the same resolve', () => {
  const s = state({ phase: 'TURN_END', combatants: [combatant('a', 0), combatant('b', 1, { hp: 2, discard: ['attack', 'defend'], statuses: { poison: { amount: 3, duration: 2 } } })] });
  const result = resolve(s, null, cards);
  const victim = result.state.combatants[1]!;
  assert.equal(victim.alive, false);
  assert.deepEqual(victim.hand, [], 'a dead combatant takes no further turn-start actions');
  assert.equal(result.state.phase, 'BATTLE_OVER');
  assert.equal(result.state.winnerTeam, 0);
  assert.deepEqual(eventsOf(result), ['TurnStarted', 'DamageDealt', 'ActorDied', 'BattleEnded']);
});

test('a combatant killed at their turn start while the battle goes on has no turn: it passes to the next living combatant', () => {
  const s = state({
    synergySlots: [null, null, null],
    combatants: [combatant('a', 0), combatant('b', 1, { hp: 2, statuses: { poison: { amount: 3, duration: 2 } } }), combatant('c', 1)]
  });
  const ended = resolve(s, { kind: 'END_TURN' }, cards);
  const died = resolve(ended.state, null, cards);
  assert.equal(died.state.combatants[1]!.alive, false);
  assert.equal(died.state.phase, 'TURN_END', 'the dead combatant never reaches MAIN');
  const passed = resolve(died.state, null, cards);
  const main = resolve(passed.state, null, cards);
  assert.equal(main.state.phase, 'MAIN');
  assert.equal(main.state.activeIndex, 2);
  assert.deepEqual([...died.events, ...passed.events].map(e => e.type), ['TurnStarted', 'DamageDealt', 'ActorDied', 'TurnStarted', 'CardsDrawn']);
});

/** Ends the active turn and advances through TURN_END and TURN_START into the next MAIN phase. */
const endAndAdvance = (s: BattleState): { state: BattleState; events: BattleEvent[] } => {
  const ended = resolve(s, { kind: 'END_TURN' }, cards);
  const started = resolve(ended.state, null, cards);
  const main = resolve(started.state, null, cards);
  return { state: main.state, events: [...ended.events, ...started.events, ...main.events] };
};

/** a and b (team 0) against c (team 1), a active on turn 1. */
const alliesAgainstOne = (): BattleState => state({
  synergySlots: [null, null, null],
  combatants: [combatant('a', 0, { hand: ['guard'] }), combatant('b', 0), combatant('c', 1, { hand: ['attack'] })]
});

test('block an ally gives before their turn survives their turn start and absorbs a later attack', () => {
  let s = resolve(alliesAgainstOne(), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }, cards).state;
  s = endAndAdvance(s).state;
  assert.equal(s.activeIndex, 1);
  assert.equal(s.combatants[1]!.block, 5);

  s = endAndAdvance(s).state;
  const attacked = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }, cards);
  assert.ok(attacked.events.some(e => e.type === 'DamageDealt' && e.targetIndex === 1 && e.blocked === 5 && e.amount === 1));
});

test("block gained in a round clears at each owner's turn start in the following round", () => {
  let s = pinSeatOrder(state({
    activeIndex: 2, synergySlots: [null, null, null],
    combatants: [combatant('a', 0, { block: 3 }), combatant('b', 0, { block: 5 }), combatant('c', 1, { block: 7 })]
  }));
  s = endAndAdvance(s).state;
  assert.equal(s.turnNumber, 2);
  assert.deepEqual(s.combatants.map(c => c.block), [0, 5, 7]);
  s = endAndAdvance(s).state;
  assert.deepEqual(s.combatants.map(c => c.block), [0, 0, 7]);
  s = endAndAdvance(s).state;
  assert.deepEqual(s.combatants.map(c => c.block), [0, 0, 0]);
});

test("at an owner's turn start only last round's block clears; block an ally gave this round stays", () => {
  let s = pinSeatOrder(state({
    activeIndex: 2, synergySlots: [null, null, null],
    combatants: [combatant('a', 0, { hand: ['guard'] }), combatant('b', 0, { block: 3 }), combatant('c', 1)]
  }));
  s = endAndAdvance(s).state;
  s = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }, cards).state;
  assert.equal(s.combatants[1]!.block, 8);
  s = endAndAdvance(s).state;
  assert.equal(s.activeIndex, 1);
  assert.equal(s.combatants[1]!.block, 5);
});

test("damage spends last round's block before this round's", () => {
  // Turn order a, c, b: b holds 3 block from last round, a guards b for 5, then c hits b for 6.
  let s = pinSeatOrder(state({
    activeIndex: 2, synergySlots: [null, null, null],
    combatants: [combatant('a', 0, { hand: ['guard'] }), combatant('c', 1, { hand: ['attack'] }), combatant('b', 0, { block: 3 })]
  }));
  s = endAndAdvance(s).state;
  s = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 }, cards).state;
  s = endAndAdvance(s).state;
  s = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 }, cards).state;
  assert.equal(s.combatants[2]!.block, 2);
  s = endAndAdvance(s).state;
  assert.equal(s.activeIndex, 2);
  assert.equal(s.combatants[2]!.block, 2, "the 2 left is this round's, so b's turn start keeps it");
});

test('block does not reset at a turn change within the round', () => {
  const s = state({ synergySlots: [null, null, null], combatants: [combatant('a', 0, { block: 3 }), combatant('b', 0, { block: 5 }), combatant('c', 1)] });
  const next = endAndAdvance(s).state;
  assert.equal(next.turnNumber, 1);
  assert.deepEqual(next.combatants.map(c => c.block), [3, 5, 0]);
});

test('block from a fallback fired at the round boundary survives the reset', () => {
  const s = pinSeatOrder(state({
    turnNumber: 2, activeIndex: 1,
    synergySlots: [{ cardId: 'brace', ownerIndex: 0, colour: 'red', stagedTurn: 1 }, null],
    combatants: [combatant('a', 0, { block: 2 }), combatant('b', 1)]
  }));
  const next = endAndAdvance(s).state;
  assert.equal(next.turnNumber, 3);
  assert.deepEqual(next.synergySlots, [null, null]);
  assert.equal(next.combatants[0]!.block, 4);
});
