import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aimOf, resolve } from '../src/rules/index.js';
import type { BattleEvent, BattleState, CardDefinition, Combatant } from '../src/rules/types.js';
import { withSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];
const cards = new Map([
  card('backlash', { action: [{ kind: 'loseHp', amount: 4 }] }),
  card('blood_price', { action: [{ kind: 'loseHp', amount: 4 }, { kind: 'draw', amount: 1 }] }),
  card('finisher', { action: [{ kind: 'damage', amount: 6 }, { kind: 'loseHp', amount: 99 }, { kind: 'draw', amount: 1 }] }),
  card('ember', { colour: 'red', combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 9, maxEnergy: 9,
  block: 0, deck: ['x', 'y'], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (combatants: Combatant[], overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null, comboSlots: [], combatants, ...overrides
});

/** Plays `cardId` from the active combatant's hand in the action row. */
const play = (s: BattleState, cardId: string, targetIndex?: number) => {
  const hand = s.combatants[s.activeIndex]!.hand;
  assert.ok(hand.includes(cardId), `the active combatant must hold ${cardId}`);
  return resolve(s, { kind: 'PLAY_CARD', cardIndex: hand.indexOf(cardId), row: 'action', ...(targetIndex === undefined ? {} : { targetIndex }) }, cards);
};

const ofType = <T extends BattleEvent['type']>(events: BattleEvent[], type: T) =>
  events.filter((e): e is Extract<BattleEvent, { type: T }> => e.type === type);

// --- HP loss ---

test('HP loss takes exactly its amount off its own player, skipping block and every status', () => {
  const player = combatant('a', 0, {
    hand: ['backlash'], block: 5, expiringBlock: 5,
    statuses: { strength: { amount: 3, duration: 2 }, frail: { amount: 2, duration: 2 }, poison: { amount: 2, duration: 2 } }
  });
  const { state: after, events } = play(state([player, combatant('b', 1)]), 'backlash', 1);
  assert.deepEqual(ofType(events, 'DamageDealt'), [{ type: 'DamageDealt', sourceIndex: 0, targetIndex: 0, amount: 4, blocked: 0, cause: 'hpLoss' }]);
  assert.equal(after.combatants[0]!.hp, 16);
  assert.equal(after.combatants[0]!.block, 5, 'block is untouched');
  assert.equal(after.combatants[1]!.hp, 20, 'the enemy is untouched');
});

test('HP loss never aims a card', () => {
  assert.equal(aimOf([{ kind: 'loseHp', amount: 2 }]), undefined);
  assert.equal(aimOf([{ kind: 'loseHp', amount: 2 }, { kind: 'damage', amount: 6 }]), 'enemy');
});

// --- Stop rules ---

test('player dead: a card that kills its own player stops its remaining effects and ends the turn, while their team fights on', () => {
  const player = combatant('a', 0, { hand: ['blood_price', 'ember'], hp: 3 });
  const s = state([player, combatant('b', 1), combatant('c', 0)], {
    comboSlots: [{ cardId: 'ember', ownerIndex: 0, key: 'strike', stagedTurn: 1 }]
  });
  const { state: after, events } = play(s, 'blood_price');
  assert.deepEqual(events.map(e => e.type), ['CardPlayed', 'DamageDealt', 'ActorDied', 'ComboFizzled']);
  assert.equal(after.combatants[0]!.alive, false);
  assert.equal(after.combatants[0]!.hp, 0);
  assert.deepEqual(after.comboSlots, [], 'the dead player’s staged slot fizzles');
  assert.equal(after.phase, 'TURN_END');
  assert.equal(after.winnerTeam, null);

  const next = resolve(after, null, cards);
  assert.equal(next.state.activeIndex, 1, 'the turn passes to the next living combatant');
  assert.equal(next.state.phase, 'TURN_START');
  assert.deepEqual(next.state.combatants[0]!.hand, ['ember'], 'the dead player’s hand is not discarded');
  assert.equal(ofType(next.events, 'HandDiscarded').length, 0);
});

test('a self-kill by the last of a team hands the battle to the other team', () => {
  const player = combatant('a', 0, { hand: ['blood_price'], hp: 4 });
  const { state: after, events } = play(state([player, combatant('b', 1)]), 'blood_price');
  assert.deepEqual(events.map(e => e.type), ['CardPlayed', 'DamageDealt', 'ActorDied', 'BattleEnded']);
  assert.equal(after.phase, 'BATTLE_OVER');
  assert.equal(after.winnerTeam, 1);
});

test('battle decided: once the first effect ends the battle, the card fires none of its later effects and the win stands', () => {
  const player = combatant('a', 0, { hand: ['finisher'], hp: 5 });
  const { state: after, events } = play(state([player, combatant('b', 1, { hp: 6 })]), 'finisher', 1);
  assert.deepEqual(events.map(e => e.type), ['CardPlayed', 'DamageDealt', 'ActorDied', 'BattleEnded']);
  assert.equal(ofType(events, 'DamageDealt')[0]!.cause, 'damage');
  assert.equal(after.combatants[0]!.hp, 5, 'the later HP loss never fired');
  assert.equal(after.combatants[0]!.alive, true);
  assert.equal(after.winnerTeam, 0);
});
