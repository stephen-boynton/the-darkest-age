import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DIE_SIDES, aimOf, computeValidActions, hitChance, isValidHitsOn, resolve, resolveForcedRoll, rollOf } from '../src/rules/index.js';
import type { BattleEvent, BattleState, CardDefinition, Combatant, Effect, RollEffect } from '../src/rules/types.js';
import { withSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];
const cards = new Map([
  // d6, hits on 4+: Deal 12, or lose 3 HP on a miss.
  card('reckless', { action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 12 }], failure: [{ kind: 'loseHp', amount: 3 }] }] }),
  // d6, hits on 4+: Deal 20, then draw 1 (all-or-nothing).
  card('wild', { action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 20 }, { kind: 'draw', amount: 1 }] }] }),
  // Draw 1, then d6, hits on 4+: Block 5.
  card('scry', { action: [{ kind: 'draw', amount: 1 }, { kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'defend', amount: 5 }] }] }),
  // Kill first, then roll: the roll never happens once the battle is decided.
  card('finisher', { action: [{ kind: 'damage', amount: 30 }, { kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'defend', amount: 5 }] }] }),
  // d6, hits on 4+: Block 5; a miss backfires for 10, then (never, once dead) Block 5.
  card('doom', { action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'defend', amount: 5 }], failure: [{ kind: 'loseHp', amount: 10 }, { kind: 'defend', amount: 5 }] }, { kind: 'defend', amount: 1 }] }),
  // Block 3, then d4, hits on 3+: Block 4 (all-or-nothing).
  card('gambit', { action: [{ kind: 'defend', amount: 3 }, { kind: 'roll', sides: 4, hitsOn: 3, success: [{ kind: 'defend', amount: 4 }] }] })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: ['x', 'y'], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (combatants: Combatant[], overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 1, winnerTeam: null, comboSlots: [], combatants, ...overrides
});

/** Plays `cardId` from the active combatant's hand in the action row. */
const play = (s: BattleState, cardId: string, targetIndex?: number) => {
  const hand = s.combatants[s.activeIndex]!.hand;
  return resolve(s, { kind: 'PLAY_CARD', cardIndex: hand.indexOf(cardId), row: 'action', ...(targetIndex === undefined ? {} : { targetIndex }) }, cards);
};

const ofType = <T extends BattleEvent['type']>(events: BattleEvent[], type: T) =>
  events.filter((e): e is Extract<BattleEvent, { type: T }> => e.type === type);

// Seed 1's first step rolls a 4 on a d6 (then state 2693097702); seed 7's rolls a 1 (then state 50274000).

test('a hit announces the die after CardPlayed and fires the success branch at the chosen target', () => {
  const { state: after, events } = play(state([combatant('a', 0, { hand: ['reckless'] }), combatant('b', 1)], { rngState: 1 }), 'reckless', 1);
  assert.deepEqual(events.map(e => e.type), ['CardPlayed', 'DieRolled', 'DamageDealt']);
  assert.deepEqual(ofType(events, 'DieRolled'), [{ type: 'DieRolled', combatantIndex: 0, cardId: 'reckless', sides: 6, hitsOn: 4, value: 4, success: true }]);
  assert.equal(after.combatants[1]!.hp, 8);
  assert.equal(after.combatants[0]!.hp, 20, 'the failure branch never fired');
  assert.equal(after.rngState, 2693097702, 'the roll took one rng step');
  assert.equal(after.combatants[0]!.energy, 2);
});

test('a miss fires the failure branch, and energy is spent whatever the result', () => {
  const { state: after, events } = play(state([combatant('a', 0, { hand: ['reckless'] }), combatant('b', 1)], { rngState: 7 }), 'reckless', 1);
  assert.deepEqual(events.map(e => e.type), ['CardPlayed', 'DieRolled', 'DamageDealt']);
  assert.deepEqual(ofType(events, 'DieRolled')[0], { type: 'DieRolled', combatantIndex: 0, cardId: 'reckless', sides: 6, hitsOn: 4, value: 1, success: false });
  assert.deepEqual(ofType(events, 'DamageDealt'), [{ type: 'DamageDealt', sourceIndex: 0, targetIndex: 0, amount: 3, blocked: 0, cause: 'hpLoss' }]);
  assert.equal(after.combatants[1]!.hp, 20);
  assert.equal(after.combatants[0]!.energy, 2);
  assert.equal(after.rngState, 50274000, 'a miss takes one rng step too');
});

