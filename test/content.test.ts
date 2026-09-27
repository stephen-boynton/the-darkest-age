import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { ContentCatalogCache, loadContentCatalog, resetContentCatalogForTests, validateContent, type RawContent } from '../src/content/catalog.js';
import { cards as tsCards } from '../src/content/data/cards.js';
import type { BattleEvent, BattleState } from '../src/rules/index.js';
import { referencedArtFilenames, validateArtPackaging } from '../src/server/art-serving.js';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const ART_DIR = join(REPO_ROOT, 'src', 'art');

const validContent = (): RawContent => ({
  cards: [
    { id: 'attack', name: 'Attack', colour: 'red', actionCost: 1, synergyCost: 1, action: [{ kind: 'damage', amount: 6 }] },
    { id: 'defend', name: 'Defend', colour: 'blue', actionCost: 1, synergyCost: 1, action: [{ kind: 'defend', amount: 5 }] }
  ],
  decks: { starter: { name: 'Starter', description: 'Attack and defend.', deckType: 'player', cards: ['attack', 'defend'] } },
  modes: {
    pve: [{ id: 'player', name: 'Player', team: 0, controller: 'human', maxHp: 40, energy: 3, deck: 'starter' }],
    coop: [{ id: 'warden', name: 'Warden', team: 0, controller: 'human', maxHp: 35, energy: 3, deck: 'starter' }],
    pvp: [{ id: 'north', name: 'North', team: 0, controller: 'human', maxHp: 40, energy: 3, deck: 'starter' }]
  }
});

test('catalog loads shipped content without throwing', () => {
  const catalog = loadContentCatalog();
  const ids = new Set(catalog.cards.map(c => c.id));
  assert.ok(ids.has('attack'));
  for (const mode of ['pve', 'coop', 'pvp'] as const) {
    for (const spec of catalog.modeSpecs[mode]) {
      assert.ok(catalog.decks.has(spec.deck), `${mode} deck ${spec.deck} resolves`);
      for (const cardId of catalog.decks.get(spec.deck)!.cards) assert.ok(ids.has(cardId));
    }
  }
});

test('the shipped catalog carries the Sharpshot and Fireball reference Synergy cards', () => {
  const catalog = loadContentCatalog();
  const byId = new Map(catalog.cards.map(c => [c.id, c]));
  assert.deepEqual(byId.get('sharpshot')?.synergy, {
    conditions: [{ type: 'didNotDefendLastTurn' }],
    fallback: [{ kind: 'damage', amount: 9 }],
    effect: { kind: 'damageAll', amount: 6 },
    expiresAfterTurn: 1
  });
  assert.deepEqual(byId.get('fireball')?.synergy, {
    conditions: [{ type: 'selfHpBelow', threshold: 0.5 }],
    fallback: [{ kind: 'damage', amount: 10 }],
    effect: { kind: 'damageAll', amount: 8 },
    expiresAfterTurn: 1
  });
  assert.deepEqual([byId.get('sharpshot')?.colour, byId.get('sharpshot')?.synergyCost, byId.get('sharpshot')?.action], ['red', 1, undefined]);
  assert.deepEqual([byId.get('fireball')?.colour, byId.get('fireball')?.synergyCost, byId.get('fireball')?.action], ['red', 2, undefined]);
});

test('shipped card data matches the TypeScript module', () => {
  const catalog = loadContentCatalog();
  assert.deepEqual(catalog.cards, tsCards);
});

test('every shipped card has authored art that packages to a real file, not the universal fallback', () => {
  const catalog = loadContentCatalog();
  for (const card of catalog.cards) {
    assert.ok(card.art_family, `${card.id} has an art_family`);
    assert.ok(card.art_tier, `${card.id} has an art_tier`);
  }
  const referenced = referencedArtFilenames(catalog.cards);
  const plan = validateArtPackaging(referenced, ART_DIR);
  assert.ok(plan.ok, plan.ok ? '' : `missing art files: ${plan.missing.join(', ')}`);
});

test('every mode spec is present for pve, coop and pvp', () => {
  const catalog = loadContentCatalog();
  for (const mode of ['pve', 'coop', 'pvp'] as const) assert.ok(catalog.modeSpecs[mode].length > 0);
  assert.deepEqual(Object.keys(catalog.modeSpecs).sort(), ['coop', 'pve', 'pvp']);
});

