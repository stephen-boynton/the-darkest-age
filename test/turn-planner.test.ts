import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseEnemyIntent, nextRandom } from '../src/rules/index.js';
import { BattleSession } from '../src/session/index.js';
import { runBalance } from '../src/sim/index.js';
import { fixtureCatalog } from './content-fixture.js';
import type { BattleState, CardDefinition, Combatant } from '../src/rules/types.js';

// Scenario tests drive the policy seam only: they assert the intent chosen, never search internals or weights.

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, synergyCost: 1, ...def
} as CardDefinition];

const cards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] }),
  card('defend', { colour: 'blue', action: [{ kind: 'defend', amount: 5 }] }),
  card('sweep', { action: [{ kind: 'damageAll', amount: 5 }] }),
  card('venom', { colour: 'green', action: [{ kind: 'poison', amount: 3, duration: 3 }] }),
  card('scout', { colour: 'blue', action: [{ kind: 'draw', amount: 2 }] }),
  card('mend', { colour: 'green', action: [{ kind: 'heal', amount: 4 }] }),
  card('guard', { colour: 'blue', action: [{ kind: 'defendOther', amount: 5 }] }),
  card('ember', { synergy: { effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('spark', { synergy: { fallback: [{ kind: 'damage', amount: 2 }], effect: { kind: 'damage', amount: 3 }, expiresAfterTurn: 1 } }),
  card('heavy', { actionCost: 2, action: [{ kind: 'damage', amount: 12 }] })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'ai', classId: 'test', handDraw: 4, alive: true, hp: 30, maxHp: 30, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});
const planner = (overrides: Partial<Combatant> = {}) => combatant('ai', 1, { aiProfile: 'planner', ...overrides });
const hero = (id: string, overrides: Partial<Combatant> = {}) => combatant(id, 0, { controller: 'human', ...overrides });

/** The planner is always the last combatant and active. */
const battle = (combatants: Combatant[], overrides: Partial<BattleState> = {}): BattleState => ({
  phase: 'MAIN', turnNumber: 1, activeIndex: combatants.length - 1, rngState: 7, winnerTeam: null,
  synergySlots: combatants.map(() => null), combatants, ...overrides
});

test('the planner takes a lethal play over a bigger non-lethal one', () => {
  const s = battle([hero('a', { hp: 6 }), hero('b'), planner({ hand: ['sweep', 'attack'], energy: 1 })]);
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 1, row: 'action', targetIndex: 0 });
});

test('the planner targets the enemy it can kill rather than the first one', () => {
  const s = battle([hero('a'), hero('b', { hp: 5 }), planner({ hand: ['attack'], energy: 1 })]);
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 });
});

test('the planner defends when the only alternative leaves it dead', () => {
  // The hero draws one attack a turn with one energy: whatever it draws, it deals 6.
  const s = battle([
    hero('a', { deck: ['attack', 'attack', 'attack'], handDraw: 1, maxEnergy: 1, energy: 1 }),
    planner({ hp: 5, hand: ['attack', 'defend'], energy: 1 })
  ]);
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 1, row: 'action' });
});

test('the planner wins the battle outright when it can, whatever else is on offer', () => {
  const s = battle([hero('a', { hp: 12 }), planner({ hand: ['mend', 'attack', 'heavy'], energy: 2, hp: 3 })]);
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 2, row: 'action', targetIndex: 0 });
});

test('the planner returns the same intent for the same state and profile, leaving the state unmutated', () => {
  const s = battle([hero('a'), hero('b', { hp: 9 }), planner({ hand: ['attack', 'venom', 'defend', 'heavy'], energy: 3 })]);
  const frozen = structuredClone(s);
  assert.deepEqual(chooseEnemyIntent(s, cards), chooseEnemyIntent(structuredClone(s), cards));
  assert.deepEqual(s, frozen);
});

