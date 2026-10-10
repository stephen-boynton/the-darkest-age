import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from '../src/rules/index.js';
import type { BattleEvent, BattleState, CardDefinition, Combatant, ComboSlot } from '../src/rules/types.js';
import { combatantOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];

const cards = new Map([
  card('ember', { tags: ['melee'], combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('spark', { tags: ['melee'], action: [{ kind: 'damage', amount: 9 }], combo: { key: 'strike', effect: { kind: 'damage', amount: 3 }, expiresAfterTurn: 1 } }),
  card('blast', { tags: ['melee'], combo: { key: 'strike',  effect: { kind: 'damageAll', amount: 6 }, expiresAfterTurn: 1 } }),
  card('mend', { combo: { key: 'strike',  effect: { kind: 'heal', amount: 4 }, expiresAfterTurn: 1 } }),
  card('cinder', { tags: ['fire'], action: [{ kind: 'damage', amount: 9 }], combo: { key: 'strike', effect: { kind: 'damage', amount: 3 }, expiresAfterTurn: 1 } }),
  card('sweep', { tags: ['melee'], action: [{ kind: 'damageAll', amount: 5 }] })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

/**
 * a (0) holds a red slot with `held`; b (1, active) pairs with `pairing`; c (2), d (3) and e (4) are
 * enemies. `overrides` adjusts combatants by index.
 */
const pairing = (held: Partial<ComboSlot> & { cardId: string }, pairingCard: string, overrides: Record<number, Partial<Combatant>> = {}): BattleState => {
  const combatants = ['a', 'b', 'c', 'd', 'e'].map((id, i) => combatant(id, i < 2 ? 0 : 1, overrides[i]));
  combatants[1]!.hand = [pairingCard];
  return {
    phase: 'MAIN', turnNumber: 1, activeIndex: 1, rngState: 7, winnerTeam: null, combatants, initiative: combatantOrder(0, 1, 2, 3, 4),
    comboSlots: [{ ownerIndex: 0, key: 'strike', stagedTurn: 1, ...held }]
  };
};

const play = (s: BattleState, targetIndex?: number) =>
  resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', ...(targetIndex === undefined ? {} : { targetIndex }) }, cards);

const damage = (events: BattleEvent[]) => events.filter(e => e.type === 'DamageDealt').map(e => [e.sourceIndex, e.targetIndex, e.amount, e.blocked]);

test('pairing fires both combo effects: the held card from its owner at the held target, then the pairing card from the actor at the intent target', () => {
  const result = play(pairing({ cardId: 'ember', targetIndex: 4 }, 'spark'), 3);
  assert.deepEqual(result.events, [
    { type: 'CardPlayed', combatantIndex: 1, cardId: 'spark', row: 'stage', destination: 'exhaust' },
    { type: 'ComboFired', ownerIndex: 0, cardId: 'ember', pairedIndex: 1, pairedCardId: 'spark' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 4, amount: 8, blocked: 0, cause: 'damage' },
    { type: 'DamageDealt', sourceIndex: 1, targetIndex: 3, amount: 3, blocked: 0, cause: 'damage' }
  ]);
  assert.deepEqual(result.state.comboSlots, [], 'both slots clear');
  assert.deepEqual(result.state.combatants[1]!.exhaust, ['spark']);
});

test('pairing plays neither card’s action', () => {
  const result = play(pairing({ cardId: 'spark', targetIndex: 2 }, 'ember'), 2);
  assert.deepEqual(damage(result.events), [[0, 2, 3, 0], [1, 2, 8, 0]]);
});

test('each combo effect uses its own owner’s strength', () => {
  const result = play(pairing({ cardId: 'ember' }, 'spark', {
    0: { statuses: { strength: { amount: 2, duration: 3 } } },
    1: { statuses: { strength: { amount: 5, duration: 3 } } }
  }), 2);
  assert.deepEqual(damage(result.events), [[0, 2, 10, 0], [1, 2, 8, 0]]);
});

test('a fire combo version ignores its owner’s strength while a melee one adds it', () => {
  const result = play(pairing({ cardId: 'ember' }, 'cinder', {
    0: { statuses: { strength: { amount: 2, duration: 3 } } },
    1: { statuses: { strength: { amount: 5, duration: 3 } } }
  }), 2);
  assert.deepEqual(damage(result.events), [[0, 2, 10, 0], [1, 2, 3, 0]]);
});

test('a single-target combo effect whose target is dead or absent hits the first living enemy', () => {
  // The held slot's target (c) has died since staging; the pairing play names no target.
  const result = play(pairing({ cardId: 'ember', targetIndex: 2 }, 'spark', { 2: { alive: false, hp: 0 } }));
  assert.deepEqual(damage(result.events), [[0, 3, 8, 0], [1, 3, 3, 0]]);
});

test('a non-damage combo effect still resolves from its own owner', () => {
  const result = play(pairing({ cardId: 'mend' }, 'ember', { 0: { hp: 10 } }), 4);
  assert.equal(result.state.combatants[0]!.hp, 14);
  assert.deepEqual(damage(result.events), [[1, 4, 8, 0]]);
});

test('damageAll hits every living enemy through block, adding the source’s strength', () => {
  const result = play(pairing({ cardId: 'blast' }, 'ember', {
    0: { statuses: { strength: { amount: 1, duration: 3 } } },
    2: { block: 3 },
    3: { alive: false, hp: 0 }
  }), 4);
  assert.deepEqual(damage(result.events), [[0, 2, 4, 3], [0, 4, 7, 0], [1, 4, 8, 0]]);
  assert.equal(result.state.combatants[2]!.block, 0);
  assert.equal(result.state.combatants[2]!.hp, 16);
  assert.equal(result.state.combatants[4]!.hp, 5);
});

test('damageAll works as an action effect too', () => {
  const s = pairing({ cardId: 'ember' }, 'sweep');
  s.comboSlots = [];
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, cards);
  assert.deepEqual(damage(result.events), [[1, 2, 5, 0], [1, 3, 5, 0], [1, 4, 5, 0]]);
});

test('combo damage that kills the last enemy ends the battle in the same resolve, and later effects find no one', () => {
  const result = play(pairing({ cardId: 'blast' }, 'ember', { 2: { hp: 6 }, 3: { hp: 2 }, 4: { alive: false, hp: 0 } }), 2);
  assert.deepEqual(result.events.slice(1), [
    { type: 'ComboFired', ownerIndex: 0, cardId: 'blast', pairedIndex: 1, pairedCardId: 'ember' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 2, amount: 6, blocked: 0, cause: 'damage' },
    { type: 'ActorDied', combatantIndex: 2 },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 3, amount: 6, blocked: 0, cause: 'damage' },
    { type: 'ActorDied', combatantIndex: 3 },
    { type: 'BattleEnded', winnerTeam: 0 }
  ]);
  assert.equal(result.state.phase, 'BATTLE_OVER');
});
