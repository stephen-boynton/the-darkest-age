import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { ContentCatalogCache, loadContentCatalog, resetContentCatalogForTests, validateContent, type RawContent, type RawEffect } from '../src/content/catalog.js';
import { cards as tsCards } from '../src/content/data/cards.js';
import { combatantSpecFor, describeTrait } from '../src/content/classes.js';
import { retiredDeckTypeError } from '../src/content/decks.js';
import type { BattleEvent, BattleState } from '../src/rules/index.js';
import { referencedArtFilenames, validateArtPackaging } from '../src/server/art-serving.js';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const ART_DIR = join(REPO_ROOT, 'src', 'art');

const validContent = (): RawContent => ({
  cards: [
    { id: 'attack', name: 'Attack', colour: 'red', actionCost: 1, tags: ['melee'], action: [{ kind: 'damage', amount: 6 }] },
    { id: 'defend', name: 'Defend', colour: 'blue', actionCost: 1, action: [{ kind: 'defend', amount: 5 }] }
  ],
  decks: { starter: { name: 'Starter', description: 'Attack and defend.', cards: ['attack', 'defend'] } },
  classes: {
    hero: { name: 'Hero', description: 'Stands firm.', classType: 'player', maxHp: 40, energy: 3, handDraw: 4, initiativeBonus: 0, defaultDeck: 'starter' }
  },
  modes: {
    pve: [{ id: 'player', name: 'Player', team: 0, controller: 'human', classId: 'hero' }],
    coop: [{ id: 'warden', name: 'Warden', team: 0, controller: 'human', classId: 'hero' }],
    pvp: [{ id: 'north', name: 'North', team: 0, controller: 'human', classId: 'hero' }]
  },
  addedEnemyClass: 'hero'
});

/** The raw test class, for editing field by field. */
const heroOf = (content: RawContent): Record<string, unknown> => content.classes!.hero as Record<string, unknown>;

test('catalog loads shipped content without throwing', () => {
  const catalog = loadContentCatalog();
  const ids = new Set(catalog.cards.map(c => c.id));
  assert.ok(ids.has('attack'));
  for (const mode of ['pve', 'coop', 'pvp'] as const) {
    for (const seat of catalog.modeSpecs[mode]) {
      const deck = catalog.classes.get(seat.classId)!.defaultDeck;
      for (const cardId of catalog.decks.get(deck)!.cards) assert.ok(ids.has(cardId));
    }
  }
});

test('the shipped class roster is Warden, Pyrotechnik, Spider Queen and Baby Spider', () => {
  const catalog = loadContentCatalog();
  const roster = [...catalog.classes].map(([id, c]) => [id, c.name, c.classType, c.maxHp, c.energy, c.handDraw, c.initiativeBonus, c.defaultDeck]);
  assert.deepEqual(roster, [
    ['warden', 'Warden', 'player', 40, 3, 4, 0, 'warden'],
    ['pyrotechnik', 'Pyrotechnik', 'player', 40, 3, 4, 0, 'pyrotechnik'],
    ['spider_queen', 'Spider Queen', 'enemy', 40, 3, 4, 0, 'spider_queen'],
    ['baby_spider', 'Baby Spider', 'enemy', 20, 3, 4, 0, 'baby_spider']
  ]);
  for (const [id, c] of catalog.classes) {
    assert.equal(c.description, catalog.decks.get(c.defaultDeck)!.description, `${id} reuses its deck's description`);
    assert.deepEqual([c.energyName, c.smallImage, c.largeImage], [undefined, undefined, undefined]);
  }
});

test('shipped mode seats name classes: coop fields a Warden, a Pyrotechnik and a Spider Queen', () => {
  const catalog = loadContentCatalog();
  const seats = (mode: 'pve' | 'coop' | 'pvp') => catalog.modeSpecs[mode].map(seat => [seat.id, seat.classId]);
  assert.deepEqual(seats('pve'), [['player', 'warden'], ['enemy', 'spider_queen']]);
  assert.deepEqual(seats('coop'), [['warden', 'warden'], ['pyre', 'pyrotechnik'], ['queen', 'spider_queen']]);
  assert.deepEqual(seats('pvp'), [['north', 'warden'], ['south', 'warden']]);
  assert.deepEqual(Object.keys(catalog.modeSpecs.coop[0]!).sort(), ['classId', 'controller', 'id', 'name', 'team']);
  assert.equal(catalog.addedEnemyClass, 'baby_spider');
});

