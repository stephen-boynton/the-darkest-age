import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	extractExpectedHash,
	readArtFile,
	scanArtFamilies,
} from './api';

// Canonical deck save/delete live in canonical-deck-store.test.ts (ticket 02);
// this file keeps the art helpers and shared hash extraction.

describe('art scanning', () => {
	const tmp = join(process.cwd(), '.tmp-art-test');
	const dir = join(tmp, 'families');

	const reset = () => {
		mkdirSync(dir, { recursive: true });
	};
	const cleanup = () => {
		try { rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
	};

	it('parses (family, tier) tuples from emblem filenames', () => {
		reset();
		writeFileSync(join(dir, 'Attack_Card_1_emblem_text_panel.png'), 'x');
		writeFileSync(join(dir, 'Water_Card_9_emblem_text_panel.png'), 'x');
		expect(scanArtFamilies(dir)).toEqual([
			{ family: 'Attack_Card', tier: 1 },
			{ family: 'Water_Card', tier: 9 },
		]);
		cleanup();
	});

	it('sorts by family then tier', () => {
		reset();
		for (const [f, t] of [['Water_Card', 2], ['Attack_Card', 9], ['Attack_Card', 1], ['Bleeding_Card', 3]] as const) {
			writeFileSync(join(dir, `${f}_${t}_emblem_text_panel.png`), 'x');
		}
		expect(scanArtFamilies(dir)).toEqual([
			{ family: 'Attack_Card', tier: 1 },
			{ family: 'Attack_Card', tier: 9 },
			{ family: 'Bleeding_Card', tier: 3 },
			{ family: 'Water_Card', tier: 2 },
		]);
		cleanup();
	});

	it('deduplicates repeated files', () => {
		reset();
		writeFileSync(join(dir, 'Fire_Card_1_emblem_text_panel.png'), 'x');
		writeFileSync(join(dir, 'Fire_Card_1 copy_emblem_text_panel.png'), 'x'); // duplicate artifacts
		expect(scanArtFamilies(dir)).toEqual([{ family: 'Fire_Card', tier: 1 }]);
		cleanup();
	});

	it('ignores "copy" artifacts, hover panels, and non-emblem files', () => {
		reset();
		writeFileSync(join(dir, 'Attack_Card_1 copy 2_emblem_text_panel.png'), 'x');
		writeFileSync(join(dir, 'Fire_Card_1_emblem_text_panel.png'), 'x');
		writeFileSync(join(dir, 'Fire_Card_1_text_panel.png'), 'x'); // hover panel
		writeFileSync(join(dir, 'Back_Card_emblem_text_panel.png'), 'x'); // special, no tier
		writeFileSync(join(dir, 'random.png'), 'x');
		expect(scanArtFamilies(dir)).toEqual([{ family: 'Fire_Card', tier: 1 }]);
		cleanup();
	});

	it('returns [] for a missing directory', () => {
		expect(scanArtFamilies(join(tmp, 'nope'))).toEqual([]);
	});
});

describe('art file serving', () => {
	const root = join(process.cwd(), '../..');

	it('aliases legacy base_cards/cut URLs onto src/art with correct mime type', () => {
		const file = readArtFile(root, '/base_cards/cut/Back_Card_emblem_text_panel.png');
		expect(file).not.toBeNull();
		expect(file!.contentType).toBe('image/png');
	});

	it('returns null for missing files', () => {
		expect(readArtFile(root, '/base_cards/cut/Definitely_Missing_1_emblem_text_panel.png')).toBeNull();
	});

	it('blocks path traversal outside art/', () => {
		expect(readArtFile(root, '/../package.json')).toBeNull();
	});
});

describe('extractExpectedHash', () => {
	it('extracts a string _hash', () => {
		expect(extractExpectedHash({ id: 'x', _hash: 'abc123' })).toBe('abc123');
	});

	it('returns undefined when _hash is missing', () => {
		expect(extractExpectedHash({ id: 'x' })).toBeUndefined();
	});

	it('returns undefined for empty or non-string _hash', () => {
		expect(extractExpectedHash({ _hash: '' })).toBeUndefined();
		expect(extractExpectedHash({ _hash: 42 })).toBeUndefined();
	});

	it('returns undefined for non-object input', () => {
		expect(extractExpectedHash('nope')).toBeUndefined();
		expect(extractExpectedHash(null)).toBeUndefined();
	});
});
