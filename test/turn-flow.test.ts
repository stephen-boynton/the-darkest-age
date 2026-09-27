import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from '../src/rules/index.js';
import type { BattleEvent, BattleState, CardDefinition } from '../src/rules/types.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, synergyCost: 1, ...def
} as CardDefinition];
const cards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] }),
  card('defend', { action: [{ kind: 'defend', amount: 5 }] }),
  card('scout', { action: [{ kind: 'draw', amount: 2 }] }),
  card('second_wind', { action: [{ kind: 'heal', amount: 3 }], exhaust: true }),
  card('ember', { synergy: { effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } })
]);

const combatant = (id: string, team: number, overrides: Partial<BattleState['combatants'][number]> = {}): BattleState['combatants'][number] => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, ...overrides
});

const state = (overrides: Partial<BattleState> = {}): BattleState => ({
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
  assert.deepEqual(advanced.events, [{ type: 'TurnStarted', turnNumber: 1, activeIndex: 1 }]);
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

test('ending a turn skips dead combatants and increments the turn when wrapping', () => {
  const s = state({ turnNumber: 4, activeIndex: 2, combatants: [combatant('a', 0), combatant('b', 1, { alive: false }), combatant('c', 1, { energy: 1 })] });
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
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 1, amount: 6, blocked: 0 }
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

test('shieldTeam grants block to living teammates but not the source', () => {
  const shield: [string, CardDefinition] = card('ward', { action: [{ kind: 'shieldTeam', amount: 4 }] });
  const local = new Map(cards); local.set(...shield);
  const s = state({ combatants: [combatant('a', 0, { hand: ['ward'] }), combatant('b', 0), combatant('c', 0, { alive: false }), combatant('d', 1)] });
  s.synergySlots = [null, null, null, null];
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, local);
  assert.equal(result.state.combatants[0]!.block, 0);
  assert.equal(result.state.combatants[1]!.block, 4);
  assert.equal(result.state.combatants[2]!.block, 0);
  assert.equal(result.state.combatants[3]!.block, 0);
});

test('a combatant starting their turn with an empty hand is dealt a fresh hand, reshuffling their discard', () => {
  const s = state({ phase: 'TURN_END', combatants: [combatant('a', 0), combatant('b', 1, { deck: ['attack'], discard: ['defend', 'ember', 'attack', 'defend', 'scout'] })] });
  const result = resolve(s, null, cards);
  const next = result.state.combatants[1]!;
  assert.equal(next.hand.length, 4);
  assert.equal(next.hand[0], 'attack');
  assert.deepEqual(next.discard, []);
  assert.equal(next.deck.length, 2);
  assert.notEqual(result.state.rngState, s.rngState);
  assert.deepEqual(eventsOf(result), ['TurnStarted', 'CardsDrawn']);
});

test('a combatant starting their turn with cards in hand draws nothing', () => {
  const s = state({ phase: 'TURN_END', combatants: [combatant('a', 0), combatant('b', 1, { hand: ['attack'], deck: ['defend'], discard: ['ember'] })] });
  const result = resolve(s, null, cards);
  assert.deepEqual(result.state.combatants[1]!.hand, ['attack']);
  assert.deepEqual(eventsOf(result), ['TurnStarted']);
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
