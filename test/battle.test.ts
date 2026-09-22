import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle } from '../src/rules/battle.js';
import { loadContentCatalog } from '../src/content/catalog.js';
import { shuffle } from '../src/rules/rng.js';
import type { Mode } from '../src/rules/types.js';

const catalog = loadContentCatalog();

test('pve constructs the expected combatants, teams, controllers, stats, and deck assignments', () => {
  const battle = createBattle('pve', 1, catalog);
  assert.deepEqual(battle.combatants.map(c => ({ id: c.id, team: c.team, controller: c.controller, hp: c.hp, maxHp: c.maxHp, energy: c.energy, maxEnergy: c.maxEnergy })), [
    { id: 'player', team: 0, controller: 'human', hp: 40, maxHp: 40, energy: 3, maxEnergy: 3 },
    { id: 'enemy', team: 1, controller: 'ai', hp: 40, maxHp: 40, energy: 3, maxEnergy: 3 }
  ]);
  assert.deepEqual(battle.combatants[0]!.deck.length, catalog.decks.get('player_starter')!.length);
  assert.deepEqual(battle.combatants[1]!.deck.length, catalog.decks.get('enemy_starter')!.length);
});

test('coop constructs three combatants across two teams with correct stats', () => {
  const battle = createBattle('coop', 7, catalog);
  assert.deepEqual(battle.combatants.map(c => c.team), [0, 0, 1]);
  assert.deepEqual(battle.combatants.map(c => c.controller), ['human', 'human', 'ai']);
  assert.deepEqual(battle.combatants.map(c => [c.hp, c.maxHp, c.energy, c.maxEnergy]), [[35, 35, 3, 3], [35, 35, 3, 3], [90, 90, 4, 4]]);
  assert.deepEqual(battle.combatants[2]!.deck.length, catalog.decks.get('enemy_starter')!.length);
});

test('pvp constructs two human combatants on opposing teams', () => {
  const battle = createBattle('pvp', 42, catalog);
  assert.deepEqual(battle.combatants.map(c => [c.id, c.team, c.controller]), [['north', 0, 'human'], ['south', 1, 'human']]);
  assert.deepEqual(battle.combatants[0]!.deck.length, catalog.decks.get('shared_skirmish')!.length);
});

test('initial state starts at MAIN, combatant 0, turn 1, with full energy', () => {
  for (const mode of ['pve', 'coop', 'pvp'] as Mode[]) {
    const battle = createBattle(mode, 5, catalog);
    assert.equal(battle.phase, 'MAIN');
    assert.equal(battle.activeIndex, 0);
    assert.equal(battle.turnNumber, 1);
    assert.equal(battle.winnerTeam, null);
    assert.ok(battle.combatants.every(c => c.alive && c.block === 0 && c.hand.length === 0 && c.discard.length === 0 && c.exhaust.length === 0));
    assert.ok(battle.combatants.every(c => c.energy === c.maxEnergy));
  }
});

test('decks are shuffled with the seeded battle rng in specification order', () => {
  const specs = catalog.modeSpecs.pve;
  // Replay the chained shuffle manually: each combatant's deck shuffles from the previous state.
  let state = 123 >>> 0;
  const expectedDecks = specs.map(spec => {
    const result = shuffle(catalog.decks.get(spec.deck)!, state);
    state = result.state;
    return result.items;
  });
  const battle = createBattle('pve', 123, catalog);
  assert.deepEqual(battle.combatants.map(c => c.deck), expectedDecks);
  assert.equal(battle.rngState, state);
});

test('the same mode and seed produce byte-identical initial states and identical rng state', () => {
  for (const mode of ['pve', 'coop', 'pvp'] as Mode[]) {
    const a = createBattle(mode, 99, catalog);
    const b = createBattle(mode, 99, catalog);
    assert.equal(JSON.stringify(a), JSON.stringify(b));
    assert.equal(a.rngState, b.rngState);
  }
  // Different seeds produce different shuffles.
  assert.notEqual(JSON.stringify(createBattle('pve', 1, catalog)), JSON.stringify(createBattle('pve', 2, catalog)));
});