test('the Pyrotechnik deck ramps with Kindle: one Kindle in place of an Aflame', () => {
  const catalog = loadContentCatalog();
  const kindle = catalog.cards.find(c => c.id === 'kindle')!;
  assert.equal(kindle.name, 'Kindle');
  assert.equal(kindle.actionCost, 1);
  assert.deepEqual(kindle.tags, ['fire']);
  assert.deepEqual(kindle.action, [{ kind: 'vulnerable', tag: 'fire', amount: 2, duration: 2 }]);
  const deck = catalog.decks.get('pyrotechnik')!.cards;
  const count = (id: string) => deck.filter(cardId => cardId === id).length;
  assert.deepEqual([deck.length, count('kindle'), count('aflame')], [10, 1, 2]);
});

test('the shipped catalog carries Sharpshot, Fireball and Opportunity Attack as strike combo cards', () => {
  const catalog = loadContentCatalog();
  const byId = new Map(catalog.cards.map(c => [c.id, c]));
  const sharpshot = byId.get('sharpshot')!, fireball = byId.get('fireball')!, opportunity = byId.get('distract')!;
  assert.deepEqual(sharpshot.combo, {
    key: 'strike',
    conditions: [{ type: 'didNotDefendLastTurn' }],
    effect: { kind: 'damageAll', amount: 6 },
    expiresAfterTurn: 1
  });
  assert.deepEqual(sharpshot.action, [{ kind: 'damage', amount: 9 }], 'the old fallback is the normal action');
  assert.equal(fireball.combo?.key, 'strike');
  assert.deepEqual(fireball.action, [{ kind: 'damage', amount: 8 }]);
  assert.equal(opportunity.combo?.key, 'strike');
  assert.deepEqual(opportunity.combo?.effect, { kind: 'damage', amount: 10 });
  assert.deepEqual(opportunity.action, [{ kind: 'strength', amount: 5, duration: 2 }]);
  assert.deepEqual([sharpshot.colour, sharpshot.actionCost, fireball.colour, fireball.actionCost], ['red', 1, 'red', 1]);
  for (const card of catalog.cards) assert.ok(!('synergy' in card) && !('synergyCost' in card), `${card.id} carries no synergy fields`);
});

/** A card's action list with every amount dropped: its shape, which retuning within the balance band never changes. */
const shapeOf = (effects: readonly RawEffect[] | undefined): unknown => effects?.map(effect => effect.kind === 'roll'
  ? { kind: 'roll', sides: effect.sides, hitsOn: effect.hitsOn, success: shapeOf(effect.success as RawEffect[]), failure: shapeOf(effect.failure as RawEffect[] | undefined) }
  : effect.kind);

test('the shipped catalog carries the starter Chance cards: Wild Swing, Reckless Blow and Gambit Guard', () => {
  const catalog = loadContentCatalog();
  const byId = new Map(catalog.cards.map(c => [c.id, c]));
  const summary = (id: string) => {
    const c = byId.get(id);
    return c && { name: c.name, colour: c.colour, actionCost: c.actionCost, exhaust: c.exhaust ?? false, action: shapeOf(c.action as RawEffect[]) };
  };
  assert.deepEqual(summary('wild_swing'), {
    name: 'Wild Swing', colour: 'red', actionCost: 1, exhaust: false,
    action: [{ kind: 'roll', sides: 6, hitsOn: 3, success: ['damage'], failure: undefined }]
  });
  assert.deepEqual(summary('reckless_blow'), {
    name: 'Reckless Blow', colour: 'red', actionCost: 1, exhaust: false,
    action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: ['damage'], failure: ['loseHp'] }]
  });
  assert.deepEqual(summary('gambit_guard'), {
    name: 'Gambit Guard', colour: 'blue', actionCost: 1, exhaust: false,
    action: ['defend', { kind: 'roll', sides: 4, hitsOn: 3, success: ['defend', 'draw'], failure: undefined }]
  });
});

