import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from '../src/rules/index.js';
import { STATUS_BEHAVIOURS, type StatusBehaviours } from '../src/rules/index.js';
import type { BattleEvent, BattleState, CardDefinition, Combatant } from '../src/rules/types.js';
import { pinSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];
const cards = new Map([
  card('attack', { tags: ['melee'], action: [{ kind: 'damage', amount: 6 }] }),
  card('firebolt', { tags: ['fire'], action: [{ kind: 'damage', amount: 6 }] }),
  card('arrow', { tags: ['ranged'], action: [{ kind: 'damage', amount: 6 }] }),
  card('flaming_blade', { tags: ['fire', 'melee'], action: [{ kind: 'damage', amount: 6 }] }),
  card('defend', { action: [{ kind: 'defend', amount: 5 }] }),
  card('weak_hit', { tags: ['melee'], action: [{ kind: 'damage', amount: 3 }] }),
  card('mend', { action: [{ kind: 'heal', amount: 3 }] }),
  card('poison_vial', { action: [{ kind: 'poison', amount: 3, duration: 2 }] }),
  card('buff', { action: [{ kind: 'strength', amount: 2, duration: 2 }] }),
  card('drain', { action: [{ kind: 'strength', amount: -50, duration: 1 }] }),
  card('hex', { action: [{ kind: 'frail', amount: 2, duration: 2 }] }),
  card('shield_team', { action: [{ kind: 'shieldTeam', amount: 4 }] })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 9, maxEnergy: 9,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (overrides: Partial<BattleState> = {}): BattleState => pinSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null, comboSlots: [],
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
  assert.deepEqual(s.combatants[1]!.statuses.poison, { amount: 3, duration: 2 });
});

test('poison applied this turn never ticks on the applying turn, only from the victim turn start', () => {
  const quick: [string, CardDefinition] = card('quick_vial', { action: [{ kind: 'poison', amount: 3, duration: 1 }] });
  const local = new Map(cards); local.set(...quick);
  const applied = resolve(state({ combatants: [combatant('a', 0, { hand: ['quick_vial'] }), combatant('b', 1)] }), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }, local);
  const ended = resolve(applied.state, { kind: 'END_TURN' }, local);
  assert.deepEqual(find([...applied.events, ...ended.events], 'DamageDealt'), [], 'no tick during the applying turn or its end');
  const victimTurn = resolve(ended.state, null, local);
  assert.deepEqual(victimTurn.events.map(e => e.type), ['TurnStarted', 'DamageDealt', 'CardsDrawn']);
  assert.deepEqual(damageOf(victimTurn), { type: 'DamageDealt', sourceIndex: 1, targetIndex: 1, amount: 3, blocked: 0, cause: 'poison' });
  assert.equal(victimTurn.state.combatants[1]!.statuses.poison, undefined, 'a 1-turn poison ticks once, then expires');
});

test('poison landing on the active combatant mid-turn does not tick until their next turn start', () => {
  // Under comboScope 'any', pairing with an enemy's poison slot poisons the pairer (the slot owner's first living enemy).
  const local = new Map(cards);
  local.set(...card('venom_slot', { combo: { key: 'strike',  effect: { kind: 'poison', amount: 3, duration: 2 }, expiresAfterTurn: 2 } }));
  local.set(...card('spark', { combo: { key: 'strike',  effect: { kind: 'damage', amount: 1 }, expiresAfterTurn: 1 } }));
  const any = { comboScope: 'any' as const };
  const s = state({
    comboSlots: [{ cardId: 'venom_slot', ownerIndex: 1, key: 'strike', stagedTurn: 1 }],
    combatants: [combatant('a', 0, { hand: ['spark', 'mend'] }), combatant('b', 1, { hand: ['mend'] })]
  });
  const paired = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' }, local, any);
  assert.deepEqual(paired.state.combatants[0]!.statuses.poison, { amount: 3, duration: 2 }, 'the active combatant is poisoned mid-turn');
  const step = (st: BattleState, intent: { kind: 'END_TURN' } | null) => resolve(st, intent, local, any);
  const enemyTurn = step(step(paired.state, { kind: 'END_TURN' }).state, null);
  const ownTurn = step(step(step(enemyTurn.state, null).state, { kind: 'END_TURN' }).state, null);
  assert.deepEqual(find(enemyTurn.events, 'DamageDealt'), [], 'no tick at the end of the applying turn or the next combatant start');
  assert.deepEqual(damageOf(ownTurn), { type: 'DamageDealt', sourceIndex: 0, targetIndex: 0, amount: 3, blocked: 0, cause: 'poison' });
});

