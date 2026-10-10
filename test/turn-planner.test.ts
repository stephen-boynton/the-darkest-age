import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseEnemyIntent, nextRandom, vulnerableKey } from '../src/rules/index.js';
import { BattleSession } from '../src/session/index.js';
import { runBalance } from '../src/sim/index.js';
import { fixtureCatalog } from './content-fixture.js';
import type { TurnPlanProfile } from '../src/rules/ai-profiles.js';
import { AI_PROFILES } from '../src/rules/ai-profiles.js';
import { planTurn, searchTurn } from '../src/rules/turn-planner.js';
import { referencePlanTurn } from './reference-turn-planner.js';
import type { BattleState, CardDefinition, Combatant } from '../src/rules/types.js';
import { withSeatOrder } from './initiative-fixture.js';

// Scenario tests drive the policy seam only: they assert the intent chosen, never search internals or weights.

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];

const cards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] }),
  card('defend', { colour: 'blue', action: [{ kind: 'defend', amount: 5 }] }),
  card('sweep', { action: [{ kind: 'damageAll', amount: 5 }] }),
  card('venom', { colour: 'green', action: [{ kind: 'poison', amount: 3, duration: 3 }] }),
  card('scout', { colour: 'blue', action: [{ kind: 'draw', amount: 2 }] }),
  card('mend', { colour: 'green', action: [{ kind: 'heal', amount: 4 }] }),
  card('guard', { colour: 'blue', action: [{ kind: 'defendOther', amount: 5 }] }),
  card('ember', { action: [{ kind: 'damage', amount: 2 }], combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('spark', { action: [{ kind: 'damage', amount: 2 }], combo: { key: 'strike', effect: { kind: 'damage', amount: 3 }, expiresAfterTurn: 1 } }),
  card('heavy', { actionCost: 2, action: [{ kind: 'damage', amount: 12 }] }),
  card('disarm', { colour: 'blue', action: [{ kind: 'disarm', duration: 1 }] }),
  card('club', { tags: ['melee'], action: [{ kind: 'damage', amount: 3 }] }),
  card('cinder', { tags: ['fire'], action: [{ kind: 'damage', amount: 3 }] }),
  card('kindle', { tags: ['fire'], action: [{ kind: 'vulnerable', tag: 'fire', amount: 2, duration: 2 }] }),
  card('flicker', { tags: ['fire'], action: [{ kind: 'damage', amount: 1 }], combo: { key: 'strike', effect: { kind: 'vulnerable', tag: 'fire', amount: 3, duration: 2 }, expiresAfterTurn: 1 } })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'ai', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 30, maxHp: 30, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});
const planner = (overrides: Partial<Combatant> = {}) => combatant('ai', 1, { aiProfile: 'planner', ...overrides });
const hero = (id: string, overrides: Partial<Combatant> = {}) => combatant(id, 0, { controller: 'human', ...overrides });

/** The planner is always the last combatant and active. */
const battle = (combatants: Combatant[], overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: combatants.length - 1, rngState: 7, winnerTeam: null,
  comboSlots: [], combatants, ...overrides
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

test('the planner disarms an enemy whose next turn would kill it', () => {
  // The hero draws one attack a turn with one energy: undisarmed, it deals 6 to a planner on 5.
  const s = battle([
    hero('a', { deck: ['attack', 'attack', 'attack'], handDraw: 1, maxEnergy: 1, energy: 1 }),
    planner({ hp: 5, hand: ['attack', 'disarm'], energy: 1 })
  ]);
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 1, row: 'action', targetIndex: 0 });
});

test('the planner counts enemy strength only toward melee cards in the damage it expects', () => {
  // The hero draws one 3-damage card a turn with strength 3: a melee hit kills the planner on 5, a fire hit doesn't.
  const facing = (cardId: string) => battle([
    hero('a', { deck: [cardId, cardId, cardId], handDraw: 1, maxEnergy: 1, energy: 1, statuses: { strength: { amount: 3, duration: 3 } } }),
    planner({ hp: 5, hand: ['attack', 'defend'], energy: 1 })
  ]);
  assert.deepEqual(chooseEnemyIntent(facing('club'), cards), { kind: 'PLAY_CARD', cardIndex: 1, row: 'action' }, 'defends against melee');
  assert.deepEqual(chooseEnemyIntent(facing('cinder'), cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 }, 'attacks against fire');
});

