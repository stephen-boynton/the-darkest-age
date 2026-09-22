import { mkdtempSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	deleteDeck,
	extractExpectedHash,
	loadDecks,
	readArtFile,
	scanArtFamilies,
	saveDeck,
} from './api';

// Tests exercise the extracted API modules against OS temp directories.
// The real data/ directory is never touched.

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'card-editor-api-'));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe('loading decks', () => {
	it('loads decks from a directory with their content hashes', () => {
		const deck = { id: 'd1', display_name: 'Deck', deck_type: 'player', cards: ['a'] };
		writeFileSync(join(dir, 'd1.json'), JSON.stringify(deck));
		const loaded = loadDecks(dir);
		expect(loaded).toHaveLength(1);
		expect(loaded[0].deck).toEqual(deck);
		expect(loaded[0].hash).toMatch(/^[0-9a-f]{64}$/);
	});

	it('skips malformed JSON files', () => {
		writeFileSync(join(dir, 'good.json'), '{"id":"good"}');
		writeFileSync(join(dir, 'bad.json'), '{not json');
		const loaded = loadDecks(dir);
		expect(loaded.map((l) => (l.deck as { id: string }).id)).toEqual(['good']);
	});

	it('ignores non-json files', () => {
		writeFileSync(join(dir, 'notes.txt'), 'hello');
		expect(loadDecks(dir)).toEqual([]);
	});
});

describe('saving decks', () => {
	it('writes deck JSON and validates id like cards', () => {
		const deck = { id: 'starter', display_name: 'Starter', deck_type: 'player', cards: ['attack'] };
		expect(saveDeck(dir, deck).status).toBe('saved');
		expect(loadDecks(dir)[0].deck).toEqual(deck);
	});

	it('rejects missing id', () => {
		expect(saveDeck(dir, {}).status).toBe('error');
	});
});

describe('deleting decks', () => {
	it('deleteDeck removes the file', () => {
		writeFileSync(join(dir, 'x.json'), '{}');
		expect(deleteDeck(dir, 'x')).toEqual({ status: 'deleted' });
		expect(readdirSync(dir)).toEqual([]);
	});

	it('deleteDeck reports missing files', () => {
		expect(deleteDeck(dir, 'nope')).toEqual({ status: 'missing' });
	});
});

describe('art scanning', () => {
	it('parses (family, tier) tuples from emblem filenames', () => {
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, 'Attack_Card_1_emblem_text_panel.png'), 'x');
		writeFileSync(join(dir, 'Water_Card_9_emblem_text_panel.png'), 'x');
		expect(scanArtFamilies(dir)).toEqual([
			{ family: 'Attack_Card', tier: 1 },
			{ family: 'Water_Card', tier: 9 },
		]);
	});

	it('sorts by family then tier', () => {
		mkdirSync(dir, { recursive: true });
		for (const [f, t] of [['Water_Card', 2], ['Attack_Card', 9], ['Attack_Card', 1], ['Bleeding_Card', 3]] as const) {
			writeFileSync(join(dir, `${f}_${t}_emblem_text_panel.png`), 'x');
		}
		expect(scanArtFamilies(dir)).toEqual([
			{ family: 'Attack_Card', tier: 1 },
			{ family: 'Attack_Card', tier: 9 },
			{ family: 'Bleeding_Card', tier: 3 },
			{ family: 'Water_Card', tier: 2 },
		]);
	});

	it('deduplicates repeated files', () => {
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, 'Fire_Card_1_emblem_text_panel.png'), 'x');
		writeFileSync(join(dir, 'Fire_Card_1 copy_emblem_text_panel.png'), 'x'); // duplicate artifacts
		expect(scanArtFamilies(dir)).toEqual([{ family: 'Fire_Card', tier: 1 }]);
	});

	it('ignores "copy" artifacts, hover panels, and non-emblem files', () => {
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, 'Attack_Card_1 copy 2_emblem_text_panel.png'), 'x');
		writeFileSync(join(dir, 'Fire_Card_1_emblem_text_panel.png'), 'x');
		writeFileSync(join(dir, 'Fire_Card_1_text_panel.png'), 'x'); // hover panel
		writeFileSync(join(dir, 'Back_Card_emblem_text_panel.png'), 'x'); // special, no tier
		writeFileSync(join(dir, 'random.png'), 'x');
		expect(scanArtFamilies(dir)).toEqual([{ family: 'Fire_Card', tier: 1 }]);
	});

	it('returns [] for a missing directory', () => {
		expect(scanArtFamilies(join(dir, 'nope'))).toEqual([]);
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
