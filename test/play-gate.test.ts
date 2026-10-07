import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playGate } from '../src/rules/index.js';
import { computeValidActions } from '../src/rules/valid-actions.js';
import { BattleSession } from '../src/session/battle-session.js';
import type { BattleState, CardDefinition, CardRow, Combatant, ComboScope, RejectReason } from '../src/rules/types.js';
import { withSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];

const cards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] }),
  card('guard', { action: [{ kind: 'defend', amount: 5 }] }),
  card('ember', { combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('pricey', { actionCost: 3, combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (combatants: Combatant[], overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null,
  comboSlots: [], combatants, ...overrides
});

/** The play gate's answer, the valid-actions reason, and the session's rejection for one hand card and row. */
function allSurfaces(s: BattleState, cardIndex: number, row: CardRow, scope: ComboScope = 'team'): { gate: RejectReason | undefined; valid: RejectReason | undefined; session: RejectReason | undefined } {
  const actor = s.combatants[s.activeIndex]!;
  const gate = playGate(s, actor, cards.get(actor.hand[cardIndex]!), row, scope);
  const valid = computeValidActions(s, cards, scope, s.activeIndex)[cardIndex]!.unavailableReasons[row];
  const session = new BattleSession(s, cards, { comboScope: scope }).submitIntent(s.activeIndex, { kind: 'PLAY_CARD', cardIndex, row }).rejection;
  return { gate, valid, session };
}

test('a playable card passes the play gate on every surface', () => {
  const s = state([combatant('a', 0, { hand: ['attack'] }), combatant('b', 1)]);
  assert.deepEqual(allSurfaces(s, 0, 'action'), { gate: undefined, valid: undefined, session: undefined });
});

test('a row the card does not define reports row_unavailable on every surface', () => {
  const s = state([combatant('a', 0, { hand: ['attack'] }), combatant('b', 1)]);
  assert.deepEqual(allSurfaces(s, 0, 'stage'), { gate: 'row_unavailable', valid: 'row_unavailable', session: 'row_unavailable' });
});

test('an unaffordable row reports insufficient_resource on every surface', () => {
  const s = state([combatant('a', 0, { hand: ['pricey'], energy: 2 }), combatant('b', 1)]);
  assert.deepEqual(allSurfaces(s, 0, 'stage'), { gate: 'insufficient_resource', valid: 'insufficient_resource', session: 'insufficient_resource' });
});

test('a pairing blocked by combo scope reports combo_blocked on every surface', () => {
  // An enemy holds a strike slot; under team scope the actor cannot pair with it.
  const s = state([combatant('a', 0, { hand: ['ember'] }), combatant('b', 1)], {
    comboSlots: [{ cardId: 'ember', ownerIndex: 1, key: 'strike', stagedTurn: 1 }]
  });
  assert.deepEqual(allSurfaces(s, 0, 'stage'), { gate: 'combo_blocked', valid: 'combo_blocked', session: 'combo_blocked' });
});

test('an unaffordable blocked pairing reports insufficient_resource before combo_blocked', () => {
  const s = state([combatant('a', 0, { hand: ['pricey'], energy: 2 }), combatant('b', 1)], {
    comboSlots: [{ cardId: 'ember', ownerIndex: 1, key: 'strike', stagedTurn: 1 }]
  });
  assert.equal(allSurfaces(s, 0, 'stage').gate, 'insufficient_resource');
});

test('an unknown card is row_unavailable at the gate', () => {
  const s = state([combatant('a', 0), combatant('b', 1)]);
  assert.equal(playGate(s, s.combatants[0]!, undefined, 'action', 'team'), 'row_unavailable');
});

test('a disarmed actor reports disarmed for damage cards on every surface, on both rows', () => {
  const disarmed = { disarm: { amount: 0, duration: 1 } };
  const s = state([combatant('a', 0, { hand: ['attack', 'ember'], statuses: disarmed }), combatant('b', 1)]);
  assert.deepEqual(allSurfaces(s, 0, 'action'), { gate: 'disarmed', valid: 'disarmed', session: 'disarmed' });
  assert.deepEqual(allSurfaces(s, 1, 'stage'), { gate: 'disarmed', valid: 'disarmed', session: 'disarmed' });
});

test('a disarmed actor can still play cards that deal no damage', () => {
  const s = state([combatant('a', 0, { hand: ['guard'], statuses: { disarm: { amount: 0, duration: 1 } } }), combatant('b', 1)]);
  assert.deepEqual(allSurfaces(s, 0, 'action'), { gate: undefined, valid: undefined, session: undefined });
});

test('disarmed is reported before insufficient_resource', () => {
  const s = state([combatant('a', 0, { hand: ['pricey'], energy: 0, statuses: { disarm: { amount: 0, duration: 1 } } }), combatant('b', 1)]);
  assert.equal(allSurfaces(s, 0, 'stage').gate, 'disarmed');
});
