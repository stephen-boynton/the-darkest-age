// Deck builder draft model. Bridges between the DeckDefinition JSON shape
// (src/lib/types.ts) and the interactive deck builder UI. Pure functions so
// the logic is unit-testable without a browser.
import type { DeckDefinition, DeckType, FieldError } from './types';
export type { FieldError } from './types';

export interface DeckEntry {
	cardId: string;
	count: number;
}

export interface DeckDraft {
	id: string;
	/** True once the user has edited the id manually; stops auto-slug on blur. */
	idEdited: boolean;
	displayName: string;
	deckType: DeckType;
	description: string;
	/** Card counts in first-added order. Duplicate card IDs are represented as counts. */
	entries: DeckEntry[];
}

export interface DeckSummary {
	count: number;
	unique: number;
	avgCost: number;
}

export function emptyDeckDraft(): DeckDraft {
	return { id: '', idEdited: false, displayName: '', deckType: 'player', description: '', entries: [] };
}

/** Adds one copy of cardId, incrementing an existing entry if present. Returns a new array. */
export function addCard(entries: DeckEntry[], cardId: string): DeckEntry[] {
	const existing = entries.find((e) => e.cardId === cardId);
	if (existing) {
		return entries.map((e) => (e.cardId === cardId ? { ...e, count: e.count + 1 } : e));
	}
	return [...entries, { cardId, count: 1 }];
}

/** Removes one copy. Entries with count reaching 0 are dropped. */
export function removeOneCard(entries: DeckEntry[], cardId: string): DeckEntry[] {
	return entries
		.map((e) => (e.cardId === cardId ? { ...e, count: e.count - 1 } : e))
		.filter((e) => e.count > 0);
}

/** Removes all copies of cardId. */
export function removeAllCards(entries: DeckEntry[], cardId: string): DeckEntry[] {
	return entries.filter((e) => e.cardId !== cardId);
}

export function entriesToCardIds(entries: DeckEntry[]): string[] {
	return entries.flatMap((e) => Array<string>(e.count).fill(e.cardId));
}

export function countsToEntries(cards: string[]): DeckEntry[] {
	const counts = new Map<string, number>();
	for (const id of cards) counts.set(id, (counts.get(id) ?? 0) + 1);
	return [...counts].map(([cardId, count]) => ({ cardId, count }));
}

export function deckSummary(
	cards: string[],
	allCards: readonly { id: string; actionCost?: number }[],
): DeckSummary {
	const byId = new Map(allCards.map((c) => [c.id, c]));
	let totalCost = 0;
	for (const id of cards) totalCost += byId.get(id)?.actionCost ?? 0;
	return {
		count: cards.length,
		unique: new Set(cards).size,
		avgCost: cards.length === 0 ? 0 : totalCost / cards.length,
	};
}

export function deckDraftToDefinition(draft: DeckDraft): DeckDefinition {
	const def: DeckDefinition = {
		cards: entriesToCardIds(draft.entries),
		deck_type: draft.deckType,
		display_name: draft.displayName,
		id: draft.id,
	};
	if (draft.description.trim() !== '') def.description = draft.description.trim();
	return def;
}

/**
 * Builds an editable draft document from a canonical deck entry (ticket 02).
 * The canonical decks.json contract stores only the id → card id list, so
 * editor-only metadata (display name, type, description) is defaulted here:
 * display name falls back to the deck id.
 */
export function canonicalDeckToDefinition(deckId: string, cards: readonly string[]): DeckDefinition {
	return { id: deckId, display_name: deckId, deck_type: 'player', cards: [...cards] };
}

export function deckDefinitionToDraft(def: DeckDefinition): DeckDraft {
	return {
		id: def.id,
		idEdited: true, // existing decks keep their id; don't regenerate on name blur
		displayName: def.display_name,
		deckType: def.deck_type,
		description: def.description ?? '',
		entries: countsToEntries(def.cards),
	};
}

/** Shape validation only — game-rule constraints (deck size, duplicate limits) are deferred to Godot. */
export function validateDeckDraft(draft: DeckDraft): FieldError[] {
	const errors: FieldError[] = [];
	if (draft.id.trim() === '') {
		errors.push({ field: 'id', message: 'ID is required' });
	} else if (/[/\\]/.test(draft.id) || draft.id.includes('..')) {
		errors.push({ field: 'id', message: 'ID may not contain path separators' });
	}
	if (draft.displayName.trim() === '') errors.push({ field: 'display_name', message: 'Display name is required' });
	if (draft.entries.length === 0) errors.push({ field: 'cards', message: 'Deck must contain at least one card' });
	return errors;
}
