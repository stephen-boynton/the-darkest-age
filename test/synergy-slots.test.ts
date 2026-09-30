import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from '../src/rules/index.js';
import type { BattleEvent, BattleState, CardDefinition } from '../src/rules/types.js';
import { pinSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, synergyCost: 1, ...def
} as CardDefinition];
const cards = new Map([
  card('ember', { colour: 'red', synergy: { effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('ember_long', { colour: 'blue', synergy: { effect: { kind: 'damage', amount: 4 }, expiresAfterTurn: 2 } }),
  card('attack', { action: [{ kind: 'damage', amount: 6 }] })
]);

const combatant = (id: string, team: number, overrides: Partial<BattleState['combatants'][number]> = {}): BattleState['combatants'][number] => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (overrides: Partial<BattleState> = {}): BattleState => pinSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null, synergySlots: [null, null],
  combatants: [combatant('a', 0), combatant('b', 1)], ...overrides
});

/** Ends the active turn and advances through TURN_END and TURN_START into the next MAIN phase. */
const endAndAdvance = (s: BattleState): { state: BattleState; events: BattleEvent[] } => {
  const ended = resolve(s, { kind: 'END_TURN' }, cards);
  const started = resolve(ended.state, null, cards);
  const main = resolve(started.state, null, cards);
  return { state: main.state, events: [...ended.events, ...started.events, ...main.events] };
};

test('playing a synergy card stages a slot, exhausts the card, and emits CardPlayed with row synergy', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['ember'] }), combatant('b', 1)] });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy', targetIndex: 1 }, cards);
  assert.deepEqual(result.state.synergySlots[0], { cardId: 'ember', ownerIndex: 0, colour: 'red', stagedTurn: 1, targetIndex: 1 });
  assert.deepEqual(result.state.combatants[0]!.exhaust, ['ember']);
  assert.deepEqual(result.state.combatants[0]!.discard, []);
  assert.deepEqual(result.events, [
    { type: 'CardPlayed', combatantIndex: 0, cardId: 'ember', row: 'synergy', destination: 'exhaust' }
  ]);
});

test('staging while holding a slot replaces it and emits SynergyExpired for the old slot', () => {
  const s = state({
    combatants: [combatant('a', 0, { hand: ['ember_long'] }), combatant('b', 1)],
    synergySlots: [{ cardId: 'ember', ownerIndex: 0, colour: 'red', stagedTurn: 1 }, null]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy', targetIndex: 1 }, cards);
  assert.deepEqual(result.state.synergySlots[0], { cardId: 'ember_long', ownerIndex: 0, colour: 'blue', stagedTurn: 1, targetIndex: 1 });
  assert.deepEqual(result.events, [
    { type: 'CardPlayed', combatantIndex: 0, cardId: 'ember_long', row: 'synergy', destination: 'exhaust' },
    { type: 'SynergyExpired', ownerIndex: 0, cardId: 'ember' }
  ]);
});

test('a slot staged on turn T with expiresAfterTurn 1 expires at the boundary of turn T+1', () => {
  // Stage on turn 1; b takes their turn (still turn 1, the slot survives), then each wrap to a
  // new turn is checked: turn 2 (survives, boundary of T+1 not yet crossed), turn 3 (expires).
  const staged = resolve(
    state({ combatants: [combatant('a', 0, { hand: ['ember'] }), combatant('b', 1)] }),
    { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy', targetIndex: 1 }, cards);
  const first = endAndAdvance(staged.state); // b's turn starts (still turn 1)
  assert.equal(first.state.turnNumber, 1);
  assert.ok(first.state.synergySlots[0], 'slot survives the intervening turn');
  const second = endAndAdvance(first.state); // wrap to turn 2 (a's turn)
  assert.equal(second.state.turnNumber, 2);
  assert.ok(second.state.synergySlots[0], 'slot survives through the T+1 boundary');
  const third = endAndAdvance(second.state); // b's turn 2, boundary not crossed
  assert.equal(third.state.turnNumber, 2);
  assert.ok(third.state.synergySlots[0]);
  const fourth = endAndAdvance(third.state); // wrap to turn 3: boundary of turn 2 crossed
  assert.equal(fourth.state.turnNumber, 3);
  assert.equal(fourth.state.synergySlots[0], null);
  assert.deepEqual(fourth.events.filter(e => e.type === 'SynergyExpired'),
    [{ type: 'SynergyExpired', ownerIndex: 0, cardId: 'ember' }]);
});

test('a slot with expiresAfterTurn 2 survives one turn longer than a 1-turn slot', () => {
  const staged = resolve(
    state({ combatants: [combatant('a', 0, { hand: ['ember_long'] }), combatant('b', 1)] }),
    { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy', targetIndex: 1 }, cards);
  let s = staged.state;
  for (const turn of [1, 2, 2, 3, 3]) {
    s = endAndAdvance(s).state;
    assert.equal(s.turnNumber, turn);
    assert.ok(s.synergySlots[0], `slot survives through turn ${turn}`);
  }
  const final = endAndAdvance(s); // wrap to turn 4: T+2's boundary crossed
  assert.equal(final.state.turnNumber, 4);
  assert.equal(final.state.synergySlots[0], null);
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
      synergySlots: [null, null, null]
    }),
    { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy', targetIndex: 0 }, cards);
  assert.deepEqual(staged.state.synergySlots[2], { cardId: 'ember', ownerIndex: 2, colour: 'red', stagedTurn: 2, targetIndex: 0 });

  const s = endAndAdvance(staged.state).state;
  s.combatants[2]!.alive = false;
  assert.equal(s.activeIndex, 0);
  assert.equal(s.turnNumber, 3);
  const second = endAndAdvance(s); // b's turn 3: c's dead-owner slot fizzles on the advance
  assert.equal(second.state.activeIndex, 1);
  assert.equal(second.state.turnNumber, 3);
  assert.equal(second.state.synergySlots[2], null);
  assert.deepEqual(second.events.filter(e => e.type === 'SynergyFizzled' || e.type === 'SynergyExpired'),
    [{ type: 'SynergyFizzled', ownerIndex: 2, cardId: 'ember' }]);
  const final = endAndAdvance(second.state); // wrap to turn 4: a's turn
  assert.equal(final.state.turnNumber, 4);
  assert.ok(!final.events.some(e => e.type === 'SynergyExpired' || e.type === 'SynergyFizzled'));
});

test('an action-row play does not touch existing synergy slots', () => {
  const s = state({
    combatants: [combatant('a', 0, { hand: ['attack'] }), combatant('b', 1)],
    synergySlots: [{ cardId: 'ember', ownerIndex: 0, colour: 'red', stagedTurn: 1 }, null]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }, cards);
  assert.deepEqual(result.state.synergySlots[0], { cardId: 'ember', ownerIndex: 0, colour: 'red', stagedTurn: 1 });
  assert.deepEqual(result.events.filter(e => e.type === 'SynergyExpired'), []);
});
