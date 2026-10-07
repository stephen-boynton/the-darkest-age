import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseEnemyIntent, resolve } from '../src/rules/index.js';
import { computeValidActions } from '../src/rules/valid-actions.js';
import { BattleSession } from '../src/session/battle-session.js';
import type { BattleState, CardDefinition, Combatant } from '../src/rules/types.js';
import { pinSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];

const cards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] }),
  card('ember', { combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('fireball', { action: [{ kind: 'damage', amount: 10 }], combo: { key: 'strike',  conditions: [{ type: 'selfHpBelow', threshold: 0.5 }], effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('desperate', { combo: { key: 'strike',  conditions: [{ type: 'selfHpBelow', threshold: 0.5 }, { type: 'selfHpBelow', threshold: 0.25 }], effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('open', { combo: { key: 'strike',  conditions: [], effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (combatants: Combatant[], overrides: Partial<BattleState> = {}): BattleState => pinSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null,
  comboSlots: [], combatants, ...overrides
});

const stageRow = (s: BattleState, combatantIndex = s.activeIndex, cardIndex = 0) => {
  const action = computeValidActions(s, cards, 'team', combatantIndex)[cardIndex]!;
  return { available: action.availableRows.includes('stage'), reason: action.unavailableReasons.stage };
};

// --- selfHpBelow ---

test('selfHpBelow is unmet at exactly the threshold and above it', () => {
  for (const hp of [10, 11, 20]) {
    const s = state([combatant('mage', 0, { hp, hand: ['fireball'] }), combatant('foe', 1)]);
    assert.deepEqual(stageRow(s), { available: false, reason: 'condition_unmet' }, `hp ${hp}/20`);
  }
});

test('selfHpBelow is met just below the threshold', () => {
  const s = state([combatant('mage', 0, { hp: 9, hand: ['fireball'] }), combatant('foe', 1)]);
  assert.deepEqual(stageRow(s), { available: true, reason: undefined });
});

test('every listed condition must hold', () => {
  const between = state([combatant('mage', 0, { hp: 7, hand: ['desperate'] }), combatant('foe', 1)]);
  assert.deepEqual(stageRow(between), { available: false, reason: 'condition_unmet' });
  const below = state([combatant('mage', 0, { hp: 4, hand: ['desperate'] }), combatant('foe', 1)]);
  assert.deepEqual(stageRow(below), { available: true, reason: undefined });
});

test('an empty or absent condition list means no condition', () => {
  const s = state([combatant('mage', 0, { hand: ['open', 'ember'] }), combatant('foe', 1)]);
  assert.deepEqual(stageRow(s, 0, 0), { available: true, reason: undefined });
  assert.deepEqual(stageRow(s, 0, 1), { available: true, reason: undefined });
});

test('insufficient energy is reported before an unmet condition', () => {
  const s = state([combatant('mage', 0, { energy: 0, hand: ['fireball'] }), combatant('foe', 1)]);
  assert.equal(stageRow(s).reason, 'insufficient_resource');
});

test('the session rejects a condition-unmet stage without spending energy or moving the card', () => {
  const s = state([combatant('mage', 0, { hand: ['fireball', 'attack'] }), combatant('foe', 1)]);
  const session = new BattleSession(s, cards);
  const result = session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' });
  assert.equal(result.rejection, 'condition_unmet');
  assert.deepEqual(result.events, []);
  const mage = session.state.combatants[0]!;
  assert.equal(mage.energy, 3);
  assert.deepEqual(mage.hand, ['fireball', 'attack']);
  assert.deepEqual(mage.exhaust, []);
  assert.deepEqual(session.state.comboSlots, []);
});

test('resolve ignores a condition-unmet stage', () => {
  const s = state([combatant('mage', 0, { hand: ['fireball'] }), combatant('foe', 1)]);
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' }, cards);
  assert.deepEqual(result.state, s);
  assert.deepEqual(result.events, []);
});

test('taking damage below the threshold makes the card stageable on the next check', () => {
  // The foe hits the mage from 12 to 6 on the foe's turn; the mage's Fireball becomes stageable.
  const s = state([combatant('mage', 0, { hp: 12, hand: ['fireball'] }), combatant('foe', 1, { hand: ['attack'] })], { activeIndex: 1 });
  assert.equal(stageRow(s, 0).reason, 'condition_unmet');
  const hit = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 }, cards).state;
  assert.equal(hit.combatants[0]!.hp, 6);
  assert.deepEqual(stageRow(hit, 0), { available: true, reason: undefined });
});

test('an ally who does not meet their card’s condition cannot pair with a held slot', () => {
  const s = state([
    combatant('archer', 0),
    combatant('mage', 0, { hand: ['fireball'] }),
    combatant('foe', 1)
  ], { activeIndex: 1, comboSlots: [{ cardId: 'ember', ownerIndex: 0, key: 'strike', stagedTurn: 1 }] });
  assert.deepEqual(stageRow(s), { available: false, reason: 'condition_unmet' });
  const session = new BattleSession(s, cards);
  const result = session.submitIntent(1, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' });
  assert.equal(result.rejection, 'condition_unmet');
  assert.deepEqual(session.state.comboSlots[0], { cardId: 'ember', ownerIndex: 0, key: 'strike', stagedTurn: 1 });
  assert.equal(session.state.combatants[2]!.hp, 20);
});

test('an ally who meets their card’s condition pairs with a held slot', () => {
  const s = state([
    combatant('archer', 0),
    combatant('mage', 0, { hp: 5, hand: ['fireball'] }),
    combatant('foe', 1)
  ], { activeIndex: 1, comboSlots: [{ cardId: 'ember', ownerIndex: 0, key: 'strike', stagedTurn: 1 }] });
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' }, cards);
  assert.ok(result.events.some(e => e.type === 'ComboFired'));
});

test('the enemy policy never stages a card whose condition it does not meet, but may still play it normally', () => {
  const ai = (hp: number) => state([
    combatant('p', 0),
    combatant('ai', 1, { controller: 'ai', aiProfile: 'rules', hp, hand: ['fireball', 'attack'] })
  ], { activeIndex: 1 });
  assert.deepEqual(chooseEnemyIntent(ai(20), cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 }, 'a condition never gates a normal play');
  assert.deepEqual(chooseEnemyIntent(ai(9), cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' });
});

// --- didNotDefendLastTurn and defend tracking ---

const archerCards = new Map([
  ...cards,
  card('defend', { action: [{ kind: 'defend', amount: 5 }] }),
  card('bulwark', { action: [{ kind: 'shieldTeam', amount: 5 }] }),
  card('wait', { action: [{ kind: 'heal', amount: 0 }] }),
  card('sharpshot', { combo: { key: 'strike',  conditions: [{ type: 'didNotDefendLastTurn' }], effect: { kind: 'damage', amount: 6 }, expiresAfterTurn: 1 } })
]);

/**
 * An archer (0) and a foe (1) who only ever end their turn; the archer holds Sharpshot plus `hand`, and
 * draws a fresh Sharpshot each turn (its unplayed hand is discarded at turn end).
 */
const duel = (hand: string[]) => new BattleSession(state([
  combatant('archer', 0, { hand: ['sharpshot', ...hand], handDraw: 1, deck: ['sharpshot', 'sharpshot', 'sharpshot'] }),
  combatant('foe', 1, { hand: ['wait'] })
]), archerCards);

const sharpshotRow = (session: BattleSession) => {
  const action = computeValidActions(session.state, archerCards, 'team', 0)[0]!;
  return action.unavailableReasons.stage;
};

/** Ends the archer's turn and the foe's, returning to the archer's next turn. */
const roundTrip = (session: BattleSession) => {
  assert.equal(session.submitIntent(0, { kind: 'END_TURN' }).rejection, undefined);
  assert.equal(session.submitIntent(1, { kind: 'END_TURN' }).rejection, undefined);
  assert.equal(session.state.activeIndex, 0);
};

test('applying a defend effect marks the source as having defended this turn', () => {
  const session = duel(['defend']);
  session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 1, row: 'action' });
  assert.equal(session.state.combatants[0]!.defended, true);
  assert.equal(session.viewForSeat(0).combatants[0]!.defended, true);
});

test('shieldTeam does not count as defending', () => {
  const session = duel(['bulwark']);
  session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 1, row: 'action' });
  assert.equal(session.state.combatants[0]!.defended, false);
});

test('at the combatant’s own turn start, defended moves into defendedLastTurn and resets', () => {
  const session = duel(['defend']);
  session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 1, row: 'action' });
  session.submitIntent(0, { kind: 'END_TURN' });
  // Another combatant's turn start leaves the archer's flags alone.
  assert.deepEqual([session.state.combatants[0]!.defended, session.state.combatants[0]!.defendedLastTurn], [true, false]);
  session.submitIntent(1, { kind: 'END_TURN' });
  const archer = session.state.combatants[0]!;
  assert.deepEqual([archer.defended, archer.defendedLastTurn], [false, true]);
  assert.equal(session.viewForSeat(1).combatants[0]!.defendedLastTurn, true);
});

test('defending locks a didNotDefendLastTurn card for the next turn only', () => {
  const session = duel(['defend']);
  assert.equal(sharpshotRow(session), undefined);
  session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 1, row: 'action' });
  roundTrip(session);
  assert.equal(sharpshotRow(session), 'condition_unmet');
  assert.equal(session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' }).rejection, 'condition_unmet');
  roundTrip(session);
  assert.equal(sharpshotRow(session), undefined);
});

test('not defending leaves a didNotDefendLastTurn card stageable', () => {
  const session = duel(['bulwark']);
  session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 1, row: 'action' });
  roundTrip(session);
  assert.equal(sharpshotRow(session), undefined);
  assert.equal(session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' }).rejection, undefined);
});
