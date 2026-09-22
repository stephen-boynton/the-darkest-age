import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from '../src/rules/index.js';
import type { BattleEvent, BattleState, CardDefinition, Combatant } from '../src/rules/types.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, synergyCost: 1, ...def
} as CardDefinition];
const cards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] }),
  card('defend', { action: [{ kind: 'defend', amount: 5 }] }),
  card('weak_hit', { action: [{ kind: 'damage', amount: 3 }] }),
  card('mend', { action: [{ kind: 'heal', amount: 3 }] }),
  card('poison_vial', { action: [{ kind: 'poison', amount: 3, duration: 2 }] }),
  card('buff', { action: [{ kind: 'strength', amount: 2, duration: 2 }] }),
  card('drain', { action: [{ kind: 'strength', amount: -50, duration: 1 }] }),
  card('hex', { action: [{ kind: 'frail', amount: 2, duration: 2 }] }),
  card('shield_team', { action: [{ kind: 'shieldTeam', amount: 4 }] })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', alive: true, hp: 20, maxHp: 20, energy: 9, maxEnergy: 9,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, ...overrides
});

const state = (overrides: Partial<BattleState> = {}): BattleState => ({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null, synergySlots: [null, null],
  combatants: [combatant('a', 0, { hand: ['attack'] }), combatant('b', 1, { hand: ['defend'] })], ...overrides
});

const play = (s: BattleState, actorIndex: number, cardId: string, targetIndex?: number) => {
  const hand = s.combatants[actorIndex]!.hand;
  assert.ok(hand.includes(cardId), `${actorIndex} must hold ${cardId}`);
  const intent = targetIndex === undefined
    ? { kind: 'PLAY_CARD' as const, cardIndex: hand.indexOf(cardId), row: 'action' as const }
    : { kind: 'PLAY_CARD' as const, cardIndex: hand.indexOf(cardId), row: 'action' as const, targetIndex };
  return resolve({ ...s, activeIndex: actorIndex }, intent, cards);
};

const find = (events: BattleEvent[], type: BattleEvent['type']) => events.filter(e => e.type === type);
const damageOf = (result: { events: BattleEvent[] }) => {
  const e = find(result.events, 'DamageDealt')[0] as Extract<BattleEvent, { type: 'DamageDealt' }> | undefined;
  assert.ok(e, 'expected a DamageDealt event');
  return e;
};

/** Runs a full round: everyone ends their turn and the next combatant's TURN_START resolves to MAIN. */
const round = (s: BattleState): BattleState => {
  for (let i = 0; i < s.combatants.length * 2; i++) {
    s = resolve(s, resolve(s, { kind: 'END_TURN' }, cards).state.phase === 'BATTLE_OVER' ? null : { kind: 'END_TURN' }, cards).state;
    s = resolve(s, null, cards).state;
    if (s.phase === 'BATTLE_OVER') return s;
  }
  return s;
};

// --- Poison ---

test('poison applied this turn does not tick until the victim next turn start', () => {
  const s = play(state({ combatants: [combatant('a', 0, { hand: ['poison_vial'] }), combatant('b', 1)] }), 0, 'poison_vial').state;
  assert.equal(s.combatants[1]!.hp, 20, 'no immediate tick');
  assert.deepEqual(s.combatants[1]!.statuses.poison, { amount: 3, duration: 2, activated: false });
});

test('poison ticks with its magnitude at the victim turn start, for exactly its duration, then expires', () => {
  // The victim already holds an activated poison from an earlier turn; the player acts first.
  let s = state({ combatants: [combatant('a', 0, { hand: ['defend'] }), combatant('b', 1, { hp: 40, maxHp: 40, statuses: { poison: { amount: 3, duration: 2, activated: true } } })] });
  s = round(s); // victim's turn start: first tick
  assert.equal(s.combatants[1]!.hp, 37);
  assert.equal(s.combatants[1]!.statuses.poison!.duration, 1);
  s = round(s); // victim's next turn start: second and final tick
  assert.equal(s.combatants[1]!.hp, 34);
  assert.equal(s.combatants[1]!.statuses.poison, undefined, 'poison expires after its final tick');
});

test('a poison tick can kill its victim and end the battle', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['defend'] }), combatant('b', 1, { hp: 3, statuses: { poison: { amount: 3, duration: 2, activated: true } } })] });
  const ended = resolve(resolve(s, { kind: 'END_TURN' }, cards).state, null, cards);
  assert.equal(ended.state.phase, 'BATTLE_OVER');
  assert.equal(ended.state.winnerTeam, 0);
  assert.deepEqual(find(ended.events, 'ActorDied').map(e => (e as { combatantIndex: number }).combatantIndex), [1]);
});

test('a poison tick bypasses block', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['defend'] }), combatant('b', 1, { hp: 20, block: 10, statuses: { poison: { amount: 3, duration: 2, activated: true } } })] });
  const result = resolve(resolve(s, { kind: 'END_TURN' }, cards).state, null, cards);
  assert.equal(result.state.combatants[1]!.hp, 17, 'tick hits HP directly');
  assert.equal(result.state.combatants[1]!.block, 10, 'block untouched');
});

