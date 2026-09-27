// Ticket 02: canonical deck store — save/delete against the canonical
// decks.json on the same boundary the game's content catalog validates.
// All tests run against OS temp directories; the real src/content/data
// directory is never touched.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deleteCanonicalDeck, loadCanonicalDecks, saveCanonicalDeck } from './canonical-deck-store';
import { retiredDeckTypeError } from '../../../content/decks.js';

const starterEntry = { name: 'Starter', description: 'Just attacks.', cards: ['attack'] };

let dir: string;
let deckFile: string;
let cardsFile: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'canonical-deck-store-'));
	deckFile = join(dir, 'decks.json');
	cardsFile = join(dir, 'cards.json');
	writeFileSync(deckFile, JSON.stringify({ starter: starterEntry }, null, '\t') + '\n');
	writeFileSync(cardsFile, JSON.stringify([
		{ id: 'attack', name: 'Attack', colour: 'red', actionCost: 1, synergyCost: 1, action: [{ kind: 'damage', amount: 6 }] },
		{ id: 'defend', name: 'Defend', colour: 'blue', actionCost: 1, synergyCost: 1, action: [{ kind: 'defend', amount: 5 }] },
	], null, '\t') + '\n');
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

const deck = { id: 'skirmish', name: 'Skirmish', description: 'Attack and defend.', cards: ['attack', 'defend'] };
const skirmishEntry = { name: 'Skirmish', description: 'Attack and defend.', cards: ['attack', 'defend'] };

describe('loadCanonicalDecks', () => {
	it('loads the deck record with its content hash', () => {
		const { decks, hash } = loadCanonicalDecks(deckFile);
		expect(decks).toEqual({ starter: starterEntry });
		expect(hash).toMatch(/^[0-9a-f]{64}$/);
	});

	it('treats a missing file as an empty catalog', () => {
		const { decks } = loadCanonicalDecks(join(dir, 'missing.json'));
		expect(decks).toEqual({});
	});

	it('rejects a non-object deck file', () => {
		writeFileSync(deckFile, '[]');
		expect(() => loadCanonicalDecks(deckFile)).toThrow(/JSON object/);
	});

	it('rejects entries that are not deck objects with a card id list', () => {
		writeFileSync(deckFile, JSON.stringify({ bad: 'attack' }));
		expect(() => loadCanonicalDecks(deckFile)).toThrow(/card ids/);
		writeFileSync(deckFile, JSON.stringify({ legacy: ['attack'] }));
		expect(() => loadCanonicalDecks(deckFile)).toThrow(/legacy/);
	});
});

