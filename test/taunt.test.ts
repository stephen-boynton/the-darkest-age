import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseEnemyIntent, playGate, resolve } from '../src/rules/index.js';
import { computeValidActions } from '../src/rules/valid-actions.js';
import { BattleSession } from '../src/session/battle-session.js';
import type { BattleState, CardDefinition, Combatant } from '../src/rules/types.js';
import { pinSeatOrder, withSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];
const cards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] }),
  card('sweep', { action: [{ kind: 'damageAll', amount: 4 }] }),
  card('mend', { action: [{ kind: 'defendOther', amount: 3 }] }),
  card('guard', { action: [{ kind: 'defend', amount: 5 }] }),
  card('vial', { action: [{ kind: 'poison', amount: 3, duration: 2 }] }),
  card('cripple', { action: [{ kind: 'disarm', duration: 1 }] }),
  card('taunt', { action: [{ kind: 'taunt', duration: 2 }] }),
  card('long_taunt', { action: [{ kind: 'taunt', duration: 3 }] }),
  card('taunt_all', { action: [{ kind: 'tauntAll', duration: 2 }] }),
  card('sweep_combo', { action: [{ kind: 'damageAll', amount: 4 }], combo: { key: 'strike', effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('ember', { action: [{ kind: 'damage', amount: 2 }], combo: { key: 'strike', effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 9, maxEnergy: 9,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});
const taunted = (source: number, duration = 2) => ({ taunt: { amount: 0, duration, source } });

/** Seats: 0 and 1 on team 0, 2 and 3 on team 1. The actor is seat 0 unless stated. */
const state = (combatants: Combatant[], overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null, comboSlots: [], combatants, ...overrides
});
const play = (s: BattleState, cardId: string, targetIndex?: number) => {
  const hand = s.combatants[s.activeIndex]!.hand;
  return resolve(s, { kind: 'PLAY_CARD', cardIndex: hand.indexOf(cardId), row: 'action', ...(targetIndex === undefined ? {} : { targetIndex }) }, cards);
};
const targetsOf = (s: BattleState, handIndex = 0) => computeValidActions(s, cards, 'team', s.activeIndex)[handIndex]!.targetIndices.action;

test('taunt records the taunter as source with the stated duration, on the targeted enemy only', () => {
  const s = state([combatant('a', 0, { hand: ['taunt'] }), combatant('a2', 0), combatant('e1', 1), combatant('e2', 1)]);
  const after = play(s, 'taunt', 3).state;
  assert.deepEqual(after.combatants[3]!.statuses.taunt, { amount: 0, duration: 2, source: 0 });
  assert.equal(after.combatants[2]!.statuses.taunt, undefined);
});

test('taunt all taunts every living enemy of a player actor, and every living player for an enemy actor', () => {
  const players = state([combatant('a', 0, { hand: ['taunt_all'] }), combatant('a2', 0), combatant('e1', 1), combatant('e2', 1), combatant('dead', 1, { alive: false, hp: 0 })]);
  const afterPlayer = play(players, 'taunt_all').state;
  assert.deepEqual(afterPlayer.combatants.map(c => c.statuses.taunt?.source), [undefined, undefined, 0, 0, undefined]);
  const enemy = state([combatant('a', 0), combatant('a2', 0), combatant('e1', 1, { hand: ['taunt_all'] }), combatant('e2', 1)], { activeIndex: 2 });
  const afterEnemy = play(enemy, 'taunt_all').state;
  assert.deepEqual(afterEnemy.combatants.map(c => c.statuses.taunt?.source), [2, 2, undefined, undefined]);
});

test('re-taunting keeps the longer duration and points at the newer taunter', () => {
  const s = state([combatant('a', 0, { hand: ['long_taunt'] }), combatant('a2', 0, { hand: ['taunt'] }), combatant('e1', 1, { statuses: taunted(1, 2) }), combatant('e2', 1)]);
  const first = play(s, 'long_taunt', 2).state;
  assert.deepEqual(first.combatants[2]!.statuses.taunt, { amount: 0, duration: 3, source: 0 });
  const second = play({ ...first, activeIndex: 1 }, 'taunt', 2).state;
  assert.deepEqual(second.combatants[2]!.statuses.taunt, { amount: 0, duration: 3, source: 1 });
});

test('taunt counts down at its owner turn end like disarm and is gone after its last turn', () => {
  const endTurn = (duration: number) => {
    const s = state([combatant('a', 0), combatant('e1', 1, { statuses: taunted(0, duration) })], { activeIndex: 1 });
    return resolve(resolve(s, { kind: 'END_TURN' }, cards).state, null, cards).state.combatants[1]!.statuses.taunt;
  };
  assert.equal(endTurn(1), undefined);
  assert.equal(endTurn(2)?.duration, 1);
});

test('a taunted actor is offered only the taunter for damage, poison, disarm and taunt cards', () => {
  const s = state([combatant('a', 0, { hand: ['attack', 'vial', 'cripple', 'taunt'], statuses: taunted(3) }), combatant('a2', 0), combatant('e1', 1), combatant('e2', 1)]);
  for (let i = 0; i < 4; i++) assert.deepEqual(targetsOf(s, i), [3], `hand card ${i}`);
});

test('an untaunted actor, or one whose taunter is dead, may target every living enemy', () => {
  const free = state([combatant('a', 0, { hand: ['attack'] }), combatant('a2', 0), combatant('e1', 1), combatant('e2', 1)]);
  assert.deepEqual(targetsOf(free), [2, 3]);
  const orphaned = state([combatant('a', 0, { hand: ['attack'], statuses: taunted(3) }), combatant('a2', 0), combatant('e1', 1), combatant('e2', 1, { alive: false, hp: 0 })]);
  assert.deepEqual(targetsOf(orphaned), [2]);
});

test('taunter death reverts target restriction and attack-all gating', () => {
  const s = state([combatant('a', 0, { hand: ['sweep', 'attack'], statuses: taunted(3) }), combatant('a2', 0, { hand: ['attack'] }), combatant('e1', 1), combatant('e2', 1, { hp: 1 })], { activeIndex: 1 });
  const killed = play(s, 'attack', 3).state;
  assert.equal(killed.combatants[3]!.alive, false);
  const back = { ...killed, activeIndex: 0 };
  assert.deepEqual(targetsOf(back, 1), [2]);
  assert.equal(computeValidActions(back, cards, 'team', 0)[0]!.unavailableReasons.action, undefined);
});

test('attack-all is unplayable on every surface while taunted by a living taunter; other cards stay playable', () => {
  const s = state([combatant('a', 0, { hand: ['sweep', 'guard', 'attack'], statuses: taunted(2) }), combatant('a2', 0), combatant('e1', 1), combatant('e2', 1)]);
  const actor = s.combatants[0]!;
  assert.equal(playGate(s, actor, cards.get('sweep'), 'action', 'team'), 'taunted');
  const valid = computeValidActions(s, cards, 'team', 0);
  assert.equal(valid[0]!.unavailableReasons.action, 'taunted');
  assert.equal(valid[1]!.unavailableReasons.action, undefined);
  assert.equal(valid[2]!.unavailableReasons.action, undefined);
  const session = new BattleSession(s, cards);
  assert.equal(session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }).rejection, 'taunted');
  assert.equal(session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 1, row: 'action' }).rejection, undefined);
});

