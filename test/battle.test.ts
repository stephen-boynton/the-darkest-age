import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureCatalog } from './content-fixture.js';
import { shuffle } from '../src/rules/rng.js';
import { createBattleSession, replay } from '../src/session/index.js';
import { createBattleFromSpecs } from '../src/rules/battle.js';
import { rollInitiative } from '../src/rules/initiative.js';
import type { BattleState, CombatantSpec, Mode } from '../src/rules/types.js';

const catalog = fixtureCatalog;

/** A fresh battle for a mode, built through the session seam (the only place a mode becomes specs). */
const battleFor = (mode: Mode, seed: number, deckIds?: readonly string[]): BattleState =>
  createBattleSession(mode, seed, catalog, undefined, deckIds).state;

test('pve constructs the expected combatants, teams, controllers, stats, and deck assignments', () => {
  const battle = battleFor('pve', 1);
  assert.deepEqual(battle.combatants.map(c => ({ id: c.id, team: c.team, controller: c.controller, hp: c.hp, maxHp: c.maxHp, energy: c.energy, maxEnergy: c.maxEnergy })), [
    { id: 'player', team: 0, controller: 'human', hp: 40, maxHp: 40, energy: 3, maxEnergy: 3 },
    { id: 'enemy', team: 1, controller: 'ai', hp: 40, maxHp: 40, energy: 3, maxEnergy: 3 }
  ]);
  assert.deepEqual(battle.combatants[0]!.deck.length + battle.combatants[0]!.hand.length, catalog.decks.get('player_starter')!.cards.length);
  assert.deepEqual(battle.combatants[1]!.deck.length + battle.combatants[1]!.hand.length, catalog.decks.get('enemy_starter')!.cards.length);
});

test('coop constructs three combatants across two teams with correct stats', () => {
  const battle = battleFor('coop', 7);
  assert.deepEqual(battle.combatants.map(c => c.team), [0, 0, 1]);
  assert.deepEqual(battle.combatants.map(c => c.controller), ['human', 'human', 'ai']);
  assert.deepEqual(battle.combatants.map(c => [c.hp, c.maxHp, c.energy, c.maxEnergy]), [[35, 35, 3, 3], [35, 35, 3, 3], [90, 90, 4, 4]]);
  assert.deepEqual(battle.combatants[2]!.deck.length + battle.combatants[2]!.hand.length, catalog.decks.get('enemy_starter')!.cards.length);
});

test('pvp constructs two human combatants on opposing teams', () => {
  const battle = battleFor('pvp', 42);
  assert.deepEqual(battle.combatants.map(c => [c.id, c.team, c.controller]), [['north', 0, 'human'], ['south', 1, 'human']]);
  assert.deepEqual(battle.combatants[0]!.deck.length + battle.combatants[0]!.hand.length, catalog.decks.get('shared_skirmish')!.cards.length);
});

test("initial state starts at MAIN, turn 1, with round 1's initiative winner active and full energy", () => {
  for (const mode of ['pve', 'coop', 'pvp'] as Mode[]) {
    const battle = battleFor(mode, 5);
    assert.equal(battle.phase, 'MAIN');
    assert.deepEqual(battle.initiative.map(entry => entry.combatantIndex).sort(), battle.combatants.map((_, index) => index));
    assert.equal(battle.activeIndex, battle.initiative[0]!.combatantIndex);
    assert.equal(battle.turnNumber, 1);
    assert.equal(battle.winnerTeam, null);
    assert.ok(battle.combatants.every(c => c.alive && c.block === 0 && c.discard.length === 0 && c.exhaust.length === 0));
    assert.ok(battle.combatants.every(c => c.energy === c.maxEnergy));
  }
});

test('only the initiative winner is dealt at creation, its hand draw from its own shuffled deck; everyone else starts empty', () => {
  for (const mode of ['pve', 'coop', 'pvp'] as Mode[]) {
    const battle = battleFor(mode, 5);
    for (const [index, combatant] of battle.combatants.entries()) {
      const fullDeck = catalog.decks.get(catalog.classes.get(combatant.classId)!.defaultDeck)!.cards;
      assert.equal(combatant.hand.length, index === battle.activeIndex ? combatant.handDraw : 0, `${mode}/${combatant.id} opening hand`);
      assert.equal(combatant.hand.length + combatant.deck.length, fullDeck.length, `${mode}/${combatant.id} hand+deck should still total the full deck`);
      for (const cardId of combatant.hand) assert.ok(fullDeck.includes(cardId), `${mode}/${combatant.id} hand card ${cardId} should come from their own deck`);
    }
  }
});

