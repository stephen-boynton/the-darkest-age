import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureCatalog } from './content-fixture.js';
import { createBattleFromSpecs } from '../src/rules/battle.js';
import { beliefState } from '../src/rules/belief-state.js';
import { rollInitiative } from '../src/rules/initiative.js';
import { resolve } from '../src/rules/resolve.js';
import { nextRandom } from '../src/rules/rng.js';
import { rollFace } from '../src/rules/roll.js';
import type { BattleEvent, BattleState, CardDefinition, Combatant, CombatantSpec, InitiativeEntry } from '../src/rules/types.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];
const cards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] }),
  card('brace', { action: [{ kind: 'defend', amount: 4 }], combo: { key: 'strike', effect: { kind: 'heal', amount: 3 }, expiresAfterTurn: 1 } }),
  card('snare', { action: [{ kind: 'damage', amount: 6 }], combo: { key: 'strike', effect: { kind: 'damage', amount: 6 }, expiresAfterTurn: 0 } })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

/** This round's order as given, first to last, with placeholder rolls. */
const order = (...indices: number[]): InitiativeEntry[] =>
  indices.map((combatantIndex, position) => ({ combatantIndex, roll: 20 - position, bonus: 0, total: 20 - position }));

const state = (combatants: Combatant[], overrides: Partial<BattleState> = {}): BattleState => ({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null, comboSlots: [], combatants,
  initiative: order(...combatants.map((_, index) => index)), ...overrides
});

/** Ends the active turn and runs the automatic steps until the next MAIN phase (or the battle's end). */
const endTurn = (s: BattleState): { state: BattleState; events: BattleEvent[] } => {
  let result = resolve(s, { kind: 'END_TURN' }, cards);
  const events = [...result.events];
  while (result.state.phase === 'TURN_END' || result.state.phase === 'TURN_START') {
    result = resolve(result.state, null, cards);
    events.push(...result.events);
  }
  return { state: result.state, events };
};

const initiativeOf = (events: readonly BattleEvent[]) =>
  events.filter((e): e is Extract<BattleEvent, { type: 'InitiativeRolled' }> => e.type === 'InitiativeRolled');

/** A state holding just combatants with these bonuses, all alive, to roll from `rngState`. */
const rollFrom = (rngState: number, bonuses: readonly number[]) =>
  rollInitiative(state(bonuses.map((initiativeBonus, i) => combatant(`c${i}`, i % 2, { initiativeBonus })), { rngState }));

/** Whether entries run highest total first, then highest bonus. */
const sorted = (entries: readonly InitiativeEntry[]) =>
  entries.every((entry, i) => i === 0 || entries[i - 1]!.total > entry.total || (entries[i - 1]!.total === entry.total && entries[i - 1]!.bonus >= entry.bonus));

// --- rollInitiative ---

test('each living combatant rolls a d20 in index order, drawn from the battle rng, and adds its bonus', () => {
  const { entries, rngState } = rollFrom(123, [3, -1, 0]);
  let rng = 123;
  const faces = [0, 1, 2].map(() => { const step = nextRandom(rng); rng = step.state; return rollFace(step.value, 20); });
  const byIndex = [...entries].sort((x, y) => x.combatantIndex - y.combatantIndex);
  assert.deepEqual(byIndex.map(e => [e.roll, e.bonus, e.total]), [[faces[0], 3, faces[0]! + 3], [faces[1], -1, faces[1]! - 1], [faces[2], 0, faces[2]]]);
  assert.ok(sorted(entries));
  if (new Set(entries.map(e => e.total)).size === 3) assert.equal(rngState, rng, 'no tie, no tiebreak draws');
});

test('the order sorts by total, then a tied total goes to the higher bonus', () => {
  // Bonuses 0 and 5: a tied total means the +0 rolled exactly five more. Find such a seed.
  const seed = [...Array(2000).keys()].find(s => { const { entries } = rollFrom(s, [0, 5]); return entries[0]!.total === entries[1]!.total; });
  assert.notEqual(seed, undefined, 'some seed ties the totals');
  const { entries, rngState } = rollFrom(seed!, [0, 5]);
  assert.deepEqual(entries.map(e => e.combatantIndex), [1, 0], 'the +5 wins the tie');
  assert.equal(rngState, nextRandom(nextRandom(seed!).state).state, 'a tie the bonus breaks draws nothing more');

  for (let s = 0; s < 500; s++) assert.ok(sorted(rollFrom(s, [2, 0, 2, -3]).entries), `seed ${s} sorts by total then bonus`);
});

