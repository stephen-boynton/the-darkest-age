import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattleFromSpecs, resolve, STATUS_BEHAVIOURS, TRAIT_KINDS } from '../src/rules/index.js';
import { runStatusHooks } from '../src/rules/statuses.js';
import type { BattleEvent, BattleState, CardDefinition, Combatant, CombatantSpec, Trait } from '../src/rules/types.js';
import { BattleSession } from '../src/session/index.js';
import { withSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];
const cards = new Map([
  card('strike', { action: [{ kind: 'damage', amount: 6 }] }),
  card('tap', { action: [{ kind: 'damage', amount: 1 }] }),
  card('sweep', { action: [{ kind: 'damageAll', amount: 5 }] }),
  card('backlash', { action: [{ kind: 'loseHp', amount: 3 }] }),
  card('ember', { colour: 'red', combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } })
]);

const immune: Trait = { kind: 'firstDamageImmunity' };

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 9, maxEnergy: 9,
  block: 0, deck: ['x', 'y'], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (combatants: Combatant[], overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null, comboSlots: [], combatants, ...overrides
});

const play = (s: BattleState, cardId: string, targetIndex?: number) => {
  const hand = s.combatants[s.activeIndex]!.hand;
  return resolve(s, { kind: 'PLAY_CARD', cardIndex: hand.indexOf(cardId), row: 'action', ...(targetIndex === undefined ? {} : { targetIndex }) }, cards);
};

/** Ends the active turn and advances to the next turn's MAIN. */
const endTurn = (s: BattleState): BattleState => resolve(resolve(s, { kind: 'END_TURN' }, cards).state, null, cards).state;

const ofType = <T extends BattleEvent['type']>(events: BattleEvent[], type: T) =>
  events.filter((e): e is Extract<BattleEvent, { type: T }> => e.type === type);

const spec = (id: string, team: number, trait?: Trait): CombatantSpec => ({
  id, name: id, team, controller: 'ai', classId: id, maxHp: 30, energy: 3, handDraw: 2, initiativeBonus: 0, deck: 'd', ...(trait ? { trait } : {})
});
const decks = new Map([['d', { cards: ['strike', 'strike', 'strike', 'strike', 'strike', 'strike', 'strike', 'strike'] }]]);

test('the trait catalogue is closed', () => {
  assert.deepEqual([...TRAIT_KINDS], ['startingBlock', 'firstDamageImmunity']);
});

// --- startingBlock ---

test('startingBlock: the owner opens the battle holding that much block; trait-less combatants hold none', () => {
  const battle = createBattleFromSpecs([spec('warden', 0, { kind: 'startingBlock', amount: 10 }), spec('foe', 1)], 3, decks);
  assert.deepEqual(battle.combatants.map(c => [c.block, c.expiringBlock]), [[10, 0], [0, 0]]);
  assert.deepEqual(battle.combatants[0]!.trait, { kind: 'startingBlock', amount: 10 });
  assert.equal(battle.combatants[1]!.trait, undefined);
});

test('startingBlock is ordinary round-1 block: it survives round 1 and clears at the owner\'s round-2 turn start', () => {
  let s = createBattleFromSpecs([spec('warden', 0, { kind: 'startingBlock', amount: 10 }), spec('foe', 1)], 3, decks);
  // End every turn without playing: block stays put through round 1.
  while (s.turnNumber === 1) {
    assert.equal(s.combatants[0]!.block, 10, 'round 1 keeps the starting block');
    s = endTurn(s);
  }
  while (s.activeIndex !== 0) {
    assert.equal(s.combatants[0]!.block, 10, 'round 2 keeps it until the owner\'s turn starts');
    s = endTurn(s);
  }
  assert.equal(s.combatants[0]!.block, 0);
});

// --- firstDamageImmunity ---