/** A random mid-battle state for the planner: random hands, hp, block, statuses and staged slots. */
function randomState(seed: number): BattleState {
  let rng = seed >>> 0;
  const roll = (n: number): number => { const next = nextRandom(rng); rng = next.state; return Math.floor(next.value * n); };
  const ids = [...cards.keys()];
  const pick = (count: number) => Array.from({ length: count }, () => ids[roll(ids.length)]!);
  const heroes = Array.from({ length: 1 + roll(3) }, (_, i) => hero(`h${i}`, {
    hp: 1 + roll(30), block: roll(8), deck: pick(4), discard: pick(roll(4)),
    statuses: roll(3) === 0 ? { poison: { amount: 1 + roll(3), duration: 1 + roll(3) } } : {}
  }));
  const allies = Array.from({ length: roll(2) }, (_, i) => combatant(`m${i}`, 1, { aiProfile: 'planner', hp: 1 + roll(30), deck: pick(4) }));
  const actor = planner({ hp: 1 + roll(30), energy: roll(5), hand: pick(roll(6)), deck: pick(roll(5)), discard: pick(roll(3)), statuses: roll(3) === 0 ? { strength: { amount: 2, duration: 2 } } : {} });
  const combatants = [...heroes, ...allies, actor];
  const s = battle(combatants, { turnNumber: 1 + roll(5), rngState: roll(1000) });
  for (let i = 0; i < combatants.length - 1; i++) {
    if (roll(4) === 0) s.synergySlots[i] = { cardId: roll(2) ? 'ember' : 'spark', ownerIndex: i, colour: 'red', stagedTurn: s.turnNumber };
  }
  return s;
}

test('every intent the planner returns is accepted by the session, across many generated states', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const session = new BattleSession(randomState(seed), cards, { comboScope: seed % 2 ? 'team' : 'any' });
    // Play the planner's whole turn, re-planning after every play.
    for (let step = 0; step < 20 && session.state.phase === 'MAIN' && session.state.activeIndex === session.state.combatants.length - 1; step++) {
      const intent = chooseEnemyIntent(session.state, cards, { comboScope: seed % 2 ? 'team' : 'any' });
      const { rejection } = session.submitIntent(session.state.activeIndex, intent);
      assert.equal(rejection, undefined, `seed ${seed}: ${JSON.stringify(intent)} rejected: ${rejection}`);
      if (intent.kind === 'END_TURN') break;
    }
  }
});

test('whole planner-vs-planner battles on fixture content never submit a rejected intent', () => {
  const report = runBalance({
    matchups: [
      { name: 'duel', seats: [{ team: 0, classId: 'duelist', aiProfile: 'planner' }, { team: 1, classId: 'duelist', aiProfile: 'planner' }] },
      { name: 'coop', seats: [{ team: 0, classId: 'skirmisher', aiProfile: 'planner' }, { team: 0, classId: 'skirmisher', aiProfile: 'planner' }, { team: 1, classId: 'wight', aiProfile: 'rules' }], comboScope: 'any' }
    ],
    seeds: { from: 0, count: 4 }, turnCap: 40
  }, { catalog: fixtureCatalog });
  for (const matchup of report.matchups) assert.equal(matchup.health.rejections, 0, matchup.name);
});

// --- No cheating: the planner decides only from what its seat could know ---

/** The same state with every deck reordered and a different rngState: only hidden information differs. */
function withHiddenInfoChanged(s: BattleState, seed: number): BattleState {
  const other = structuredClone(s);
  let rng = seed;
  for (const c of other.combatants) {
    for (let i = c.deck.length - 1; i > 0; i--) {
      const next = nextRandom(rng); rng = next.state;
      const j = Math.floor(next.value * (i + 1));
      [c.deck[i], c.deck[j]] = [c.deck[j]!, c.deck[i]!];
    }
  }
  other.rngState = (s.rngState + 1 + seed) >>> 0;
  return other;
}

test('the planner gives the same intent when only deck order and rngState differ', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const s = randomState(seed);
    assert.deepEqual(chooseEnemyIntent(withHiddenInfoChanged(s, seed * 7919), cards), chooseEnemyIntent(s, cards), `seed ${seed}`);
  }
});

test('with a draw card in hand, the planner cannot peek at its own deck order', () => {
  // Drawn from the real deck, scout would show whether the lethal heavy sits on top; the planner must not know.
  for (let seed = 1; seed <= 60; seed++) {
    const s = battle([hero('a', { hp: 12 }), planner({ hand: ['scout', 'defend'], energy: 3, deck: ['heavy', 'mend', 'defend', 'attack', 'venom', 'defend'] })], { rngState: seed });
    const heavyOnTop = structuredClone(s);
    heavyOnTop.combatants[1]!.deck = ['mend', 'defend', 'attack', 'venom', 'defend', 'heavy'];
    const heavyAtBottom = structuredClone(s);
    heavyAtBottom.combatants[1]!.deck = ['heavy', 'mend', 'defend', 'attack', 'venom', 'defend'];
    assert.deepEqual(chooseEnemyIntent(heavyOnTop, cards), chooseEnemyIntent(heavyAtBottom, cards), `seed ${seed}`);
  }
});

