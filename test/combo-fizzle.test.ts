import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from '../src/rules/index.js';
import { BattleSession } from '../src/session/battle-session.js';
import type { BattleEvent, BattleState, CardDefinition } from '../src/rules/types.js';
import { pinSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, synergyCost: 1, ...def
} as CardDefinition];
const cards = new Map([
  card('ember', { colour: 'red', synergy: { effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('ember2', { colour: 'red', synergy: { effect: { kind: 'damage', amount: 3 }, expiresAfterTurn: 2 } }),
  card('frost', { colour: 'blue', synergy: { effect: { kind: 'damage', amount: 5 }, expiresAfterTurn: 1 } }),
  card('attack', { action: [{ kind: 'damage', amount: 6 }] })
]);

const combatant = (id: string, team: number, overrides: Partial<BattleState['combatants'][number]> = {}): BattleState['combatants'][number] => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const slot = (ownerIndex: number, cardId: string, colour = 'red'): BattleState['synergySlots'][number] => ({
  cardId, ownerIndex, colour, stagedTurn: 1
});

const state = (overrides: Partial<BattleState> = {}): BattleState => pinSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null,
  synergySlots: (overrides.combatants ?? [combatant('a', 0), combatant('b', 1)]).map(() => null),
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
  // a and c (team 0) hold a pending red pair; b (team 1) kills a with an attack. The dead combo
  // cleans up both slots: a's (dead owner) and c's (its pairing condition stopped holding).
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0, { hp: 6 }), combatant('b', 1, { hand: ['attack'] }), combatant('c', 0)],
    synergySlots: [slot(0, 'ember'), null, slot(2, 'ember2', 'red')]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 }, cards);
  assert.equal(result.state.combatants[0]!.alive, false);
  assert.equal(result.state.synergySlots[0], null, 'the dead owner\u2019s slot is cleaned up');
  assert.equal(result.state.synergySlots[2], null, 'the partner slot is cleaned up');
  assert.deepEqual(result.events.filter(e => e.type === 'SynergyFizzled'), [
    { type: 'SynergyFizzled', ownerIndex: 0, cardId: 'ember' },
    { type: 'SynergyFizzled', ownerIndex: 2, cardId: 'ember2' }
  ]);
});

test('a dead owner\u2019s unmatched slot fizzles alone; unrelated slots survive', () => {
  // a holds a red slot nobody can match; b kills a. Only a's slot fizzles; d's blue slot is
  // untouched (no colour match, so no pairing condition to break).
  const s = state({
    activeIndex: 1,
    combatants: [
      combatant('a', 0, { hp: 5 }), combatant('b', 1, { hand: ['attack'] }),
      combatant('c', 0), combatant('d', 1)
    ],
    synergySlots: [slot(0, 'ember'), null, null, slot(3, 'frost', 'blue')]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 }, cards);
  assert.equal(result.state.combatants[0]!.alive, false);
  assert.deepEqual(result.events.filter(e => e.type === 'SynergyFizzled'),
    [{ type: 'SynergyFizzled', ownerIndex: 0, cardId: 'ember' }]);
  assert.deepEqual(result.state.synergySlots[3], slot(3, 'frost', 'blue'), 'unrelated slots survive');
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
    synergySlots: [slot(0, 'ember'), null, slot(2, 'ember2')]
  });
  const ended = resolve(staged, { kind: 'END_TURN' }, cards);
  const afterB = endAndAdvance(ended.state); // b's turn (turn 1)
  const afterC = endAndAdvance(afterB.state); // c's turn (turn 1)
  const started = endAndAdvance(afterC.state); // a's turn 2: poison ticks, a dies
  assert.equal(started.state.turnNumber, 2);
  const events = [...ended.events, ...afterB.events, ...afterC.events, ...started.events];
  assert.equal(started.state.combatants[0]!.alive, false);
  assert.equal(started.state.synergySlots[0], null);
  assert.equal(started.state.synergySlots[2], null);
  assert.deepEqual(events.filter(e => e.type === 'SynergyFizzled'), [
    { type: 'SynergyFizzled', ownerIndex: 0, cardId: 'ember' },
    { type: 'SynergyFizzled', ownerIndex: 2, cardId: 'ember2' }
  ]);
});

// --- Fizzle by scope blocking ---

