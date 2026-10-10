import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve, resolveForcedRoll, vulnerableKey, vulnerableStatus, vulnerableTag } from '../src/rules/index.js';
import type { BattleEvent, BattleState, CardDefinition, Combatant, RulesConfig, Status } from '../src/rules/types.js';
import type { CardTag } from '../src/rules/tags.js';
import { pinSeatOrder, withSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];
const cards = new Map([
  card('kindle', { tags: ['fire'], action: [{ kind: 'vulnerable', tag: 'fire', amount: 2, duration: 2 }] }),
  card('long_kindle', { tags: ['fire'], action: [{ kind: 'vulnerable', tag: 'fire', amount: 1, duration: 3 }] }),
  card('big_kindle', { tags: ['fire'], action: [{ kind: 'vulnerable', tag: 'fire', amount: 60, duration: 1 }] }),
  card('fire_bolt', { tags: ['fire'], action: [{ kind: 'damage', amount: 3 }] }),
  card('slash', { tags: ['melee'], action: [{ kind: 'damage', amount: 3 }] }),
  card('fire_slash', { tags: ['fire', 'melee'], action: [{ kind: 'damage', amount: 4 }] }),
  card('plain_hit', { action: [{ kind: 'damage', amount: 3 }] }),
  card('fire_wave', { tags: ['fire'], action: [{ kind: 'damageAll', amount: 3 }] }),
  card('fire_gamble', { tags: ['fire'], action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 3 }], failure: [{ kind: 'damage', amount: 1 }] }] }),
  card('fire_combo', { tags: ['fire'], action: [{ kind: 'damage', amount: 3 }], combo: { key: 'strike', effect: { kind: 'damage', amount: 4 }, expiresAfterTurn: 1 } }),
  card('guard_combo', { action: [{ kind: 'defend', amount: 1 }], combo: { key: 'strike', effect: { kind: 'defend', amount: 1 }, expiresAfterTurn: 1 } }),
  card('fire_vial', { tags: ['fire'], action: [{ kind: 'poison', amount: 3, duration: 2 }] }),
  card('fire_sacrifice', { tags: ['fire'], action: [{ kind: 'loseHp', amount: 2 }] })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 30, maxHp: 30, energy: 9, maxEnergy: 9,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

/** Seats: 0 and 1 on team 0, 2 and 3 on team 1. The actor is seat 0 unless stated. */
const state = (combatants: Combatant[], overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null, comboSlots: [], combatants, ...overrides
});
const play = (s: BattleState, cardId: string, targetIndex?: number, local: ReadonlyMap<string, CardDefinition> = cards) => {
  const hand = s.combatants[s.activeIndex]!.hand;
  assert.ok(hand.includes(cardId), `${s.activeIndex} must hold ${cardId}`);
  return resolve(s, { kind: 'PLAY_CARD', cardIndex: hand.indexOf(cardId), row: 'action', ...(targetIndex === undefined ? {} : { targetIndex }) }, local);
};
/** Statuses making a combatant Vulnerable: stacks per tag, each lasting 2 turns. */
const vulnerableTo = (stacks: Partial<Record<CardTag, number>>): Record<string, Status> =>
  Object.fromEntries(Object.entries(stacks).map(([tag, amount]) => [vulnerableKey(tag as CardTag), { amount: amount!, duration: 2 }]));
/** HP lost by each combatant across a result's damage events. */
const hpLost = (events: BattleEvent[], targetIndex: number) =>
  events.reduce((sum, e) => sum + (e.type === 'DamageDealt' && e.targetIndex === targetIndex ? e.amount : 0), 0);
/** Seat 0 plays `cardId` at seat 2, which holds `statuses`; returns the HP seat 2 lost. */
const hitFor = (cardId: string, statuses: Record<string, Status>, config: RulesConfig = {}) => {
  const s = seats([cardId]); s[2]!.statuses = statuses;
  const hand = s[0]!.hand;
  return hpLost(resolve(state(s), { kind: 'PLAY_CARD', cardIndex: hand.indexOf(cardId), row: 'action', targetIndex: 2 }, cards, config).events, 2);
};
/** Seats: a and a2 on team 0, e1 and e2 on team 1; `hand` goes to seat 0. */
const seats = (hand: string[] = []) => [combatant('a', 0, { hand }), combatant('a2', 0), combatant('e1', 1), combatant('e2', 1)];

