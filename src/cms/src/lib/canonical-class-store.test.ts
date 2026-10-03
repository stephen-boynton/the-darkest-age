// Canonical class store: load and save against classes.json, validated by the
// game's own per-class rules. All tests run against OS temp directories; the
// real src/content/data directory is never touched.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deleteCanonicalClass, loadCanonicalClasses, saveCanonicalClass } from './canonical-class-store';

const wardenEntry = { name: 'Warden', description: 'Stands firm.', classType: 'player', maxHp: 40, energy: 3, handDraw: 4, initiativeBonus: 0, defaultDeck: 'starter' };
const brute = { id: 'brute', name: 'Brute', description: 'Hits hard.', classType: 'enemy', maxHp: 60, energy: 2, energyName: 'Rage', handDraw: 3, initiativeBonus: -1, defaultDeck: 'starter' };

let dir: string;
let classFile: string;
let deckFile: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'canonical-class-store-'));
	classFile = join(dir, 'classes.json');
	deckFile = join(dir, 'decks.json');
	writeFileSync(classFile, JSON.stringify({ warden: wardenEntry }, null, '\t') + '\n');
	writeFileSync(deckFile, JSON.stringify({ starter: { name: 'Starter', description: 'Basic.', cards: ['attack'] } }, null, '\t') + '\n');
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe('loadCanonicalClasses', () => {
	it('returns the classes in file order with a content hash', () => {
		const snapshot = loadCanonicalClasses(classFile);
		expect(snapshot.classes).toEqual({ warden: wardenEntry });
		expect(snapshot.hash).toMatch(/^[0-9a-f]{64}$/);
	});

	it('reads a missing file as no classes', () => {
		expect(loadCanonicalClasses(join(dir, 'none.json')).classes).toEqual({});
	});
});

describe('saveCanonicalClass', () => {
	it('adds a class tab-indented, without its id, and returns the new hash', () => {
		const result = saveCanonicalClass(classFile, brute, deckFile, { mode: 'create' });
		expect(result.status).toBe('saved');
		const text = readFileSync(classFile, 'utf-8');
		expect(text).toContain('\n\t"brute": {\n\t\t"name": "Brute"');
		const entry: Record<string, unknown> = { ...brute };
		delete entry.id;
		expect(loadCanonicalClasses(classFile).classes).toEqual({ warden: wardenEntry, brute: entry });
		expect((result as { hash: string }).hash).toBe(loadCanonicalClasses(classFile).hash);
	});

	it('updates a class in place on upsert, keeping file order', () => {
		saveCanonicalClass(classFile, brute, deckFile);
		expect(saveCanonicalClass(classFile, { id: 'warden', ...wardenEntry, maxHp: 45 }, deckFile, { mode: 'upsert' }).status).toBe('saved');
		const classes = loadCanonicalClasses(classFile).classes;
		expect(Object.keys(classes)).toEqual(['warden', 'brute']);
		expect(classes.warden!.maxHp).toBe(45);
	});

	it('rejects a duplicate id on create, and a duplicate name ignoring case', () => {
		const dupeId = saveCanonicalClass(classFile, { ...brute, id: 'warden' }, deckFile, { mode: 'create' });
		expect((dupeId as { error: string }).error).toContain('Duplicate class id: warden');
		const dupeName = saveCanonicalClass(classFile, { ...brute, name: ' warden ' }, deckFile);
		expect((dupeName as { error: string }).error).toContain('Duplicate class name');
	});

	it('rejects what the game would reject, with its message: bad stats, unknown fields, an unknown default deck', () => {
		const zero = saveCanonicalClass(classFile, { ...brute, handDraw: 0 }, deckFile);
		expect((zero as { error: string }).error).toContain('Class brute has an invalid handDraw');
		const extra = saveCanonicalClass(classFile, { ...brute, speed: 3 }, deckFile);
		expect((extra as { error: string }).error).toContain('unexpected field: speed');
		const deck = saveCanonicalClass(classFile, { ...brute, defaultDeck: 'gone' }, deckFile);
		expect((deck as { error: string }).error).toContain('unknown default deck: gone');
		expect(loadCanonicalClasses(classFile).classes).toEqual({ warden: wardenEntry });
	});

	it('rejects a missing or path-unsafe id', () => {
		expect(saveCanonicalClass(classFile, { ...brute, id: '' }, deckFile).status).toBe('error');
		expect(saveCanonicalClass(classFile, { ...brute, id: '../x' }, deckFile).status).toBe('error');
	});

	it('reports a conflict when the file changed since the caller loaded it', () => {
		const { hash } = loadCanonicalClasses(classFile);
		writeFileSync(classFile, JSON.stringify({ warden: { ...wardenEntry, maxHp: 41 } }, null, '\t') + '\n');
		const result = saveCanonicalClass(classFile, brute, deckFile, { expectedHash: hash });
		expect(result.status).toBe('conflict');
		expect(saveCanonicalClass(classFile, brute, deckFile, { expectedHash: loadCanonicalClasses(classFile).hash }).status).toBe('saved');
	});
});

describe('deleteCanonicalClass', () => {
	const noReferrers = { modeSpecs: { pve: [], coop: [], pvp: [] }, addedEnemyClass: 'nobody' };

	it('removes an unreferenced class and returns the new hash', () => {
		saveCanonicalClass(classFile, brute, deckFile);
		const result = deleteCanonicalClass(classFile, 'brute', noReferrers);
		expect(result).toEqual({ status: 'deleted', hash: loadCanonicalClasses(classFile).hash });
		expect(Object.keys(loadCanonicalClasses(classFile).classes)).toEqual(['warden']);
	});

	it('reports a missing class and an invalid id', () => {
		expect(deleteCanonicalClass(classFile, 'ghost', noReferrers)).toEqual({ status: 'missing' });
		expect(deleteCanonicalClass(classFile, '../x', noReferrers).status).toBe('error');
	});

	it('refuses a class a mode seat or the added-enemy default names, naming each referrer, and writes nothing', () => {
		const before = readFileSync(classFile, 'utf-8');
		const referrers = {
			modeSpecs: {
				pve: [{ id: 'player', classId: 'warden' }],
				coop: [{ id: 'warden', classId: 'warden' }, { id: 'queen', classId: 'brute' }],
				pvp: [],
			},
			addedEnemyClass: 'warden',
		};
		expect(deleteCanonicalClass(classFile, 'warden', referrers)).toEqual({
			status: 'error',
			error: 'Class "warden" is used by mode pve (seat player), mode coop (seat warden), the added-enemy default; change src/content/modes.ts first',
		});
		expect(readFileSync(classFile, 'utf-8')).toBe(before);
	});

	it('guards the shipped modes by default', () => {
		writeFileSync(classFile, JSON.stringify({ spider_queen: { ...wardenEntry, name: 'Spider Queen' } }, null, '\t') + '\n');
		const result = deleteCanonicalClass(classFile, 'spider_queen');
		expect((result as { error: string }).error).toBe('Class "spider_queen" is used by mode pve (seat enemy), mode coop (seat queen); change src/content/modes.ts first');
	});
});