test('resetContentCatalogForTests forces the next load to re-validate', () => {
  const first = loadContentCatalog();
  resetContentCatalogForTests();
  const second = loadContentCatalog();
  assert.notEqual(first, second);
  assert.deepEqual(first, second);
});

test('loadContentCatalog accepts an injected cache instead of the shared default', () => {
  const cache = new ContentCatalogCache();
  assert.equal(cache.get(), undefined);
  const injected = loadContentCatalog(cache);
  assert.equal(cache.get(), injected);
  // The shared default cache is untouched by a call using an injected instance.
  assert.notEqual(loadContentCatalog(), undefined);
});

test('valid content passes validation', () => { assert.doesNotThrow(() => validateContent(validContent())); });

test('duplicate card ids fail', () => {
  const content = validContent();
  content.cards.push({ ...content.cards[0]!, id: 'attack' });
  assert.throws(() => validateContent(content), /duplicate card id/i);
});

test('negative or non-integer costs fail', () => {
  const content = validContent();
  content.cards[0]!.actionCost = -1;
  assert.throws(() => validateContent(content), /cost/i);
  const content2 = validContent();
  content2.cards[0]!.synergyCost = 1.5;
  assert.throws(() => validateContent(content2), /cost/i);
});

test('missing required card fields fail', () => {
  for (const field of ['id', 'name', 'colour'] as const) {
    const content = validContent();
    delete (content.cards[0] as Record<string, unknown>)[field];
    assert.throws(() => validateContent(content), new RegExp(field));
  }
  const noRow = validContent();
  delete noRow.cards[0]!.action;
  assert.throws(() => validateContent(noRow), /neither action nor synergy/i);
});

test('invalid effect definitions fail', () => {
  const content = validContent();
  (content.cards[0]!.action![0] as { kind: string }).kind = 'explode';
  assert.throws(() => validateContent(content), /effect kind/i);
  const missingAmount = validContent();
  delete (missingAmount.cards[0]!.action![0] as Record<string, unknown>).amount;
  assert.throws(() => validateContent(missingAmount), /amount/i);
  const negativeAmount = validContent();
  negativeAmount.cards[0]!.action![0]!.amount = -5;
  assert.throws(() => validateContent(negativeAmount), /amount/i);
});

/** Valid content plus one Synergy card whose synergy block is `synergy` (and any extra card fields). */
const withSynergyCard = (synergy: Record<string, unknown>, extra: Record<string, unknown> = {}): RawContent => {
  const content = validContent();
  content.cards.push({ id: 'fireball', name: 'Fireball', colour: 'red', actionCost: 1, synergyCost: 2, synergy, ...extra } as RawContent['cards'][number]);
  return content;
};
const gated = (conditions: unknown, rest: Record<string, unknown> = {}) =>
  withSynergyCard({ conditions, effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1, ...rest });

test('a Synergy card keeps its staging conditions, fallback and combo effect', () => {
  const content = withSynergyCard({
    conditions: [{ type: 'selfHpBelow', threshold: 0.5 }, { type: 'didNotDefendLastTurn' }],
    fallback: [{ kind: 'damage', amount: 10 }],
    effect: { kind: 'damageAll', amount: 8 },
    expiresAfterTurn: 1
  });
  const card = validateContent(content).cards.find(c => c.id === 'fireball');
  assert.deepEqual(card?.synergy, {
    conditions: [{ type: 'selfHpBelow', threshold: 0.5 }, { type: 'didNotDefendLastTurn' }],
    fallback: [{ kind: 'damage', amount: 10 }],
    effect: { kind: 'damageAll', amount: 8 },
    expiresAfterTurn: 1
  });
});

test('absent or empty conditions and fallback are accepted', () => {
  assert.doesNotThrow(() => validateContent(gated([])));
  assert.doesNotThrow(() => validateContent(withSynergyCard({ fallback: [], effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 })));
  const card = validateContent(withSynergyCard({ effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 })).cards.find(c => c.id === 'fireball');
  assert.deepEqual(card?.synergy, { effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 });
});