test('vulnerable lands on the targeted enemy with its stacks and duration', () => {
  const after = play(state(seats(['kindle'])), 'kindle', 3).state;
  assert.deepEqual(vulnerableStatus(after.combatants[3]!, 'fire'), { amount: 2, duration: 2 });
  assert.equal(vulnerableStatus(after.combatants[2]!, 'fire'), undefined);
  assert.deepEqual(after.combatants[2]!.statuses, {});
});

test('reapplying vulnerable adds stacks and keeps the longer duration', () => {
  const first = play(state(seats(['long_kindle', 'kindle'])), 'long_kindle', 2).state;
  const second = play(first, 'kindle', 2).state;
  assert.deepEqual(vulnerableStatus(second.combatants[2]!, 'fire'), { amount: 3, duration: 3 });
});

test('vulnerable stacks are clamped like the other stacking statuses', () => {
  const first = play(state(seats(['big_kindle', 'big_kindle'])), 'big_kindle', 2).state;
  const second = play(first, 'big_kindle', 2).state;
  assert.equal(vulnerableStatus(second.combatants[2]!, 'fire')!.amount, 99);
});

test('vulnerable counts down at the end of its owner\'s turns and then expires', () => {
  const turn = (st: BattleState) => resolve(resolve(resolve(st, { kind: 'END_TURN' }, cards).state, null, cards).state, null, cards).state;
  let current = play(pinSeatOrder({ phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null, comboSlots: [], combatants: [combatant('a', 0, { hand: ['kindle'] }), combatant('e', 1)] }), 'kindle', 1).state;
  current = turn(current); // a ends; e's turn starts
  assert.deepEqual(vulnerableStatus(current.combatants[1]!, 'fire'), { amount: 2, duration: 2 }, 'no count down at the owner\'s turn start');
  current = turn(current); // e ends
  assert.deepEqual(vulnerableStatus(current.combatants[1]!, 'fire'), { amount: 2, duration: 1 });
  current = turn(turn(current)); // a's turn ends, then e's
  assert.equal(current.activeIndex, 0);
  assert.equal(vulnerableStatus(current.combatants[1]!, 'fire'), undefined);
});

test('fire vulnerable makes a fire hit deal more per stack, rounded half up', () => {
  assert.equal(hitFor('fire_bolt', {}), 3);
  assert.equal(hitFor('fire_bolt', vulnerableTo({ fire: 1 })), 4, '3 at +25% is 3.75, rounded to 4');
  assert.equal(hitFor('fire_bolt', vulnerableTo({ fire: 2 })), 5, '3 at +50% is 4.5, rounded half up to 5');
});

test('fire vulnerable does not amplify a melee-only or untyped card', () => {
  assert.equal(hitFor('slash', vulnerableTo({ fire: 2 })), 3);
  assert.equal(hitFor('plain_hit', vulnerableTo({ fire: 2 })), 3);
});

test('a card with both tags adds up the stacks of every matching vulnerable', () => {
  // 4 at +25% x (2 fire + 2 melee) = +100% is 8.
  assert.equal(hitFor('fire_slash', vulnerableTo({ fire: 2, melee: 2 })), 8);
  assert.equal(hitFor('fire_slash', vulnerableTo({ fire: 2 })), 6);
});

test('vulnerable to damage amplifies every damage hit, adding to typed vulnerable', () => {
  assert.equal(hitFor('plain_hit', vulnerableTo({ damage: 2 })), 5);
  assert.equal(hitFor('slash', vulnerableTo({ damage: 2 })), 5);
  assert.equal(hitFor('fire_bolt', vulnerableTo({ damage: 2, fire: 2 })), 6, '3 at +100% is 6');
});

test('damageAll amplifies only the vulnerable targets', () => {
  const s = seats(['fire_wave']); s[2]!.statuses = vulnerableTo({ fire: 2 });
  const { events } = play(state(s), 'fire_wave');
  assert.equal(hpLost(events, 2), 5);
  assert.equal(hpLost(events, 3), 3);
});

test('both Roll branches are amplified', () => {
  const s = seats(['fire_gamble']); s[2]!.statuses = vulnerableTo({ fire: 2 });
  const intent = { kind: 'PLAY_CARD' as const, cardIndex: 0, row: 'action' as const, targetIndex: 2 };
  assert.equal(hpLost(resolveForcedRoll(state(s), intent, cards, 'success').events, 2), 5);
  assert.equal(hpLost(resolveForcedRoll(state(s), intent, cards, 'failure').events, 2), 2, '1 at +50% is 1.5, rounded half up to 2');
});