test('the planner plays Kindle before a fire attack, on the same target', () => {
  const s = battle([hero('a'), hero('b'), planner({ hand: ['cinder', 'kindle'], energy: 2 })]);
  const intents = playTurn(s);
  assert.deepEqual(intents, [
    { kind: 'PLAY_CARD', cardIndex: 1, row: 'action', targetIndex: 0 },
    { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 },
    { kind: 'END_TURN' }
  ]);
});

test('the planner counts its own Vulnerable toward the damage it expects, for matching cards only', () => {
  // The hero draws one 3-damage card a turn. Fire Vulnerable 2 (+50%) makes a fire hit 5, killing the planner on 4.
  const facing = (cardId: string) => battle([
    hero('a', { deck: [cardId, cardId, cardId], handDraw: 1, maxEnergy: 1, energy: 1 }),
    planner({ hp: 4, hand: ['attack', 'defend'], energy: 1, statuses: { [vulnerableKey('fire')]: { amount: 2, duration: 3 } } })
  ]);
  assert.deepEqual(chooseEnemyIntent(facing('cinder'), cards), { kind: 'PLAY_CARD', cardIndex: 1, row: 'action' }, 'defends against fire');
  assert.deepEqual(chooseEnemyIntent(facing('club'), cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 }, 'attacks against melee');
  // At 5% a stack the fire hit is 3.3, rounded to 3: not lethal.
  assert.deepEqual(chooseEnemyIntent(facing('cinder'), cards, { vulnerablePercentPerStack: 5 }), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 }, 'attacks at 5% a stack');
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
    if (roll(4) === 0) s.comboSlots.push({ cardId: roll(2) ? 'ember' : 'spark', ownerIndex: i, key: 'strike', stagedTurn: s.turnNumber });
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
  s.comboSlots.push({ cardId: 'ember', ownerIndex: 1, key: 'strike', stagedTurn: 1 });
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 1, row: 'stage', targetIndex: 0 });
});

test('the planner declines to stage a combo card when staging is worse than the alternatives', () => {
  const s = battle([hero('a'), planner({ hand: ['spark', 'attack'], energy: 1 })]);
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 1, row: 'action', targetIndex: 0 });
});

test('the planner stages a combo card for its ally to close when it has nothing better to do', () => {
  const s = battle([hero('a'), combatant('m', 1, { deck: ['ember', 'ember'] }), planner({ hand: ['ember'], energy: 1 })]);
  assert.deepEqual(playTurn(s)[0], { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 0 });
});

test('the planner values a Vulnerable combo version: it stages it for its ally rather than taking a small hit', () => {
  const s = battle([hero('a'), combatant('m', 1, { deck: ['flicker', 'flicker'] }), planner({ hand: ['flicker'], energy: 1 })]);
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 0 });
});

test('the planner plans a self-combo: staging two key-matching cards in one turn beats playing them apart', () => {
  const s = battle([hero('a'), planner({ hand: ['ember', 'ember'], energy: 2 })]);
  const first = chooseEnemyIntent(s, cards);
  assert.deepEqual(first, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 0 });
  const session = new BattleSession(s, cards);
  session.submitIntent(1, first);
  const second = chooseEnemyIntent(session.state, cards);
  assert.deepEqual(second, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 0 }, 'the second card pairs with the first');
  const { events } = session.submitIntent(1, second);
  assert.ok(events.some(e => e.type === 'ComboFired' && e.ownerIndex === 1 && e.pairedIndex === 1));
});

test('the planner poisons rather than ending its turn with the energy unspent', () => {
  const s = battle([hero('a'), planner({ hand: ['venom'], energy: 1 })]);
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 });
});