test('a full tie (same total, same bonus) is broken by rng, drawing only for the tied group, deterministically', () => {
  const tiedSeeds = [...Array(3000).keys()].filter(s => { const { entries } = rollFrom(s, [0, 0, 0]); return entries[0]!.total === entries[1]!.total && entries[1]!.total !== entries[2]!.total; });
  assert.ok(tiedSeeds.length > 0, 'some seed ties the top two exactly');
  const leaders = new Set<number>();
  for (const seed of tiedSeeds) {
    const first = rollFrom(seed, [0, 0, 0]);
    assert.deepEqual(rollFrom(seed, [0, 0, 0]), first, 'the same seed breaks the tie the same way');
    let rng = seed;
    for (let draw = 0; draw < 3 + 2; draw++) rng = nextRandom(rng).state;
    assert.equal(first.rngState, rng, 'three rolls plus one tiebreak draw per member of the tied pair');
    leaders.add(first.entries[0]!.combatantIndex);
  }
  // Were ties broken by seat, the lower index of each pair would always lead; across seeds both seats of some pair must.
  const pairs = tiedSeeds.map(seed => rollFrom(seed, [0, 0, 0]).entries.slice(0, 2).map(e => e.combatantIndex));
  assert.ok(pairs.some(([first, second]) => first! > second!), 'the tiebreak is not seat order');
  assert.ok(leaders.size > 1);
});

test('the dead are never rolled', () => {
  const s = state([combatant('a', 0), combatant('b', 1, { alive: false, hp: 0 }), combatant('c', 1)]);
  for (let seed = 0; seed < 50; seed++) {
    const { entries } = rollInitiative({ ...s, rngState: seed });
    assert.deepEqual(entries.map(e => e.combatantIndex).sort(), [0, 2]);
  }
});

// --- battle start ---

const specs = (bonuses: readonly [number, number] = [0, 0]): CombatantSpec[] => [
  { id: 'p', name: 'P', team: 0, controller: 'human', classId: 'starter', maxHp: 40, energy: 3, handDraw: 3, initiativeBonus: bonuses[0], deck: 'player_starter' },
  { id: 'e', name: 'E', team: 1, controller: 'ai', classId: 'brute', maxHp: 40, energy: 3, handDraw: 5, initiativeBonus: bonuses[1], deck: 'enemy_starter' }
];

test('battle creation rolls round 1 after the shuffles, and the winner opens with its draw', () => {
  const winners = new Set<number>();
  for (let seed = 0; seed < 40; seed++) {
    const battle = createBattleFromSpecs(specs([1, 2]), seed, fixtureCatalog.decks);
    assert.equal(battle.initiative.length, 2);
    assert.ok(sorted(battle.initiative));
    assert.deepEqual(battle.initiative.map(e => e.bonus).sort(), [1, 2]);
    const winner = battle.initiative[0]!.combatantIndex;
    winners.add(winner);
    assert.equal(battle.activeIndex, winner);
    assert.deepEqual(battle.combatants.map(c => c.hand.length), battle.combatants.map((c, i) => i === winner ? c.handDraw : 0), `seed ${seed}: only the winner is dealt`);
    assert.deepEqual(createBattleFromSpecs(specs([1, 2]), seed, fixtureCatalog.decks), battle, 'same seed, same battle');
  }
  assert.deepEqual([...winners].sort(), [0, 1], 'either seat can win round 1');
});

test('over many seeds, a +4 bonus acts first more often than a +0', () => {
  let bonusFirst = 0;
  const seeds = 400;
  for (let seed = 0; seed < seeds; seed++) {
    // Alternate which seat holds the bonus, so seat order cannot account for the difference.
    const bonuses: [number, number] = seed % 2 === 0 ? [4, 0] : [0, 4];
    const battle = createBattleFromSpecs(specs(bonuses), seed, fixtureCatalog.decks);
    if (battle.combatants[battle.activeIndex]!.initiativeBonus === 4) bonusFirst++;
  }
  // d20+4 against d20 goes first 69.5% of the time (ties to the bonus); even chance would be 50%.
  assert.ok(bonusFirst > seeds * 0.6, `+4 went first ${bonusFirst} of ${seeds}`);
});

// --- round wrap ---

