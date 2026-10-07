import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BattleSession } from '../src/session/battle-session.js';
import type { BattleState, CardDefinition, Combatant } from '../src/rules/types.js';
import { withSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];

const cards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] }),
  card('twin', { action: [{ kind: 'damage', amount: 4 }], combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('focus', { action: [{ kind: 'heal', amount: 1 }], combo: { key: 'strike',  effect: { kind: 'heal', amount: 5 }, expiresAfterTurn: 1 } }),
  card('costly', { action: [{ kind: 'damage', amount: 9 }], actionCost: 5 })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (combatants: Combatant[], overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null,
  comboSlots: [], combatants, ...overrides
});

const base = () => state([
  combatant('a', 0, { hand: ['twin', 'focus', 'costly'], energy: 1 }),
  combatant('b', 1, { alive: false }),
  combatant('c', 1),
  combatant('d', 0)
]);

test('getValidActions reports available rows and per-row reasons', () => {
  const session = new BattleSession(base(), cards);
  const actions = session.getValidActions(0);
  assert.equal(actions.length, 3);
  // twin: has a combo version; energy 1 covers its actionCost 1 on both rows, so both are available
  assert.deepEqual(actions[0]!.availableRows, ['action', 'stage']);
  assert.deepEqual(actions[0]!.unavailableReasons, {});
  assert.deepEqual(actions[0]!.targetIndices, { action: [2], stage: [2] }); // living enemies only
  // focus: an ordinary card with a combo version; its action aims at nothing and its combo effect heals
  assert.deepEqual(actions[1]!.availableRows, ['action', 'stage']);
  assert.deepEqual(actions[1]!.unavailableReasons, {});
  assert.deepEqual(actions[1]!.targetIndices, { action: [], stage: [] });
  // costly: actionCost 5 > energy 1, and no combo version to stage
  assert.deepEqual(actions[2]!.availableRows, []);
  assert.deepEqual(actions[2]!.unavailableReasons, { action: 'insufficient_resource', stage: 'row_unavailable' });
  assert.deepEqual(actions[2]!.targetIndices, { action: [], stage: [] });
});

test('getValidActions gives an unaffordable combo card insufficiency on both rows', () => {
  const s = state([combatant('a', 0, { hand: ['twin'], energy: 0 }), combatant('b', 1)]);
  const session = new BattleSession(s, cards);
  const [action] = session.getValidActions(0);
  assert.deepEqual(action!.availableRows, []);
  assert.deepEqual(action!.unavailableReasons, { action: 'insufficient_resource', stage: 'insufficient_resource' });
});

test('non-human, dead, inactive, and non-MAIN combatants get no actions', () => {
  const ai = new BattleSession(state([
    combatant('ai', 0, { controller: 'ai', hand: ['attack'] }), combatant('b', 1)
  ]), cards);
  assert.deepEqual(ai.getValidActions(0), []);
  const dead = new BattleSession(state([
    combatant('a', 0, { hand: ['attack'], alive: false }), combatant('b', 1)
  ]), cards);
  assert.deepEqual(dead.getValidActions(0), []);
  const inactive = new BattleSession(base(), cards);
  assert.deepEqual(inactive.getValidActions(1), []);
  const wrongPhase = new BattleSession(base(), cards);
  wrongPhase.submitIntent(0, { kind: 'END_TURN' }); // advances turn to combatant c
  assert.equal(wrongPhase.state.activeIndex, 2);
  assert.deepEqual(wrongPhase.getValidActions(0), []);
});

test('every rejection reason fires for its governing condition', () => {
  // battle_over
  const over2 = state([combatant('a', 0, { hand: ['attack'] }), combatant('b', 1, { hp: 1 })]);
  const s1 = new BattleSession(over2, cards);
  s1.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 });
  assert.equal(s1.state.phase, 'BATTLE_OVER');
  assert.equal(s1.submitIntent(0, { kind: 'END_TURN' }).rejection, 'battle_over');

  // out_of_turn (inactive combatant); an active AI combatant's own submission is accepted (ticket 05)
  const inactive = new BattleSession(base(), cards);
  assert.equal(inactive.submitIntent(1, { kind: 'END_TURN' }).rejection, 'out_of_turn');
  const aiSession = new BattleSession(state([
    combatant('ai', 0, { controller: 'ai', hand: ['attack'] }), combatant('b', 1)
  ]), cards);
  assert.equal(aiSession.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }).rejection, undefined);

  // invalid_card_index
  const s2 = new BattleSession(base(), cards);
  assert.equal(s2.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 9, row: 'action' }).rejection, 'invalid_card_index');
  assert.equal(s2.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: -1, row: 'action' }).rejection, 'invalid_card_index');

  // row_unavailable
  assert.equal(s2.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 2, row: 'stage' }).rejection, 'row_unavailable');

  // insufficient_resource
  assert.equal(s2.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 2, row: 'action', targetIndex: 2 }).rejection, 'insufficient_resource');

  // invalid_target: dead, allied, and out-of-range targets
  assert.equal(s2.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }).rejection, 'invalid_target');
  assert.equal(s2.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 3 }).rejection, 'invalid_target');
  assert.equal(s2.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 99 }).rejection, 'invalid_target');
  assert.equal(s2.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0.5 }).rejection, 'invalid_target');
});

test('invalid intents never mutate state or append to the intent log', () => {
  const session = new BattleSession(base(), cards);
  const before = session.state;
  for (const intent of [
    { kind: 'PLAY_CARD', cardIndex: 9, row: 'action' },
    { kind: 'PLAY_CARD', cardIndex: 2, row: 'action', targetIndex: 2 },
    { kind: 'PLAY_CARD', cardIndex: 2, row: 'stage' },
    { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }
  ] as const) {
    const result = session.submitIntent(0, intent);
    assert.ok(result.rejection);
    assert.deepEqual(result.events, []);
  }
  assert.equal(session.intentLog.length, 0);
  assert.deepEqual(session.state, before);
});
