import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from '../src/rules/index.js';
import { BattleSession } from '../src/session/battle-session.js';
import type { BattleState, CardDefinition } from '../src/rules/types.js';
import { withSeatOrder } from './initiative-fixture.js';
import { combatantOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, synergyCost: 1, ...def
} as CardDefinition];
const cards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] }),
  card('venom', { action: [{ kind: 'poison', amount: 2, duration: 3 }] }),
  card('shield', { action: [{ kind: 'shieldTeam', amount: 4 }] }),
  card('heavy', { action: [{ kind: 'damage', amount: 25 }] })
]);

const combatant = (id: string, team: number, overrides: Partial<BattleState['combatants'][number]> = {}): BattleState['combatants'][number] => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (combatants: BattleState['combatants'], overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null,
  synergySlots: combatants.map(() => null), combatants, ...overrides
});

const play = (s: BattleState, cardIndex = 0, targetIndex?: number) =>
  resolve(s, targetIndex === undefined
    ? { kind: 'PLAY_CARD', cardIndex, row: 'action' }
    : { kind: 'PLAY_CARD', cardIndex, row: 'action', targetIndex }, cards);

// --- Omitted targets ---

test('an omitted damage target selects the first living enemy', () => {
  const s = state([combatant('a', 0, { hand: ['attack'] }), combatant('b', 1), combatant('c', 1)]);
  const result = play(s);
  assert.equal(result.state.combatants[1]!.hp, 14);
  assert.equal(result.state.combatants[2]!.hp, 20);
  assert.deepEqual(result.events, [
    { type: 'CardPlayed', combatantIndex: 0, cardId: 'attack', row: 'action', destination: 'discard' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 1, amount: 6, blocked: 0, cause: 'damage' }
  ]);
});

test('an omitted damage target skips dead enemies', () => {
  const s = state([combatant('a', 0, { hand: ['attack'] }), combatant('b', 1, { alive: false }), combatant('c', 1)]);
  const result = play(s);
  assert.equal(result.state.combatants[2]!.hp, 14);
  assert.deepEqual(result.events.filter(e => e.type === 'DamageDealt'), [{ type: 'DamageDealt', sourceIndex: 0, targetIndex: 2, amount: 6, blocked: 0, cause: 'damage' }]);
});

test('an omitted poison target selects the first living enemy', () => {
  const s = state([combatant('a', 0, { hand: ['venom'] }), combatant('b', 1), combatant('c', 1)]);
  const result = play(s);
  assert.deepEqual(result.state.combatants[1]!.statuses.poison, { amount: 2, duration: 3 });
  assert.deepEqual(result.state.combatants[2]!.statuses, {});
});

test('a multi-hit card still plays after its last living enemy dies mid-effect', () => {
  const flurry: [string, CardDefinition] = card('flurry', { action: [{ kind: 'damage', amount: 25 }, { kind: 'damage', amount: 25 }] });
  const local = new Map(cards); local.set(...flurry);
  const s = state([combatant('a', 0, { hand: ['flurry'] }), combatant('b', 1, { hp: 10 })]);
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, local);
  // The card still left the hand and consumed energy...
  assert.deepEqual(result.state.combatants[0]!.hand, []);
  assert.equal(result.state.combatants[0]!.energy, 2);
  // ...but only one hit landed; the second had no living enemy.
  assert.deepEqual(result.events.filter(e => e.type === 'DamageDealt'), [
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 1, amount: 25, blocked: 0, cause: 'damage' }
  ]);
  assert.equal(result.state.phase, 'BATTLE_OVER');
  assert.equal(result.state.winnerTeam, 0);
});

// --- Explicit targets ---

test('an explicit living enemy target is respected', () => {
  const s = state([combatant('a', 0, { hand: ['attack'] }), combatant('b', 1), combatant('c', 1)]);
  const result = play(s, 0, 2);
  assert.equal(result.state.combatants[1]!.hp, 20);
  assert.equal(result.state.combatants[2]!.hp, 14);
});

test('an explicit dead target is rejected as a no-op', () => {
  const s = state([combatant('a', 0, { hand: ['attack'] }), combatant('b', 1, { alive: false }), combatant('c', 1)]);
  const result = play(s, 0, 1);
  assert.equal(result.state.combatants[1]!.hp, 20);
  assert.equal(result.state.combatants[2]!.hp, 20);
  assert.deepEqual(result.events.filter(e => e.type === 'DamageDealt'), []);
});

test('an explicit allied target is rejected as a no-op', () => {
  const s = state([combatant('a', 0, { hand: ['attack'] }), combatant('b', 0), combatant('c', 1)]);
  const result = play(s, 0, 1);
  assert.equal(result.state.combatants[1]!.hp, 20);
  assert.deepEqual(result.events.filter(e => e.type === 'DamageDealt'), []);
});