test('at the end of the order the round wraps: InitiativeRolled, then TurnStarted for the new first entry', () => {
  const s = state([combatant('a', 0), combatant('b', 1), combatant('c', 1)], { activeIndex: 1, initiative: order(0, 2, 1) });
  const { state: next, events } = endTurn(s);
  const rolled = initiativeOf(events);
  assert.equal(rolled.length, 1);
  assert.equal(rolled[0]!.turnNumber, 2);
  assert.deepEqual(next.initiative, rolled[0]!.order);
  assert.deepEqual(rollInitiative({ ...s, turnNumber: 2 }).entries, next.initiative, 'the roll is rollInitiative from the rng at the wrap');
  const types = events.map(e => e.type);
  assert.deepEqual(types.slice(types.indexOf('InitiativeRolled'), types.indexOf('InitiativeRolled') + 2), ['InitiativeRolled', 'TurnStarted']);
  assert.deepEqual(events.find(e => e.type === 'TurnStarted'), { type: 'TurnStarted', turnNumber: 2, activeIndex: next.initiative[0]!.combatantIndex });
  assert.equal(next.activeIndex, next.initiative[0]!.combatantIndex);
  assert.equal(next.turnNumber, 2);
});

test('within a round the next actor is the next entry in the order, not the next seat, and nothing is rolled', () => {
  let s = state([combatant('a', 0), combatant('b', 1), combatant('c', 1)], { activeIndex: 2, initiative: order(2, 0, 1) });
  const first = endTurn(s);
  assert.equal(first.state.activeIndex, 0);
  assert.equal(first.state.turnNumber, 1);
  assert.deepEqual(initiativeOf(first.events), []);
  s = endTurn(first.state).state;
  assert.equal(s.activeIndex, 1);
  assert.equal(s.turnNumber, 1);
  assert.deepEqual(s.initiative, order(2, 0, 1));
});

test('the same seed gives the same order every round, and some seed reorders round 2', () => {
  const orders = (seed: number, rounds: number): number[][] => {
    let s = createBattleFromSpecs([...specs(), { ...specs()[1]!, id: 'f', name: 'F' }], seed, fixtureCatalog.decks);
    const seen = [s.initiative.map(e => e.combatantIndex)];
    while (seen.length < rounds) {
      const { state: next, events } = endTurn(s);
      for (const rolled of initiativeOf(events)) seen.push(rolled.order.map(e => e.combatantIndex));
      s = next;
    }
    return seen;
  };
  for (let seed = 0; seed < 10; seed++) assert.deepEqual(orders(seed, 4), orders(seed, 4));
  const reordered = [...Array(20).keys()].find(seed => { const [round1, round2] = orders(seed, 2); return JSON.stringify(round1) !== JSON.stringify(round2); });
  assert.notEqual(reordered, undefined, 'the order is re-rolled, not fixed for the battle');
});

// --- deaths ---

test('a combatant killed mid-round loses its turn: the order passes over it', () => {
  const s = state([combatant('a', 0, { hand: ['attack'] }), combatant('b', 1), combatant('c', 1, { hp: 6 })], { initiative: order(0, 2, 1) });
  const killed = resolve(s, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 }, cards).state;
  assert.equal(killed.combatants[2]!.alive, false);
  const { state: next, events } = endTurn(killed);
  assert.equal(next.activeIndex, 1);
  assert.equal(next.turnNumber, 1);
  assert.deepEqual(events.filter(e => e.type === 'TurnStarted'), [{ type: 'TurnStarted', turnNumber: 1, activeIndex: 1 }]);
});

test('a combatant dead when the round wraps is not rolled into the new order', () => {
  const s = state([combatant('a', 0), combatant('b', 1, { alive: false, hp: 0 }), combatant('c', 1)], { activeIndex: 2, initiative: order(0, 2) });
  const { state: next, events } = endTurn(s);
  assert.deepEqual(initiativeOf(events)[0]!.order.map(e => e.combatantIndex).sort(), [0, 2]);
  assert.notEqual(next.activeIndex, 1);
});

test('a combatant killed by an unpaired action at the round boundary is not in the new order', () => {
  // a's snare expires at the wrap into round 2 and its action kills c; b fights on for team 1.
  const s = state([combatant('a', 0), combatant('b', 1), combatant('c', 1, { hp: 6 })], {
    activeIndex: 2, initiative: order(0, 1, 2),
    comboSlots: [{ cardId: 'snare', ownerIndex: 0, key: 'strike', stagedTurn: 1, targetIndex: 2 }]
  });
  const { state: next, events } = endTurn(s);
  assert.equal(next.combatants[2]!.alive, false);
  const types = events.map(e => e.type);
  assert.ok(types.indexOf('ActorDied') < types.indexOf('InitiativeRolled'), 'the unpaired action resolves before the roll');
  assert.deepEqual(next.initiative.map(e => e.combatantIndex).sort(), [0, 1]);
});