test('malformed staging conditions fail with an error naming the card', () => {
  const bad: unknown[] = [
    'selfHpBelow',
    [{ type: 'targetHpBelow', threshold: 0.5 }],
    [{ threshold: 0.5 }],
    ['selfHpBelow'],
    [{ type: 'selfHpBelow' }],
    [{ type: 'selfHpBelow', threshold: '0.5' }],
    [{ type: 'selfHpBelow', threshold: 0 }],
    [{ type: 'selfHpBelow', threshold: -0.2 }],
    [{ type: 'selfHpBelow', threshold: 1.5 }],
    [{ type: 'selfHpBelow', threshold: 0.5, extra: true }],
    [{ type: 'didNotDefendLastTurn', turns: 2 }]
  ];
  for (const conditions of bad) {
    assert.throws(() => validateContent(gated(conditions)), /fireball.*condition/i, JSON.stringify(conditions));
  }
  assert.doesNotThrow(() => validateContent(gated([{ type: 'selfHpBelow', threshold: 1 }])));
});

test('a malformed fallback fails with an error naming the card', () => {
  for (const fallback of [{ kind: 'damage', amount: 10 }, [{ kind: 'explode', amount: 1 }], [{ kind: 'damage' }], [{ kind: 'poison', amount: 2 }]]) {
    assert.throws(() => validateContent(withSynergyCard({ fallback, effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 })), /fireball/i, JSON.stringify(fallback));
  }
});

test('a malformed damageAll effect fails with an error naming the card', () => {
  for (const effect of [{ kind: 'damageAll' }, { kind: 'damageAll', amount: 0 }, { kind: 'damageAll', amount: -3 }, { kind: 'damageAll', amount: 2.5 }]) {
    assert.throws(() => validateContent(withSynergyCard({ effect, expiresAfterTurn: 1 })), /fireball/i, JSON.stringify(effect));
  }
  const action = validContent();
  action.cards[0]!.action = [{ kind: 'damageAll', amount: 0 }];
  assert.throws(() => validateContent(action), /attack/i);
});

test('a card with both action and synergy fails with an error naming the card', () => {
  const both = withSynergyCard({ effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 }, { action: [{ kind: 'damage', amount: 6 }] });
  assert.throws(() => validateContent(both), /fireball.*both action and synergy/i);
});

test('every shipped deck carries player-facing metadata', () => {
  const catalog = loadContentCatalog();
  assert.ok(catalog.decks.size > 0);
  for (const [id, deck] of catalog.decks) {
    assert.ok(deck.name.trim() && deck.description.trim(), `${id} has a name and description`);
    assert.ok(['player', 'enemy', 'both'].includes(deck.deckType), `${id} has a deck type`);
  }
});

test('valid decks keep their name, description, deck type, and cards in the catalog', () => {
  const catalog = validateContent(validContent());
  assert.deepEqual(catalog.decks.get('starter'), { name: 'Starter', description: 'Attack and defend.', deckType: 'player', cards: ['attack', 'defend'] });
});

test('decks referencing unknown cards fail', () => {
  const content = validContent();
  content.decks.starter!.cards = ['attack', 'ghost'];
  assert.throws(() => validateContent(content), /unknown card/i);
});

test('empty decks fail', () => {
  const content = validContent();
  content.decks.starter!.cards = [];
  assert.throws(() => validateContent(content), /deck .* empty|empty/i);
});

test('a deck with a missing or empty name or description fails', () => {
  for (const field of ['name', 'description'] as const) {
    const missing = validContent();
    delete (missing.decks.starter as Record<string, unknown>)[field];
    assert.throws(() => validateContent(missing), new RegExp(`Deck starter .*${field}`));
    const blank = validContent();
    (blank.decks.starter as Record<string, unknown>)[field] = '   ';
    assert.throws(() => validateContent(blank), new RegExp(`Deck starter .*${field}`));
  }
});

test('a deck type outside player, enemy, or both fails', () => {
  const content = validContent();
  (content.decks.starter as Record<string, unknown>).deckType = 'boss';
  assert.throws(() => validateContent(content), /Deck starter .*deckType/);
  const missing = validContent();
  delete (missing.decks.starter as Record<string, unknown>).deckType;
  assert.throws(() => validateContent(missing), /Deck starter .*deckType/);
});

test('two decks with the same name, ignoring case and surrounding space, fail', () => {
  const content = validContent();
  content.decks.other = { name: '  STARTER ', description: 'Another.', deckType: 'enemy', cards: ['attack'] };
  assert.throws(() => validateContent(content), /duplicate deck name/i);
});

