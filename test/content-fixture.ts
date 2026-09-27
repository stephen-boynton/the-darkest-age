// A frozen copy of the content the rules, session, and runtime tests were
// written against. The shipped cards and decks change freely in the card
// editor, so tests that depend on particular cards, decks, or deck sizes read
// this fixture instead; only the content tests exercise the shipped catalog.
import cardsJson from './fixtures/content/cards.json' with { type: 'json' };
import decksJson from './fixtures/content/decks.json' with { type: 'json' };
import { createContentCatalog, type ContentCatalog, type RawCard, type RawContent, type RawDeck } from '../src/content/catalog.js';

export const fixtureContent: RawContent = {
  cards: cardsJson as RawCard[],
  decks: decksJson as Record<string, RawDeck>,
  modes: {
    pve: [{ id: 'player', name: 'Player', team: 0, controller: 'human', maxHp: 40, energy: 3, deck: 'player_starter' }, { id: 'enemy', name: 'Enemy', team: 1, controller: 'ai', maxHp: 40, energy: 3, deck: 'enemy_starter' }],
    coop: [{ id: 'warden', name: 'Warden', team: 0, controller: 'human', maxHp: 35, energy: 3, deck: 'coop_skirmish' }, { id: 'pyre', name: 'Pyre', team: 0, controller: 'human', maxHp: 35, energy: 3, deck: 'coop_skirmish' }, { id: 'wight', name: 'Wight', team: 1, controller: 'ai', maxHp: 90, energy: 4, deck: 'enemy_starter' }],
    pvp: [{ id: 'north', name: 'North', team: 0, controller: 'human', maxHp: 40, energy: 3, deck: 'shared_skirmish' }, { id: 'south', name: 'South', team: 1, controller: 'human', maxHp: 40, energy: 3, deck: 'shared_skirmish' }]
  }
};

export const fixtureCatalog: ContentCatalog = createContentCatalog(fixtureContent);