test('poison ticks with its magnitude at the victim turn start, for exactly its duration, then expires', () => {
  // The victim already holds a poison from an earlier turn; the player acts first.
  let s = state({ combatants: [combatant('a', 0, { hand: ['defend'] }), combatant('b', 1, { hp: 40, maxHp: 40, statuses: { poison: { amount: 3, duration: 2 } } })] });
  s = round(s); // victim's turn start: first tick
  assert.equal(s.combatants[1]!.hp, 37);
  assert.equal(s.combatants[1]!.statuses.poison!.duration, 1);
  s = round(s); // victim's next turn start: second and final tick
  assert.equal(s.combatants[1]!.hp, 34);
  assert.equal(s.combatants[1]!.statuses.poison, undefined, 'poison expires after its final tick');
});

test('a poison tick can kill its victim and end the battle', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['defend'] }), combatant('b', 1, { hp: 3, statuses: { poison: { amount: 3, duration: 2 } } })] });
  const ended = resolve(resolve(s, { kind: 'END_TURN' }, cards).state, null, cards);
  assert.equal(ended.state.phase, 'BATTLE_OVER');
  assert.equal(ended.state.winnerTeam, 0);
  assert.deepEqual(find(ended.events, 'ActorDied').map(e => (e as { combatantIndex: number }).combatantIndex), [1]);
});

test('a poison tick bypasses block', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['defend'] }), combatant('b', 1, { hp: 20, block: 10, statuses: { poison: { amount: 3, duration: 2 } } })] });
  const result = resolve(resolve(s, { kind: 'END_TURN' }, cards).state, null, cards);
  assert.equal(result.state.combatants[1]!.hp, 17, 'tick hits HP directly');
  assert.deepEqual(damageOf(result), { type: 'DamageDealt', sourceIndex: 1, targetIndex: 1, amount: 3, blocked: 0, cause: 'poison' });
  assert.equal(result.state.combatants[1]!.block, 10, 'block untouched by the tick');
});

test('a poison tick bypasses block its owner holds at the time', () => {
  // Block a status hook grants at turn start is held when the tick lands, and the tick still bypasses it.
  const behaviours: StatusBehaviours = { ...STATUS_BEHAVIOURS, ward: { onTurnStart: owner => { owner.block += 10; } } };
  const statuses = { ward: { amount: 1, duration: 2 }, poison: { amount: 3, duration: 2 } };
  const s = state({ phase: 'TURN_END', combatants: [combatant('a', 0), combatant('b', 1, { statuses })] });
  const result = resolve(s, null, cards, {}, behaviours);
  assert.equal(result.state.combatants[1]!.block, 10, 'block untouched by the tick');
  assert.equal(result.state.combatants[1]!.hp, 17, 'tick hits HP directly');
  assert.deepEqual(damageOf(result), { type: 'DamageDealt', sourceIndex: 1, targetIndex: 1, amount: 3, blocked: 0, cause: 'poison' });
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

test('block gained on your turn absorbs the enemy turn, then clears at your own next turn start', () => {
  let s = state({ combatants: [combatant('a', 0, { hand: ['defend', 'defend', 'mend'] }), combatant('b', 1, { hand: ['attack', 'mend'] })] });
  s = play(play(s, 0, 'defend').state, 0, 'defend').state;
  s = resolve(resolve(s, { kind: 'END_TURN' }, cards).state, null, cards).state;
  assert.equal(s.combatants[0]!.block, 10, "block is untouched at the start of another combatant's turn");
  const hit = play(resolve(s, null, cards).state, 1, 'attack');
  assert.deepEqual(damageOf(hit), { type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 0, blocked: 6, cause: 'damage' });
  s = resolve(hit.state, { kind: 'END_TURN' }, cards).state;
  assert.equal(s.combatants[0]!.block, 4, 'the unspent block is still held going into the owner turn start');
  const ownTurn = resolve(s, null, cards);
  assert.equal(ownTurn.state.combatants[0]!.block, 0, 'block clears at its owner turn start');
  assert.deepEqual(ownTurn.events.map(e => e.type), ['HandDiscarded', 'InitiativeRolled', 'TurnStarted', 'CardsDrawn'], 'the reset emits no event');
});

// --- Strength and frail ---

test('strength adds to attack damage; frail subtracts from defend; results floor at zero', () => {
  const s = state({
    combatants: [
      combatant('a', 0, { hand: ['attack'], statuses: { strength: { amount: 2, duration: 2 } } }),
      combatant('b', 1, { hand: ['defend'], statuses: { frail: { amount: 10, duration: 2 } } })
    ]
  });
  // Attack 6 + strength 2 = 8.
  let after = play(s, 0, 'attack').state;
  assert.equal(after.combatants[1]!.hp, 12);
  // Frail 10 against defend 5 floors the defend gain at 0.
  after = play(after, 1, 'defend').state;
  assert.equal(after.combatants[1]!.block, 0);
});

test('strength does not add to a fire-only or ranged-only hit', () => {
  const strong = { strength: { amount: 2, duration: 2 } };
  for (const cardId of ['firebolt', 'arrow']) {
    const s = state({ combatants: [combatant('a', 0, { hand: [cardId], statuses: strong }), combatant('b', 1)] });
    assert.equal(play(s, 0, cardId).state.combatants[1]!.hp, 14, `${cardId}: 6 base, no strength`);
  }
});

test('strength adds to a card tagged both fire and melee', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['flaming_blade'], statuses: { strength: { amount: 2, duration: 2 } } }), combatant('b', 1)] });
  assert.equal(play(s, 0, 'flaming_blade').state.combatants[1]!.hp, 12, '6 base + 2 strength');
});

