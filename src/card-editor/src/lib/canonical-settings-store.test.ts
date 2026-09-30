// Canonical settings store: load and save against settings.json, validated by
// the game's own settings rules. All tests run against OS temp directories;
// the real src/content/data directory is never touched.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../../content/settings';
import { loadCanonicalSettings, saveCanonicalSettings } from './canonical-settings-store';

const tuned = { ...DEFAULT_SETTINGS, turnMs: 30_000, aiThinkMs: 1_200 };

let dir: string;
let file: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'canonical-settings-store-'));
	file = join(dir, 'settings.json');
	writeFileSync(file, JSON.stringify(DEFAULT_SETTINGS, null, '\t') + '\n');
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe('loadCanonicalSettings', () => {
	it('returns the settings with a content hash', () => {
		const snapshot = loadCanonicalSettings(file);
		expect(snapshot.settings).toEqual(DEFAULT_SETTINGS);
		expect(snapshot.hash).toMatch(/^[0-9a-f]{64}$/);
	});

	it('reads a missing file as the built-in defaults', () => {
		expect(loadCanonicalSettings(join(dir, 'none.json')).settings).toEqual(DEFAULT_SETTINGS);
	});

	it('throws on an invalid file rather than serving bad settings', () => {
		writeFileSync(file, JSON.stringify({ ...DEFAULT_SETTINGS, turnMs: 1 }));
		expect(() => loadCanonicalSettings(file)).toThrow(/invalid turnMs/);
	});
});

describe('saveCanonicalSettings', () => {
	it('writes tab-indented JSON and returns the new hash, which a reload agrees with', () => {
		const result = saveCanonicalSettings(file, tuned, { expectedHash: loadCanonicalSettings(file).hash });
		expect(result.status).toBe('saved');
		const text = readFileSync(file, 'utf-8');
		expect(text).toBe(JSON.stringify(tuned, null, '\t') + '\n');
		expect(result.status === 'saved' && result.hash).toBe(loadCanonicalSettings(file).hash);
		expect(loadCanonicalSettings(file).settings).toEqual(tuned);
	});

	it('creates the file when it is absent', () => {
		const fresh = join(dir, 'new.json');
		expect(saveCanonicalSettings(fresh, tuned).status).toBe('saved');
		expect(loadCanonicalSettings(fresh).settings).toEqual(tuned);
	});

	it('reports a conflict, and writes nothing, when the file changed since the caller loaded it', () => {
		const stale = loadCanonicalSettings(file).hash;
		writeFileSync(file, JSON.stringify({ ...DEFAULT_SETTINGS, eventMs: 700 }, null, '\t') + '\n');
		const before = readFileSync(file, 'utf-8');
		const result = saveCanonicalSettings(file, tuned, { expectedHash: stale });
		expect(result.status).toBe('conflict');
		expect(readFileSync(file, 'utf-8')).toBe(before);
	});

	it('rejects an invalid document with the validator\'s message and leaves the file alone', () => {
		const before = readFileSync(file, 'utf-8');
		const result = saveCanonicalSettings(file, { ...tuned, initiativeDie: 7 });
		expect(result).toMatchObject({ status: 'error', id: 'settings' });
		expect(result.status === 'error' && result.error).toMatch(/invalid initiativeDie/);
		expect(readFileSync(file, 'utf-8')).toBe(before);
	});
});
