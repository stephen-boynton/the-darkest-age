import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from '../src/rules/index.js';
import { BattleSession } from '../src/session/battle-session.js';
import type { BattleEvent, BattleState, CardDefinition, ComboKey } from '../src/rules/types.js';
import { pinSeatOrder } from './initiative-fixture.js';

/** A combo key the shipped list lacks, to stand for a second key in tests of non-matching cards. */
const OTHER = 'other' as ComboKey;

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];
const cards = new Map([
  card('ember', { colour: 'red', combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('ember2', { colour: 'red', combo: { key: 'strike',  effect: { kind: 'damage', amount: 3 }, expiresAfterTurn: 2 } }),
  card('frost', { colour: 'blue', combo: { key: OTHER,  effect: { kind: 'damage', amount: 5 }, expiresAfterTurn: 1 } }),
  card('attack', { action: [{ kind: 'damage', amount: 6 }] })
]);

const combatant = (id: string, team: number, overrides: Partial<BattleState['combatants'][number]> = {}): BattleState['combatants'][number] => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const slot = (ownerIndex: number, cardId: string, key: ComboKey = 'strike'): BattleState['comboSlots'][number] => ({
  cardId, ownerIndex, key, stagedTurn: 1
});

const state = (overrides: Partial<BattleState> = {}): BattleState => pinSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null,
  comboSlots: [],
  combatants: [combatant('a', 0), combatant('b', 1)], ...overrides
});

/** Ends the active turn and advances through TURN_END and TURN_START into the next MAIN phase. */
const endAndAdvance = (s: BattleState): { state: BattleState; events: BattleEvent[] } => {
  const ended = resolve(s, { kind: 'END_TURN' }, cards);
  const started = resolve(ended.state, null, cards);
  const main = resolve(started.state, null, cards);
  return { state: main.state, events: [...ended.events, ...started.events, ...main.events] };
};

// --- Fizzle by owner death ---

test('an owner death mid-turn fizzles their slot and the partner slot of the staged combo', () => {
  // a and c (team 0) hold a pending pair; b (team 1) kills a with an attack. The dead combo
  // cleans up both slots: a's (dead owner) and c's (its pairing condition stopped holding).
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0, { hp: 6 }), combatant('b', 1, { hand: ['attack'] }), combatant('c', 0)],
    comboSlots: [slot(0, 'ember'), slot(2, 'ember2')]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 }, cards);
  assert.equal(result.state.combatants[0]!.alive, false);
  assert.deepEqual(result.state.comboSlots, [], 'the dead owner\u2019s slot and the partner slot are cleaned up');
  assert.deepEqual(result.events.filter(e => e.type === 'ComboFizzled'), [
    { type: 'ComboFizzled', ownerIndex: 0, cardId: 'ember' },
    { type: 'ComboFizzled', ownerIndex: 2, cardId: 'ember2' }
  ]);
});

test('a dead owner\u2019s unmatched slot fizzles alone; unrelated slots survive', () => {
  // a holds a red slot nobody can match; b kills a. Only a's slot fizzles; d's blue slot is
  // untouched (no key match, so no pairing condition to break).
  const s = state({
    activeIndex: 1,
    combatants: [
      combatant('a', 0, { hp: 5 }), combatant('b', 1, { hand: ['attack'] }),
      combatant('c', 0), combatant('d', 1)
    ],
    comboSlots: [slot(0, 'ember'), slot(3, 'frost', OTHER)]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 }, cards);
  assert.equal(result.state.combatants[0]!.alive, false);
  assert.deepEqual(result.events.filter(e => e.type === 'ComboFizzled'),
    [{ type: 'ComboFizzled', ownerIndex: 0, cardId: 'ember' }]);
  assert.deepEqual(result.state.comboSlots, [slot(3, 'frost', OTHER)], 'unrelated slots survive');
});

test('a poison death at turn start fizzles the staged combo within the same advance', () => {
  // a holds a pending red pair with c and is poisoned; the poison tick kills a at a's turn start
  // and both slots fizzle in the same automatic advance.
  const staged = state({
    activeIndex: 0,
    combatants: [
      combatant('a', 0, { hp: 2, statuses: { poison: { amount: 3, duration: 2 } } }),
      combatant('b', 1), combatant('c', 0)
    ],
    comboSlots: [slot(0, 'ember'), slot(2, 'ember2')]
  });
  const ended = resolve(staged, { kind: 'END_TURN' }, cards);
  const afterB = endAndAdvance(ended.state); // b's turn (turn 1)
  const afterC = endAndAdvance(afterB.state); // c's turn (turn 1)
  const started = endAndAdvance(afterC.state); // a's turn 2: poison ticks, a dies
  assert.equal(started.state.turnNumber, 2);
  const events = [...ended.events, ...afterB.events, ...afterC.events, ...started.events];
  assert.equal(started.state.combatants[0]!.alive, false);
  assert.deepEqual(started.state.comboSlots, []);
  assert.deepEqual(events.filter(e => e.type === 'ComboFizzled'), [
    { type: 'ComboFizzled', ownerIndex: 0, cardId: 'ember' },
    { type: 'ComboFizzled', ownerIndex: 2, cardId: 'ember2' }
  ]);
});