test('an all-or-nothing miss fires nothing after the roll', () => {
  const { state: after, events } = play(state([combatant('a', 0, { hand: ['wild'] }), combatant('b', 1)], { rngState: 7 }), 'wild', 1);
  assert.deepEqual(events.map(e => e.type), ['CardPlayed', 'DieRolled']);
  assert.equal(after.combatants[1]!.hp, 20);
  assert.deepEqual(after.combatants[0]!.hand, []);
});

test('unconditional effects and the roll fire strictly in list order', () => {
  const { events } = play(state([combatant('a', 0, { hand: ['gambit'] }), combatant('b', 1)], { rngState: 1 }), 'gambit');
  assert.deepEqual(events.map(e => e.type), ['CardPlayed', 'BlockGained', 'DieRolled', 'BlockGained']);
  assert.deepEqual(ofType(events, 'BlockGained').map(e => e.amount), [3, 4]);
  // Seed 1 rolls a 3 on a d4: 3+ hits.
  assert.equal(ofType(events, 'DieRolled')[0]!.value, 3);
});

test('the roll takes its rng step after an earlier draw has reshuffled', () => {
  // An empty deck: the Draw reshuffles the discard pile (x, y, z and the played scry) from seed 1 first, so the
  // roll steps from the chain after it.
  const player = combatant('a', 0, { hand: ['scry'], deck: [], discard: ['x', 'y', 'z'] });
  const { state: after, events } = play(state([player, combatant('b', 1)], { rngState: 1 }), 'scry');
  assert.deepEqual(events.map(e => e.type), ['CardPlayed', 'CardsDrawn', 'DieRolled', 'BlockGained']);
  // Four cards shuffle in three steps from seed 1 (→ 2693097702 → 2847521522 → 774993908); the roll's step is the
  // fourth (value 0.943, a 6), where rolling from seed 1 itself would have shown a 4.
  assert.equal(ofType(events, 'DieRolled')[0]!.value, 6);
  assert.equal(after.rngState, 4050003011);
});

test('a draw in a branch draws normally', () => {
  const player = combatant('a', 0, { hand: ['wild'], deck: ['x', 'y'] });
  const { state: after, events } = play(state([player, combatant('b', 1, { hp: 30 })], { rngState: 1 }), 'wild', 1);
  assert.deepEqual(events.map(e => e.type), ['CardPlayed', 'DieRolled', 'DamageDealt', 'CardsDrawn']);
  assert.deepEqual(after.combatants[0]!.hand, ['y']);
});

test('once the battle is decided the roll never happens', () => {
  const { state: after, events } = play(state([combatant('a', 0, { hand: ['finisher'] }), combatant('b', 1)], { rngState: 1 }), 'finisher', 1);
  assert.deepEqual(events.map(e => e.type), ['CardPlayed', 'DamageDealt', 'ActorDied', 'BattleEnded']);
  assert.equal(after.rngState, 1, 'no rng step was taken');
});

test('a backfire that kills its player stops the branch and the rest of the card', () => {
  const player = combatant('a', 0, { hand: ['doom'], hp: 10 });
  const { state: after, events } = play(state([player, combatant('b', 1), combatant('c', 0)], { rngState: 7 }), 'doom');
  assert.deepEqual(events.map(e => e.type), ['CardPlayed', 'DieRolled', 'DamageDealt', 'ActorDied']);
  assert.equal(after.phase, 'TURN_END');
});

test('a branch whose chosen target has died fizzles its single-target effects, and the roll still happens', () => {
  // Only reachable by the enemy dying before the branch fires; a hand-built state with a dead chosen target stands in.
  const s = state([combatant('a', 0, { hand: ['reckless'] }), combatant('b', 1, { alive: false, hp: 0 }), combatant('c', 1)], { rngState: 1 });
  const { state: after, events } = play(s, 'reckless', 1);
  assert.deepEqual(events.map(e => e.type), ['CardPlayed', 'DieRolled']);
  assert.equal(ofType(events, 'DieRolled')[0]!.success, true);
  assert.equal(after.combatants[2]!.hp, 20, 'the hit is not redirected');
});

// --- Forced outcomes (the Turn planner's seam) ---

test('a forced hit fires the success branch, shows the Hit number and still takes one rng step', () => {
  const s = state([combatant('a', 0, { hand: ['reckless'] }), combatant('b', 1)], { rngState: 7 });
  const { state: after, events } = resolveForcedRoll(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }, cards, 'success');
  assert.deepEqual(events.map(e => e.type), ['CardPlayed', 'DieRolled', 'DamageDealt']);
  assert.deepEqual(ofType(events, 'DieRolled')[0], { type: 'DieRolled', combatantIndex: 0, cardId: 'reckless', sides: 6, hitsOn: 4, value: 4, success: true });
  assert.equal(after.combatants[1]!.hp, 8);
  assert.equal(after.rngState, 50274000);
});

