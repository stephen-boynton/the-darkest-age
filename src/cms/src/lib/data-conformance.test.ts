import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { validateClass } from '../../../content/classes.js';
import { validateCanonicalCard, type CanonicalCard } from './canonical-card';
import { canonicalCardToDraft, draftToCanonicalCard, validateDraft } from './card-draft';
import { canonicalClassToDefinition, classDefinitionToDraft, classDraftToDefinition, validateClassDraft } from './class-draft';

// The canonical card catalog shipped in src/content/data/cards.json is the
// single source the editor reads and writes (ticket 01). Every entry must
// validate cleanly against the canonical contract — the editor can never
// write JSON the game's content catalog rejects.
const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'content', 'data');

describe('canonical card catalog conforms to the canonical contract', () => {
	const cards = JSON.parse(readFileSync(join(dataDir, 'cards.json'), 'utf8')) as unknown[];

	it('finds production cards', () => {
		expect(cards.length).toBeGreaterThan(0);
	});

	it('validates every card cleanly', () => {
		for (const card of cards) {
			expect(validateCanonicalCard(card)).toEqual([]);
		}
	});

	it('has no duplicate ids', () => {
		const ids = cards.map((c) => (c as { id: string }).id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it('loads every card, tags included, into the editor and saves it back unchanged with no field errors', () => {
		const tagged = cards.filter((c) => (c as CanonicalCard).tags !== undefined);
		expect(tagged.length).toBeGreaterThan(0);
		for (const card of cards as CanonicalCard[]) {
			const draft = canonicalCardToDraft(card);
			expect(validateDraft(draft), card.id).toEqual([]);
			expect(draftToCanonicalCard(draft).card, card.id).toEqual(card);
		}
	});
});

describe('canonical deck catalog has the required shape', () => {
	const decks = JSON.parse(readFileSync(join(dataDir, 'decks.json'), 'utf8')) as Record<string, { name: string; description: string; cards: string[] }>;
	const cardIds = new Set(
		(JSON.parse(readFileSync(join(dataDir, 'cards.json'), 'utf8')) as Array<{ id: string }>).map((c) => c.id),
	);

	it('finds production decks', () => {
		expect(Object.keys(decks).length).toBeGreaterThan(0);
	});

	it('maps every deck id to its metadata and a non-empty list of known card ids', () => {
		for (const [deckId, deck] of Object.entries(decks)) {
			expect(typeof deckId).toBe('string');
			expect(deck.name.trim()).not.toBe('');
			expect(deck.description.trim()).not.toBe('');
			expect(deck).not.toHaveProperty('deckType');
			const cardList = deck.cards;
			expect(Array.isArray(cardList)).toBe(true);
			expect(cardList.length).toBeGreaterThan(0);
			for (const cardId of cardList) {
				expect(cardIds.has(cardId)).toBe(true);
			}
		}
	});
});

describe('canonical class catalog conforms to the class contract and survives the editor', () => {
	const classes = JSON.parse(readFileSync(join(dataDir, 'classes.json'), 'utf8')) as Record<string, unknown>;
	const deckIds = Object.keys(JSON.parse(readFileSync(join(dataDir, 'decks.json'), 'utf8')) as Record<string, unknown>);

	it('validates every class and round-trips it through the class draft unchanged', () => {
		expect(Object.keys(classes).length).toBeGreaterThan(0);
		for (const [classId, raw] of Object.entries(classes)) {
			const entry = validateClass(classId, raw, new Set(deckIds));
			const draft = classDefinitionToDraft(canonicalClassToDefinition(classId, entry));
			const otherNames = Object.entries(classes).filter(([id]) => id !== classId).map(([, c]) => (c as { name: string }).name);
			expect(validateClassDraft(draft, { otherNames, deckIds })).toEqual([]);
			expect(classDraftToDefinition(draft)).toEqual({ id: classId, ...entry });
		}
	});
});