test("the opening draw uses the initiative winner's own hand draw", () => {
  // Each side's bonus outweighs any d20, so a opens in the first battle and b in the second.
  const specs = (bonuses: [number, number]): CombatantSpec[] => [
    { id: 'a', name: 'A', team: 0, controller: 'human', classId: 'x', maxHp: 10, energy: 3, handDraw: 2, initiativeBonus: bonuses[0], deck: 'player_starter' },
    { id: 'b', name: 'B', team: 1, controller: 'ai', classId: 'y', maxHp: 10, energy: 3, handDraw: 5, initiativeBonus: bonuses[1], deck: 'enemy_starter' }
  ];
  assert.deepEqual(createBattleFromSpecs(specs([20, 0]), 9, catalog.decks).combatants.map(c => c.hand.length), [2, 0]);
  assert.deepEqual(createBattleFromSpecs(specs([0, 20]), 9, catalog.decks).combatants.map(c => c.hand.length), [0, 5]);
});

test('decks are shuffled with the seeded battle rng in specification order', () => {
  const specs = catalog.modeSpecs.pve;
  // Replay the chained shuffle manually: each combatant's deck shuffles from the previous state.
  let state = 123 >>> 0;
  const expectedDecks = specs.map(spec => {
    const result = shuffle(catalog.decks.get(catalog.classes.get(spec.classId)!.defaultDeck)!.cards, state);
    state = result.state;
    return result.items;
  });
  const battle = battleFor('pve', 123);
  // Round 1's initiative is rolled from the rng the shuffles leave behind; pve opens with the players' side first.
  const rolled = rollInitiative({ ...battle, rngState: state });
  const teamOf = (entry: { combatantIndex: number }) => battle.combatants[entry.combatantIndex]!.team;
  assert.deepEqual(battle.initiative, [...rolled.entries.filter(e => teamOf(e) === 0), ...rolled.entries.filter(e => teamOf(e) !== 0)]);
  assert.equal(battle.rngState, rolled.rngState);
  // The winner's turn-1 draw comes off the top (the end) of its shuffled deck, so its remaining deck is
  // the shuffled order with the drawn cards popped off, and its hand is those popped cards in draw order.
  const opener = battle.activeIndex;
  const drawn = battle.combatants[opener]!.hand.length;
  assert.ok(drawn > 0);
  assert.deepEqual(battle.combatants[opener]!.hand, expectedDecks[opener]!.slice(-drawn).reverse());
  assert.deepEqual(battle.combatants.map(c => c.deck), expectedDecks.map((deck, index) => index === opener ? deck.slice(0, -drawn) : deck));
});

test('the same mode and seed produce byte-identical initial states and identical rng state', () => {
  for (const mode of ['pve', 'coop', 'pvp'] as Mode[]) {
    const a = battleFor(mode, 99);
    const b = battleFor(mode, 99);
    assert.equal(JSON.stringify(a), JSON.stringify(b));
    assert.equal(a.rngState, b.rngState);
  }
  // Different seeds produce different shuffles.
  assert.notEqual(JSON.stringify(battleFor('pve', 1)), JSON.stringify(battleFor('pve', 2)));
});

test('createBattleSession deals each combatant from its chosen deck, keeping mode-spec stats and teams', () => {
  // pve: the human takes the enemy deck and the AI the co-op deck.
  const session = createBattleSession('pve', 11, catalog, undefined, ['enemy_starter', 'coop_skirmish']);
  const [player, enemy] = session.state.combatants;
  const cardsOf = (c: { deck: string[]; hand: string[] }): string[] => [...c.deck, ...c.hand].sort();
  assert.deepEqual(cardsOf(player!), [...catalog.decks.get('enemy_starter')!.cards].sort());
  assert.deepEqual(cardsOf(enemy!), [...catalog.decks.get('coop_skirmish')!.cards].sort());
  assert.deepEqual([player!.maxHp, player!.team, player!.controller], [40, 0, 'human']);
  assert.deepEqual([enemy!.maxHp, enemy!.team, enemy!.controller], [40, 1, 'ai']);
});