test('firstDamageImmunity negates the first damage hit whole, leaves block untouched, then the next hit lands', () => {
  const s = state([combatant('a', 0, { hand: ['strike', 'strike'] }), combatant('p', 1, { trait: immune, traitSpent: false, block: 2, expiringBlock: 2 })]);
  const first = play(s, 'strike', 1);
  assert.deepEqual(ofType(first.events, 'DamageDealt'), []);
  assert.deepEqual(ofType(first.events, 'TraitTriggered'), [{ type: 'TraitTriggered', combatantIndex: 1, kind: 'firstDamageImmunity', amount: 6 }]);
  assert.equal(first.state.combatants[1]!.hp, 20);
  assert.equal(first.state.combatants[1]!.block, 2, 'block is untouched');
  assert.equal(first.state.combatants[1]!.traitSpent, true);

  const second = play(first.state, 'strike', 1);
  assert.deepEqual(ofType(second.events, 'TraitTriggered'), []);
  assert.deepEqual(ofType(second.events, 'DamageDealt'), [{ type: 'DamageDealt', sourceIndex: 0, targetIndex: 1, amount: 4, blocked: 2, cause: 'damage' }]);
});

test('firstDamageImmunity negates one damageAll hit on its owner only', () => {
  const s = state([combatant('a', 0, { hand: ['sweep'] }), combatant('p', 1, { trait: immune, traitSpent: false }), combatant('q', 1)]);
  const { state: after, events } = play(s, 'sweep');
  assert.deepEqual(after.combatants.map(c => c.hp), [20, 20, 15]);
  assert.equal(ofType(events, 'TraitTriggered').length, 1);
});

test('firstDamageImmunity covers combo-effect damage', () => {
  const s = state([combatant('a', 0, { hand: ['ember'] }), combatant('b', 0), combatant('p', 1, { trait: immune, traitSpent: false })], {
    comboSlots: [{ cardId: 'ember', ownerIndex: 1, key: 'strike', stagedTurn: 1, targetIndex: 2 }]
  });
  const hand = s.combatants[0]!.hand;
  const { state: after, events } = resolve(s, { kind: 'PLAY_CARD', cardIndex: hand.indexOf('ember'), row: 'stage', targetIndex: 2 }, cards);
  assert.equal(ofType(events, 'ComboFired').length, 1);
  assert.equal(ofType(events, 'TraitTriggered').length, 1, 'the first combo hit is negated');
  assert.equal(after.combatants[2]!.hp, 12, 'the second combo hit lands');
});

test('poison, HP loss and zero-damage hits neither trigger nor spend firstDamageImmunity', () => {
  const owner = combatant('p', 0, { trait: immune, traitSpent: false, hand: ['backlash'], statuses: { poison: { amount: 2, duration: 2 } } });
  const s = state([owner, combatant('b', 1, { hand: ['tap'], statuses: { strength: { amount: -5, duration: 2 } } })]);
  const events: BattleEvent[] = [];
  runStatusHooks(s, s.combatants[0]!, 'onTurnStart', events, STATUS_BEHAVIOURS);
  assert.equal(s.combatants[0]!.hp, 18, 'poison ticks through');
  const lost = play(s, 'backlash');
  assert.equal(lost.state.combatants[0]!.hp, 15, 'HP loss goes through');
  const ended = endTurn(lost.state);
  const tapped = play(ended, 'tap', 0);
  assert.deepEqual(ofType(tapped.events, 'TraitTriggered'), [], 'a hit clamped to 0 does not spend it');
  assert.equal(tapped.state.combatants[0]!.traitSpent, false);
});

// --- Session surface ---

test('a session opens with each startingBlock trait before round 1\'s roll, and shows whether a trait is spent', () => {
  const initial = createBattleFromSpecs([spec('warden', 0, { kind: 'startingBlock', amount: 10 }), spec('pyro', 1, immune), spec('foe', 1)], 3, decks);
  const session = new BattleSession(initial, cards);
  assert.deepEqual(session.openingEvents.slice(0, 2).map(e => e.type), ['TraitTriggered', 'InitiativeRolled']);
  assert.deepEqual(session.openingEvents[0], { type: 'TraitTriggered', combatantIndex: 0, kind: 'startingBlock', amount: 10 });
  const view = session.viewForSeat(0);
  assert.deepEqual(view.combatants.map(c => c.traitSpent), [false, false, undefined]);
  assert.equal(view.combatants[0]!.block, 10);
});
