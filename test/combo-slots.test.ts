import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from '../src/rules/index.js';
import type { BattleEvent, BattleState, CardDefinition } from '../src/rules/types.js';
import { pinSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];
const cards = new Map([
  card('ember', { colour: 'red', exhaust: true, combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('ember_long', { colour: 'blue', exhaust: true, combo: { key: 'strike',  effect: { kind: 'damage', amount: 4 }, expiresAfterTurn: 2 } }),
  card('attack', { action: [{ kind: 'damage', amount: 6 }] })
]);

const combatant = (id: string, team: number, overrides: Partial<BattleState['combatants'][number]> = {}): BattleState['combatants'][number] => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (overrides: Partial<BattleState> = {}): BattleState => pinSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null, comboSlots: [],
  combatants: [combatant('a', 0), combatant('b', 1)], ...overrides
});

/** Ends the active turn and advances through TURN_END and TURN_START into the next MAIN phase. */
const endAndAdvance = (s: BattleState): { state: BattleState; events: BattleEvent[] } => {
  const ended = resolve(s, { kind: 'END_TURN' }, cards);
  const started = resolve(ended.state, null, cards);
  const main = resolve(started.state, null, cards);
  return { state: main.state, events: [...ended.events, ...started.events, ...main.events] };
};

test('staging a combo-capable card fills its key slot, exhausts an exhaust card, and emits CardPlayed with row stage', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['ember'] }), combatant('b', 1)] });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 1 }, cards);
  assert.deepEqual(result.state.comboSlots[0], { cardId: 'ember', ownerIndex: 0, key: 'strike', stagedTurn: 1, targetIndex: 1 });
  assert.deepEqual(result.state.combatants[0]!.exhaust, ['ember']);
  assert.deepEqual(result.state.combatants[0]!.discard, []);
  assert.deepEqual(result.events, [
    { type: 'CardPlayed', combatantIndex: 0, cardId: 'ember', row: 'stage', destination: 'exhaust' }
  ]);
});

test('staging a key already held from an earlier turn replaces the slot and emits ComboExpired for the old one', () => {
  const s = state({
    turnNumber: 2,
    combatants: [combatant('a', 0, { hand: ['ember_long'] }), combatant('b', 1)],
    comboSlots: [{ cardId: 'ember', ownerIndex: 0, key: 'strike', stagedTurn: 1 }]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 1 }, cards);
  assert.deepEqual(result.state.comboSlots, [{ cardId: 'ember_long', ownerIndex: 0, key: 'strike', stagedTurn: 2, targetIndex: 1 }]);
  assert.deepEqual(result.events, [
    { type: 'CardPlayed', combatantIndex: 0, cardId: 'ember_long', row: 'stage', destination: 'exhaust' },
    { type: 'ComboExpired', ownerIndex: 0, cardId: 'ember' }
  ]);
});

test('a slot staged on turn T with expiresAfterTurn 1 expires at the boundary of turn T+1', () => {
  // Stage on turn 1; b takes their turn (still turn 1, the slot survives), then each wrap to a
  // new turn is checked: turn 2 (survives, boundary of T+1 not yet crossed), turn 3 (expires).
  const staged = resolve(
    state({ combatants: [combatant('a', 0, { hand: ['ember'] }), combatant('b', 1)] }),
    { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 1 }, cards);
  const first = endAndAdvance(staged.state); // b's turn starts (still turn 1)
  assert.equal(first.state.turnNumber, 1);
  assert.ok(first.state.comboSlots[0], 'slot survives the intervening turn');
  const second = endAndAdvance(first.state); // wrap to turn 2 (a's turn)
  assert.equal(second.state.turnNumber, 2);
  assert.ok(second.state.comboSlots[0], 'slot survives through the T+1 boundary');
  const third = endAndAdvance(second.state); // b's turn 2, boundary not crossed
  assert.equal(third.state.turnNumber, 2);
  assert.ok(third.state.comboSlots[0]);
  const fourth = endAndAdvance(third.state); // wrap to turn 3: boundary of turn 2 crossed
  assert.equal(fourth.state.turnNumber, 3);
  assert.equal(fourth.state.comboSlots.length, 0);
  assert.deepEqual(fourth.events.filter(e => e.type === 'ComboExpired'),
    [{ type: 'ComboExpired', ownerIndex: 0, cardId: 'ember' }]);
});