// --- Ally effects ---

test('shieldTeam hits every living ally, including the source', () => {
  const s = state([combatant('a', 0, { hand: ['shield'] }), combatant('b', 0, { alive: false }), combatant('c', 0), combatant('d', 1)]);
  const result = play(s);
  assert.equal(result.state.combatants[0]!.block, 4);
  assert.equal(result.state.combatants[2]!.block, 4);
  assert.equal(result.state.combatants[3]!.block, 0);
});

// --- Death ---

test('a combatant killed by damage transitions to dead exactly once and emits ActorDied', () => {
  const s = state([combatant('a', 0, { hand: ['heavy'] }), combatant('b', 1, { hp: 10 })]);
  const result = play(s);
  const b = result.state.combatants[1]!;
  assert.equal(b.alive, false);
  assert.deepEqual(result.events.filter(e => e.type === 'ActorDied'), [{ type: 'ActorDied', combatantIndex: 1 }]);
  // A follow-up attack cannot target or re-kill the dead combatant.
  const again = play(result.state);
  assert.deepEqual(again.events.filter(e => e.type === 'ActorDied'), []);
  assert.deepEqual(again.events.filter(e => e.type === 'DamageDealt'), []);
});

test('a dead combatant is skipped when advancing the turn', () => {
  const s = state([combatant('a', 0, { alive: false }), combatant('b', 0), combatant('c', 1)], { phase: 'TURN_END', activeIndex: 0 });
  const advanced = resolve(s, null, cards);
  assert.equal(advanced.state.activeIndex, 1);
  assert.equal(advanced.state.turnNumber, 1);
});

// --- Battle completion ---

test('killing the last living member of a team ends the battle with the surviving team as winner', () => {
  const s = state([combatant('a', 0, { hand: ['heavy'] }), combatant('b', 1, { hp: 10, alive: true }), combatant('c', 1, { alive: false })]);
  const result = play(s);
  assert.equal(result.state.phase, 'BATTLE_OVER');
  assert.equal(result.state.winnerTeam, 0);
  assert.deepEqual(result.events.filter(e => e.type === 'BattleEnded'), [{ type: 'BattleEnded', winnerTeam: 0 }]);
});

test('simultaneous team elimination produces a no-winner BattleEnded', () => {
  const s = state([combatant('a', 0, { alive: false }), combatant('b', 1, { alive: false })]);
  const result = play(s); // any resolve with no living teams
  assert.equal(result.state.phase, 'BATTLE_OVER');
  assert.equal(result.state.winnerTeam, -1);
  assert.deepEqual(result.events, [{ type: 'BattleEnded', winnerTeam: -1 }]);
});

test('a resolve on a battle already over emits nothing', () => {
  const s = state([combatant('a', 0, { alive: true }), combatant('b', 1, { alive: false })], { phase: 'BATTLE_OVER', winnerTeam: 0 });
  const result = play(s);
  assert.deepEqual(result.events, []);
});

// --- Session-level integration ---

const sessionCards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] })
]);

function sessionState(): BattleState {
  return {
    phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null,
    synergySlots: [null, null, null],
    combatants: [
      combatant('a', 0, { hand: ['attack'], energy: 3 }),
      combatant('b', 1),
      combatant('c', 1, { alive: false })
    ],
    initiative: combatantOrder(0, 1)
  };
}

test('session validation rejects dead and allied targets', () => {
  const session = new BattleSession(sessionState(), sessionCards);
  assert.equal(session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 }).rejection, 'invalid_target');
  const session2 = new BattleSession(sessionState(), sessionCards);
  assert.equal(session2.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 }).rejection, 'invalid_target');
});

test('getValidActions reports living enemies as targetIndices', () => {
  const session = new BattleSession(sessionState(), sessionCards);
  const actions = session.getValidActions(0);
  assert.deepEqual(actions[0]!.targetIndices, [1]);
});

test('a session-ending kill flows BattleEnded through submitIntent', () => {
  const s = sessionState();
  s.combatants[1]!.hp = 5;
  const session = new BattleSession(s, sessionCards);
  const { events } = session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 });
  assert.deepEqual(events.filter(e => e.type === 'BattleEnded'), [{ type: 'BattleEnded', winnerTeam: 0 }]);
  assert.equal(session.state.phase, 'BATTLE_OVER');
  assert.equal(session.state.winnerTeam, 0);
  // Post-battle intents are rejected.
  assert.equal(session.submitIntent(0, { kind: 'END_TURN' }).rejection, 'battle_over');
});