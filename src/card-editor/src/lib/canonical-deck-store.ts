// Canonical deck store (ticket 02): save/delete against the single canonical
// deck catalog file (src/content/data/decks.json,
// `{ deckId: { name, description, deckType, cards } }`).
// Node-only: wired into vite.config.ts dev middleware and unit-tested against
// OS temp directories — never the real src/content/data directory.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { SaveResult } from './api.js';
import { isValidId } from './api.js';
import { DECK_TYPES, type CanonicalDeckEntry, type DeckDefinition } from './types.js';
import { hashText, serializeTabIndented } from './content-serialize.js';
import { loadCanonicalCards } from './canonical-store.js';

export interface CanonicalDeckSnapshot {
	decks: Record<string, CanonicalDeckEntry>;
	/** SHA-256 of the raw file contents, for conflict-aware saves. */
	hash: string;
}

export interface CanonicalDeckSaveOptions {
	/** 'create' rejects deck ids that already exist; 'upsert' replaces in place. */
	mode?: 'create' | 'upsert';
	/** Expected hash of the file as the caller last saw it (stale detection). */
	expectedHash?: string;
}

export type CanonicalDeckDeleteResult =
	| { status: 'deleted'; hash: string }
	| { status: 'missing' }
	| { status: 'error'; error: string };

export function loadCanonicalDecks(file: string): CanonicalDeckSnapshot {
	const text = existsSync(file) ? readFileSync(file, 'utf-8') : '{}';
	const decks = JSON.parse(text);
	if (typeof decks !== 'object' || decks === null || Array.isArray(decks)) {
		throw new Error('Canonical deck file must contain a JSON object mapping deck ids to decks');
	}
	for (const [deckId, entry] of Object.entries(decks as Record<string, unknown>)) {
		if (Array.isArray(entry)) {
			throw new Error(`Canonical deck "${deckId}" uses the legacy bare card list; migrate it to { name, description, deckType, cards }`);
		}
		const cards = (entry as { cards?: unknown } | null)?.cards;
		if (!Array.isArray(cards) || cards.some((c) => typeof c !== 'string')) {
			throw new Error(`Canonical deck "${deckId}" must be an object with a list of card ids`);
		}
	}
	return { decks: decks as Record<string, CanonicalDeckEntry>, hash: hashText(text) };
}

function isBlank(value: unknown): boolean {
	return typeof value !== 'string' || value.trim() === '';
}

/**
 * Shape + reference validation, matching the game's content catalog.
 * `otherDecks` are every other deck in the catalog, for the unique-name
 * check. Returns actionable field errors.
 */
export function validateCanonicalDeck(
	deck: unknown,
	cards: readonly string[],
	existingDeckIds: Set<string>,
	otherDecks: Record<string, CanonicalDeckEntry> = {},
): string[] {
	const errors: string[] = [];
	if (typeof deck !== 'object' || deck === null) return ['Deck entry is not an object'];
	const d = deck as Partial<DeckDefinition>;
	if (typeof d.id !== 'string' || d.id === '') errors.push('Deck is missing id');
	if (isBlank(d.name)) {
		errors.push('Deck is missing name');
	} else {
		const name = d.name!.trim().toLowerCase();
		const clash = Object.entries(otherDecks).find(([, other]) => other.name.trim().toLowerCase() === name);
		if (clash) errors.push(`Duplicate deck name "${d.name!.trim()}": already used by deck ${clash[0]}`);
	}
	if (isBlank(d.description)) errors.push('Deck is missing description');
	if (typeof d.deckType !== 'string' || !DECK_TYPES.includes(d.deckType as never)) {
		errors.push(`Deck has an invalid deckType: ${String(d.deckType)} (expected one of ${DECK_TYPES.join(', ')})`);
	}
	if (!Array.isArray(d.cards) || d.cards.length === 0) {
		errors.push('Deck must contain at least one card');
	} else {
		const known = new Set(cards);
		for (const cardId of d.cards) {
			if (typeof cardId !== 'string' || cardId === '') {
				errors.push('Deck contains an invalid card id');
				break;
			}
			if (!known.has(cardId)) {
				errors.push(`Deck references unknown card: ${cardId}`);
				break;
			}
		}
	}
	if (typeof d.id === 'string' && d.id !== '' && existingDeckIds.has(d.id)) {
		errors.push(`Duplicate deck id: ${d.id}`);
	}
	return errors;
}

/**
 * Validates and writes a deck into the canonical decks.json. Returns
 * deterministic status/error results; never throws on bad input.
 */
export function saveCanonicalDeck(
	deckFile: string,
	deck: unknown,
	cardsFile: string,
	opts: CanonicalDeckSaveOptions = {},
): SaveResult {
	const id = (deck as { id?: unknown } | null)?.id;
	if (!isValidId(id)) {
		return { status: 'error', id: '', error: 'Missing or invalid deck.id' };
	}
	const deckId = id as string;

	let current: Record<string, CanonicalDeckEntry>;
	try {
		current = loadCanonicalDecks(deckFile).decks;
	} catch (e) {
		return { status: 'error', id: deckId, error: (e as Error).message };
	}

	if (opts.expectedHash !== undefined) {
		const actual = existsSync(deckFile) ? hashText(readFileSync(deckFile, 'utf-8')) : hashText('{}');
		if (actual !== opts.expectedHash) {
			return { status: 'conflict', id: deckId, expectedHash: opts.expectedHash, actualHash: actual };
		}
	}

	const existingDeckIds = new Set(Object.keys(current));
	if (opts.mode !== 'create') existingDeckIds.delete(deckId); // replacing self is fine
	const otherDecks = { ...current };
	delete otherDecks[deckId];
	const errors = validateCanonicalDeck(deck, loadCanonicalCards(cardsFile).cards.map((c) => c.id), existingDeckIds, otherDecks);
	if (errors.length > 0) {
		return { status: 'error', id: deckId, error: errors.join('; ') };
	}

	const d = deck as DeckDefinition;
	const entry: CanonicalDeckEntry = { name: d.name.trim(), description: d.description.trim(), deckType: d.deckType, cards: [...d.cards] };
	const next = { ...current, [deckId]: entry };
	try {
		const text = serializeTabIndented(next);
		writeFileSync(deckFile, text);
		return { status: 'saved', id: deckId, hash: hashText(text) };
	} catch (e) {
		return { status: 'error', id: deckId, error: (e as Error).message };
	}
}

/**
 * Removes a deck entry from the canonical decks.json. Operates on the same
 * canonical boundary as saving — there is no per-deck file to orphan.
 */
export function deleteCanonicalDeck(deckFile: string, id: string): CanonicalDeckDeleteResult {
	if (!isValidId(id)) return { status: 'error', error: 'Missing or invalid id' };
	let current: Record<string, CanonicalDeckEntry>;
	try {
		current = loadCanonicalDecks(deckFile).decks;
	} catch (e) {
		return { status: 'error', error: (e as Error).message };
	}
	if (!(id in current)) return { status: 'missing' };
	const next: Record<string, CanonicalDeckEntry> = { ...current };
	delete next[id];
	try {
		const text = serializeTabIndented(next);
		writeFileSync(deckFile, text);
		return { status: 'deleted', hash: hashText(text) };
	} catch (e) {
		return { status: 'error', error: (e as Error).message };
	}
}