test('a combo version is amplified by the tags of its own card', () => {
  const s = seats(['guard_combo']); s[2]!.statuses = vulnerableTo({ fire: 2 });
  const staged = state(s, { comboSlots: [{ cardId: 'fire_combo', ownerIndex: 1, key: 'strike', stagedTurn: 1, targetIndex: 2 }] });
  const { events } = resolve(staged, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' }, cards);
  assert.equal(hpLost(events, 2), 6, 'the held fire combo version: 4 at +50%');
});

test('an unpaired action is amplified when its slot expires', () => {
  const s = pinSeatOrder({
    phase: 'MAIN', turnNumber: 2, activeIndex: 3, rngState: 7, winnerTeam: null,
    comboSlots: [{ cardId: 'fire_combo', ownerIndex: 0, key: 'strike', stagedTurn: 1, targetIndex: 2 }],
    combatants: [combatant('a', 0), combatant('a2', 0), combatant('e1', 1, { statuses: vulnerableTo({ fire: 2 }) }), combatant('e2', 1)]
  });
  let current = resolve(s, { kind: 'END_TURN' }, cards).state;
  for (let i = 0; i < 3 && current.comboSlots.length > 0; i++) current = resolve(current, null, cards).state;
  assert.equal(current.comboSlots.length, 0);
  assert.equal(current.combatants[2]!.hp, 25, 'the fire action: 3 at +50% is 5');
});

test('poison ticks are never amplified', () => {
  const s = [combatant('a', 0, { hand: ['fire_vial'] }), combatant('e', 1, { statuses: vulnerableTo({ fire: 2, damage: 2 }) })];
  const applied = play(state(s), 'fire_vial', 1).state;
  let current = resolve(applied, { kind: 'END_TURN' }, cards).state;
  current = resolve(current, null, cards).state;
  assert.equal(current.activeIndex, 1);
  assert.equal(current.combatants[1]!.hp, 27);
});

test('HP loss is never amplified', () => {
  const s = seats(['fire_sacrifice']); s[0]!.statuses = vulnerableTo({ fire: 2, damage: 2 });
  assert.equal(play(state(s), 'fire_sacrifice').state.combatants[0]!.hp, 28);
});

test('strength applies before the multiplier, and block takes the amplified hit', () => {
  const s = seats(['slash']);
  s[0]!.statuses = { strength: { amount: 1, duration: 2 } };
  Object.assign(s[2]!, { statuses: vulnerableTo({ melee: 2 }), block: 2 });
  const { events } = play(state(s), 'slash', 2);
  // (3 + 1) at +50% is 6: 2 blocked, 4 off HP.
  assert.deepEqual(events.filter(e => e.type === 'DamageDealt'), [{ type: 'DamageDealt', sourceIndex: 0, targetIndex: 2, amount: 4, blocked: 2, cause: 'damage' }]);
});

test('trait immunity negates the whole amplified hit', () => {
  const s = seats(['slash']);
  Object.assign(s[2]!, { statuses: vulnerableTo({ melee: 2 }), trait: { kind: 'firstDamageImmunity' }, traitSpent: false });
  const { events, state: after } = play(state(s), 'slash', 2);
  assert.deepEqual(events.filter(e => e.type === 'TraitTriggered'), [{ type: 'TraitTriggered', combatantIndex: 2, kind: 'firstDamageImmunity', amount: 5 }]);
  assert.equal(after.combatants[2]!.hp, 30);
});

test('a non-default vulnerable percentage per stack changes the hit', () => {
  assert.equal(hitFor('fire_bolt', vulnerableTo({ fire: 1 }), { vulnerablePercentPerStack: 50 }), 5);
  assert.equal(hitFor('fire_bolt', vulnerableTo({ fire: 2 }), { vulnerablePercentPerStack: 100 }), 9);
});

test('a taunted combatant\'s vulnerable effect is forced onto the taunter', () => {
  const s = seats(['kindle']); s[0]!.statuses = { taunt: { amount: 0, duration: 2, source: 3 } };
  const after = play(state(s), 'kindle', 2).state;
  assert.equal(vulnerableStatus(after.combatants[2]!, 'fire'), undefined);
  assert.deepEqual(vulnerableStatus(after.combatants[3]!, 'fire'), { amount: 2, duration: 2 });
});

test('a status key names a Vulnerable tag only when the tag is a known card tag', () => {
  assert.equal(vulnerableTag('vulnerable:fire'), 'fire');
  assert.equal(vulnerableTag('vulnerable:damage'), 'damage');
  assert.equal(vulnerableTag('vulnerable:frost'), undefined);
  assert.equal(vulnerableTag('poison'), undefined);
});