test('the session rejects an explicit enemy target other than the taunter, and accepts the taunter', () => {
  const s = state([combatant('a', 0, { hand: ['attack', 'attack'], statuses: taunted(3) }), combatant('a2', 0), combatant('e1', 1), combatant('e2', 1)]);
  const session = new BattleSession(s, cards);
  assert.equal(session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 }).rejection, 'invalid_target');
  assert.equal(session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 3 }).rejection, undefined);
  assert.equal(session.state.combatants[3]!.hp, 14);
});

test('resolution coerces an enemy target to the taunter, including poison', () => {
  const s = state([combatant('a', 0, { hand: ['attack', 'vial'], statuses: taunted(3) }), combatant('a2', 0), combatant('e1', 1), combatant('e2', 1)]);
  const hit = play(s, 'attack', 2).state;
  assert.equal(hit.combatants[2]!.hp, 20);
  assert.equal(hit.combatants[3]!.hp, 14);
  const poisoned = play(s, 'vial', 2).state;
  assert.equal(poisoned.combatants[2]!.statuses.poison, undefined);
  assert.equal(poisoned.combatants[3]!.statuses.poison?.amount, 3);
});

test('a staged card whose target became illegal resolves against the taunter when it expires', () => {
  const s = pinSeatOrder({
    phase: 'MAIN', turnNumber: 2, activeIndex: 3, rngState: 7, winnerTeam: null,
    comboSlots: [{ cardId: 'ember', ownerIndex: 0, key: 'strike', stagedTurn: 1, targetIndex: 2 }],
    combatants: [combatant('a', 0, { statuses: taunted(3, 5) }), combatant('a2', 0), combatant('e1', 1), combatant('e2', 1)]
  });
  let cur = resolve(s, { kind: 'END_TURN' }, cards).state;
  for (let i = 0; i < 3 && cur.comboSlots.length > 0; i++) cur = resolve(cur, null, cards).state;
  assert.equal(cur.comboSlots.length, 0);
  assert.equal(cur.combatants[2]!.hp, 20, 'the old target is untouched');
  assert.equal(cur.combatants[3]!.hp, 18, 'the taunter takes the expired action');
});

