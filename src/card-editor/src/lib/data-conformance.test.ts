import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { validateCanonicalCard } from './canonical-card';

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
});

describe('canonical deck catalog has the required shape', () => {
	const decks = JSON.parse(readFileSync(join(dataDir, 'decks.json'), 'utf8')) as Record<string, { name: string; description: string; deckType: string; cards: string[] }>;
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
			expect(['player', 'enemy', 'both']).toContain(deck.deckType);
			const cardList = deck.cards;
			expect(Array.isArray(cardList)).toBe(true);
			expect(cardList.length).toBeGreaterThan(0);
			for (const cardId of cardList) {
				expect(cardIds.has(cardId)).toBe(true);
			}
		}
	});
});