describe('saveCanonicalDeck', () => {
	it('saves a valid deck into the canonical record and reports the new hash', () => {
		const result = saveCanonicalDeck(deckFile, deck, cardsFile);
		expect(result.status).toBe('saved');
		expect(loadCanonicalDecks(deckFile).decks).toEqual({
			starter: starterEntry,
			skirmish: skirmishEntry,
		});
		expect(loadCanonicalDecks(deckFile).hash).toBe((result as { hash: string }).hash);
	});

	it('rejects decks referencing unknown card ids with an actionable error', () => {
		const result = saveCanonicalDeck(deckFile, { ...deck, cards: ['attack', 'no_such_card'] }, cardsFile);
		expect(result.status).toBe('error');
		expect((result as { error: string }).error).toContain('unknown card: no_such_card');
		expect(loadCanonicalDecks(deckFile).decks).toEqual({ starter: starterEntry });
	});

	it('rejects empty decks with an actionable error', () => {
		const result = saveCanonicalDeck(deckFile, { ...deck, cards: [] }, cardsFile);
		expect(result.status).toBe('error');
		expect((result as { error: string }).error).toContain('at least one card');
	});

	it('rejects a deck with no id', () => {
		expect(saveCanonicalDeck(deckFile, { ...deck, id: '' }, cardsFile).status).toBe('error');
	});

	it('rejects a missing name or description', () => {
		const bad = saveCanonicalDeck(deckFile, { ...deck, name: '', description: ' ' }, cardsFile);
		expect((bad as { error: string }).error).toContain('name');
		expect((bad as { error: string }).error).toContain('description');
	});

	it('never writes a deckType, even when the saved document carries one', () => {
		expect(saveCanonicalDeck(deckFile, { ...deck, deckType: 'both' }, cardsFile).status).toBe('saved');
		expect(loadCanonicalDecks(deckFile).decks.skirmish).toEqual(skirmishEntry);
	});

	it('rejects a legacy deckType on load with the catalog\'s migration message', () => {
		writeFileSync(deckFile, JSON.stringify({ starter: { ...starterEntry, deckType: 'player' } }));
		expect(() => loadCanonicalDecks(deckFile)).toThrow(retiredDeckTypeError('starter'));
	});

	it('rejects a name another deck already uses, ignoring case and surrounding space', () => {
		const bad = saveCanonicalDeck(deckFile, { ...deck, name: ' starter ' }, cardsFile);
		expect(bad.status).toBe('error');
		expect((bad as { error: string }).error).toContain('Duplicate deck name');
		// Re-saving a deck under its own name is fine.
		expect(saveCanonicalDeck(deckFile, { ...deck, id: 'starter', name: 'Starter' }, cardsFile, { mode: 'upsert' }).status).toBe('saved');
	});

	it("'create' mode refuses to overwrite an existing deck id", () => {
		const result = saveCanonicalDeck(deckFile, { ...deck, id: 'starter' }, cardsFile, { mode: 'create' });
		expect(result.status).toBe('error');
		expect((result as { error: string }).error).toContain('Duplicate deck id: starter');
	});

	it("'upsert' mode replaces an existing deck in place", () => {
		const result = saveCanonicalDeck(deckFile, { ...deck, id: 'starter', cards: ['defend'] }, cardsFile, { mode: 'upsert' });
		expect(result.status).toBe('saved');
		expect(loadCanonicalDecks(deckFile).decks.starter).toEqual({ ...skirmishEntry, cards: ['defend'] });
	});

	it("reports 'conflict' when the file changed since the caller loaded it", () => {
		const stale = loadCanonicalDecks(deckFile).hash;
		saveCanonicalDeck(deckFile, deck, cardsFile); // external change lands first
		const result = saveCanonicalDeck(deckFile, { ...deck, id: 'other' }, cardsFile, { expectedHash: stale });
		expect(result.status).toBe('conflict');
	});

	it('preserves duplicate card ids in the canonical list', () => {
		saveCanonicalDeck(deckFile, { ...deck, cards: ['attack', 'attack'] }, cardsFile);
		expect(loadCanonicalDecks(deckFile).decks.skirmish.cards).toEqual(['attack', 'attack']);
	});
});

describe('deleteCanonicalDeck', () => {
	it('removes the deck entry from the canonical record', () => {
		const result = deleteCanonicalDeck(deckFile, 'starter');
		expect(result.status).toBe('deleted');
		expect((result as { hash: string }).hash).toMatch(/^[0-9a-f]{64}$/);
		expect(loadCanonicalDecks(deckFile).decks).toEqual({});
	});

	it("reports 'missing' for unknown deck ids", () => {
		expect(deleteCanonicalDeck(deckFile, 'nope')).toEqual({ status: 'missing' });
	});

	it('rejects invalid ids', () => {
		expect(deleteCanonicalDeck(deckFile, '../escape')).toEqual({ status: 'error', error: 'Missing or invalid id' });
	});
});

describe('the default-deck guard on deleting a deck', () => {
	it('refuses a deck some class uses as its default deck, naming those classes, and writes nothing', () => {
		const classFile = join(dir, 'classes.json');
		const klass = (name: string, defaultDeck: string) => ({ name, description: 'd', classType: 'player', maxHp: 1, energy: 1, handDraw: 1, initiativeBonus: 0, defaultDeck });
		writeFileSync(classFile, JSON.stringify({ warden: klass('Warden', 'starter'), pyrotechnik: klass('Pyrotechnik', 'starter'), brute: klass('Brute', 'other') }));
		const before = readFileSync(deckFile, 'utf-8');
		expect(deleteCanonicalDeck(deckFile, 'starter', { classFile })).toEqual({
			status: 'error',
			error: 'Deck "starter" is the default deck of class(es): warden, pyrotechnik; pick another default deck first',
		});
		expect(readFileSync(deckFile, 'utf-8')).toBe(before);
		writeFileSync(classFile, JSON.stringify({ brute: klass('Brute', 'other') }));
		expect(deleteCanonicalDeck(deckFile, 'starter', { classFile }).status).toBe('deleted');
	});
});