test('strength can drive an attack to zero but never negative', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['weak_hit'], statuses: { strength: { amount: -3, duration: 2 } } }), combatant('b', 1)] });
  const result = play(s, 0, 'weak_hit');
  assert.equal(result.state.combatants[1]!.hp, 20, '3 - 3 floors at 0 damage');
  const dmg = damageOf(result);
  assert.deepEqual({ amount: dmg.amount, blocked: dmg.blocked }, { amount: 0, blocked: 0 });
});

test('a newly applied strength modifies cards played the same turn', () => {
  let s = play(state({ combatants: [combatant('a', 0, { hand: ['buff', 'attack'] }), combatant('b', 1)] }), 0, 'buff').state;
  assert.deepEqual(s.combatants[0]!.statuses.strength, { amount: 2, duration: 2 });
  s = play(s, 0, 'attack').state;
  assert.equal(s.combatants[1]!.hp, 12, '6 base + 2 strength');
});

// --- Healing ---

test('healing respects maximum HP', () => {
  const s = play(state({ combatants: [combatant('a', 0, { hp: 19, hand: ['mend'] }), combatant('b', 1)] }), 0, 'mend').state;
  assert.equal(s.combatants[0]!.hp, 20, 'capped at maxHp, not 22');
});

// --- Team shielding ---

test('team shielding grants block to every living ally, including the source', () => {
  const s = state({
    comboSlots: [],
    combatants: [
      combatant('a', 0, { hand: ['shield_team'] }),
      combatant('b', 1),
      combatant('ally', 0),
      combatant('dead', 0, { alive: false })
    ]
  });
  const after = play(s, 0, 'shield_team').state;
  assert.equal(after.combatants[0]!.block, 4, 'the source is shielded too');
  assert.equal(after.combatants[1]!.block, 0, 'enemies gain nothing');
  assert.equal(after.combatants[2]!.block, 4);
  assert.equal(after.combatants[3]!.block, 0, 'dead allies gain nothing');
});

