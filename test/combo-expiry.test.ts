import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from '../src/rules/index.js';
import { computeValidActions } from '../src/rules/valid-actions.js';
import { BattleSession } from '../src/session/battle-session.js';
import type { BattleEvent, BattleState, CardDefinition, Combatant, ComboSlot } from '../src/rules/types.js';
import { pinSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];

const cards = new Map([
  card('flare', { tags: ['melee'], action: [{ kind: 'damage', amount: 5 }], combo: { key: 'strike', effect: { kind: 'heal', amount: 3 }, expiresAfterTurn: 1 } }),
  card('volley', { tags: ['melee'], action: [{ kind: 'damage', amount: 2 }, { kind: 'damage', amount: 3 }], combo: { key: 'strike', effect: { kind: 'heal', amount: 3 }, expiresAfterTurn: 1 } }),
  card('bare', { action: [], combo: { key: 'strike',  effect: { kind: 'heal', amount: 3 }, expiresAfterTurn: 1 } }),
  card('ember', { tags: ['melee'], combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('wait', { action: [{ kind: 'heal', amount: 0 }] })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: ['wait'], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const slot = (ownerIndex: number, cardId: string, extra: Partial<ComboSlot> = {}): ComboSlot => ({
  cardId, ownerIndex, key: 'strike', stagedTurn: 1, ...extra
});

/**
 * a and b (team 0) against c and d (team 1), on turn 2 with d active: ending d's turn wraps to turn 3,
 * where a slot staged on turn 1 with a 1-turn expiry runs out.
 */
const lastTurnOfRound = (slots: ComboSlot[], overrides: Record<number, Partial<Combatant>> = {}): BattleState => pinSeatOrder({
  phase: 'MAIN', turnNumber: 2, activeIndex: 3, rngState: 7, winnerTeam: null,
  combatants: ['a', 'b', 'c', 'd'].map((id, i) => combatant(id, i < 2 ? 0 : 1, overrides[i])),
  comboSlots: slots
});

/** Ends the active turn and advances through TURN_END and TURN_START into the next MAIN phase. */
const endAndAdvance = (s: BattleState): { state: BattleState; events: BattleEvent[] } => {
  const ended = resolve(s, { kind: 'END_TURN' }, cards);
  const started = resolve(ended.state, null, cards);
  const main = resolve(started.state, null, cards);
  return { state: main.state, events: [...ended.events, ...started.events, ...main.events] };
};

const damage = (events: BattleEvent[]) => events.filter(e => e.type === 'DamageDealt');

// --- Staging target ---

test('staging stores the intent’s target when it names a living enemy', () => {
  const s = lastTurnOfRound([]);
  s.activeIndex = 0; s.combatants[0]!.hand = ['flare'];
  const staged = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 3 }, cards).state;
  assert.deepEqual(staged.comboSlots[0], { cardId: 'flare', ownerIndex: 0, key: 'strike', stagedTurn: 2, targetIndex: 3 });
});

test('staging without a living enemy target stores no target', () => {
  for (const targetIndex of [undefined, 1, 2]) {
    const s = lastTurnOfRound([], { 2: { alive: false, hp: 0 } });
    s.activeIndex = 0; s.combatants[0]!.hand = ['flare'];
    const staged = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', ...(targetIndex === undefined ? {} : { targetIndex }) }, cards).state;
    assert.deepEqual(staged.comboSlots[0], { cardId: 'flare', ownerIndex: 0, key: 'strike', stagedTurn: 2 }, `target ${targetIndex}`);
  }
});

test('the stage row targets living enemies when the card’s action or combo effect targets enemies', () => {
  const s = lastTurnOfRound([], { 2: { alive: false, hp: 0 } });
  s.activeIndex = 0; s.combatants[0]!.hand = ['flare', 'bare', 'ember'];
  const actions = computeValidActions(s, cards, 'team', 0);
  assert.deepEqual(actions.map(a => a.targetIndices.stage), [[3], [], [3]]);
});

test('the session accepts a staging target and rejects one that is not a living enemy', () => {
  const s = lastTurnOfRound([]);
  s.activeIndex = 0; s.combatants[0]!.hand = ['flare', 'flare'];
  const session = new BattleSession(s, cards);
  assert.equal(session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 1 }).rejection, 'invalid_target');
  assert.equal(session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 2 }).rejection, undefined);
  assert.equal(session.state.comboSlots[0]!.targetIndex, 2);
});

// --- Unpaired expiry plays the card’s action ---

test('an unpaired slot that expires plays its action from the owner at the stored target', () => {
  const result = endAndAdvance(lastTurnOfRound([slot(0, 'flare', { targetIndex: 3 })],
    { 0: { exhaust: ['flare'], statuses: { strength: { amount: 2, duration: 5 } } } }));
  assert.deepEqual(result.events.slice(0, 5), [
    { type: 'HandDiscarded', combatantIndex: 3, cardIds: ['wait'] },
    { type: 'ComboExpired', ownerIndex: 0, cardId: 'flare' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 3, amount: 7, blocked: 0, cause: 'damage' },
    { type: 'InitiativeRolled', turnNumber: 3, order: result.state.initiative },
    { type: 'TurnStarted', turnNumber: 3, activeIndex: 0 }
  ]);
  assert.equal(result.state.combatants[3]!.hp, 13);
  assert.equal(result.state.comboSlots.length, 0);
  assert.deepEqual(result.state.combatants[0]!.exhaust, ['flare'], 'the card stays exhausted');
});

