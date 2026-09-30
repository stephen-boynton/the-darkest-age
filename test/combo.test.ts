import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from '../src/rules/index.js';
import { BattleSession } from '../src/session/battle-session.js';
import type { BattleEvent, BattleState, CardDefinition, RulesConfig } from '../src/rules/types.js';
import { withSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, synergyCost: 1, ...def
} as CardDefinition];
const cards = new Map([
  card('ember', { colour: 'red', synergy: { effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('ember2', { colour: 'red', synergy: { effect: { kind: 'damage', amount: 3 }, expiresAfterTurn: 2 } }),
  card('frost', { colour: 'blue', synergy: { effect: { kind: 'damage', amount: 5 }, expiresAfterTurn: 1 } }),
  card('attack', { action: [{ kind: 'damage', amount: 6 }], colour: 'red' })
]);

const combatant = (id: string, team: number, overrides: Partial<BattleState['combatants'][number]> = {}): BattleState['combatants'][number] => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const slot = (ownerIndex: number, cardId: string, colour = 'red'): BattleState['synergySlots'][number] => ({
  cardId, ownerIndex, colour, stagedTurn: 1
});

const state = (overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null,
  synergySlots: (overrides.combatants ?? []).map(() => null), combatants: [], ...overrides
});

const anyScope: RulesConfig = { comboScope: 'any' };

// --- Pairing fires the combo ---

test('a same-colour synergy play pairs with a held ally slot and fires both cards\u2019 effects', () => {
  // a (team 0) holds the red ember slot; b (team 0) plays ember2 (red). The held slot's damage 8
  // fires from a at their first living enemy (c), then ember2's damage 3 fires from b at c.
  const s = state({
    activeIndex: 1,
    combatants: [
      combatant('a', 0, { hand: ['attack'] }),
      combatant('b', 0, { hand: ['ember2'] }),
      combatant('c', 1, { hp: 20 }),
      combatant('d', 1)
    ],
    synergySlots: [slot(0, 'ember'), null, null, null]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, cards);
  assert.equal(result.state.combatants[2]!.hp, 9);
  assert.equal(result.state.combatants[3]!.hp, 20);
  assert.equal(result.state.synergySlots[0], null, 'the held slot clears');
  assert.equal(result.state.synergySlots[1], null, 'the pairing card does not stage a slot');
  assert.deepEqual(result.state.combatants[1]!.exhaust, ['ember2']);
  assert.deepEqual(result.events, [
    { type: 'CardPlayed', combatantIndex: 1, cardId: 'ember2', row: 'synergy', destination: 'exhaust' },
    { type: 'ComboFired', ownerIndex: 0, cardId: 'ember', pairedIndex: 1, pairedCardId: 'ember2' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 2, amount: 8, blocked: 0, cause: 'damage' },
    { type: 'DamageDealt', sourceIndex: 1, targetIndex: 2, amount: 3, blocked: 0, cause: 'damage' }
  ]);
});

test('a colour-mismatched synergy play does not pair; it stages a slot normally', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 0, { hand: ['frost'] }), combatant('c', 1)],
    synergySlots: [slot(0, 'ember'), null, null]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, cards);
  assert.equal(result.state.combatants[2]!.hp, 20);
  assert.deepEqual(result.state.synergySlots[1], { cardId: 'frost', ownerIndex: 1, colour: 'blue', stagedTurn: 1 });
  assert.deepEqual(result.events.filter(e => e.type === 'ComboFired'), []);
});

test('staging while holding your own same-colour slot replaces it instead of self-pairing', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 0, { hand: ['ember2'] }), combatant('c', 1)],
    synergySlots: [null, slot(1, 'ember'), null]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, cards);
  assert.deepEqual(result.state.synergySlots[1], { cardId: 'ember2', ownerIndex: 1, colour: 'red', stagedTurn: 1 });
  assert.deepEqual(result.events.filter(e => e.type === 'ComboFired'), []);
});

// --- Source/target resolution ---

test('the combo effect uses the held slot owner\u2019s stats and their first living enemy', () => {
  // a holds the slot with strength 2; their enemies are c (dead) then d, so d takes 8 + 2, then b's 3.
  const s = state({
    activeIndex: 1,
    combatants: [
      combatant('a', 0, { statuses: { strength: { amount: 2, duration: 2 } } }),
      combatant('b', 0, { hand: ['ember2'] }),
      combatant('c', 1, { alive: false, hp: 0 }),
      combatant('d', 1)
    ],
    synergySlots: [slot(0, 'ember'), null, null, null]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, cards);
  assert.equal(result.state.combatants[3]!.hp, 7);
  assert.deepEqual(result.events.filter(e => e.type === 'DamageDealt'), [
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 3, amount: 10, blocked: 0, cause: 'damage' },
    { type: 'DamageDealt', sourceIndex: 1, targetIndex: 3, amount: 3, blocked: 0, cause: 'damage' }
  ]);
});

test('the combo effect respects the target\u2019s block', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 0, { hand: ['ember2'] }), combatant('c', 1, { block: 3 })],
    synergySlots: [slot(0, 'ember'), null, null]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, cards);
  assert.equal(result.state.combatants[2]!.block, 0);
  assert.equal(result.state.combatants[2]!.hp, 12);
  assert.deepEqual(result.events.filter(e => e.type === 'DamageDealt'), [
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 2, amount: 5, blocked: 3, cause: 'damage' },
    { type: 'DamageDealt', sourceIndex: 1, targetIndex: 2, amount: 3, blocked: 0, cause: 'damage' }
  ]);
});