test('the same seed and the same chosen decks produce byte-identical battles', () => {
  const decks = ['shared_skirmish', 'coop_skirmish', 'player_starter'];
  const a = createBattleSession('coop', 5, catalog, undefined, decks).state;
  const b = createBattleSession('coop', 5, catalog, undefined, decks).state;
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  const defaults = createBattleSession('coop', 5, catalog).state;
  assert.notEqual(JSON.stringify(a), JSON.stringify(defaults));
});

test('an unknown chosen deck id still throws as a guard', () => {
  assert.throws(() => battleFor('pve', 1, ['player_starter', 'nope']), /unknown deck: nope/);
});

test('a battle dealt from chosen decks replays byte-identically from its initial state and intent log', () => {
  const decks = ['coop_skirmish', 'shared_skirmish'];
  const session = createBattleSession('pvp', 21, catalog, undefined, decks);
  for (let turn = 0; turn < 4; turn++) session.submitIntent(session.state.activeIndex, { kind: 'END_TURN' });
  const cards = new Map(catalog.cards.map(card => [card.id, card]));
  const replayed = replay(battleFor('pvp', 21, decks), cards, session.intentLog);
  assert.equal(JSON.stringify(replayed.state), JSON.stringify(session.state));
});

test('each combatant carries its class id and hand draw, and the class id reaches every seat\'s view', () => {
  const session = createBattleSession('coop', 3, catalog);
  assert.deepEqual(session.state.combatants.map(c => [c.classId, c.handDraw]), [['skirmisher', 4], ['skirmisher', 4], ['wight', 4]]);
  for (const viewer of [0, 2, -1]) {
    assert.deepEqual(session.viewForSeat(viewer).combatants.map(c => c.classId), ['skirmisher', 'skirmisher', 'wight']);
  }
});

// --- AI profile ---

const profileSpecs = (aiProfile?: string): CombatantSpec[] => [
  { id: 'p', name: 'P', team: 0, controller: 'human', classId: 'starter', maxHp: 40, energy: 3, handDraw: 4, initiativeBonus: 0, deck: 'player_starter' },
  { id: 'e', name: 'E', team: 1, controller: 'ai', classId: 'brute', maxHp: 40, energy: 3, handDraw: 4, initiativeBonus: 0, deck: 'enemy_starter', ...(aiProfile === undefined ? {} : { aiProfile }) }
];

test("battle creation copies each combatant's AI profile into the battle state", () => {
  const battle = createBattleFromSpecs(profileSpecs('rules'), 1, catalog.decks);
  assert.equal(battle.combatants[1]!.aiProfile, 'rules');
  assert.equal('aiProfile' in battle.combatants[0]!, false, 'a spec without a profile leaves it absent');
});

test('battle creation throws on an unknown AI profile', () => {
  assert.throws(() => createBattleFromSpecs(profileSpecs('genius'), 1, catalog.decks), /Combatant e references unknown AI profile: genius/);
});

test('pve and coop open with the players: team 0 holds the start of round 1, whatever the seed', () => {
  for (const mode of ['pve', 'coop'] as const) {
    for (let seed = 0; seed < 60; seed++) {
      const battle = battleFor(mode, seed);
      const teams = battle.initiative.map(e => battle.combatants[e.combatantIndex]!.team);
      assert.deepEqual(teams, [...teams].sort(), `${mode} seed ${seed}: every team-0 entry before team 1`);
      assert.equal(battle.combatants[battle.activeIndex]!.team, 0);
    }
  }
});

test('pvp keeps the plain round-1 roll, and an explicit opening overrides the mode', () => {
  let enemyFirst = 0;
  for (let seed = 0; seed < 60; seed++) {
    const battle = battleFor('pvp', seed);
    if (battle.combatants[battle.activeIndex]!.team === 1) enemyFirst++;
    assert.deepEqual(battle.initiative, createBattleSession('pvp', seed, catalog, undefined, undefined, { opening: { kind: 'initiative' } }).state.initiative);
  }
  assert.ok(enemyFirst > 0, 'team 1 can open a pvp battle');
  const surprised = createBattleSession('pve', 3, catalog, undefined, undefined, { opening: { kind: 'surprise', team: 1 } }).state;
  assert.deepEqual(surprised.initiative.map(e => surprised.combatants[e.combatantIndex]!.team), [1]);
});