// --- Fizzle by scope blocking ---

test('a scope-blocked key-matched pair fizzles both slots', () => {
  // a (team 0) and b (team 1) both hold red slots under the default 'team' scope: the pairing can
  // never fire, so both slots fizzle when the state is next resolved (b stages a blue slot).
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['frost'] })],
    comboSlots: [slot(0, 'ember'), slot(1, 'ember2')]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' }, cards);
  assert.deepEqual(result.state.comboSlots, [{ cardId: 'frost', ownerIndex: 1, key: OTHER, stagedTurn: 1 }],
    'the fresh slot of another key stages normally');
  assert.deepEqual(result.events.filter(e => e.type === 'ComboFizzled'), [
    { type: 'ComboFizzled', ownerIndex: 0, cardId: 'ember' },
    { type: 'ComboFizzled', ownerIndex: 1, cardId: 'ember2' }
  ]);
});

test('a blocked slot fizzles alone when a same-team pairable partner exists for the others', () => {
  // a (team 0) red, b and c (team 1) red, 'team' scope: b and c can pair with each other, so only
  // a's slot — key-matched but with no pairable partner — fizzles.
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['frost'] }), combatant('c', 1)],
    comboSlots: [slot(0, 'ember'), slot(1, 'ember2'), slot(2, 'ember')]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' }, cards);
  assert.deepEqual(result.events.filter(e => e.type === 'ComboFizzled'),
    [{ type: 'ComboFizzled', ownerIndex: 0, cardId: 'ember' }]);
  assert.deepEqual(result.state.comboSlots, [slot(1, 'ember2'), { cardId: 'frost', ownerIndex: 1, key: OTHER, stagedTurn: 1 }, slot(2, 'ember')],
    'b staged frost beside its strike slot and c keeps a pairable slot');
});

// --- Non-fizzle behaviour alongside fizzle ---

test('a valid pending pair does not fizzle; it still fires when paired', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 0, { hand: ['frost', 'ember2'] }), combatant('c', 1)],
    comboSlots: [slot(0, 'ember')]
  });
  const staged = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' }, cards);
  assert.deepEqual(staged.events.filter(e => e.type === 'ComboFizzled'), []);
  assert.deepEqual(staged.state.comboSlots, [slot(0, 'ember'), { cardId: 'frost', ownerIndex: 1, key: OTHER, stagedTurn: 1 }], 'the valid slot survives beside the fresh one');
  const fired = resolve(staged.state, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' }, cards);
  assert.deepEqual(fired.events.filter(e => e.type === 'ComboFired'),
    [{ type: 'ComboFired', ownerIndex: 0, cardId: 'ember', pairedIndex: 1, pairedCardId: 'ember2' }]);
});

test('a staged slot with no key match at all is never fizzled for blocking', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['frost'] })],
    comboSlots: [slot(0, 'ember')]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' }, cards);
  assert.deepEqual(result.events.filter(e => e.type === 'ComboFizzled'), []);
  assert.deepEqual(result.state.comboSlots, [slot(0, 'ember'), { cardId: 'frost', ownerIndex: 1, key: OTHER, stagedTurn: 1 }]);
});

// --- Session integration ---

test('BattleSession surfaces fizzle events and cleans up slots through submitIntent', () => {
  const initial = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['frost'] })],
    comboSlots: [slot(0, 'ember'), slot(1, 'ember2')]
  });
  const session = new BattleSession(initial, cards);
  const result = session.submitIntent(1, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' });
  assert.equal(result.rejection, undefined);
  assert.deepEqual(result.events.filter(e => e.type === 'ComboFizzled'), [
    { type: 'ComboFizzled', ownerIndex: 0, cardId: 'ember' },
    { type: 'ComboFizzled', ownerIndex: 1, cardId: 'ember2' }
  ]);
  assert.deepEqual(session.state.comboSlots, [{ cardId: 'frost', ownerIndex: 1, key: OTHER, stagedTurn: 1 }]);
});

// --- Determinism ---

test('fizzle is deterministic: identical state and intent produce identical event logs', () => {
  const initial = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['frost'] })],
    comboSlots: [slot(0, 'ember'), slot(1, 'ember2')]
  });
  const intent = { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' } as const;
  const first = resolve(initial, intent, cards);
  const second = resolve(initial, intent, cards);
  assert.deepEqual(second.state, first.state);
  assert.deepEqual(second.events, first.events);
  assert.ok(first.events.some(e => e.type === 'ComboFizzled'));
});