test('a killing combo blow emits ActorDied and can end the battle', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 0, { hand: ['ember2'] }), combatant('c', 1, { hp: 8 })],
    synergySlots: [slot(0, 'ember'), null, null]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, cards);
  assert.equal(result.state.phase, 'BATTLE_OVER');
  assert.equal(result.state.winnerTeam, 0);
  assert.deepEqual(result.events.filter(e => e.type === 'ActorDied' || e.type === 'BattleEnded'), [
    { type: 'ActorDied', combatantIndex: 2 },
    { type: 'BattleEnded', winnerTeam: 0 }
  ]);
});

test('pairing clears the pairing combatant\u2019s own held slot with SynergyExpired', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 0, { hand: ['ember2'] }), combatant('c', 1)],
    synergySlots: [slot(0, 'ember'), slot(1, 'frost', 'blue'), null]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, cards);
  assert.equal(result.state.synergySlots[0], null, 'slot A clears');
  assert.equal(result.state.synergySlots[1], null, 'the pairing player\u2019s held slot clears');
  assert.equal(result.state.combatants[2]!.hp, 9);
  assert.deepEqual(result.events, [
    { type: 'CardPlayed', combatantIndex: 1, cardId: 'ember2', row: 'synergy', destination: 'exhaust' },
    { type: 'SynergyExpired', ownerIndex: 1, cardId: 'frost' },
    { type: 'ComboFired', ownerIndex: 0, cardId: 'ember', pairedIndex: 1, pairedCardId: 'ember2' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 2, amount: 8, blocked: 0, cause: 'damage' },
    { type: 'DamageDealt', sourceIndex: 1, targetIndex: 2, amount: 3, blocked: 0, cause: 'damage' }
  ]);
});

// --- comboScope gating ---

test('comboScope team blocks cross-team pairing; the play stages no slot and no effect fires', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['ember2'] }), combatant('c', 0)],
    synergySlots: [slot(0, 'ember'), null, null]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, cards);
  assert.deepEqual(result.events, []);
  assert.deepEqual(result.state.combatants[1]!.exhaust, [], 'blocked plays consume nothing');
  assert.deepEqual(result.state.combatants[1]!.hand, ['ember2']);
  assert.equal(result.state.combatants[2]!.hp, 20);
  assert.deepEqual(result.state.synergySlots, [slot(0, 'ember'), null, null]);
});

test('comboScope any permits cross-team pairing', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['ember2'] }), combatant('c', 0, { hp: 20 })],
    synergySlots: [slot(0, 'ember'), null, null]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, cards, anyScope);
  // Slot A owner a's first living enemy is the pairing player b (team 1); b's first living enemy is a.
  assert.equal(result.state.combatants[1]!.hp, 12);
  assert.equal(result.state.combatants[0]!.hp, 17);
  assert.equal(result.state.combatants[2]!.hp, 20);
  assert.deepEqual(result.events, [
    { type: 'CardPlayed', combatantIndex: 1, cardId: 'ember2', row: 'synergy', destination: 'exhaust' },
    { type: 'ComboFired', ownerIndex: 0, cardId: 'ember', pairedIndex: 1, pairedCardId: 'ember2' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 1, amount: 8, blocked: 0, cause: 'damage' },
    { type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 3, blocked: 0, cause: 'damage' }
  ]);
});

// --- getValidActions unavailableReasons ---

test('getValidActions shows combo_blocked on the synergy row when scope blocks pairing', () => {
  const initial = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['ember2', 'frost'] }), combatant('c', 0)],
    synergySlots: [slot(0, 'ember'), null, null]
  });
  const session = new BattleSession(initial, cards); // default comboScope: 'team'
  const [red, blue] = session.getValidActions(1);
  assert.deepEqual(red!.unavailableReasons, { action: 'row_unavailable', synergy: 'combo_blocked' });
  assert.deepEqual(red!.availableRows, []);
  assert.deepEqual(blue!.unavailableReasons, { action: 'row_unavailable' }, 'colour-mismatched cards stage normally');
  assert.deepEqual(blue!.availableRows, ['synergy']);
});

test('a pairable slot keeps the synergy row available', () => {
  const initial = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 0, { hand: ['ember2'] }), combatant('c', 1)],
    synergySlots: [slot(0, 'ember'), null, null]
  });
  const session = new BattleSession(initial, cards);
  const [action] = session.getValidActions(1);
  assert.deepEqual(action!.availableRows, ['synergy']);
  assert.deepEqual(action!.unavailableReasons, { action: 'row_unavailable' });
});

// --- Session-level gating ---

test('submitIntent rejects a scope-blocked pairing with combo_blocked and no state change', () => {
  const initial = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['ember2'] }), combatant('c', 0)],
    synergySlots: [slot(0, 'ember'), null, null]
  });
  const session = new BattleSession(initial, cards);
  const result = session.submitIntent(1, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' });
  assert.equal(result.rejection, 'combo_blocked');
  assert.deepEqual(result.events, []);
  assert.equal(session.intentLog.length, 0);
  assert.deepEqual(session.state, initial);
});

// --- Determinism / replayability ---

test('combo plays are deterministic: identical state and intent produce identical event logs', () => {
  const initial = state({
    activeIndex: 1,
    combatants: [
      combatant('a', 0, { statuses: { strength: { amount: 2, duration: 2 } } }),
      combatant('b', 0, { hand: ['ember2'] }),
      combatant('c', 1, { block: 3 }),
      combatant('d', 1)
    ],
    synergySlots: [slot(0, 'ember'), null, null, null]
  });
  const intent = { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' } as const;
  const run = (): { state: BattleState; events: BattleEvent[] } =>
    resolve(initial, intent, cards, anyScope);
  const first = run();
  const second = run();
  assert.deepEqual(second.state, first.state);
  assert.deepEqual(second.events, first.events);
  assert.ok(first.events.some(e => e.type === 'ComboFired'));
});