test('the shipped warden_chance deck keeps the Warden\'s nine cards with the Chance cards in its attack and defend slots', () => {
  const catalog = loadContentCatalog();
  const deck = catalog.decks.get('warden_chance');
  assert.equal(deck?.name, 'Warden (Chance)');
  assert.deepEqual([...deck!.cards].sort(), [
    'bulwark', 'defend', 'gambit_guard', 'gambit_guard', 'reckless_blow', 'shield_the_fallen', 'shield_the_fallen', 'wild_swing', 'wild_swing'
  ]);
  assert.deepEqual([...catalog.classes.values()].filter(c => c.defaultDeck === 'warden_chance'), [], 'no class ships with it as its default deck');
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
  content2.cards[0]!.actionCost = 1.5;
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
  assert.throws(() => validateContent(noRow), /no action.*can be played/i);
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

/** Valid content plus one card (fireball) whose combo version is `combo` (and any extra card fields). */
const withComboCard = (combo: Record<string, unknown>, extra: Record<string, unknown> = {}): RawContent => {
  const content = validContent();
  content.cards.push({ id: 'fireball', name: 'Fireball', colour: 'red', actionCost: 1, tags: ['fire'], action: [{ kind: 'damage', amount: 10 }], combo, ...extra } as RawContent['cards'][number]);
  return content;
};
const gated = (conditions: unknown, rest: Record<string, unknown> = {}) =>
  withComboCard({ key: 'strike', conditions, effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1, ...rest });

test('a card with a combo version keeps its action, combo key, staging conditions and combo effect', () => {
  const content = withComboCard({
    key: 'strike',
    conditions: [{ type: 'selfHpBelow', threshold: 0.5 }, { type: 'didNotDefendLastTurn' }],
    effect: { kind: 'damageAll', amount: 8 },
    expiresAfterTurn: 1
  });
  const card = validateContent(content).cards.find(c => c.id === 'fireball');
  assert.deepEqual(card?.action, [{ kind: 'damage', amount: 10 }]);
  assert.deepEqual(card?.combo, {
    key: 'strike',
    conditions: [{ type: 'selfHpBelow', threshold: 0.5 }, { type: 'didNotDefendLastTurn' }],
    effect: { kind: 'damageAll', amount: 8 },
    expiresAfterTurn: 1
  });
});

test('absent or empty conditions are accepted', () => {
  assert.doesNotThrow(() => validateContent(gated([])));
  const card = validateContent(withComboCard({ key: 'strike', effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 })).cards.find(c => c.id === 'fireball');
  assert.deepEqual(card?.combo, { key: 'strike', effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 });
});

test('a combo key must come from the closed list', () => {
  for (const key of [undefined, '', 'red', 'Strike', 3]) {
    assert.throws(() => validateContent(withComboCard({ key, effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 })), /fireball.*combo key/i, String(key));
  }
});

test('a card without a combo version is an ordinary card, and a combo that is not an object fails', () => {
  assert.equal(validateContent(validContent()).cards[0]!.combo, undefined);
  const content = validContent();
  (content.cards[0] as Record<string, unknown>).combo = 'strike';
  assert.throws(() => validateContent(content), /attack.*combo/i);
});

test('a stray synergyCost is ignored and never carried onto the card', () => {
  const content = validContent();
  (content.cards[0] as Record<string, unknown>).synergyCost = 1;
  assert.ok(!('synergyCost' in validateContent(content).cards[0]!));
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

test('a malformed action on a combo card fails with an error naming the card', () => {
  for (const action of [{ kind: 'damage', amount: 10 }, [{ kind: 'explode', amount: 1 }], [{ kind: 'damage' }], [{ kind: 'poison', amount: 2 }]]) {
    assert.throws(() => validateContent(withComboCard({ key: 'strike', effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 }, { action })), /fireball/i, JSON.stringify(action));
  }
});

test('a malformed damageAll effect fails with an error naming the card', () => {
  for (const effect of [{ kind: 'damageAll' }, { kind: 'damageAll', amount: 0 }, { kind: 'damageAll', amount: -3 }, { kind: 'damageAll', amount: 2.5 }]) {
    assert.throws(() => validateContent(withComboCard({ key: 'strike', effect, expiresAfterTurn: 1 })), /fireball/i, JSON.stringify(effect));
  }
  const action = validContent();
  action.cards[0]!.action = [{ kind: 'damageAll', amount: 0 }];
  assert.throws(() => validateContent(action), /attack/i);
});

test('an action may carry HP loss, alone or beside other effects', () => {
  const content = validContent();
  content.cards[0]!.action = [{ kind: 'loseHp', amount: 2 }, { kind: 'draw', amount: 3 }];
  assert.deepEqual(validateContent(content).cards[0]!.action, [{ kind: 'loseHp', amount: 2 }, { kind: 'draw', amount: 3 }]);
});

test('HP loss with an amount that is not an integer of at least 1, or with a duration, fails naming the card', () => {
  for (const effect of [{ kind: 'loseHp' }, { kind: 'loseHp', amount: 0 }, { kind: 'loseHp', amount: -2 }, { kind: 'loseHp', amount: 1.5 }, { kind: 'loseHp', amount: 2, duration: 1 }]) {
    const content = validContent();
    content.cards[0]!.action = [effect];
    assert.throws(() => validateContent(content), /attack.*loseHp|attack.*amount/i, JSON.stringify(effect));
  }
});

test('HP loss in a combo effect fails, pointing at the action list, while the card\u2019s own action may carry it', () => {
  assert.throws(() => validateContent(withComboCard({ key: 'strike', effect: { kind: 'loseHp', amount: 2 }, expiresAfterTurn: 1 })), /fireball.*loseHp.*only.*action/i);
  assert.doesNotThrow(() => validateContent(withComboCard({ key: 'strike', effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 }, { action: [{ kind: 'loseHp', amount: 2 }] })));
});

test('disarm with a duration of at least 1 is valid in an action and a combo effect', () => {
  const content = validContent();
  content.cards[0]!.action = [{ kind: 'disarm', duration: 1 }];
  assert.deepEqual(validateContent(content).cards[0]!.action, [{ kind: 'disarm', duration: 1 }]);
  validateContent(withComboCard({ key: 'strike', effect: { kind: 'disarm', duration: 1 }, expiresAfterTurn: 1 }, { action: [{ kind: 'disarm', duration: 2 }] }));
});

test('disarm with an amount, or a duration that is not an integer of at least 1, fails naming the card', () => {
  for (const effect of [{ kind: 'disarm' }, { kind: 'disarm', duration: 0 }, { kind: 'disarm', duration: 1.5 }, { kind: 'disarm', duration: 1, amount: 2 }]) {
    const content = validContent();
    content.cards[0]!.action = [effect];
    assert.throws(() => validateContent(content), /attack.*disarm/i, JSON.stringify(effect));
  }
});

test('taunt and tauntAll with a duration of at least 1 are valid in an action and a combo effect', () => {
  for (const kind of ['taunt', 'tauntAll'] as const) {
    const content = validContent();
    content.cards[0]!.action = [{ kind, duration: 1 }];
    assert.deepEqual(validateContent(content).cards[0]!.action, [{ kind, duration: 1 }]);
    validateContent(withComboCard({ key: 'strike', effect: { kind, duration: 1 }, expiresAfterTurn: 1 }, { action: [{ kind, duration: 2 }] }));
  }
});

test('taunt with an amount, or a duration that is not an integer of at least 1, fails naming the card', () => {
  for (const kind of ['taunt', 'tauntAll']) {
    for (const effect of [{ kind }, { kind, duration: 0 }, { kind, duration: 1.5 }, { kind, duration: 1, amount: 2 }]) {
      const content = validContent();
      content.cards[0]!.action = [effect];
      assert.throws(() => validateContent(content), /attack.*taunt/i, JSON.stringify(effect));
    }
  }
});

test('vulnerable with a known tag and a positive amount and duration is valid in an action, a Roll branch and a combo effect', () => {
  const fire = { kind: 'vulnerable', tag: 'fire', amount: 2, duration: 2 };
  assert.deepEqual(validateContent(withAction([fire])).cards[0]!.action, [fire]);
  assert.doesNotThrow(() => validateContent(withAction([{ kind: 'vulnerable', tag: 'damage', amount: 1, duration: 1 }])), 'the derived damage tag');
  assert.doesNotThrow(() => validateContent(withAction([roll({ success: [fire], failure: [fire] })])));
  assert.doesNotThrow(() => validateContent(withComboCard({ key: 'strike', effect: fire, expiresAfterTurn: 1 })));
});

test('vulnerable with an unknown tag, or an amount or duration that is not a positive integer, fails naming the card', () => {
  const effects = [
    { kind: 'vulnerable', amount: 2, duration: 2 }, { kind: 'vulnerable', tag: 'frost', amount: 2, duration: 2 },
    { kind: 'vulnerable', tag: 'fire', duration: 2 }, { kind: 'vulnerable', tag: 'fire', amount: 0, duration: 2 },
    { kind: 'vulnerable', tag: 'fire', amount: -1, duration: 2 }, { kind: 'vulnerable', tag: 'fire', amount: 1.5, duration: 2 },
    { kind: 'vulnerable', tag: 'fire', amount: 2 }, { kind: 'vulnerable', tag: 'fire', amount: 2, duration: 0 },
    { kind: 'vulnerable', tag: 'fire', amount: 2, duration: 1.5 }
  ];
  for (const effect of effects) assert.throws(() => validateContent(withAction([effect])), /attack.*vulnerable/i, JSON.stringify(effect));
});

test('an authored damage tag fails: it is derived from the effects', () => {
  const content = validContent();
  content.cards[0]!.tags = ['damage'];
  assert.throws(() => validateContent(content), /attack.*damage.*derived/i);
});

test('an unknown tag, or tags that are not a list, fail naming the card', () => {
  for (const tags of [['ice'], 'damage', [3]]) {
    const content = validContent();
    content.cards[0]!.tags = tags;
    assert.throws(() => validateContent(content), /attack.*tag/i, JSON.stringify(tags));
  }
});

test('each damage type (fire, melee, ranged) is an accepted tag', () => {
  for (const tag of ['fire', 'melee', 'ranged']) {
    const content = validContent();
    content.cards[0]!.tags = [tag];
    assert.deepEqual(validateContent(content).cards[0]!.tags, [tag]);
  }
});

test('a card that deals damage but carries no damage type fails naming the card', () => {
  const content = validContent();
  delete content.cards[0]!.tags;
  assert.throws(() => validateContent(content), /Card attack deals damage but has no damage type \(fire, melee or ranged\)/);
});

test('a card with no damage needs no damage type', () => {
  const content = validContent();
  assert.equal(validateContent(content).cards[1]!.tags, undefined);
});

const roll = (fields: Record<string, unknown> = {}) => ({ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 12 }], ...fields });
/** Content whose first card (attack) has `action` as its action list. */
const withAction = (action: unknown[]): RawContent => {
  const content = validContent();
  content.cards[0]!.action = action as RawEffect[];
  return content;
};

test('an action may carry one Roll among unconditional effects, with an optional failure branch', () => {
  const action = [{ kind: 'defend', amount: 3 }, roll({ failure: [{ kind: 'loseHp', amount: 3 }, { kind: 'draw', amount: 1 }] })];
  assert.deepEqual(validateContent(withAction(action)).cards[0]!.action, action);
  for (const sides of [4, 6, 8, 10, 12, 20]) {
    assert.doesNotThrow(() => validateContent(withAction([roll({ sides, hitsOn: 2 })])), `d${sides}, 2+`);
    assert.doesNotThrow(() => validateContent(withAction([roll({ sides, hitsOn: sides })])), `d${sides}, ${sides}+`);
  }
});

test('a Roll in a combo effect fails, pointing at the action list, while the card\u2019s own action may roll', () => {
  assert.throws(() => validateContent(withComboCard({ key: 'strike', effect: roll(), expiresAfterTurn: 1 })), /fireball.*roll.*only.*action/i);
  assert.doesNotThrow(() => validateContent(withComboCard({ key: 'strike', effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 }, { action: [roll()] })));
});

test('a card with more than one Roll, or a nested Roll, fails naming the card', () => {
  assert.throws(() => validateContent(withAction([roll(), roll()])), /attack.*only one roll/i);
  assert.throws(() => validateContent(withAction([roll({ success: [roll()] })])), /attack.*nested/i);
  assert.throws(() => validateContent(withAction([roll({ failure: [roll()] })])), /attack.*nested/i);
});

test('a Roll whose die is not d4, d6, d8, d10, d12 or d20 fails naming the card and the allowed sizes', () => {
  for (const sides of [2, 3, 5, 7, 100, 6.5, '6', undefined]) {
    assert.throws(() => validateContent(withAction([roll({ sides, hitsOn: 2 })])), /attack.*die.*d4, d6, d8, d10, d12 or d20/i, String(sides));
  }
});

test('a Roll whose Hit number is not an integer from 2 to its die size fails naming the card and the range', () => {
  for (const hitsOn of [1, 0, 7, 3.5, '4', undefined]) {
    assert.throws(() => validateContent(withAction([roll({ hitsOn })])), /attack.*hit number.*between 2 and 6/i, String(hitsOn));
  }
});

test('a Roll with no success effects, or a failure branch present but empty, fails naming the card', () => {
  assert.throws(() => validateContent(withAction([roll({ success: [] })])), /attack.*roll.*at least one success effect/i);
  assert.throws(() => validateContent(withAction([roll({ success: undefined })])), /attack.*roll.*success/i);
  assert.throws(() => validateContent(withAction([roll({ failure: [] })])), /attack.*failure.*empty/i);
  assert.throws(() => validateContent(withAction([roll({ failure: 'loseHp' })])), /attack.*failure/i);
});

test('a Roll’s branch effects are validated like any other effect', () => {
  assert.throws(() => validateContent(withAction([roll({ success: [{ kind: 'explode', amount: 1 }] })])), /attack.*invalid effect kind/i);
  assert.throws(() => validateContent(withAction([roll({ failure: [{ kind: 'loseHp', amount: 0 }] })])), /attack.*loseHp/i);
  assert.throws(() => validateContent(withAction([roll({ success: [{ kind: 'poison', amount: 2 }] })])), /attack.*duration/i);
});

test('a card still carrying the retired synergy block fails, pointing at combo', () => {
  const content = withComboCard({ key: 'strike', effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 }, { synergy: { effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } });
  assert.throws(() => validateContent(content), /fireball.*synergy.*combo/i);
});

test('every shipped deck carries player-facing metadata', () => {
  const catalog = loadContentCatalog();
  assert.ok(catalog.decks.size > 0);
  for (const [id, deck] of catalog.decks) {
    assert.ok(deck.name.trim() && deck.description.trim(), `${id} has a name and description`);
    assert.ok(!('deckType' in deck), `${id} carries no deck type`);
  }
});

test('valid decks keep their name, description, and cards in the catalog', () => {
  const catalog = validateContent(validContent());
  assert.deepEqual(catalog.decks.get('starter'), { name: 'Starter', description: 'Attack and defend.', cards: ['attack', 'defend'] });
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

test('a deck still carrying the retired deckType fails with a migration message', () => {
  for (const deckType of ['player', 'enemy', 'both', 'boss']) {
    const content = validContent();
    (content.decks.starter as Record<string, unknown>).deckType = deckType;
    assert.throws(() => validateContent(content), { message: retiredDeckTypeError('starter') });
  }
  assert.match(retiredDeckTypeError('starter'), /Deck starter .*deckType.*retired.*remove it/);
});

test('two decks with the same name, ignoring case and surrounding space, fail', () => {
  const content = validContent();
  content.decks.other = { name: '  STARTER ', description: 'Another.', cards: ['attack'] };
  assert.throws(() => validateContent(content), /duplicate deck name/i);
});

test('a legacy bare card-list deck fails with an error naming the deck', () => {
  const content = validContent();
  (content.decks as Record<string, unknown>).starter = ['attack', 'defend'];
  assert.throws(() => validateContent(content), /Deck starter .*legacy/i);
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

test('a mode seat carries no stats or deck of its own', () => {
  for (const [field, value] of [['maxHp', 40], ['energy', 3], ['deck', 'starter']] as const) {
    const content = validContent();
    (content.modes.pve[0] as Record<string, unknown>)[field] = value;
    assert.throws(() => validateContent(content), new RegExp(`Mode pve combatant player .*unexpected field: ${field}`));
  }
});

test('valid classes keep every field in the catalog, optional ones only when present', () => {
  const content = validContent();
  Object.assign(heroOf(content), { energyName: 'Rage', smallImage: 'hero_small.png', largeImage: 'hero_large.png', initiativeBonus: -2 });
  assert.deepEqual(validateContent(content).classes.get('hero'), {
    name: 'Hero', description: 'Stands firm.', classType: 'player', maxHp: 40, energy: 3, energyName: 'Rage',
    handDraw: 4, initiativeBonus: -2, defaultDeck: 'starter', smallImage: 'hero_small.png', largeImage: 'hero_large.png'
  });
  assert.deepEqual(Object.keys(validateContent(validContent()).classes.get('hero')!).sort(),
    ['classType', 'defaultDeck', 'description', 'energy', 'handDraw', 'initiativeBonus', 'maxHp', 'name']);
});

test('a class with a missing or blank name or description fails', () => {
  for (const field of ['name', 'description']) {
    const missing = validContent();
    delete heroOf(missing)[field];
    assert.throws(() => validateContent(missing), new RegExp(`Class hero .*${field}`));
    const blank = validContent();
    heroOf(blank)[field] = '  ';
    assert.throws(() => validateContent(blank), new RegExp(`Class hero .*${field}`));
  }
});

test('a class type outside player, enemy, or both fails', () => {
  for (const value of ['boss', undefined]) {
    const content = validContent();
    heroOf(content).classType = value;
    assert.throws(() => validateContent(content), /Class hero .*classType/);
  }
});

test('maxHp, energy and handDraw must be integers of at least 1', () => {
  for (const field of ['maxHp', 'energy', 'handDraw']) {
    for (const value of [0, -1, 1.5, '3', undefined]) {
      const content = validContent();
      heroOf(content)[field] = value;
      assert.throws(() => validateContent(content), new RegExp(`Class hero .*${field}`), `${field} = ${String(value)}`);
    }
  }
  const big = validContent();
  Object.assign(heroOf(big), { maxHp: 999, energy: 12, handDraw: 10 });
  assert.doesNotThrow(() => validateContent(big), 'there is no cap');
});

test('initiativeBonus must be an integer of any sign', () => {
  for (const value of [-5, 0, 7]) {
    const content = validContent();
    heroOf(content).initiativeBonus = value;
    assert.doesNotThrow(() => validateContent(content));
  }
  for (const value of [1.5, '1', undefined]) {
    const content = validContent();
    heroOf(content).initiativeBonus = value;
    assert.throws(() => validateContent(content), /Class hero .*initiativeBonus/);
  }
});

test('an energy name, when present, must be non-empty', () => {
  const content = validContent();
  heroOf(content).energyName = ' ';
  assert.throws(() => validateContent(content), /Class hero .*energyName/);
});

test('a trait is kept with its name and flattens into the combatant spec; its name stays content-only', () => {
  const content = validContent();
  Object.assign(heroOf(content), { trait: { kind: 'startingBlock', amount: 10 }, traitName: 'Bulwark' });
  const catalog = validateContent(content);
  const hero = catalog.classes.get('hero')!;
  assert.deepEqual([hero.trait, hero.traitName], [{ kind: 'startingBlock', amount: 10 }, 'Bulwark']);
  const spec = combatantSpecFor(catalog.modeSpecs.pve[0]!, 'hero', hero);
  assert.deepEqual(spec.trait, { kind: 'startingBlock', amount: 10 });
  assert.equal('traitName' in spec, false);
  assert.equal('trait' in combatantSpecFor(catalog.modeSpecs.pve[0]!, 'hero', validateContent(validContent()).classes.get('hero')!), false);
  const immune = validContent();
  Object.assign(heroOf(immune), { trait: { kind: 'firstDamageImmunity' }, traitName: 'Fireproof' });
  assert.deepEqual(validateContent(immune).classes.get('hero')!.trait, { kind: 'firstDamageImmunity' });
});

test('an invalid trait or trait name fails', () => {
  const cases: Array<[Record<string, unknown>, RegExp]> = [
    [{ trait: { kind: 'regenerate' }, traitName: 'X' }, /trait kind/],
    [{ trait: 'startingBlock', traitName: 'X' }, /trait/],
    [{ trait: { kind: 'startingBlock' }, traitName: 'X' }, /trait amount/],
    [{ trait: { kind: 'startingBlock', amount: 0 }, traitName: 'X' }, /trait amount/],
    [{ trait: { kind: 'startingBlock', amount: 2.5 }, traitName: 'X' }, /trait amount/],
    [{ trait: { kind: 'firstDamageImmunity', amount: 3 }, traitName: 'X' }, /trait .*unexpected field: amount/],
    [{ trait: { kind: 'firstDamageImmunity' } }, /traitName/],
    [{ trait: { kind: 'firstDamageImmunity' }, traitName: ' ' }, /traitName/],
    [{ traitName: 'Orphan' }, /traitName without a trait/]
  ];
  for (const [fields, pattern] of cases) {
    const content = validContent();
    Object.assign(heroOf(content), fields);
    assert.throws(() => validateContent(content), new RegExp(`Class hero .*${pattern.source}`), JSON.stringify(fields));
  }
});

test('trait rules text is generated from its kind and parameters', () => {
  assert.equal(describeTrait({ kind: 'startingBlock', amount: 10 }), 'Starts each battle with 10 block.');
  assert.equal(describeTrait({ kind: 'firstDamageImmunity' }), 'Ignores the first damage it takes each battle.');
});

test('class image filenames must be filename-safe portrait images', () => {
  for (const field of ['smallImage', 'largeImage']) {
    for (const value of ['', 'art/hero.png', 'a\\b.png', '..hero.png', 'c:hero.png', 'hero.gif', '.jpg', ' hero.jpg', 3]) {
      const content = validContent();
      heroOf(content)[field] = value;
      assert.throws(() => validateContent(content), new RegExp(`Class hero .*${field}`), `${field} = ${String(value)}`);
    }
  }
});

test('an unknown class field fails', () => {
  const content = validContent();
  heroOf(content).speed = 3;
  assert.throws(() => validateContent(content), /Class hero .*unexpected field: speed/);
});

test('a class whose default deck does not resolve fails', () => {
  const content = validContent();
  heroOf(content).defaultDeck = 'deleted_deck';
  assert.throws(() => validateContent(content), /Class hero .*unknown default deck: deleted_deck/);
});

test('two classes with the same name, ignoring case and surrounding space, fail', () => {
  const content = validContent();
  content.classes!.other = { ...heroOf(content), name: ' HERO  ' };
  assert.throws(() => validateContent(content), /duplicate class name/i);
});

test('a missing or empty classes file fails with a pointer to the card editor', () => {
  const missing = validContent();
  delete missing.classes;
  assert.throws(() => validateContent(missing), /no classes: add at least one class in the card editor/i);
  const empty = validContent();
  empty.classes = {};
  assert.throws(() => validateContent(empty), /no classes: add at least one class in the card editor/i);
});

test('a mode seat or the added-enemy default naming an unknown class fails, with no fallback', () => {
  const seat = validContent();
  seat.modes.coop[0]!.classId = 'wight';
  assert.throws(() => validateContent(seat), /Mode coop combatant warden .*unknown class: wight/);
  const added = validContent();
  added.addedEnemyClass = 'wight';
  assert.throws(() => validateContent(added), /added enemy .*unknown class: wight/i);
});

test('a seat, its class and a deck flatten into the combatant spec rules consume, the initiative bonus included', () => {
  const content = validContent();
  heroOf(content).initiativeBonus = 5;
  const catalog = validateContent(content);
  const seat = catalog.modeSpecs.pve[0]!;
  const hero = catalog.classes.get('hero')!;
  assert.deepEqual(combatantSpecFor(seat, 'hero', hero), {
    id: 'player', name: 'Player', team: 0, controller: 'human', classId: 'hero', maxHp: 40, energy: 3, handDraw: 4, initiativeBonus: 5, deck: 'starter'
  });
  assert.equal(combatantSpecFor(seat, 'hero', hero, 'other_deck').deck, 'other_deck', 'a chosen deck overrides the default');
});

test("a seat's AI profile flattens into its combatant spec; classes carry none", () => {
  const content = validContent();
  content.modes.pve.push({ id: 'enemy', name: 'Enemy', team: 1, controller: 'ai', classId: 'hero', aiProfile: 'rules' });
  const catalog = validateContent(content);
  const hero = catalog.classes.get('hero')!;
  assert.equal(combatantSpecFor(catalog.modeSpecs.pve[1]!, 'hero', hero).aiProfile, 'rules');
  assert.equal('aiProfile' in combatantSpecFor(catalog.modeSpecs.pve[0]!, 'hero', hero), false);
});

test('a mode seat or the added-enemy default naming an unknown AI profile fails', () => {
  const seat = validContent();
  seat.modes.pve.push({ id: 'enemy', name: 'Enemy', team: 1, controller: 'ai', classId: 'hero', aiProfile: 'genius' });
  assert.throws(() => validateContent(seat), /Mode pve combatant enemy .*unknown AI profile: genius/);
  const added = validContent();
  added.addedEnemyAiProfile = 'genius';
  assert.throws(() => validateContent(added), /added enemy .*unknown AI profile: genius/i);
  const named = validContent();
  named.addedEnemyAiProfile = 'rules';
  assert.equal(validateContent(named).addedEnemyAiProfile, 'rules');
});

test('rules structures carry the multi-combatant contract', () => {
  const state: BattleState = {
    phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 1, winnerTeam: null, comboSlots: [], initiative: [{ combatantIndex: 0, roll: 12, bonus: 1, total: 13 }],
    combatants: [{ id: 'a', name: 'A', team: 0, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3, block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0 }]
  };
  assert.equal(typeof state.rngState, 'number');
  assert.equal(state.winnerTeam, null);
  assert.equal(state.combatants[0]!.alive, true);
  assert.equal(state.combatants[0]!.team, 0);
  // Exhaustiveness: every BattleEvent variant must be handled by this switch (no default clause).
  const describeEvent = (event: BattleEvent): string => {
    switch (event.type) {
      case 'InitiativeRolled': return `round ${event.turnNumber}: ${event.order.map(entry => entry.total).join(', ')}`;
      case 'TurnStarted': return `turn ${event.turnNumber}`;
      case 'CardPlayed': return event.cardId;
      case 'DamageDealt': return `damage ${event.amount}`;
      case 'BlockGained': return `block ${event.targetId}`;
      case 'CardsDrawn': return event.combatantIndex >= 0 ? 'draw' : 'redacted';
      case 'HandDiscarded': return `discard ${event.cardIds.length}`;
      case 'ComboExpired': return event.cardId;
      case 'ComboFizzled': return event.cardId;
      case 'ComboFired': return event.cardId;
      case 'DieRolled': return `d${event.sides} ${event.value}`;
      case 'TraitTriggered': return `${event.kind} ${event.amount}`;
      case 'ActorDied': return `died ${event.combatantIndex}`;
      case 'BattleEnded': return `team ${event.winnerTeam}`;
    }
  };
  assert.equal(describeEvent({ type: 'BattleEnded', winnerTeam: 0 }), 'team 0');
  assert.equal(describeEvent({ type: 'CardsDrawn', combatantIndex: -1, cardIds: null, count: 2 }), 'redacted');
});