test('the planner credits Vulnerable left on an enemy: it plays Kindle over a block nothing will hit', () => {
  const s = battle([hero('a'), planner({ hand: ['defend', 'kindle'], energy: 1 })]);
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 1, row: 'action', targetIndex: 0 });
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

// --- Rolls: expectimax over the two outcomes (ADR 0007) ---

// These drive `searchTurn`, the planner's search seam, to read the expected score it backs up and how many
// `resolve` calls it made. A profile with a few unit weights keeps the expected values hand-computable.

const rollCards = new Map([
  ...cards,
  // d4, hits on 3+: an even chance.
  card('gamble', { action: [{ kind: 'roll', sides: 4, hitsOn: 3, success: [{ kind: 'damage', amount: 12 }] }] }),
  // d4, hits on 4+: one in four.
  card('longshot', { action: [{ kind: 'roll', sides: 4, hitsOn: 4, success: [{ kind: 'damage', amount: 12 }] }] }),
  card('bash', { action: [{ kind: 'damage', amount: 11 }] })
]);

const NO_WEIGHTS = { enemyHpLost: 0, enemiesKilled: 0, ownHp: 0, alliesLost: 0, blockStanding: 0, statusValue: 0, stagedSynergy: 0, unspentEnergy: 0 };
const unitProfile = (weights: Partial<typeof NO_WEIGHTS>, nodeBudget = 2000): TurnPlanProfile =>
  ({ search: 'turnPlan', nodeBudget, weights: { ...NO_WEIGHTS, ...weights } });

test('a Roll play is worth the chance-weighted mean of the best plan after each outcome', () => {
  // Rolling first keeps the recourse: on a hit the attack kills (won); on a miss mending beats attacking.
  // Hit: won, 18 enemy HP + 2 × 20 own HP = 58. Miss: not lost, 0 + 2 × 24 = 48. Mean: outcome 1.5, value 53.
  // Attacking first can't adapt: its miss line is worth 6 + 40 = 46, so it is worth only 52.
  const s = battle([hero('a', { hp: 18 }), planner({ hand: ['gamble', 'attack', 'mend'], energy: 2, hp: 20 })]);
  const search = searchTurn(s, rollCards, {}, unitProfile({ enemyHpLost: 1, ownHp: 2 }));
  assert.deepEqual(search.intent, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 });
  assert.deepEqual(search.value, { outcome: 1.5, value: 53 });
});

test('without Rolls, decisions are identical to the planner before Rolls, across generated states and budgets', () => {
  // Small budgets exercise the width cap and a budget spent mid-depth; 2000 is the shipped planner's.
  for (let seed = 1; seed <= 600; seed++) {
    const s = randomState(seed);
    const config = { comboScope: seed % 2 ? 'team' as const : 'any' as const };
    for (const nodeBudget of [2000, 60, 12, 3]) {
      const profile = { ...AI_PROFILES.planner as TurnPlanProfile, nodeBudget };
      assert.deepEqual(planTurn(s, cards, config, profile), referencePlanTurn(s, cards, config, profile), `seed ${seed}, budget ${nodeBudget}`);
    }
  }
});

test('without Rolls, whole planner battles on fixture content decide every intent as the planner before Rolls', () => {
  let decisions = 0;
  runBalance({
    matchups: [
      { name: 'duel', seats: [{ team: 0, classId: 'duelist', aiProfile: 'planner' }, { team: 1, classId: 'duelist', aiProfile: 'planner' }] },
      { name: 'coop', seats: [{ team: 0, classId: 'skirmisher', aiProfile: 'planner' }, { team: 0, classId: 'skirmisher', aiProfile: 'planner' }, { team: 1, classId: 'wight', aiProfile: 'planner' }], comboScope: 'any' }
    ],
    seeds: { from: 0, count: 6 }, turnCap: 40
  }, {
    catalog: fixtureCatalog,
    policy: (state, cardDefs, config) => {
      const profile = AI_PROFILES.planner as TurnPlanProfile;
      const intent = planTurn(state, cardDefs, config, profile);
      assert.deepEqual(intent, referencePlanTurn(state, cardDefs, config, profile), `turn ${state.turnNumber}, seat ${state.activeIndex}`);
      decisions++;
      return intent;
    }
  });
  assert.ok(decisions > 200, `${decisions} decisions compared`);
});

