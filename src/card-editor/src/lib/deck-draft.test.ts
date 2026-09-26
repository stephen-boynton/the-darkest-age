// Tests for the deck builder draft logic — pure functions, no browser needed.
import { describe, expect, it } from 'vitest';
import {
	addCard,
	canonicalDeckToDefinition,
	deckDefinitionToDraft,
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
	const complete: DeckDraft = { ...emptyDeckDraft(), id: 'test_deck', name: 'Test', deckType: 'player', description: 'A test deck.', entries: [{ cardId: 'attack', count: 2 }] };

	it('accepts a complete draft', () => {
		expect(validateDeckDraft(complete)).toEqual([]);
	});

	it('requires id, name, description, and at least one card', () => {
		const fields = validateDeckDraft(emptyDeckDraft()).map((e) => e.field);
		expect(fields).toEqual(expect.arrayContaining(['id', 'name', 'description', 'cards']));
	});

	it('rejects a name another deck already uses, ignoring case and surrounding space', () => {
		const errors = validateDeckDraft({ ...complete, name: '  TEST ' }, ['Starter', 'test']);
		expect(errors).toContainEqual({ field: 'name', message: expect.stringMatching(/already used/) });
		expect(validateDeckDraft(complete, ['Starter'])).toEqual([]);
	});
});

describe('round-trip', () => {
	it('converts a draft to a definition with the canonical keys and duplicate card ids', () => {
		const draft: DeckDraft = { ...emptyDeckDraft(), id: 'd', name: ' D ', deckType: 'both', description: ' Desc. ', entries: [{ cardId: 'attack', count: 3 }] };
		expect(deckDraftToDefinition(draft)).toEqual({ id: 'd', name: 'D', deckType: 'both', description: 'Desc.', cards: ['attack', 'attack', 'attack'] });
	});

	it('loads a canonical deck with its real metadata', () => {
		const def = canonicalDeckToDefinition('starter', { name: 'Starter', description: 'Basic.', deckType: 'enemy', cards: ['attack', 'attack'] });
		expect(def).toEqual({ id: 'starter', name: 'Starter', description: 'Basic.', deckType: 'enemy', cards: ['attack', 'attack'] });
		expect(deckDefinitionToDraft(def)).toMatchObject({ id: 'starter', name: 'Starter', description: 'Basic.', deckType: 'enemy', entries: [{ cardId: 'attack', count: 2 }] });
	});
});
