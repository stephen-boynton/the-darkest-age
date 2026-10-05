// Deck builder draft model. Bridges between the DeckDefinition JSON shape
// (src/lib/types.ts) and the interactive deck builder UI. Pure functions so
// the logic is unit-testable without a browser.
import type { CanonicalDeckEntry, DeckDefinition, FieldError } from './types';
export type { FieldError } from './types';

export interface DeckEntry {
	cardId: string;
	count: number;
}

export interface DeckDraft {
	id: string;
	/** True once the user has edited the id manually; stops auto-slug on blur. */
	idEdited: boolean;
	name: string;
	description: string;
	/** Card counts in first-added order. Duplicate card IDs are represented as counts. */
	entries: DeckEntry[];
}

export interface DeckSummary {
	count: number;
	unique: number;
	avgCost: number;
}

/** Cards in the hand the odds assume: a visual heuristic, not a Class's own hand draw amount. */
export const HAND_SIZE = 4;

/**
 * Chance that at least one of `copies` is in a hand drawn from a freshly
 * shuffled deck of `deckSize`: 1 − C(N−k, h) / C(N, h), as a running product.
 */
export function handChance(copies: number, deckSize: number, handSize = HAND_SIZE): number {
	if (copies <= 0) return 0;
	if (deckSize <= handSize || deckSize - copies < handSize) return 1;
	let missAll = 1;
	for (let i = 0; i < handSize; i++) missAll *= (deckSize - copies - i) / (deckSize - i);
	return 1 - missAll;
}

export function emptyDeckDraft(): DeckDraft {
	return { id: '', idEdited: false, name: '', description: '', entries: [] };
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
	return {
		id: draft.id,
		name: draft.name.trim(),
		description: draft.description.trim(),
		cards: entriesToCardIds(draft.entries),
	};
}

/** Builds an editable document from a canonical decks.json entry, metadata and all. */
export function canonicalDeckToDefinition(deckId: string, deck: CanonicalDeckEntry): DeckDefinition {
	return { id: deckId, name: deck.name, description: deck.description, cards: [...deck.cards] };
}

export function deckDefinitionToDraft(def: DeckDefinition): DeckDraft {
	return {
		id: def.id,
		idEdited: true, // existing decks keep their id; don't regenerate on name blur
		name: def.name,
		description: def.description,
		entries: countsToEntries(def.cards),
	};
}

/**
 * Shape validation matching the game's content catalog: id, name,
 * description, and cards are required, and the name must not clash with
 * `otherNames` (every other deck's name), ignoring case and surrounding space.
 */
export function validateDeckDraft(draft: DeckDraft, otherNames: readonly string[] = []): FieldError[] {
	const errors: FieldError[] = [];
	if (draft.id.trim() === '') {
		errors.push({ field: 'id', message: 'ID is required' });
	} else if (/[/\\]/.test(draft.id) || draft.id.includes('..')) {
		errors.push({ field: 'id', message: 'ID may not contain path separators' });
	}
	const name = draft.name.trim().toLowerCase();
	if (name === '') errors.push({ field: 'name', message: 'Name is required' });
	else if (otherNames.some((other) => other.trim().toLowerCase() === name)) errors.push({ field: 'name', message: 'Name is already used by another deck' });
	if (draft.description.trim() === '') errors.push({ field: 'description', message: 'Description is required' });
	if (draft.entries.length === 0) errors.push({ field: 'cards', message: 'Deck must contain at least one card' });
	return errors;
}
