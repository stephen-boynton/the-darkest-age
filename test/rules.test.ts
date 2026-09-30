import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextRandom, shuffle } from '../src/rules/index.js';
import { BattleSession } from '../src/session/index.js';
import { fixtureCatalog } from './content-fixture.js';
import type { BattleState } from '../src/rules/types.js';
import { combatantOrder } from './initiative-fixture.js';

const cardMap = new Map(fixtureCatalog.cards.map(card => [card.id, card]));
const state: BattleState = {
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 1, winnerTeam: null, synergySlots: [null, null], initiative: combatantOrder(0, 1),
  combatants: [
    { id: 'a', name: 'A', team: 0, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3, block: 0, deck: [], hand: ['attack'], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0 },
    { id: 'b', name: 'B', team: 1, controller: 'ai', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3, block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0 }
  ]
};
test('seeded RNG and shuffle are repeatable', () => { assert.deepEqual(shuffle(['a', 'b', 'c'], 4), shuffle(['a', 'b', 'c'], 4)); assert.equal(nextRandom(1).value, nextRandom(1).value); });
test('session rejects invalid card without mutating state', () => { const session = new BattleSession(state, cardMap); const before = session.state; assert.equal(session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 9, row: 'action' }).rejection, 'invalid_card_index'); assert.deepEqual(session.state, before); });
test('resolve is immutable at its seam', () => { const session = new BattleSession(state, cardMap); session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }); assert.deepEqual(state.combatants[0]!.hand, ['attack']); });