test("another combatant's hand, which is empty by rule during the planner's turn, is hidden if it isn't", () => {
  const s = battle([hero('a', { hand: ['attack', 'attack'], deck: ['defend', 'defend'] }), planner({ hand: ['attack', 'defend'], energy: 1, hp: 8 })]);
  const swapped = structuredClone(s);
  swapped.combatants[0]!.hand = ['defend', 'defend'];
  swapped.combatants[0]!.deck = ['attack', 'attack'];
  assert.deepEqual(chooseEnemyIntent(swapped, cards), chooseEnemyIntent(s, cards));
});

// --- Node budget ---

test('when the node budget runs out, the planner still returns a legal intent, and plays a whole turn legally', () => {
  // Ten cards, ten energy and four targets: far more plans than any node budget covers.
  const hand = ['attack', 'venom', 'heavy', 'sweep', 'attack', 'scout', 'venom', 'heavy', 'guard', 'attack'];
  const s = battle([hero('a'), hero('b'), hero('c'), hero('d'), combatant('m', 1), planner({ hand, energy: 10, maxEnergy: 10, deck: ['attack', 'defend', 'heavy', 'venom'] })]);
  const session = new BattleSession(s, cards);
  let plays = 0;
  for (;;) {
    const intent = chooseEnemyIntent(session.state, cards);
    const { rejection } = session.submitIntent(session.state.activeIndex, intent);
    assert.equal(rejection, undefined, `${JSON.stringify(intent)} rejected: ${rejection}`);
    if (intent.kind === 'END_TURN') break;
    plays++;
  }
  assert.ok(plays >= 5, `the planner spent its energy (${plays} plays)`);
});

// --- Full end-of-turn scoring ---

/** Plays the active planner's whole turn through a session, returning the intents it chose. */
function playTurn(s: BattleState, config = {}): ReturnType<typeof chooseEnemyIntent>[] {
  const session = new BattleSession(s, cards, config);
  const intents: ReturnType<typeof chooseEnemyIntent>[] = [];
  for (;;) {
    const intent = chooseEnemyIntent(session.state, cards, config);
    const { rejection } = session.submitIntent(session.state.activeIndex, intent);
    assert.equal(rejection, undefined);
    intents.push(intent);
    if (intent.kind === 'END_TURN' || session.state.phase !== 'MAIN') return intents;
  }
}

/** A hero whose every turn deals 6: one attack drawn, one energy. */
const striker = (id: string, overrides: Partial<Combatant> = {}) =>
  hero(id, { deck: ['attack', 'attack', 'attack'], handDraw: 1, maxEnergy: 1, energy: 1, ...overrides });

test('the planner closes a pairable combo when that scores best', () => {
  const s = battle([hero('a'), combatant('m', 1), planner({ hand: ['attack', 'ember'], energy: 1 })]);
  s.synergySlots[1] = { cardId: 'ember', ownerIndex: 1, colour: 'red', stagedTurn: 1 };
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 1, row: 'synergy', targetIndex: 0 });
});

test('the planner declines to stage a synergy card when staging is worse than the alternatives', () => {
  const s = battle([hero('a'), planner({ hand: ['spark', 'attack'], energy: 1 })]);
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 1, row: 'action', targetIndex: 0 });
});

test('the planner stages a synergy card for its ally to close when it has nothing better to do', () => {
  const s = battle([hero('a'), combatant('m', 1, { deck: ['ember', 'ember'] }), planner({ hand: ['ember'], energy: 1 })]);
  assert.deepEqual(playTurn(s)[0], { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy', targetIndex: 0 });
});

test('the planner poisons rather than ending its turn with the energy unspent', () => {
  const s = battle([hero('a'), planner({ hand: ['venom'], energy: 1 })]);
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 });
});

test('the planner blocks damage it expects to take when it has nothing better to do', () => {
  const s = battle([striker('a'), planner({ hand: ['defend'], energy: 1 })]);
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' });
});

test("the planner doesn't end its turn with a positive-value affordable play unused", () => {
  const s = battle([striker('a'), planner({ hand: ['defend', 'venom', 'mend'], energy: 2 })]);
  const intents = playTurn(s);
  const plays = intents.filter(intent => intent.kind === 'PLAY_CARD');
  assert.equal(plays.length, 2, `both energy spent before ending: ${JSON.stringify(intents)}`);
  assert.equal(intents.at(-1)!.kind, 'END_TURN');
});