test('an unpaired action that decides the battle at the boundary ends it without a new roll', () => {
  const s = state([combatant('a', 0), combatant('c', 1, { hp: 6 })], {
    activeIndex: 1, initiative: order(0, 1),
    comboSlots: [{ cardId: 'snare', ownerIndex: 0, key: 'strike', stagedTurn: 1, targetIndex: 1 }]
  });
  const { state: next, events } = endTurn(s);
  assert.equal(next.phase, 'BATTLE_OVER');
  assert.deepEqual(initiativeOf(events), []);
});

// --- double turn ---

test('double turn: last in round 1 and first in round 2 runs back to back, with block and slot expiry keyed to the round', () => {
  // b acts last in round 1 holding 5 block gained this round and a brace staged on turn 0; its +100 bonus wins round 2.
  const s = state([combatant('a', 0), combatant('b', 1, { initiativeBonus: 100, block: 5, hand: ['attack'], deck: ['attack', 'attack', 'attack', 'attack'] })], {
    activeIndex: 1, initiative: order(0, 1),
    comboSlots: [{ cardId: 'brace', ownerIndex: 1, key: 'strike', stagedTurn: 0 }]
  });
  const { state: next, events } = endTurn(s);
  assert.deepEqual(events.map(e => e.type), ['HandDiscarded', 'ComboExpired', 'BlockGained', 'InitiativeRolled', 'TurnStarted', 'CardsDrawn']);
  assert.equal(next.turnNumber, 2);
  assert.equal(next.activeIndex, 1, 'b acts again');
  assert.deepEqual(next.initiative.map(e => e.combatantIndex), [1, 0]);
  assert.equal(next.combatants[1]!.block, 4, "round 1's 5 block clears at b's second turn start; the boundary action's 4 is round 2's");
  assert.deepEqual(next.comboSlots, []);

  const after = endTurn(next);
  assert.equal(after.state.activeIndex, 0);
  assert.equal(after.state.turnNumber, 2);
  assert.deepEqual(after.events.map(e => e.type), ['HandDiscarded', 'TurnStarted', 'CardsDrawn'], 'no second expiry and no roll mid-round');
  assert.equal(after.state.combatants[1]!.block, 4, "b's round-2 block holds through a's turn");
});

// --- belief state ---

test("the belief state's seed includes this round's initiative", () => {
  const s = state([combatant('a', 0, { deck: ['attack', 'brace', 'snare', 'attack'] }), combatant('b', 1, { deck: ['attack', 'brace', 'snare'] })]);
  const reordered = { ...s, initiative: [{ ...s.initiative[0]!, roll: 3, total: 3 }, s.initiative[1]!] };
  assert.notEqual(beliefState(s).rngState, beliefState(reordered).rngState);
});

test('the initiative die is configurable: a d6 rolls faces 1 to 6, and the wrap re-roll and round 1 honour RulesConfig', () => {
  const s = state([combatant('a', 0), combatant('b', 1), combatant('c', 0)], { rngState: 99 });
  for (let seed = 0; seed < 50; seed++) {
    for (const entry of rollInitiative({ ...s, rngState: seed }, 6).entries) assert.ok(entry.roll >= 1 && entry.roll <= 6, `d6 face ${entry.roll}`);
  }
  assert.deepEqual(rollInitiative(s).entries, rollInitiative(s, 20).entries, 'the default die is 20');

  const specs: CombatantSpec[] = [
    { id: 'a', name: 'a', team: 0, controller: 'human', classId: 'test', maxHp: 20, energy: 3, handDraw: 4, initiativeBonus: 0, deck: 'd' },
    { id: 'b', name: 'b', team: 1, controller: 'human', classId: 'test', maxHp: 20, energy: 3, handDraw: 4, initiativeBonus: 0, deck: 'd' }
  ];
  const decks = new Map([['d', { cards: ['attack', 'attack', 'attack', 'attack', 'attack'] }]]);
  for (let seed = 0; seed < 30; seed++) {
    const battle = createBattleFromSpecs(specs, seed, decks, { initiativeDie: 4 });
    for (const entry of battle.initiative) assert.ok(entry.roll >= 1 && entry.roll <= 4, `round 1 d4 face ${entry.roll}`);
    let result = resolve(battle, { kind: 'END_TURN' }, cards, { initiativeDie: 4 });
    result = resolve(result.state, null, cards, { initiativeDie: 4 });
    result = resolve(result.state, { kind: 'END_TURN' }, cards, { initiativeDie: 4 });
    while (result.state.phase === 'TURN_END' || result.state.phase === 'TURN_START') result = resolve(result.state, null, cards, { initiativeDie: 4 });
    for (const entry of result.state.initiative) assert.ok(entry.roll >= 1 && entry.roll <= 4, `wrap d4 face ${entry.roll}`);
  }
});

