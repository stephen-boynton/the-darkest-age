// Canonical settings store: load and save against the single canonical
// settings file (src/content/data/settings.json, one `Settings` document).
// Validation is the game's own settings validator (src/content/settings.ts),
// so the editor and the game share one copy of the rules.
// Node-only: wired into vite.config.ts dev middleware and unit-tested against
// OS temp directories — never the real src/content/data directory.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { SaveResult } from './api.js';
import { hashText, serializeTabIndented } from './content-serialize.js';
import { DEFAULT_SETTINGS, validateSettings, type Settings } from '../../../content/settings.js';

/** The id a settings save reports: there is one settings document. */
export const SETTINGS_ID = 'settings';

export interface CanonicalSettingsSnapshot {
	settings: Settings;
	/** SHA-256 of the raw file contents, for conflict-aware saves; of the defaults' text when the file is absent. */
	hash: string;
}

export interface CanonicalSettingsSaveOptions {
	/** Expected hash of the file as the caller last saw it (stale detection). */
	expectedHash?: string;
}

function readText(file: string): string {
	return existsSync(file) ? readFileSync(file, 'utf-8') : serializeTabIndented(DEFAULT_SETTINGS);
}

/** Loads and validates the settings file; a missing file reads as the built-in defaults. */
export function loadCanonicalSettings(file: string): CanonicalSettingsSnapshot {
	const text = readText(file);
	return { settings: validateSettings(JSON.parse(text)), hash: hashText(text) };
}

/**
 * Validates and writes the settings document. Returns deterministic
 * status/error results; never throws on bad input.
 */
export function saveCanonicalSettings(file: string, doc: unknown, opts: CanonicalSettingsSaveOptions = {}): SaveResult {
	if (opts.expectedHash !== undefined) {
		let actual: string;
		try {
			actual = hashText(readText(file));
		} catch (e) {
			return { status: 'error', id: SETTINGS_ID, error: (e as Error).message };
		}
		if (actual !== opts.expectedHash) return { status: 'conflict', id: SETTINGS_ID, expectedHash: opts.expectedHash, actualHash: actual };
	}
	let settings: Settings;
	try {
		settings = validateSettings(doc);
	} catch (e) {
		return { status: 'error', id: SETTINGS_ID, error: (e as Error).message };
	}
	try {
		const text = serializeTabIndented(settings);
		writeFileSync(file, text);
		return { status: 'saved', id: SETTINGS_ID, hash: hashText(text) };
	} catch (e) {
		return { status: 'error', id: SETTINGS_ID, error: (e as Error).message };
	}
}
