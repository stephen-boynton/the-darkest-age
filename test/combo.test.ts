import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from '../src/rules/index.js';
import { BattleSession } from '../src/session/battle-session.js';
import type { BattleEvent, BattleState, CardDefinition, ComboKey, RulesConfig } from '../src/rules/types.js';
import { withSeatOrder } from './initiative-fixture.js';

/** A combo key the shipped list lacks, to stand for a second key in tests of non-matching cards. */
const OTHER = 'other' as ComboKey;

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];
const cards = new Map([
  card('ember', { colour: 'red', tags: ['melee'], action: [], combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('ember2', { colour: 'red', action: [{ kind: 'damage', amount: 3 }], combo: { key: 'strike',  effect: { kind: 'damage', amount: 3 }, expiresAfterTurn: 2 } }),
  card('frost', { colour: 'blue', combo: { key: OTHER,  effect: { kind: 'damage', amount: 5 }, expiresAfterTurn: 1 } }),
  card('ember3', { combo: { key: 'strike', effect: { kind: 'damage', amount: 2 }, expiresAfterTurn: 1 } }),
  card('attack', { action: [{ kind: 'damage', amount: 6 }], colour: 'red' })
]);

const combatant = (id: string, team: number, overrides: Partial<BattleState['combatants'][number]> = {}): BattleState['combatants'][number] => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const slot = (ownerIndex: number, cardId: string, extra: Partial<BattleState['comboSlots'][number]> = {}): BattleState['comboSlots'][number] => ({
  cardId, ownerIndex, key: 'strike', stagedTurn: 1, ...extra
});

const state = (overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null,
  comboSlots: [], combatants: [], ...overrides
});

const anyScope: RulesConfig = { comboScope: 'any' };
const stage = { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' } as const;

// --- Partner combo ---

test('staging a key-matching card pairs with a held ally slot and fires both cards\u2019 combo versions', () => {
  // a (team 0) holds the strike slot; b (team 0) stages ember2. The held slot's damage 8
  // fires from a at their first living enemy (c), then ember2's damage 3 fires from b at c.
  const s = state({
    activeIndex: 1,
    combatants: [
      combatant('a', 0, { hand: ['attack'] }),
      combatant('b', 0, { hand: ['ember2'] }),
      combatant('c', 1, { hp: 20 }),
      combatant('d', 1)
    ],
    comboSlots: [slot(0, 'ember')]
  });
  const result = resolve(s, stage, cards);
  assert.equal(result.state.combatants[2]!.hp, 9);
  assert.equal(result.state.combatants[3]!.hp, 20);
  assert.deepEqual(result.state.comboSlots, [], 'the held slot clears and the pairing card stages none');
  assert.deepEqual(result.state.combatants[1]!.exhaust, ['ember2']);
  assert.deepEqual(result.events, [
    { type: 'CardPlayed', combatantIndex: 1, cardId: 'ember2', row: 'stage', destination: 'exhaust' },
    { type: 'ComboFired', ownerIndex: 0, cardId: 'ember', pairedIndex: 1, pairedCardId: 'ember2' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 2, amount: 8, blocked: 0, cause: 'damage' },
    { type: 'DamageDealt', sourceIndex: 1, targetIndex: 2, amount: 3, blocked: 0, cause: 'damage' }
  ]);
});

test('a card with a different combo key does not pair; it stages its own slot', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 0, { hand: ['frost'] }), combatant('c', 1)],
    comboSlots: [slot(0, 'ember')]
  });
  const result = resolve(s, stage, cards);
  assert.equal(result.state.combatants[2]!.hp, 20);
  assert.deepEqual(result.state.comboSlots, [slot(0, 'ember'), { cardId: 'frost', ownerIndex: 1, key: OTHER, stagedTurn: 1 }]);
  assert.deepEqual(result.events.filter(e => e.type === 'ComboFired'), []);
});

test('playing a key-matching card normally never pairs: it plays its action and leaves the slot', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 0, { hand: ['ember2'] }), combatant('c', 1)],
    comboSlots: [slot(0, 'ember')]
  });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 }, cards);
  assert.deepEqual(result.state.comboSlots, [slot(0, 'ember')]);
  assert.equal(result.state.combatants[2]!.hp, 17, 'ember2\u2019s action, not its combo version');
  assert.deepEqual(result.events.filter(e => e.type === 'ComboFired'), []);
});

// --- Self-combo ---