test('a scope-blocked colour-matched pair fizzles both slots', () => {
  // a (team 0) and b (team 1) both hold red slots under the default 'team' scope: the pairing can
  // never fire, so both slots fizzle when the state is next resolved (b stages a blue slot).
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['frost'] })],
    synergySlots: [slot(0, 'ember'), slot(1, 'ember2')]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, cards);
  assert.equal(result.state.synergySlots[0], null);
  assert.deepEqual(result.state.synergySlots[1], { cardId: 'frost', ownerIndex: 1, colour: 'blue', stagedTurn: 1 },
    'the fresh blue slot stages normally');
  assert.deepEqual(result.events.filter(e => e.type === 'SynergyFizzled'), [
    { type: 'SynergyFizzled', ownerIndex: 0, cardId: 'ember' },
    { type: 'SynergyFizzled', ownerIndex: 1, cardId: 'ember2' }
  ]);
});

test('a blocked slot fizzles alone when a same-team pairable partner exists for the others', () => {
  // a (team 0) red, b and c (team 1) red, 'team' scope: b and c can pair with each other, so only
  // a's slot — colour-matched but with no pairable partner — fizzles.
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['frost'] }), combatant('c', 1)],
    synergySlots: [slot(0, 'ember'), slot(1, 'ember2'), slot(2, 'ember')]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, cards);
  assert.deepEqual(result.events.filter(e => e.type === 'SynergyFizzled'),
    [{ type: 'SynergyFizzled', ownerIndex: 0, cardId: 'ember' }]);
  assert.deepEqual(result.state.synergySlots[1], { cardId: 'frost', ownerIndex: 1, colour: 'blue', stagedTurn: 1 },
    'b staged frost');
  assert.deepEqual(result.state.synergySlots[2], slot(2, 'ember'), 'c keeps a pairable slot');
});

// --- Non-fizzle behaviour alongside fizzle ---

test('a valid pending pair does not fizzle; it still fires when paired', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 0, { hand: ['frost', 'ember2'] }), combatant('c', 1)],
    synergySlots: [slot(0, 'ember'), null, null]
  });
  const staged = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, cards);
  assert.deepEqual(staged.events.filter(e => e.type === 'SynergyFizzled'), []);
  assert.deepEqual(staged.state.synergySlots[0], slot(0, 'ember'), 'the valid pair survives');
  const fired = resolve(staged.state, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, cards);
  assert.deepEqual(fired.events.filter(e => e.type === 'ComboFired'),
    [{ type: 'ComboFired', ownerIndex: 0, cardId: 'ember', pairedIndex: 1, pairedCardId: 'ember2' }]);
});

test('a staged slot with no colour match at all is never fizzled for blocking', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['frost'] })],
    synergySlots: [slot(0, 'ember'), null]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, cards);
  assert.deepEqual(result.events.filter(e => e.type === 'SynergyFizzled'), []);
  assert.deepEqual(result.state.synergySlots[0], slot(0, 'ember'));
  assert.deepEqual(result.state.synergySlots[1], { cardId: 'frost', ownerIndex: 1, colour: 'blue', stagedTurn: 1 });
});

// --- Session integration ---

test('BattleSession surfaces fizzle events and cleans up slots through submitIntent', () => {
  const initial = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['frost'] })],
    synergySlots: [slot(0, 'ember'), slot(1, 'ember2')]
  });
  const session = new BattleSession(initial, cards);
  const result = session.submitIntent(1, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' });
  assert.equal(result.rejection, undefined);
  assert.deepEqual(result.events.filter(e => e.type === 'SynergyFizzled'), [
    { type: 'SynergyFizzled', ownerIndex: 0, cardId: 'ember' },
    { type: 'SynergyFizzled', ownerIndex: 1, cardId: 'ember2' }
  ]);
  assert.deepEqual(session.state.synergySlots, [null, { cardId: 'frost', ownerIndex: 1, colour: 'blue', stagedTurn: 1 }]);
});

// --- Determinism ---

test('fizzle is deterministic: identical state and intent produce identical event logs', () => {
  const initial = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['frost'] })],
    synergySlots: [slot(0, 'ember'), slot(1, 'ember2')]
  });
  const intent = { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' } as const;
  const first = resolve(initial, intent, cards);
  const second = resolve(initial, intent, cards);
  assert.deepEqual(second.state, first.state);
  assert.deepEqual(second.events, first.events);
  assert.ok(first.events.some(e => e.type === 'SynergyFizzled'));
});