test("block from an ally's team shield lasts until the recipient's turn start in the following round", () => {
  let s = state({
    comboSlots: [],
    combatants: [combatant('a', 0, { hand: ['shield_team', 'mend'] }), combatant('e', 1, { hand: ['mend'] }), combatant('ally', 0, { hand: ['mend'] })]
  });
  s = play(s, 0, 'shield_team').state;
  const next = () => { s = resolve(resolve(s, { kind: 'END_TURN' }, cards).state, null, cards).state; s = resolve(s, null, cards).state; };
  next(); // the enemy's turn
  assert.equal(s.combatants[2]!.block, 4, 'the shield still covers the ally through the enemy turn');
  next(); // the ally's own turn
  assert.equal(s.activeIndex, 2);
  assert.equal(s.combatants[2]!.block, 4, "the shield survives the recipient's turn start");
  next(); // the round wraps
  next(); // the enemy's turn
  assert.equal(s.turnNumber, 2);
  assert.equal(s.combatants[2]!.block, 4, 'the shield carries into the following round');
  next(); // the ally's turn in the following round
  assert.equal(s.combatants[2]!.block, 0, "the shield clears at the recipient's turn start in the following round");
});

// --- Clamping and lifecycle ---

test('status amounts clamp at ±99 when stacking', () => {
  // Pushing past the ceiling clamps at 99.
  const top = state({ combatants: [combatant('a', 0, { hand: ['buff'], statuses: { strength: { amount: 98, duration: 9 } } }), combatant('b', 1)] });
  let s = play(top, 0, 'buff').state;
  assert.equal(s.combatants[0]!.statuses.strength!.amount, 99);

  // Pushing past the floor clamps at -99.
  const bottom = state({ combatants: [combatant('a', 0, { hand: ['drain'], statuses: { strength: { amount: -60, duration: 9 } } }), combatant('b', 1)] });
  s = play(bottom, 0, 'drain').state;
  assert.equal(s.combatants[0]!.statuses.strength!.amount, -99);
});

test('statuses decrement at their owner turn start and are removed when exhausted', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['attack'] }), combatant('b', 1, { statuses: { strength: { amount: 2, duration: 1 } } })] });
  const after = round(s); // b's turn start decrements duration 1 to 0 -> removed
  assert.equal(after.combatants[1]!.statuses.strength, undefined, 'duration 1 expires at the owner next turn start');
});

// --- Status behaviour hooks ---

test('onTurnEnd status hooks run for the outgoing combatant only', () => {
  // No shipped status uses onTurnEnd yet, so a stub table stands in: each hook costs its owner 1 HP.
  const behaviours: StatusBehaviours = { mark: { onTurnEnd: owner => { owner.hp -= 1; } } };
  const marked = { mark: { amount: 1, duration: 3 } };
  const s = state({ phase: 'TURN_END', combatants: [combatant('a', 0, { statuses: marked }), combatant('b', 1, { statuses: marked })] });
  const result = resolve(s, null, cards, {}, behaviours);
  assert.equal(result.state.combatants[0]!.hp, 19, 'the outgoing combatant runs its turn-end hooks');
  assert.equal(result.state.combatants[1]!.hp, 20, 'the incoming combatant does not');
});

// --- Disarm ---

test('disarm lands on the targeted enemy and stacks by the longer duration', () => {
  const local = new Map(cards);
  local.set(...card('disarm', { action: [{ kind: 'disarm', duration: 1 }] }));
  local.set(...card('long_disarm', { action: [{ kind: 'disarm', duration: 2 }] }));
  let s = state({ combatants: [combatant('a', 0, { hand: ['long_disarm', 'disarm'] }), combatant('b', 1)] });
  s = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }, local).state;
  s = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }, local).state;
  assert.equal(s.combatants[0]!.statuses.disarm, undefined, 'the source is not disarmed');
  assert.deepEqual(s.combatants[1]!.statuses.disarm, { amount: 0, duration: 2 });
});

test('a 1-turn disarm lasts through the victim next turn and is gone at its end', () => {
  const s = state({ combatants: [combatant('a', 0, { hand: ['defend'] }), combatant('b', 1, { statuses: { disarm: { amount: 0, duration: 1 } } })] });
  const victimTurn = resolve(resolve(resolve(s, { kind: 'END_TURN' }, cards).state, null, cards).state, null, cards).state;
  assert.equal(victimTurn.activeIndex, 1);
  assert.equal(victimTurn.phase, 'MAIN');
  assert.deepEqual(victimTurn.combatants[1]!.statuses.disarm, { amount: 0, duration: 1 }, 'still disarmed during their turn');
  const after = resolve(victimTurn, { kind: 'END_TURN' }, cards).state;
  const next = resolve(after, null, cards).state;
  assert.equal(next.combatants[1]!.statuses.disarm, undefined, 'disarm counts down at the victim turn end');
});