test('a self-combo: a second key-matching card staged the same turn pairs with the combatant\u2019s own slot', () => {
  const s = state({
    combatants: [combatant('a', 0, { hand: ['ember', 'ember2'] }), combatant('c', 1)]
  });
  const first = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 1 }, cards);
  assert.deepEqual(first.state.comboSlots, [slot(0, 'ember', { targetIndex: 1 })]);
  const second = resolve(first.state, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 1 }, cards);
  assert.deepEqual(second.state.comboSlots, []);
  assert.equal(second.state.combatants[1]!.hp, 9, 'both combo versions land on the enemy: 8 then 3');
  assert.equal(second.state.combatants[0]!.energy, 1, 'each staging costs the card\u2019s actionCost');
  assert.deepEqual(second.events, [
    { type: 'CardPlayed', combatantIndex: 0, cardId: 'ember2', row: 'stage', destination: 'exhaust' },
    { type: 'ComboFired', ownerIndex: 0, cardId: 'ember', pairedIndex: 0, pairedCardId: 'ember2' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 1, amount: 8, blocked: 0, cause: 'damage' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 1, amount: 3, blocked: 0, cause: 'damage' }
  ]);
});

test('an own slot staged on an earlier turn is stale: staging again replaces it instead of self-pairing', () => {
  const s = state({
    turnNumber: 2,
    combatants: [combatant('a', 0, { hand: ['ember2'] }), combatant('c', 1)],
    comboSlots: [slot(0, 'ember', { stagedTurn: 1 })]
  });
  const result = resolve(s, stage, cards);
  assert.deepEqual(result.state.comboSlots, [slot(0, 'ember2', { stagedTurn: 2 })]);
  assert.deepEqual(result.events.filter(e => e.type === 'ComboFired'), []);
  assert.deepEqual(result.events.filter(e => e.type === 'ComboExpired'), [{ type: 'ComboExpired', ownerIndex: 0, cardId: 'ember' }]);
});

test('a stale own slot still pairs with an ally\u2019s staging', () => {
  const s = state({
    turnNumber: 2, activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 0, { hand: ['ember2'] }), combatant('c', 1)],
    comboSlots: [slot(0, 'ember', { stagedTurn: 1 })]
  });
  const result = resolve(s, stage, cards);
  assert.deepEqual(result.events.filter(e => e.type === 'ComboFired'),
    [{ type: 'ComboFired', ownerIndex: 0, cardId: 'ember', pairedIndex: 1, pairedCardId: 'ember2' }]);
});

test('an ally\u2019s slot is paired before the combatant\u2019s own slot staged this turn', () => {
  // a holds a slot from earlier, b staged one this turn and now stages a third strike card: the ally's slot (a) pairs, b's own stays.
  const s = state({
    turnNumber: 2, activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 0, { hand: ['ember2'] }), combatant('c', 1)],
    comboSlots: [slot(0, 'ember', { stagedTurn: 1 }), slot(1, 'ember3', { stagedTurn: 2 })]
  });
  const result = resolve(s, stage, cards);
  assert.deepEqual(result.events.filter(e => e.type === 'ComboFired'),
    [{ type: 'ComboFired', ownerIndex: 0, cardId: 'ember', pairedIndex: 1, pairedCardId: 'ember2' }]);
  assert.deepEqual(result.state.comboSlots, [slot(1, 'ember3', { stagedTurn: 2 })], 'b\u2019s own slot keeps waiting');
});

// --- Source/target resolution ---

test('the held card\u2019s combo version uses its owner\u2019s stats and their first living enemy', () => {
  // a holds the slot with strength 2; their enemies are c (dead) then d, so d takes 8 + 2, then b's 3.
  const s = state({
    activeIndex: 1,
    combatants: [
      combatant('a', 0, { statuses: { strength: { amount: 2, duration: 2 } } }),
      combatant('b', 0, { hand: ['ember2'] }),
      combatant('c', 1, { alive: false, hp: 0 }),
      combatant('d', 1)
    ],
    comboSlots: [slot(0, 'ember')]
  });
  const result = resolve(s, stage, cards);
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
    comboSlots: [slot(0, 'ember')]
  });
  const result = resolve(s, stage, cards);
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
    comboSlots: [slot(0, 'ember')]
  });
  const result = resolve(s, stage, cards);
  assert.equal(result.state.phase, 'BATTLE_OVER');
  assert.equal(result.state.winnerTeam, 0);
  assert.deepEqual(result.events.filter(e => e.type === 'ActorDied' || e.type === 'BattleEnded'), [
    { type: 'ActorDied', combatantIndex: 2 },
    { type: 'BattleEnded', winnerTeam: 0 }
  ]);
});

test('pairing with an ally leaves the pairing combatant\u2019s slots for other keys alone', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 0, { hand: ['ember2'] }), combatant('c', 1)],
    comboSlots: [slot(0, 'ember'), { cardId: 'frost', ownerIndex: 1, key: OTHER, stagedTurn: 1 }]
  });
  const result = resolve(s, stage, cards);
  assert.deepEqual(result.state.comboSlots, [{ cardId: 'frost', ownerIndex: 1, key: OTHER, stagedTurn: 1 }]);
  assert.equal(result.state.combatants[2]!.hp, 9);
});

// --- comboScope gating ---