test('a forced miss fires the failure branch and shows a 1, leaving the same rng and deck state as a forced hit', () => {
  const s = state([combatant('a', 0, { hand: ['reckless'] }), combatant('b', 1)], { rngState: 1 });
  const intent = { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 } as const;
  const miss = resolveForcedRoll(s, intent, cards, 'failure');
  const hit = resolveForcedRoll(s, intent, cards, 'success');
  assert.deepEqual(ofType(miss.events, 'DieRolled')[0], { type: 'DieRolled', combatantIndex: 0, cardId: 'reckless', sides: 6, hitsOn: 4, value: 1, success: false });
  assert.equal(miss.state.combatants[0]!.hp, 17);
  assert.equal(miss.state.rngState, 2693097702);
  assert.equal(hit.state.rngState, miss.state.rngState);
  assert.deepEqual(hit.state.combatants[0]!.deck, miss.state.combatants[0]!.deck);
});

test('a forced outcome leaves plays without a Roll exactly as resolve plays them', () => {
  const s = state([combatant('a', 0, { hand: ['gambit', 'reckless'] }), combatant('b', 1)], { rngState: 1 });
  assert.deepEqual(resolveForcedRoll(s, { kind: 'END_TURN' }, cards, 'failure'), resolve(s, { kind: 'END_TURN' }, cards));
  assert.equal(rollOf(cards.get('reckless')!)?.sides, 6);
  assert.equal(rollOf({ id: 'plain', name: 'plain', colour: 'red', actionCost: 1, action: [{ kind: 'damage', amount: 6 }] }), undefined);
});

// --- Aim ---

test('aim looks through both branches alongside the unconditional effects', () => {
  const roll = (success: Effect[], failure?: Effect[]): RollEffect => ({ kind: 'roll', sides: 6, hitsOn: 4, success, ...(failure ? { failure } : {}) });
  assert.equal(aimOf([roll([{ kind: 'defend', amount: 3 }], [{ kind: 'damage', amount: 2 }])]), 'enemy', 'a failure branch aims');
  assert.equal(aimOf([roll([{ kind: 'defendOther', amount: 3 }])]), 'ally');
  assert.equal(aimOf([{ kind: 'defendOther', amount: 3 }, roll([{ kind: 'poison', amount: 2, duration: 2 }])]), 'enemy', 'enemy beats ally');
  assert.equal(aimOf([roll([{ kind: 'defend', amount: 3 }], [{ kind: 'loseHp', amount: 3 }])]), undefined);
  const actions = computeValidActions(state([combatant('a', 0, { hand: ['reckless'] }), combatant('b', 1), combatant('c', 1)]), cards, 'team', 0);
  assert.deepEqual(actions[0]!.targetIndices.action, [1, 2]);
});

// --- The die itself ---

test('across many seeds, one die hits close to its stated odds', () => {
  const rolled = (seed: number) => ofType(play(state([combatant('a', 0, { hand: ['reckless'] }), combatant('b', 1)], { rngState: seed }), 'reckless', 1).events, 'DieRolled')[0]!;
  const rolls = Array.from({ length: 4000 }, (_, i) => rolled(i * 7919 + 1));
  const hitRate = rolls.filter(roll => roll.success).length / rolls.length;
  assert.ok(Math.abs(hitRate - 0.5) < 0.03, `d6 4+ should hit about 50% of the time, hit ${hitRate}`);
  const faces = new Set(rolls.map(roll => roll.value));
  assert.deepEqual([...faces].sort(), [1, 2, 3, 4, 5, 6], 'every face comes up');
});

test('the stated odds are the share of faces at or above the Hit number', () => {
  assert.equal(hitChance(6, 4), 0.5);
  assert.equal(hitChance(20, 20), 0.05);
  assert.equal(hitChance(4, 2), 0.75);
  assert.deepEqual(DIE_SIDES, [4, 6, 8, 10, 12, 20]);
  assert.equal(isValidHitsOn(6, 6), true);
  assert.equal(isValidHitsOn(6, 7), false);
  assert.equal(isValidHitsOn(6, 1), false);
  assert.equal(isValidHitsOn(6, 3.5), false);
});