// --- opening ---

/** Two per side, seats interleaved, so a team-first order cannot fall out of seat order. */
const squads = (): CombatantSpec[] => [
  { ...specs()[0]!, id: 'p1', name: 'P1' }, { ...specs()[1]!, id: 'e1', name: 'E1' },
  { ...specs()[0]!, id: 'p2', name: 'P2' }, { ...specs()[1]!, id: 'e2', name: 'E2' }
];
const teamsOf = (battle: BattleState) => battle.initiative.map(e => battle.combatants[e.combatantIndex]!.team);

test('a teamFirst opening puts that team first in round 1, each side keeping its rolled order', () => {
  for (const team of [0, 1]) {
    for (let seed = 0; seed < 40; seed++) {
      const plain = createBattleFromSpecs(squads(), seed, fixtureCatalog.decks);
      const battle = createBattleFromSpecs(squads(), seed, fixtureCatalog.decks, { opening: { kind: 'teamFirst', team } });
      const expected = [...plain.initiative.filter(e => plain.combatants[e.combatantIndex]!.team === team), ...plain.initiative.filter(e => plain.combatants[e.combatantIndex]!.team !== team)];
      assert.deepEqual(battle.initiative, expected, `seed ${seed}: team ${team}, then the rest, each in rolled order`);
      assert.deepEqual(teamsOf(battle), [team, team, 1 - team, 1 - team]);
      assert.equal(battle.activeIndex, battle.initiative[0]!.combatantIndex);
      assert.equal(battle.combatants[battle.activeIndex]!.hand.length, battle.combatants[battle.activeIndex]!.handDraw, 'the opener is dealt');
    }
  }
});

test('a teamFirst opening draws the same rng as a plain roll', () => {
  for (let seed = 0; seed < 40; seed++) {
    const plain = createBattleFromSpecs(squads(), seed, fixtureCatalog.decks);
    const battle = createBattleFromSpecs(squads(), seed, fixtureCatalog.decks, { opening: { kind: 'teamFirst', team: 0 } });
    assert.equal(battle.rngState, plain.rngState, `seed ${seed}`);
  }
});

test('an initiative opening, or none, is the plain roll', () => {
  for (let seed = 0; seed < 20; seed++) {
    assert.deepEqual(createBattleFromSpecs(squads(), seed, fixtureCatalog.decks, { opening: { kind: 'initiative' } }), createBattleFromSpecs(squads(), seed, fixtureCatalog.decks));
  }
});

test('a surprise opening rolls only the surprising team, and the surprised side first starts a turn in round 2', () => {
  for (let seed = 0; seed < 20; seed++) {
    let battle = createBattleFromSpecs(squads(), seed, fixtureCatalog.decks, { opening: { kind: 'surprise', team: 1 } });
    assert.deepEqual(teamsOf(battle), [1, 1], `seed ${seed}: only team 1 is in round 1`);
    assert.ok(sorted(battle.initiative));
    const events: BattleEvent[] = [];
    while (battle.combatants[battle.activeIndex]!.team !== 0) {
      const step = endTurn(battle);
      events.push(...step.events);
      battle = step.state;
    }
    const started = events.filter((e): e is Extract<BattleEvent, { type: 'TurnStarted' }> => e.type === 'TurnStarted');
    assert.equal(started.filter(e => e.turnNumber === 1).length, 1, 'round 1 holds just the second team-1 turn after the opener');
    assert.equal(started.at(-1)!.turnNumber, 2, "the surprised side's first turn is in round 2");
    const rolled = initiativeOf(events);
    assert.equal(rolled.length, 1);
    assert.deepEqual(rolled[0]!.order.map(e => e.combatantIndex).sort(), [0, 1, 2, 3], "round 2's roll includes everyone");
  }
});

test('an opening whose team has no combatant throws', () => {
  assert.throws(() => createBattleFromSpecs(squads(), 1, fixtureCatalog.decks, { opening: { kind: 'surprise', team: 2 } }), /team 2/);
  assert.throws(() => createBattleFromSpecs(squads(), 1, fixtureCatalog.decks, { opening: { kind: 'teamFirst', team: 5 } }), /team 5/);
});