test('a slot with expiresAfterTurn 2 survives one turn longer than a 1-turn slot', () => {
  const staged = resolve(
    state({ combatants: [combatant('a', 0, { hand: ['ember_long'] }), combatant('b', 1)] }),
    { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 1 }, cards);
  let s = staged.state;
  for (const turn of [1, 2, 2, 3, 3]) {
    s = endAndAdvance(s).state;
    assert.equal(s.turnNumber, turn);
    assert.ok(s.comboSlots[0], `slot survives through turn ${turn}`);
  }
  const final = endAndAdvance(s); // wrap to turn 4: T+2's boundary crossed
  assert.equal(final.state.turnNumber, 4);
  assert.equal(final.state.comboSlots.length, 0);
});

test('a dead combatant\u2019s staged slot fizzles at the next resolve; wrap arithmetic stays sound', () => {
  // Three combatants; c stages on turn 2 then dies, so the round shortens but turn numbers still
  // increment on wrap. Issue 03: once the owner is dead the slot can never pair, so the next
  // resolve fizzles it regardless of expiry timing — turn numbers must not resurrect or mis-time
  // it. b shares c's team so c's death does not end the battle.
  const staged = resolve(
    state({
      turnNumber: 2, activeIndex: 2,
      combatants: [combatant('a', 0, { hand: ['attack'] }), combatant('b', 1), combatant('c', 1, { hand: ['ember'] })],
      comboSlots: []
    }),
    { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 0 }, cards);
  assert.deepEqual(staged.state.comboSlots[0], { cardId: 'ember', ownerIndex: 2, key: 'strike', stagedTurn: 2, targetIndex: 0 });

  const s = endAndAdvance(staged.state).state;
  s.combatants[2]!.alive = false;
  assert.equal(s.activeIndex, 0);
  assert.equal(s.turnNumber, 3);
  const second = endAndAdvance(s); // b's turn 3: c's dead-owner slot fizzles on the advance
  assert.equal(second.state.activeIndex, 1);
  assert.equal(second.state.turnNumber, 3);
  assert.equal(second.state.comboSlots.length, 0);
  assert.deepEqual(second.events.filter(e => e.type === 'ComboFizzled' || e.type === 'ComboExpired'),
    [{ type: 'ComboFizzled', ownerIndex: 2, cardId: 'ember' }]);
  const final = endAndAdvance(second.state); // wrap to turn 4: a's turn
  assert.equal(final.state.turnNumber, 4);
  assert.ok(!final.events.some(e => e.type === 'ComboExpired' || e.type === 'ComboFizzled'));
});

test('a plain play does not touch existing combo slots', () => {
  const s = state({
    combatants: [combatant('a', 0, { hand: ['attack'] }), combatant('b', 1)],
    comboSlots: [{ cardId: 'ember', ownerIndex: 0, key: 'strike', stagedTurn: 1 }]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }, cards);
  assert.deepEqual(result.state.comboSlots[0], { cardId: 'ember', ownerIndex: 0, key: 'strike', stagedTurn: 1 });
  assert.deepEqual(result.events.filter(e => e.type === 'ComboExpired'), []);
});

test('a card that does not exhaust is discarded when staged', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['plain_strike'] }), combatant('b', 1)] });
  const plain = new Map(cards).set('plain_strike', { id: 'plain_strike', name: 'plain_strike', colour: 'red', actionCost: 1, action: [{ kind: 'damage', amount: 4 }], combo: { key: 'strike', effect: { kind: 'damageAll', amount: 4 }, expiresAfterTurn: 1 } });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 1 }, plain);
  assert.deepEqual(result.state.combatants[0]!.discard, ['plain_strike']);
  assert.deepEqual(result.state.combatants[0]!.exhaust, []);
  assert.equal(result.state.combatants[0]!.energy, 2, 'staging costs the card\u2019s actionCost');
});
