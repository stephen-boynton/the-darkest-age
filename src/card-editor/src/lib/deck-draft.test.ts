// Tests for the deck builder draft logic — pure functions, no browser needed.
import { describe, expect, it } from 'vitest';
import {
	addCard,
	deckDraftToDefinition,
	deckSummary,
	emptyDeckDraft,
	validateDeckDraft,
	type DeckDraft,
} from './deck-draft';

describe('addCard', () => {
	it('adds one copy the first time', () => {
		const entries = addCard([], 'attack');
		expect(entries).toEqual([{ cardId: 'attack', count: 1 }]);
	});

	it('increments an existing copy instead of duplicating the entry', () => {
		let entries = addCard([], 'attack');
		entries = addCard(entries, 'attack');
		expect(entries).toEqual([{ cardId: 'attack', count: 2 }]);
	});

	it('keeps independent counts per card', () => {
		const entries = addCard(addCard([], 'attack'), 'defend');
		expect(entries).toEqual([
			{ cardId: 'attack', count: 1 },
			{ cardId: 'defend', count: 1 },
		]);
	});
});

describe('deckSummary', () => {
	it('reports count, unique cards, and average cost', () => {
		const cards = [
			{ id: 'attack', actionCost: 1 },
			{ id: 'defend', actionCost: 2 },
			{ id: 'big', actionCost: 6 },
		];
		expect(deckSummary(['attack', 'attack', 'defend', 'big'], cards)).toEqual({
			count: 4,
			unique: 3,
			avgCost: 2.5,
		});
	});

	it('treats unknown cards as cost 0 for the average', () => {
		expect(deckSummary(['mystery', 'attack'], [{ id: 'attack', actionCost: 2 }]).avgCost).toBe(1);
	});
});

describe('validateDeckDraft', () => {
	it('accepts a complete draft', () => {
		const draft: DeckDraft = { ...emptyDeckDraft(), id: 'test_deck', displayName: 'Test', deckType: 'player', entries: [{ cardId: 'attack', count: 2 }] };
		expect(validateDeckDraft(draft)).toEqual([]);
	});

	it('requires id, display name, deck type, and at least one card', () => {
		const errors = validateDeckDraft(emptyDeckDraft());
		const fields = errors.map((e) => e.field);
		expect(fields).toContain('id');
		expect(fields).toContain('display_name');
		expect(fields).toContain('cards');
	});
});

describe('round-trip', () => {
	it('converts draft to definition with duplicate card ids', () => {
		const draft: DeckDraft = { ...emptyDeckDraft(), id: 'd', displayName: 'D', deckType: 'both', entries: [{ cardId: 'attack', count: 3 }] };
		const def = deckDraftToDefinition(draft);
		expect(def.cards).toEqual(['attack', 'attack', 'attack']);
		expect(def).toEqual({ cards: ['attack', 'attack', 'attack'], deck_type: 'both', display_name: 'D', id: 'd' });
	});
});