test('the AI only chooses the taunter as target while taunted', () => {
  const s = state([combatant('p1', 0), combatant('p2', 0),
    combatant('e', 1, { controller: 'ai', aiProfile: 'rules', hand: ['attack'], statuses: taunted(1) })], { activeIndex: 2 });
  const intent = chooseEnemyIntent(s, cards);
  assert.equal(intent.kind, 'PLAY_CARD');
  if (intent.kind === 'PLAY_CARD') assert.equal(intent.targetIndex, 1);
});

test('the session still accepts an enemy target on an ally-aimed card while taunted', () => {
  const s = state([combatant('a', 0, { hand: ['mend'], statuses: taunted(3) }), combatant('a2', 0), combatant('e1', 1), combatant('e2', 1)]);
  const session = new BattleSession(s, cards);
  assert.equal(session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 }).rejection, undefined);
});

test('a staged attack-all that expires unpaired does not damage anyone while its owner is taunted', () => {
  const build = (statuses: Combatant['statuses']) => pinSeatOrder({
    phase: 'MAIN', turnNumber: 2, activeIndex: 3, rngState: 7, winnerTeam: null,
    comboSlots: [{ cardId: 'sweep_combo', ownerIndex: 0, key: 'strike', stagedTurn: 1 }],
    combatants: [combatant('a', 0, { statuses }), combatant('a2', 0), combatant('e1', 1), combatant('e2', 1)]
  });
  const run = (s: BattleState) => {
    let cur = resolve(s, { kind: 'END_TURN' }, cards).state;
    for (let i = 0; i < 3 && cur.comboSlots.length > 0; i++) cur = resolve(cur, null, cards).state;
    return cur;
  };
  const taunt = run(build(taunted(3, 5)));
  assert.equal(taunt.comboSlots.length, 0);
  assert.deepEqual(taunt.combatants.map(c => c.hp), [20, 20, 20, 20]);
  const free = run(build({}));
  assert.deepEqual(free.combatants.map(c => c.hp), [20, 20, 16, 16], 'untaunted, the same expiry still hits every enemy');
});