test('comboScope team blocks cross-team pairing; the play stages no slot and no effect fires', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['ember2'] }), combatant('c', 0)],
    comboSlots: [slot(0, 'ember')]
  });
  const result = resolve(s, stage, cards);
  assert.deepEqual(result.events, []);
  assert.deepEqual(result.state.combatants[1]!.exhaust, [], 'blocked plays consume nothing');
  assert.deepEqual(result.state.combatants[1]!.hand, ['ember2']);
  assert.equal(result.state.combatants[2]!.hp, 20);
  assert.deepEqual(result.state.comboSlots, [slot(0, 'ember')]);
});

test('comboScope any permits cross-team pairing', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['ember2'] }), combatant('c', 0, { hp: 20 })],
    comboSlots: [slot(0, 'ember')]
  });
  const result = resolve(s, stage, cards, anyScope);
  // Slot A owner a's first living enemy is the pairing player b (team 1); b's first living enemy is a.
  assert.equal(result.state.combatants[1]!.hp, 12);
  assert.equal(result.state.combatants[0]!.hp, 17);
  assert.equal(result.state.combatants[2]!.hp, 20);
  assert.deepEqual(result.events, [
    { type: 'CardPlayed', combatantIndex: 1, cardId: 'ember2', row: 'stage', destination: 'exhaust' },
    { type: 'ComboFired', ownerIndex: 0, cardId: 'ember', pairedIndex: 1, pairedCardId: 'ember2' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 1, amount: 8, blocked: 0, cause: 'damage' },
    { type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 3, blocked: 0, cause: 'damage' }
  ]);
});

test('comboScope team still allows a self-combo while an enemy holds a slot of another key', () => {
  const s = state({
    combatants: [combatant('a', 0, { hand: ['ember2'] }), combatant('b', 1)],
    comboSlots: [slot(0, 'ember'), { cardId: 'frost', ownerIndex: 1, key: OTHER, stagedTurn: 1 }]
  });
  const result = resolve(s, stage, cards);
  assert.deepEqual(result.events.filter(e => e.type === 'ComboFired'),
    [{ type: 'ComboFired', ownerIndex: 0, cardId: 'ember', pairedIndex: 0, pairedCardId: 'ember2' }]);
});

// --- getValidActions rows and unavailableReasons ---

test('getValidActions lists both rows for a combo-capable card and shows combo_blocked on the stage row when scope blocks pairing', () => {
  const initial = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['ember2', 'frost', 'attack'] }), combatant('c', 0)],
    comboSlots: [slot(0, 'ember')]
  });
  const session = new BattleSession(initial, cards); // default comboScope: 'team'
  const [strike, other, plain] = session.getValidActions(1);
  assert.deepEqual(strike!.availableRows, ['action']);
  assert.deepEqual(strike!.unavailableReasons, { stage: 'combo_blocked' });
  assert.deepEqual(other!.availableRows, ['action', 'stage'], 'other-key cards stage normally');
  assert.deepEqual(plain!.availableRows, ['action']);
  assert.deepEqual(plain!.unavailableReasons, { stage: 'row_unavailable' });
});

test('a pairable slot keeps the stage row available beside the action row', () => {
  const initial = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 0, { hand: ['ember2'] }), combatant('c', 1)],
    comboSlots: [slot(0, 'ember')]
  });
  const session = new BattleSession(initial, cards);
  const [action] = session.getValidActions(1);
  assert.deepEqual(action!.availableRows, ['action', 'stage']);
  assert.deepEqual(action!.unavailableReasons, {});
});

test('valid targets are listed per row', () => {
  const initial = state({
    combatants: [combatant('a', 0, { hand: ['ember'] }), combatant('b', 0), combatant('c', 1)]
  });
  const [action] = new BattleSession(initial, cards).getValidActions(0);
  assert.deepEqual(action!.targetIndices, { action: [], stage: [2] }, 'ember\u2019s action is empty; staging aims its combo at an enemy');
});

// --- Session-level gating ---

test('submitIntent rejects a scope-blocked pairing with combo_blocked and no state change', () => {
  const initial = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { hand: ['ember2'] }), combatant('c', 0)],
    comboSlots: [slot(0, 'ember')]
  });
  const session = new BattleSession(initial, cards);
  const result = session.submitIntent(1, stage);
  assert.equal(result.rejection, 'combo_blocked');
  assert.deepEqual(result.events, []);
  assert.equal(session.intentLog.length, 0);
  assert.deepEqual(session.state, initial);
});

test('submitIntent rejects staging a card that has no combo version', () => {
  const initial = state({ combatants: [combatant('a', 0, { hand: ['attack'] }), combatant('b', 1)] });
  const session = new BattleSession(initial, cards);
  assert.equal(session.submitIntent(0, stage).rejection, 'row_unavailable');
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
    comboSlots: [slot(0, 'ember')]
  });
  const run = (): { state: BattleState; events: BattleEvent[] } =>
    resolve(initial, stage, cards, anyScope);
  const first = run();
  const second = run();
  assert.deepEqual(second.state, first.state);
  assert.deepEqual(second.events, first.events);
  assert.ok(first.events.some(e => e.type === 'ComboFired'));
});