// --- Block ---

test('block absorbs damage before HP and emits the hp loss and blocked amounts', () => {
  const result = play(state({ combatants: [combatant('a', 0, { hand: ['attack'] }), combatant('b', 1, { block: 5 })] }), 0, 'attack');
  const s = result.state;
  assert.equal(s.combatants[1]!.hp, 19);
  assert.equal(s.combatants[1]!.block, 0);
  const dmg = damageOf(result);
  assert.deepEqual({ amount: dmg.amount, blocked: dmg.blocked }, { amount: 1, blocked: 5 });
});

test('damage greater than block drains the block fully and the rest hits HP', () => {
  const result = play(state({ combatants: [combatant('a', 0, { hand: ['attack'] }), combatant('b', 1, { block: 2 })] }), 0, 'attack');
  const s = result.state;
  assert.equal(s.combatants[1]!.hp, 16, '20 hp, 6 damage, 2 blocked');
  assert.equal(s.combatants[1]!.block, 0);
  const dmg = damageOf(result);
  assert.deepEqual({ amount: dmg.amount, blocked: dmg.blocked }, { amount: 4, blocked: 2 });
});

// --- Strength and frail ---

test('strength adds to attack damage; frail subtracts from defend; results floor at zero', () => {
  const s = state({
    combatants: [
      combatant('a', 0, { hand: ['attack'], statuses: { strength: { amount: 2, duration: 2, activated: true } } }),
      combatant('b', 1, { hand: ['defend'], statuses: { frail: { amount: 10, duration: 2, activated: true } } })
    ]
  });
  // Attack 6 + strength 2 = 8.
  let after = play(s, 0, 'attack').state;
  assert.equal(after.combatants[1]!.hp, 12);
  // Frail 10 against defend 5 floors the defend gain at 0.
  after = play(after, 1, 'defend').state;
  assert.equal(after.combatants[1]!.block, 0);
});

test('strength can drive an attack to zero but never negative', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['weak_hit'], statuses: { strength: { amount: -3, duration: 2, activated: true } } }), combatant('b', 1)] });
  const result = play(s, 0, 'weak_hit');
  assert.equal(result.state.combatants[1]!.hp, 20, '3 - 3 floors at 0 damage');
  const dmg = damageOf(result);
  assert.deepEqual({ amount: dmg.amount, blocked: dmg.blocked }, { amount: 0, blocked: 0 });
});

test('a newly applied, unactivated strength modifies cards played the same turn', () => {
  let s = play(state({ combatants: [combatant('a', 0, { hand: ['buff', 'attack'] }), combatant('b', 1)] }), 0, 'buff').state;
  assert.deepEqual(s.combatants[0]!.statuses.strength, { amount: 2, duration: 2, activated: false });
  s = play(s, 0, 'attack').state;
  assert.equal(s.combatants[1]!.hp, 12, '6 base + 2 strength');
});

// --- Healing ---

test('healing respects maximum HP', () => {
  const s = play(state({ combatants: [combatant('a', 0, { hp: 19, hand: ['mend'] }), combatant('b', 1)] }), 0, 'mend').state;
  assert.equal(s.combatants[0]!.hp, 20, 'capped at maxHp, not 22');
});

// --- Team shielding ---

test('team shielding grants block to living allies other than the source', () => {
  const s = state({
    synergySlots: [null, null, null, null],
    combatants: [
      combatant('a', 0, { hand: ['shield_team'] }),
      combatant('b', 1),
      combatant('ally', 0),
      combatant('dead', 0, { alive: false })
    ]
  });
  const after = play(s, 0, 'shield_team').state;
  assert.equal(after.combatants[0]!.block, 0, 'source gains nothing');
  assert.equal(after.combatants[1]!.block, 0, 'enemies gain nothing');
  assert.equal(after.combatants[2]!.block, 4);
  assert.equal(after.combatants[3]!.block, 0, 'dead allies gain nothing');
});

// --- Clamping and lifecycle ---

test('status amounts clamp at ±99 when stacking', () => {
  // Pushing past the ceiling clamps at 99.
  const top = state({ combatants: [combatant('a', 0, { hand: ['buff'], statuses: { strength: { amount: 98, duration: 9, activated: true } } }), combatant('b', 1)] });
  let s = play(top, 0, 'buff').state;
  assert.equal(s.combatants[0]!.statuses.strength!.amount, 99);

  // Pushing past the floor clamps at -99.
  const bottom = state({ combatants: [combatant('a', 0, { hand: ['drain'], statuses: { strength: { amount: -60, duration: 9, activated: true } } }), combatant('b', 1)] });
  s = play(bottom, 0, 'drain').state;
  assert.equal(s.combatants[0]!.statuses.strength!.amount, -99);
});

test('statuses decrement at their owner turn start and are removed when exhausted', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['attack'] }), combatant('b', 1, { statuses: { strength: { amount: 2, duration: 1, activated: true } } })] });
  const after = round(s); // b's turn start decrements duration 1 to 0 -> removed
  assert.equal(after.combatants[1]!.statuses.strength, undefined, 'duration 1 expires at the owner next turn start');
});