test('without Rolls, a position merged from a later plan still credits the plan that reached it first', () => {
  // Free cards loop and cross depths: cycle reshuffles itself back into hand, so plans of different lengths
  // reach the same position. The planner before Rolls credits each position to its first arrival; crediting
  // every plan that reaches it would break the tie differently.
  const loopCards = new Map([
    ...cards,
    card('cycle', { actionCost: 0, action: [{ kind: 'draw', amount: 1 }] }),
    card('tap', { actionCost: 0, action: [{ kind: 'defend', amount: 0 }] })
  ]);
  const s = battle([hero('h', { hp: 19, deck: ['cycle', 'attack', 'cycle'] }), planner({ hand: ['cycle', 'tap', 'cycle', 'cycle', 'defend'], energy: 1 })]);
  const profile = AI_PROFILES.planner as TurnPlanProfile;
  assert.deepEqual(referencePlanTurn(s, loopCards, {}, profile), { kind: 'PLAY_CARD', cardIndex: 1, row: 'action' });
  assert.deepEqual(planTurn(s, loopCards, {}, profile), { kind: 'PLAY_CARD', cardIndex: 1, row: 'action' });
});

test('the expectation of a plan score is strict: a chance to win beats any sure value, then expected value decides', () => {
  // A one-in-four lethal shot (expected outcome 1.25) beats a sure 11 damage (outcome 1), whatever the value.
  const s = battle([hero('a', { hp: 12 }), planner({ hand: ['longshot', 'bash'], energy: 1 })]);
  const profile = unitProfile({ enemyHpLost: 10 });
  const search = searchTurn(s, rollCards, {}, profile);
  assert.deepEqual(search.intent, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 });
  assert.deepEqual(search.value, { outcome: 1.25, value: 30 });
  // With no kill on offer both outcomes are "not lost", so the expected value decides: 0.25 × 12 = 3 < 11.
  const tough = battle([hero('a', { hp: 30 }), planner({ hand: ['longshot', 'bash'], energy: 1 })]);
  assert.deepEqual(searchTurn(tough, rollCards, {}, unitProfile({ enemyHpLost: 1 })).intent, { kind: 'PLAY_CARD', cardIndex: 1, row: 'action', targetIndex: 0 });
});

test('a Roll costs 2 budget units, one per outcome, and is skipped whole when fewer than 2 remain', () => {
  const lone = battle([hero('a'), planner({ hand: ['gamble'], energy: 1 })]);
  const damage = unitProfile({ enemyHpLost: 1 }, 1);
  assert.deepEqual(searchTurn(lone, rollCards, {}, damage), { intent: { kind: 'END_TURN' }, value: { outcome: 1, value: 0 }, resolves: 0 });
  assert.deepEqual(searchTurn(lone, rollCards, {}, { ...damage, nodeBudget: 2 }),
    { intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 }, value: { outcome: 1, value: 6 }, resolves: 2 });
  // The attack takes 1 of 2 units; the Roll then can't have both outcomes, so neither is resolved.
  const pair = battle([hero('a'), planner({ hand: ['attack', 'gamble'], energy: 1 })]);
  assert.equal(searchTurn(pair, rollCards, {}, { ...damage, nodeBudget: 2 }).resolves, 1);
  // Skipping a Roll leaves the last unit to the plays after it.
  const rollFirst = battle([hero('a'), planner({ hand: ['gamble', 'attack'], energy: 1 })]);
  assert.deepEqual(searchTurn(rollFirst, rollCards, {}, damage),
    { intent: { kind: 'PLAY_CARD', cardIndex: 1, row: 'action', targetIndex: 0 }, value: { outcome: 1, value: 6 }, resolves: 1 });
});