test('every action effect lands on the stored target', () => {
  const result = endAndAdvance(lastTurnOfRound([slot(0, 'volley', { targetIndex: 3 })]));
  assert.deepEqual(damage(result.events).map(e => [e.targetIndex, e.amount]), [[3, 2], [3, 3]]);
});

test('an expired slot whose stored target has died hits the first living enemy', () => {
  const result = endAndAdvance(lastTurnOfRound([slot(0, 'flare', { targetIndex: 2 })], { 2: { alive: false, hp: 0 } }));
  assert.deepEqual(damage(result.events), [{ type: 'DamageDealt', sourceIndex: 0, targetIndex: 3, amount: 5, blocked: 0, cause: 'damage' }]);
});

test('a slot staged without a target plays its action at the first living enemy', () => {
  const result = endAndAdvance(lastTurnOfRound([slot(1, 'flare')]));
  assert.deepEqual(damage(result.events), [{ type: 'DamageDealt', sourceIndex: 1, targetIndex: 2, amount: 5, blocked: 0, cause: 'damage' }]);
});

test('a card with an empty action simply expires', () => {
  const result = endAndAdvance(lastTurnOfRound([slot(0, 'bare', { targetIndex: 3 })]));
  assert.deepEqual(result.events.slice(0, 4), [
    { type: 'HandDiscarded', combatantIndex: 3, cardIds: ['wait'] },
    { type: 'ComboExpired', ownerIndex: 0, cardId: 'bare' },
    { type: 'InitiativeRolled', turnNumber: 3, order: result.state.initiative },
    { type: 'TurnStarted', turnNumber: 3, activeIndex: 0 }
  ]);
});

test('an expiring slot whose owner is dead plays no action', () => {
  const result = endAndAdvance(lastTurnOfRound([slot(0, 'flare', { targetIndex: 3 })], { 0: { alive: false, hp: 0 } }));
  assert.deepEqual(damage(result.events), []);
});

test('a slot that has not yet expired fires nothing', () => {
  const result = endAndAdvance(lastTurnOfRound([slot(0, 'flare', { targetIndex: 3, stagedTurn: 2 })]));
  assert.deepEqual(damage(result.events), []);
  assert.equal(result.state.comboSlots.length, 1);
});

test('a slot replaced by a new stage plays no action', () => {
  const s = lastTurnOfRound([slot(0, 'flare', { targetIndex: 3 })]);
  s.activeIndex = 0; s.combatants[0]!.hand = ['flare'];
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 3 }, cards);
  assert.deepEqual(result.events, [
    { type: 'CardPlayed', combatantIndex: 0, cardId: 'flare', row: 'stage', destination: 'exhaust' },
    { type: 'ComboExpired', ownerIndex: 0, cardId: 'flare' }
  ]);
});

test('a slot that fizzles plays no action', () => {
  const s = lastTurnOfRound([slot(0, 'flare', { targetIndex: 3 })], { 0: { alive: false, hp: 0 } });
  s.activeIndex = 1; s.combatants[1]!.hand = ['wait'];
  const result = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, cards);
  assert.deepEqual(result.events.filter(e => e.type !== 'CardPlayed'), [{ type: 'ComboFizzled', ownerIndex: 0, cardId: 'flare' }]);
});

test('unpaired-action damage that kills the last enemy completes the battle in the same resolve', () => {
  const result = endAndAdvance(lastTurnOfRound([slot(0, 'flare', { targetIndex: 3 })],
    { 2: { alive: false, hp: 0 }, 3: { hp: 4 } }));
  assert.deepEqual(result.events, [
    { type: 'HandDiscarded', combatantIndex: 3, cardIds: ['wait'] },
    { type: 'ComboExpired', ownerIndex: 0, cardId: 'flare' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 3, amount: 5, blocked: 0, cause: 'damage' },
    { type: 'ActorDied', combatantIndex: 3 },
    { type: 'BattleEnded', winnerTeam: 0 }
  ]);
  assert.equal(result.state.phase, 'BATTLE_OVER');
});

test('a disarmed owner’s expiring action still plays: disarm gates plays only', () => {
  const result = endAndAdvance(lastTurnOfRound([slot(0, 'flare', { targetIndex: 3 })],
    { 0: { exhaust: ['flare'], statuses: { disarm: { amount: 0, duration: 2 } } } }));
  assert.deepEqual(damage(result.events)[0], { type: 'DamageDealt', sourceIndex: 0, targetIndex: 3, amount: 5, blocked: 0, cause: 'damage' });
});
