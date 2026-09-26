// Canonical card store (ticket 01): load/save/delete against the single
// canonical catalog file (src/content/data/cards.json). Node-only: wired into
// vite.config.ts dev middleware and unit-tested against OS temp directories —
// never the real src/content/data directory.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { SaveResult } from './api.js';
import { isValidId } from './api.js';
import { hashText, serializeTabIndented } from './content-serialize.js';
import { validateCanonicalCard, type CanonicalCard } from './canonical-card.js';

export interface CanonicalFileSnapshot {
	cards: CanonicalCard[];
	/** SHA-256 of the raw file contents, for conflict-aware saves. */
	hash: string;
}

export interface CanonicalSaveOptions {
	/** 'create' rejects ids that already exist; 'upsert' replaces in place. */
	mode?: 'create' | 'upsert';
	/** Expected hash of the file as the caller last saw it (stale detection). */
	expectedHash?: string;
}

function fileHash(file: string): string {
	return existsSync(file) ? hashText(readFileSync(file, 'utf-8')) : hashText('');
}

export function loadCanonicalCards(file: string): CanonicalFileSnapshot {
	const text = existsSync(file) ? readFileSync(file, 'utf-8') : '[]';
	const cards = JSON.parse(text);
	if (!Array.isArray(cards)) throw new Error('Canonical card file must contain a JSON array');
	return { cards: cards as CanonicalCard[], hash: hashText(text) };
}

/**
 * Validates and writes a card into the canonical catalog file. Returns
 * deterministic status/error results; never throws on bad input.
 */
export function saveCanonicalCard(file: string, card: unknown, opts: CanonicalSaveOptions = {}): SaveResult {
	const id = (card as { id?: unknown } | null)?.id;
	if (!isValidId(id)) {
		return { status: 'error', id: '', error: 'Missing or invalid card.id' };
	}
	const cardId = id as string;

	let current: CanonicalCard[];
	try {
		current = loadCanonicalCards(file).cards;
	} catch (e) {
		return { status: 'error', id: cardId, error: (e as Error).message };
	}

	if (opts.expectedHash !== undefined) {
		const actual = fileHash(file);
		if (actual !== opts.expectedHash) {
			return { status: 'conflict', id: cardId, expectedHash: opts.expectedHash, actualHash: actual };
		}
	}

	// Canonical contract validation (unsupported fields/effects, duplicates).
	const existingIds = new Set(current.map((c) => c.id));
	if (opts.mode !== 'create') existingIds.delete(cardId); // replacing self is fine
	const errors = validateCanonicalCard(card, existingIds);
	if (errors.length > 0) {
		return { status: 'error', id: cardId, error: errors.join('; ') };
	}

	const next = [...current];
	const index = next.findIndex((c) => c.id === cardId);
	if (index >= 0) next[index] = card as CanonicalCard;
	else next.push(card as CanonicalCard);

	try {
		const text = serializeTabIndented(next);
		writeFileSync(file, text);
		return { status: 'saved', id: cardId, hash: hashText(text) };
	} catch (e) {
		return { status: 'error', id: cardId, error: (e as Error).message };
	}
}

export function deleteCanonicalCard(
	file: string,
	id: string,
	opts: { deckFile?: string } = {},
): { status: 'deleted'; hash: string } | { status: 'missing' } | { status: 'error'; error: string } {
	if (!isValidId(id)) return { status: 'error', error: 'Missing or invalid id' };
	let current: CanonicalCard[];
	try {
		current = loadCanonicalCards(file).cards;
	} catch (e) {
		return { status: 'error', error: (e as Error).message };
	}
	if (!current.some((c) => c.id === id)) return { status: 'missing' };
	// Guard the catalog invariant: the content catalog requires every deck card
	// reference to resolve. Refuse to delete a card a deck still uses.
	if (opts.deckFile && existsSync(opts.deckFile)) {
		try {
			const decks = JSON.parse(readFileSync(opts.deckFile, 'utf-8')) as Record<string, { cards?: unknown }>;
			const users = Object.entries(decks).filter(([, deck]) => Array.isArray(deck?.cards) && deck.cards.includes(id)).map(([deckId]) => deckId);
			if (users.length > 0) {
				return {
					status: 'error',
					error: `Card "${id}" is still referenced by deck(s): ${users.join(', ')} in the canonical decks.json. Remove it from those decks first`,
				};
			}
		} catch {
			// Unreadable deck file: let the deletion proceed; the catalog fails fast at startup.
		}
	}
	const next = current.filter((c) => c.id !== id);
	try {
		const text = serializeTabIndented(next);
		writeFileSync(file, text);
		return { status: 'deleted', hash: hashText(text) };
	} catch (e) {
		return { status: 'error', error: (e as Error).message };
	}
}
