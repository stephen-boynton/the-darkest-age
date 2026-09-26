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
  assert.deepEqual(battle.combatants[0]!.deck.length + battle.combatants[0]!.hand.length, catalog.decks.get('player_starter')!.cards.length);
  assert.deepEqual(battle.combatants[1]!.deck.length + battle.combatants[1]!.hand.length, catalog.decks.get('enemy_starter')!.cards.length);
});

test('coop constructs three combatants across two teams with correct stats', () => {
  const battle = createBattle('coop', 7, catalog);
  assert.deepEqual(battle.combatants.map(c => c.team), [0, 0, 1]);
  assert.deepEqual(battle.combatants.map(c => c.controller), ['human', 'human', 'ai']);
  assert.deepEqual(battle.combatants.map(c => [c.hp, c.maxHp, c.energy, c.maxEnergy]), [[35, 35, 3, 3], [35, 35, 3, 3], [90, 90, 4, 4]]);
  assert.deepEqual(battle.combatants[2]!.deck.length + battle.combatants[2]!.hand.length, catalog.decks.get('enemy_starter')!.cards.length);
});

test('pvp constructs two human combatants on opposing teams', () => {
  const battle = createBattle('pvp', 42, catalog);
  assert.deepEqual(battle.combatants.map(c => [c.id, c.team, c.controller]), [['north', 0, 'human'], ['south', 1, 'human']]);
  assert.deepEqual(battle.combatants[0]!.deck.length + battle.combatants[0]!.hand.length, catalog.decks.get('shared_skirmish')!.cards.length);
});

test('initial state starts at MAIN, combatant 0, turn 1, with full energy', () => {
  for (const mode of ['pve', 'coop', 'pvp'] as Mode[]) {
    const battle = createBattle(mode, 5, catalog);
    assert.equal(battle.phase, 'MAIN');
    assert.equal(battle.activeIndex, 0);
    assert.equal(battle.turnNumber, 1);
    assert.equal(battle.winnerTeam, null);
    assert.ok(battle.combatants.every(c => c.alive && c.block === 0 && c.discard.length === 0 && c.exhaust.length === 0));
    assert.ok(battle.combatants.every(c => c.energy === c.maxEnergy));
  }
});

test('every combatant starts a fresh battle with a non-empty hand dealt from their own shuffled deck', () => {
  for (const mode of ['pve', 'coop', 'pvp'] as Mode[]) {
    const battle = createBattle(mode, 5, catalog);
    for (const combatant of battle.combatants) {
      const fullDeck = catalog.decks.get(catalog.modeSpecs[mode].find(spec => spec.id === combatant.id)!.deck)!.cards;
      assert.ok(combatant.hand.length > 0, `${mode}/${combatant.id} should start with a playable hand`);
      assert.equal(combatant.hand.length + combatant.deck.length, fullDeck.length, `${mode}/${combatant.id} hand+deck should still total the full deck`);
      for (const cardId of combatant.hand) assert.ok(fullDeck.includes(cardId), `${mode}/${combatant.id} hand card ${cardId} should come from their own deck`);
    }
  }
});

test('decks are shuffled with the seeded battle rng in specification order', () => {
  const specs = catalog.modeSpecs.pve;
  // Replay the chained shuffle manually: each combatant's deck shuffles from the previous state.
  let state = 123 >>> 0;
  const expectedDecks = specs.map(spec => {
    const result = shuffle(catalog.decks.get(spec.deck)!.cards, state);
    state = result.state;
    return result.items;
  });
  const battle = createBattle('pve', 123, catalog);
  // The starting hand is dealt off the top (the end) of each shuffled deck, so the remaining deck is
  // the shuffled order with the dealt cards popped off, and the hand is those popped cards in draw order.
  const expectedHands = expectedDecks.map(deck => deck.slice(deck.length - battle.combatants[0]!.hand.length).reverse());
  const expectedRemainingDecks = expectedDecks.map((deck, i) => deck.slice(0, deck.length - battle.combatants[i]!.hand.length));
  assert.deepEqual(battle.combatants.map(c => c.deck), expectedRemainingDecks);
  assert.deepEqual(battle.combatants.map(c => c.hand), expectedHands);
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
