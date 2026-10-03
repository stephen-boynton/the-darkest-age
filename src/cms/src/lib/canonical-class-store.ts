// Canonical class store: load and save against the single canonical class
// catalog file (src/content/data/classes.json,
// `{ classId: { name, description, classType, maxHp, energy, … } }`).
// Validation is the game's own per-class validator (src/content/classes.ts),
// so the editor and the content catalog share one copy of the rules.
// Node-only: wired into vite.config.ts dev middleware and unit-tested against
// OS temp directories — never the real src/content/data directory.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { SaveResult } from './api.js';
import { isValidId } from './api.js';
import type { CanonicalClassEntry } from './types.js';
import { hashText, serializeTabIndented } from './content-serialize.js';
import { loadCanonicalDecks } from './canonical-deck-store.js';
import { validateClass } from '../../../content/classes.js';
import { ADDED_ENEMY_CLASS, modeSpecs } from '../../../content/modes.js';

export interface CanonicalClassSnapshot {
	classes: Record<string, CanonicalClassEntry>;
	/** SHA-256 of the raw file contents, for conflict-aware saves. */
	hash: string;
}

export interface CanonicalClassSaveOptions {
	/** 'create' rejects class ids that already exist; 'upsert' replaces in place. */
	mode?: 'create' | 'upsert';
	/** Expected hash of the file as the caller last saw it (stale detection). */
	expectedHash?: string;
}

export type CanonicalClassDeleteResult =
	| { status: 'deleted'; hash: string }
	| { status: 'missing' }
	| { status: 'error'; error: string };

/** Who names classes in code: every mode's seats, and the class an added enemy plays as. */
export interface ClassReferrers {
	modeSpecs: Record<string, readonly { id: string; classId: string }[]>;
	addedEnemyClass: string;
}

const SHIPPED_REFERRERS: ClassReferrers = { modeSpecs, addedEnemyClass: ADDED_ENEMY_CLASS };

export function loadCanonicalClasses(file: string): CanonicalClassSnapshot {
	const text = existsSync(file) ? readFileSync(file, 'utf-8') : '{}';
	const classes = JSON.parse(text);
	if (typeof classes !== 'object' || classes === null || Array.isArray(classes)) {
		throw new Error('Canonical class file must contain a JSON object mapping class ids to classes');
	}
	return { classes: classes as Record<string, CanonicalClassEntry>, hash: hashText(text) };
}

function currentHash(file: string): string {
	return hashText(existsSync(file) ? readFileSync(file, 'utf-8') : '{}');
}

/**
 * Validates and writes a class into the canonical classes.json, checked
 * against the canonical decks. Returns deterministic status/error results;
 * never throws on bad input.
 */
export function saveCanonicalClass(
	classFile: string,
	doc: unknown,
	deckFile: string,
	opts: CanonicalClassSaveOptions = {},
): SaveResult {
	const id = (doc as { id?: unknown } | null)?.id;
	if (!isValidId(id)) return { status: 'error', id: '', error: 'Missing or invalid class.id' };
	const classId = id as string;

	let current: Record<string, CanonicalClassEntry>;
	let deckIds: Set<string>;
	try {
		current = loadCanonicalClasses(classFile).classes;
		deckIds = new Set(Object.keys(loadCanonicalDecks(deckFile).decks));
	} catch (e) {
		return { status: 'error', id: classId, error: (e as Error).message };
	}

	if (opts.expectedHash !== undefined) {
		const actual = currentHash(classFile);
		if (actual !== opts.expectedHash) return { status: 'conflict', id: classId, expectedHash: opts.expectedHash, actualHash: actual };
	}

	if (opts.mode === 'create' && classId in current) return { status: 'error', id: classId, error: `Duplicate class id: ${classId}` };
	// classes.json keys a class by its id; the entry itself carries none.
	const raw: Record<string, unknown> = { ...(doc as Record<string, unknown>) };
	delete raw.id;
	let entry: CanonicalClassEntry;
	try {
		entry = validateClass(classId, raw, deckIds);
	} catch (e) {
		return { status: 'error', id: classId, error: (e as Error).message };
	}
	const name = entry.name.trim().toLowerCase();
	const clash = Object.entries(current).find(([otherId, other]) => otherId !== classId && other.name.trim().toLowerCase() === name);
	if (clash) return { status: 'error', id: classId, error: `Duplicate class name "${entry.name.trim()}": already used by class ${clash[0]}` };

	const next = { ...current, [classId]: { ...entry, name: entry.name.trim(), description: entry.description.trim() } };
	try {
		const text = serializeTabIndented(next);
		writeFileSync(classFile, text);
		return { status: 'saved', id: classId, hash: hashText(text) };
	} catch (e) {
		return { status: 'error', id: classId, error: (e as Error).message };
	}
}

/**
 * Removes a class from the canonical classes.json. A class that a mode seat
 * or the added-enemy default names can't go: those references live in code
 * (src/content/modes.ts) and must resolve, with no fallback class.
 */
export function deleteCanonicalClass(classFile: string, id: string, referrers: ClassReferrers = SHIPPED_REFERRERS): CanonicalClassDeleteResult {
	if (!isValidId(id)) return { status: 'error', error: 'Missing or invalid id' };
	let current: Record<string, CanonicalClassEntry>;
	try {
		current = loadCanonicalClasses(classFile).classes;
	} catch (e) {
		return { status: 'error', error: (e as Error).message };
	}
	if (!(id in current)) return { status: 'missing' };
	const users = Object.entries(referrers.modeSpecs).flatMap(([mode, seats]) =>
		seats.filter((seat) => seat.classId === id).map((seat) => `mode ${mode} (seat ${seat.id})`));
	if (referrers.addedEnemyClass === id) users.push('the added-enemy default');
	if (users.length > 0) {
		return { status: 'error', error: `Class "${id}" is used by ${users.join(', ')}; change src/content/modes.ts first` };
	}
	const next: Record<string, CanonicalClassEntry> = { ...current };
	delete next[id];
	try {
		const text = serializeTabIndented(next);
		writeFileSync(classFile, text);
		return { status: 'deleted', hash: hashText(text) };
	} catch (e) {
		return { status: 'error', error: (e as Error).message };
	}
}
