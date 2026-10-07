import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseEnemyIntent, resolve } from '../src/rules/index.js';
import { computeValidActions } from '../src/rules/valid-actions.js';
import { BattleSession } from '../src/session/battle-session.js';
import { createContentCatalog } from '../src/content/catalog.js';
import { fixtureContent } from './content-fixture.js';
import type { BattleState, CardDefinition, Combatant } from '../src/rules/types.js';
import { withSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];
const cards = new Map([
  card('guard', { action: [{ kind: 'defendOther', amount: 5 }] }),
  card('riposte', { action: [{ kind: 'damage', amount: 3 }, { kind: 'defendOther', amount: 5 }] }),
  card('vow', { action: [{ kind: 'defendOther', amount: 6 }], combo: { key: 'strike', effect: { kind: 'defendOther', amount: 9 }, expiresAfterTurn: 0 } })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (combatants: Combatant[], overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null,
  comboSlots: [], combatants, ...overrides
});

/** Caster a, dead ally b, allies c and d, enemy e. */
const party = (hand: string[], casterOverrides: Partial<Combatant> = {}) => state([
  combatant('a', 0, { hand, ...casterOverrides }), combatant('b', 0, { alive: false }), combatant('c', 0), combatant('d', 0), combatant('e', 1)
]);

const playAction = (s: BattleState, targetIndex?: number) =>
  resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', ...(targetIndex === undefined ? {} : { targetIndex }) }, cards);

const blocks = (s: BattleState) => s.combatants.map(c => c.block);

test('defendOther gives block to the chosen ally only', () => {
  const result = playAction(party(['guard']), 3);
  assert.deepEqual(blocks(result.state), [0, 0, 0, 5, 0]);
  assert.deepEqual(result.events.filter(e => e.type === 'BlockGained'), [{ type: 'BlockGained', targetId: 'd', amount: 5 }]);
});

test('defendOther with no chosen ally lands on the first other living ally', () => {
  assert.deepEqual(blocks(playAction(party(['guard'])).state), [0, 0, 5, 0, 0]);
});

test('defendOther never lands on its source, a dead ally, or an enemy', () => {
  for (const target of [0, 1, 4]) assert.deepEqual(blocks(playAction(party(['guard']), target).state), [0, 0, 5, 0, 0]);
});

test('defendOther is scaled by the source\'s statuses, not the target\'s', () => {
  const s = party(['guard'], { statuses: { frail: { amount: 2, duration: 2 } } });
  s.combatants[3]!.statuses.frail = { amount: 4, duration: 2 };
  assert.deepEqual(blocks(playAction(s, 3).state), [0, 0, 0, 3, 0]);
});

test('defendOther does not mark the source as having defended', () => {
  assert.equal(playAction(party(['guard']), 2).state.combatants[0]!.defended, false);
});

test('defendOther with no other living ally does nothing but still plays', () => {
  const result = playAction(state([combatant('a', 0, { hand: ['guard'] }), combatant('e', 1)]));
  assert.deepEqual(blocks(result.state), [0, 0]);
  assert.deepEqual(result.state.combatants[0]!.hand, []);
});

test('a defendOther card targets living allies other than the actor', () => {
  assert.deepEqual(computeValidActions(party(['guard']), cards, 'team', 0)[0]!.targetIndices.action, [2, 3]);
});

test('a card with a damage and a defendOther effect targets enemies; its block lands on the first other ally', () => {
  const s = party(['riposte']);
  assert.deepEqual(computeValidActions(s, cards, 'team', 0)[0]!.targetIndices.action, [4]);
  const after = playAction(s, 4).state;
  assert.deepEqual(blocks(after), [0, 0, 5, 0, 0]);
  assert.equal(after.combatants[4]!.hp, 17);
});

test('the session accepts an ally target for a defendOther card and rejects the actor or a dead ally', () => {
  assert.equal(new BattleSession(party(['guard']), cards).submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 3 }).rejection, undefined);
  for (const target of [0, 1]) {
    assert.equal(new BattleSession(party(['guard']), cards).submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: target }).rejection, 'invalid_target');
  }
});

test('the session still rejects an ally target for a card that aims at enemies', () => {
  assert.equal(new BattleSession(party(['riposte']), cards).submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 }).rejection, 'invalid_target');
});

test('the AI aims a defendOther card at its first other living ally', () => {
  const s = state([combatant('p', 0), combatant('ai', 1, { controller: 'ai', hand: ['guard'] }), combatant('mate', 1, { controller: 'ai' })], { activeIndex: 1 });
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 });
});

test('a staged defendOther card keeps its ally target for its action when it expires unpaired', () => {
  const staged = resolve(party(['vow']), { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 3 }, cards).state;
  assert.equal(staged.comboSlots[0]!.targetIndex, 3);
  // Staged on turn 1 with expiresAfterTurn 0: the slot expires, and its action plays, as turn 2 begins.
  let s = staged;
  while (s.turnNumber < 2) s = resolve(s, s.phase === 'MAIN' ? { kind: 'END_TURN' } : null, cards).state;
  assert.deepEqual(s.comboSlots, []);
  assert.equal(s.combatants[3]!.block, 6);
  assert.equal(s.combatants[2]!.block, 0);
});

test('a combo\'s defendOther effect lands on the pairing play\'s chosen ally', () => {
  const s = party(['vow']);
  s.comboSlots = [{ cardId: 'vow', ownerIndex: 2, key: 'strike', stagedTurn: 1, targetIndex: 0 }];
  const after = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 3 }, cards).state;
  // The held card fires from c at a; the pairing card fires from a at d.
  assert.deepEqual(blocks(after), [9, 0, 0, 9, 0]);
});

test('the content catalog accepts a defendOther effect', () => {
  const catalog = createContentCatalog({ ...fixtureContent, cards: [...fixtureContent.cards, { id: 'guard', name: 'Guard', colour: 'blue', actionCost: 1, action: [{ kind: 'defendOther', amount: 5 }] }] });
  assert.deepEqual(catalog.cards.find(c => c.id === 'guard')?.action, [{ kind: 'defendOther', amount: 5 }]);
});