test('the width cap counts a Roll as 2 when choosing which positions to expand', () => {
  // Depth 1 spends 3 of 5 units (attack 1, gamble 2) and leaves: after attack (a Roll left, 6 dealt), after a
  // hit (an attack left, 12 dealt) and after a miss (an attack left, 0 dealt). Their plays cost 2 + 1 + 1 = 4
  // against 2 units left, so the cap keeps the hit (best), skips the attack line's Roll (it no longer fits)
  // and keeps the miss. Both Roll outcomes then get their follow-up: gamble is worth ½·18 + ½·6 = 12, while
  // the attack line, its Roll unexpanded, is worth only its 6.
  const s = battle([hero('a'), planner({ hand: ['attack', 'gamble'], energy: 2 })]);
  const search = searchTurn(s, rollCards, {}, unitProfile({ enemyHpLost: 1 }, 5));
  assert.deepEqual(search, { intent: { kind: 'PLAY_CARD', cardIndex: 1, row: 'action', targetIndex: 0 }, value: { outcome: 1, value: 12 }, resolves: 5 });
});

test('positions are merged across Roll outcomes and other plans, and each merged position is expanded once', () => {
  // Twin's branches are the same, so both outcomes reach one position; its attack is resolved once, not once
  // per outcome. Attack-then-twin reaches that attack's position again, through a Roll outcome: merged too.
  // Resolves: depth 1 twin 2 + attack 1; depth 2 attack 1 (from the one merged twin position) + twin 2.
  const twinCards = new Map([...rollCards, card('twin', { action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'defend', amount: 5 }], failure: [{ kind: 'defend', amount: 5 }] }] })]);
  const s = battle([hero('a'), planner({ hand: ['twin', 'attack'], energy: 2 })]);
  assert.deepEqual(searchTurn(s, twinCards, {}, unitProfile({ enemyHpLost: 1 })),
    { intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, value: { outcome: 1, value: 6 }, resolves: 6 });
});

test('with a Roll card in hand, the planner cannot see the roll coming: the real rngState never changes its choice', () => {
  // Seeds 1 and 7 roll a hit and a miss on the real rng; the plan is the same for every seed.
  const s = battle([hero('a', { hp: 12 }), planner({ hand: ['gamble', 'bash', 'defend'], energy: 2 })]);
  const baseline = chooseEnemyIntent(s, rollCards);
  for (let seed = 1; seed <= 40; seed++) {
    assert.deepEqual(chooseEnemyIntent({ ...structuredClone(s), rngState: seed }, rollCards), baseline, `seed ${seed}`);
  }
});

test('a taunted planner attacks only the taunter, even where another enemy is the better target', () => {
  const s = battle([hero('h1', { hp: 4 }), hero('h2'), planner({ hand: ['attack'], energy: 1, statuses: { taunt: { amount: 0, duration: 2, source: 1 } } })]);
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 });
});

test('a taunted planner never plays an attack-all card', () => {
  const s = battle([hero('h1'), hero('h2'), planner({ hand: ['sweep', 'attack'], energy: 3, statuses: { taunt: { amount: 0, duration: 2, source: 1 } } })]);
  const intent = chooseEnemyIntent(s, cards);
  assert.equal(intent.kind, 'PLAY_CARD');
  assert.notEqual((intent as { cardIndex: number }).cardIndex, 0);
});

test('the planner plays Taunt and Taunt all as legal plays', () => {
  const taunting = new Map([...cards, card('taunt', { colour: 'blue', action: [{ kind: 'taunt', duration: 2 }] }), card('rally', { colour: 'blue', action: [{ kind: 'tauntAll', duration: 2 }] })]);
  const s = battle([hero('h1'), planner({ hand: ['taunt', 'rally'], energy: 3 })]);
  assert.equal(chooseEnemyIntent(s, taunting).kind, 'PLAY_CARD');
});