test('a legacy bare card-list deck fails with an error naming the deck', () => {
  const content = validContent();
  (content.decks as Record<string, unknown>).starter = ['attack', 'defend'];
  assert.throws(() => validateContent(content), /Deck starter .*legacy/i);
});

/** Content with one deck of each type, in the order player, enemy, both. */
const contentWithDeckTypes = (): RawContent => {
  const content = validContent();
  content.decks = {
    hero: { name: 'Hero', description: 'For humans.', deckType: 'player', cards: ['attack'] },
    brute: { name: 'Brute', description: 'For the AI.', deckType: 'enemy', cards: ['defend'] },
    either: { name: 'Either', description: 'For anyone.', deckType: 'both', cards: ['attack', 'defend'] }
  };
  content.modes.pve = [
    { id: 'player', name: 'Player', team: 0, controller: 'human', maxHp: 40, energy: 3 },
    { id: 'enemy', name: 'Enemy', team: 1, controller: 'ai', maxHp: 40, energy: 3 }
  ];
  return content;
};

test('a mode spec naming no deck defaults to the first deck whose type suits its controller', () => {
  const catalog = validateContent(contentWithDeckTypes());
  assert.deepEqual(catalog.modeSpecs.pve.map(spec => spec.deck), ['hero', 'brute']);
});

test('a mode spec naming a deck that no longer exists falls back to the default instead of failing', () => {
  const content = contentWithDeckTypes();
  content.modes.pve[0]!.deck = 'deleted_deck';
  content.modes.pve[1]!.deck = 'either';
  assert.deepEqual(validateContent(content).modeSpecs.pve.map(spec => spec.deck), ['hero', 'either']);
});

test('with no deck of a suitable type, the default is a both deck, then any deck at all', () => {
  const content = contentWithDeckTypes();
  delete content.decks.brute;
  assert.equal(validateContent(content).modeSpecs.pve[1]!.deck, 'either');
  delete content.decks.either;
  assert.equal(validateContent(content).modeSpecs.pve[1]!.deck, 'hero');
});

test('content with no decks at all fails with a pointer to the card editor', () => {
  const content = validContent();
  content.decks = {};
  assert.throws(() => validateContent(content), /no decks.*card editor/i);
});

test('duplicate combatant ids within a mode fail', () => {
  const content = validContent();
  content.modes.coop[0] = { ...content.modes.coop[0]!, id: 'dupe' };
  content.modes.coop.push({ ...content.modes.coop[0]! });
  assert.throws(() => validateContent(content), /duplicate combatant id/i);
});

test('non-positive hp or energy fails', () => {
  const content = validContent();
  content.modes.pve[0]!.maxHp = 0;
  assert.throws(() => validateContent(content), /maxHp/i);
  const content2 = validContent();
  content2.modes.pve[0]!.energy = -1;
  assert.throws(() => validateContent(content2), /energy/i);
});

test('rules structures carry the multi-combatant contract', () => {
  const state: BattleState = {
    phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 1, winnerTeam: null, synergySlots: [null, null],
    combatants: [{ id: 'a', name: 'A', team: 0, controller: 'human', alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3, block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false }]
  };
  assert.equal(typeof state.rngState, 'number');
  assert.equal(state.winnerTeam, null);
  assert.equal(state.combatants[0]!.alive, true);
  assert.equal(state.combatants[0]!.team, 0);
  // Exhaustiveness: every BattleEvent variant must be handled by this switch (no default clause).
  const describeEvent = (event: BattleEvent): string => {
    switch (event.type) {
      case 'TurnStarted': return `turn ${event.turnNumber}`;
      case 'CardPlayed': return event.cardId;
      case 'DamageDealt': return `damage ${event.amount}`;
      case 'BlockGained': return `block ${event.targetId}`;
      case 'CardsDrawn': return event.combatantIndex >= 0 ? 'draw' : 'redacted';
      case 'SynergyExpired': return event.cardId;
      case 'SynergyFizzled': return event.cardId;
      case 'ComboFired': return event.cardId;
      case 'ActorDied': return `died ${event.combatantIndex}`;
      case 'BattleEnded': return `team ${event.winnerTeam}`;
    }
  };
  assert.equal(describeEvent({ type: 'BattleEnded', winnerTeam: 0 }), 'team 0');
  assert.equal(describeEvent({ type: 'CardsDrawn', combatantIndex: -1, cardIds: null, count: 2 }), 'redacted');
});