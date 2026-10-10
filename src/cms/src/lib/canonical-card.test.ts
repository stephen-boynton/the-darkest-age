// Tests for the canonical card round trip (ticket 01).
// The canonical card contract is the one src/content/catalog.ts consumes from
// src/content/data/cards.json. All filesystem tests run against OS temp dirs —
// never the real src/content/data directory.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { validateCanonicalCard, type CanonicalCard, type CanonicalRoll } from './canonical-card';
import { deleteCanonicalCard, loadCanonicalCards, saveCanonicalCard } from './canonical-store';

let dir: string;

afterEach(() => {
	if (dir) rmSync(dir, { recursive: true, force: true });
	dir = '';
});

function tempFile(name = 'cards.json'): string {
	dir = mkdtempSync(join(tmpdir(), 'canonical-cards-'));
	return join(dir, name);
}

const validCard: CanonicalCard = {
	id: 'fire_bolt',
	name: 'Fire Bolt',
	colour: 'red',
	actionCost: 1,
	tags: ['fire'],
	action: [{ kind: 'damage', amount: 6 }],
};

describe('validateCanonicalCard', () => {
	it('accepts a valid card with no errors', () => {
		expect(validateCanonicalCard(validCard)).toEqual([]);
	});

	it('accepts a card with a combo version beside its action', () => {
		const card: CanonicalCard = {
			id: 'ember',
			name: 'Ember',
			colour: 'red',
			actionCost: 1,
			tags: ['fire'],
			action: [{ kind: 'damage', amount: 4 }],
			combo: { key: 'strike', effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 },
		};
		expect(validateCanonicalCard(card)).toEqual([]);
	});

	it('accepts an ordered list of action effects (chance cards ticket 16)', () => {
		const card: CanonicalCard = { ...validCard, action: [{ kind: 'defend', amount: 3 }, { kind: 'damage', amount: 5 }, { kind: 'draw', amount: 1 }] };
		expect(validateCanonicalCard(card)).toEqual([]);
	});

	it('rejects duplicate ids with an actionable message', () => {
		const errors = validateCanonicalCard(validCard, new Set(['fire_bolt']));
		expect(errors).toHaveLength(1);
		expect(errors[0]).toMatch(/duplicate/i);
		expect(errors[0]).toContain('fire_bolt');
	});

	it('rejects missing required fields with actionable messages', () => {
		const errors = validateCanonicalCard({ id: 'x', name: '', colour: '', actionCost: 'one' } as unknown);
		const text = errors.join('\n');
		expect(text).toMatch(/name/i);
		expect(text).toMatch(/colour/i);
		expect(text).toMatch(/actionCost/i);
	});

	it('rejects unsupported effect kinds naming the supported set', () => {
		const card = { ...validCard, action: [{ kind: 'summon', amount: 2 }] } as unknown as CanonicalCard;
		const errors = validateCanonicalCard(card);
		expect(errors.join(' ')).toMatch(/summon/);
		expect(errors.join(' ')).toMatch(/damage/); // supported kinds listed
	});

	it('rejects negative amounts and durations', () => {
		const card = { ...validCard, action: [{ kind: 'poison', amount: -1, duration: -2 }] } as unknown as CanonicalCard;
		const errors = validateCanonicalCard(card);
		expect(errors.join(' ')).toMatch(/amount/);
		expect(errors.join(' ')).toMatch(/duration/);
	});

	it('rejects unknown top-level fields (allowlist) with actionable messages', () => {
		const card = { ...validCard, effect_type: 'attack', conditions: [], art_url: 'x' } as unknown as CanonicalCard;
		const errors = validateCanonicalCard(card);
		const text = errors.join(' ');
		expect(text).toMatch(/effect_type/);
		expect(text).toMatch(/conditions/);
	});

	it('rejects a card with no action: every card can be played', () => {
		const errors = validateCanonicalCard({ ...validCard, action: undefined });
		expect(errors.join(' ')).toMatch(/needs an action/i);
	});

	it('rejects the retired synergy block and synergyCost, pointing at combo', () => {
		const text = validateCanonicalCard({ ...validCard, synergyCost: 1, synergy: { effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } } as unknown).join('\n');
		expect(text).toMatch(/synergy.*retired.*combo/i);
	});

	it('rejects unsafe ids', () => {
		const errors = validateCanonicalCard({ ...validCard, id: '../evil' });
		expect(errors.join(' ')).toMatch(/id/i);
	});

	it('rejects unsupported colours with the supported list', () => {
		const errors = validateCanonicalCard({ ...validCard, colour: 'mauve' });
		expect(errors.join(' ')).toMatch(/mauve/);
		expect(errors.join(' ')).toMatch(/red/);
	});

	it('accepts authored tags, and needs no tags on a card without damage', () => {
		expect(validateCanonicalCard({ ...validCard, tags: ['fire', 'melee', 'ranged'] })).toEqual([]);
		expect(validateCanonicalCard({ ...validCard, tags: undefined, action: [{ kind: 'heal', amount: 2 }] })).toEqual([]);
	});

	it('rejects a damage card without a damage type, mirroring the content catalog', () => {
		expect(validateCanonicalCard({ ...validCard, tags: undefined })).toEqual([expect.stringMatching(/deals damage.*damage type.*fire, melee or ranged/)]);
	});

	it('rejects unknown, duplicated or derived tags', () => {
		expect(validateCanonicalCard({ ...validCard, tags: ['fire', 'ice'] } as unknown)).toEqual([expect.stringMatching(/Unknown tag "ice"/)]);
		expect(validateCanonicalCard({ ...validCard, tags: ['fire', 'fire'] })).toEqual([expect.stringMatching(/more than once/)]);
		expect(validateCanonicalCard({ ...validCard, tags: ['fire', 'damage'] })).toEqual([expect.stringMatching(/damage tag is derived/)]);
		expect(validateCanonicalCard({ ...validCard, tags: 'fire' } as unknown)).toEqual([expect.stringMatching(/tags must be a list/)]);
	});

	it('accepts a vulnerable effect on any tag, all damage included, and rejects a bad tag, amount or duration', () => {
		const vulnerable = (effect: object) => validateCanonicalCard({ ...validCard, action: [{ kind: 'vulnerable', tag: 'fire', amount: 2, duration: 2, ...effect }] } as unknown);
		expect(vulnerable({})).toEqual([]);
		expect(vulnerable({ tag: 'damage' })).toEqual([]);
		expect(vulnerable({ tag: 'frost' })).toEqual([expect.stringMatching(/action\[0\]\.tag must be one of: damage, fire, melee, ranged/)]);
		expect(vulnerable({ amount: 0 })).toEqual([expect.stringMatching(/action\[0\]\.amount must be an integer of at least 1/)]);
		expect(vulnerable({ duration: 1.5 })).toEqual([expect.stringMatching(/action\[0\]\.duration must be an integer of at least 1/)]);
	});
});

describe('validateCanonicalCard mirrors the content catalog for combo cards', () => {
	const fireball = (combo: unknown, extra: Record<string, unknown> = {}) =>
		({ id: 'fireball', name: 'Fireball', colour: 'red', actionCost: 1, tags: ['fire'], action: [{ kind: 'damage', amount: 10 }], combo, ...extra }) as unknown;
	const strike = (rest: Record<string, unknown>) => ({ key: 'strike', effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1, ...rest });
	const gated = (conditions: unknown) => fireball(strike({ conditions, effect: { kind: 'damageAll', amount: 8 } }));

	it('accepts a combo key, staging conditions and a damageAll combo effect', () => {
		expect(validateCanonicalCard(gated([{ type: 'selfHpBelow', threshold: 0.5 }, { type: 'didNotDefendLastTurn' }]))).toEqual([]);
	});

	it('rejects a combo key outside the closed list', () => {
		for (const key of [undefined, '', 'red', 3]) {
			expect(validateCanonicalCard(fireball(strike({ key }))).join('\n'), String(key)).toMatch(/combo\.key/);
		}
	});

	it('rejects unknown, malformed or out-of-range conditions', () => {
		for (const conditions of [
			'selfHpBelow',
			[{ type: 'targetHpBelow', threshold: 0.5 }],
			[{ type: 'selfHpBelow' }],
			[{ type: 'selfHpBelow', threshold: 0 }],
			[{ type: 'selfHpBelow', threshold: 1.5 }],
			[{ type: 'selfHpBelow', threshold: 0.5, extra: 1 }],
			[{ type: 'didNotDefendLastTurn', turns: 2 }],
		]) {
			expect(validateCanonicalCard(gated(conditions)).join('\n'), JSON.stringify(conditions)).toMatch(/condition/i);
		}
	});

	it('rejects a malformed action on a combo card', () => {
		for (const action of [{ kind: 'damage', amount: 10 }, [{ kind: 'explode', amount: 1 }], [{ kind: 'damage' }]]) {
			expect(validateCanonicalCard(fireball(strike({}), { action })), JSON.stringify(action)).not.toEqual([]);
		}
	});

	it('rejects a damageAll effect without a positive amount', () => {
		expect(validateCanonicalCard(fireball(strike({ effect: { kind: 'damageAll', amount: 0 } }))).join('\n')).toMatch(/damageAll/);
	});
});

describe('saveCanonicalCard / loadCanonicalCards round trip', () => {
	it('saves a new card into an existing catalog file and reloads it intact', () => {
		const file = tempFile();
		writeFileSync(file, JSON.stringify([validCard], null, '\t') + '\n');
		const loaded = loadCanonicalCards(file);
		const next: CanonicalCard = {
			id: 'mend',
			name: 'Mend',
			colour: 'green',
			actionCost: 1,
			action: [{ kind: 'heal', amount: 2 }],
			combo: { key: 'strike', effect: { kind: 'heal', amount: 5 }, expiresAfterTurn: 1 },
			art_family: 'Heal_Card',
			art_tier: 2,
		};
		const result = saveCanonicalCard(file, next, { mode: 'create', expectedHash: loaded.hash });
		expect(result.status).toBe('saved');
		const reloaded = loadCanonicalCards(file);
		expect(reloaded.cards).toHaveLength(2);
		expect(reloaded.cards[1]).toEqual(next);
		expect(reloaded.hash).toBe((result as { hash: string }).hash);
	});

	it('returns a deterministic error result (not a throw) for validation failures', () => {
		const file = tempFile();
		const bad = { ...validCard, id: '' };
		const result = saveCanonicalCard(file, bad);
		expect(result.status).toBe('error');
		expect((result as { error: string }).error).toMatch(/id/i);
		expect(existsSync(file)).toBe(false); // nothing written
	});

	it('rejects creating a card with a duplicate id with an actionable error', () => {
		const file = tempFile();
		writeFileSync(file, JSON.stringify([validCard], null, '\t') + '\n');
		const result = saveCanonicalCard(file, validCard, { mode: 'create' });
		expect(result.status).toBe('error');
		expect((result as { error: string }).error).toMatch(/duplicate/i);
	});

	it('upserts an existing card in place, preserving order', () => {
		const file = tempFile();
		const other: CanonicalCard = { ...validCard, id: 'zzz', name: 'Zed' };
		writeFileSync(file, JSON.stringify([validCard, other], null, '\t') + '\n');
		const edited: CanonicalCard = { ...validCard, name: 'Fire Bolt II', actionCost: 2 };
		const result = saveCanonicalCard(file, edited, { mode: 'upsert' });
		expect(result.status).toBe('saved');
		const reloaded = loadCanonicalCards(file);
		expect(reloaded.cards).toHaveLength(2);
		expect(reloaded.cards[0]).toEqual(edited);
		expect(reloaded.cards[1]).toEqual(other);
	});

	it('detects a stale expected hash and returns a conflict result', () => {
		const file = tempFile();
		writeFileSync(file, JSON.stringify([validCard], null, '\t') + '\n');
		const before = loadCanonicalCards(file).hash;
		// External modification behind the editor's back
		writeFileSync(file, JSON.stringify([validCard, { ...validCard, id: 'other' }], null, '\t') + '\n');
		const result = saveCanonicalCard(file, { ...validCard, name: 'Edited' }, { mode: 'upsert', expectedHash: before });
		expect(result.status).toBe('conflict');
		const conflict = result as { expectedHash: string; actualHash: string };
		expect(conflict.expectedHash).toBe(before);
		expect(conflict.actualHash).not.toBe(before);
		// The external edit was not clobbered
		expect(loadCanonicalCards(file).cards).toHaveLength(2);
	});

	it('returns the same conflict result on repeated calls (deterministic)', () => {
		const file = tempFile();
		writeFileSync(file, JSON.stringify([validCard], null, '\t') + '\n');
		const before = loadCanonicalCards(file).hash;
		writeFileSync(file, JSON.stringify([], null, '\t') + '\n');
		const a = saveCanonicalCard(file, validCard, { mode: 'create', expectedHash: before });
		const b = saveCanonicalCard(file, validCard, { mode: 'create', expectedHash: before });
		expect(a).toEqual(b);
	});

	it('writes only the canonical file — no parallel editor-only data directory', () => {
		const file = tempFile();
		writeFileSync(file, JSON.stringify([validCard], null, '\t') + '\n');
		const before = readFileSync(file, 'utf-8');
		saveCanonicalCard(file, { ...validCard, name: 'Edited' }, { mode: 'upsert' });
		// Temp dir contains exactly one file: the canonical cards.json
		expect(readdirSync(dir)).toEqual(['cards.json']);
		expect(readFileSync(file, 'utf-8')).not.toBe(before);
	});
});

describe('deleteCanonicalCard', () => {
	it('removes the card and returns the new hash', () => {
		const file = tempFile();
		writeFileSync(file, JSON.stringify([validCard], null, '\t') + '\n');
		const result = deleteCanonicalCard(file, 'fire_bolt');
		expect(result.status).toBe('deleted');
		expect(loadCanonicalCards(file).cards).toEqual([]);
	});

	it('returns missing for an unknown id', () => {
		const file = tempFile();
		writeFileSync(file, JSON.stringify([validCard], null, '\t') + '\n');
		expect(deleteCanonicalCard(file, 'nope').status).toBe('missing');
	});

	it('refuses to delete a card still referenced by a deck', () => {
		const file = tempFile();
		writeFileSync(file, JSON.stringify([validCard], null, '\t') + '\n');
		const deckFile = join(dir, 'decks.json');
		writeFileSync(deckFile, JSON.stringify({ starter: { name: 'Starter', description: 'Bolts.', cards: ['fire_bolt'] } }, null, '\t') + '\n');
		const result = deleteCanonicalCard(file, 'fire_bolt', { deckFile });
		expect(result.status).toBe('error');
		expect((result as { error: string }).error).toMatch(/fire_bolt/);
		expect((result as { error: string }).error).toMatch(/starter/);
		// the card is untouched
		expect(loadCanonicalCards(file).cards).toHaveLength(1);
	});
});

// Chance cards ticket 17: the save endpoint accepts Chance cards and mirrors
// validateContent's placement rules for Roll and Lose HP.
describe('validateCanonicalCard with Rolls and Lose HP', () => {
	const roll: CanonicalRoll = { kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 12 }], failure: [{ kind: 'loseHp', amount: 3 }] };
	const chance: CanonicalCard = { ...validCard, id: 'reckless_blow', action: [{ kind: 'defend', amount: 2 }, roll] };

	it('accepts a Roll with a Lose HP failure branch', () => {
		expect(validateCanonicalCard(chance)).toEqual([]);
	});

	it('rejects a malformed Roll', () => {
		const errors = validateCanonicalCard({ ...chance, action: [{ ...roll, sides: 7, success: [], failure: [] }, roll] });
		expect(errors).toEqual([
			expect.stringMatching(/action\[0\].*die.*d4, d6, d8, d10, d12 or d20/),
			expect.stringMatching(/action\[0\].*at least one success effect/),
			expect.stringMatching(/action\[0\].*failure.*empty/),
			expect.stringMatching(/only one Roll/),
		]);
		expect(validateCanonicalCard({ ...chance, action: [{ ...roll, hitsOn: 7 }] })).toEqual([expect.stringMatching(/Hit number.*between 2 and 6/)]);
		expect(validateCanonicalCard({ ...chance, action: [{ ...roll, success: [roll] }] })).toEqual([expect.stringMatching(/can't be nested/)]);
	});

	it('rejects Lose HP below 1 and Roll or Lose HP in a combo effect, but allows both in the action', () => {
		expect(validateCanonicalCard({ ...chance, action: [{ kind: 'loseHp', amount: 0 }] })).toEqual([expect.stringMatching(/at least 1 for loseHp/)]);
		expect(validateCanonicalCard({ ...validCard, combo: { key: 'strike', effect: roll, expiresAfterTurn: 1 } })).toEqual([expect.stringMatching(/combo\.effect.*action/)]);
		expect(validateCanonicalCard({ ...validCard, combo: { key: 'strike', effect: { kind: 'loseHp', amount: 2 }, expiresAfterTurn: 1 } })).toEqual([expect.stringMatching(/combo\.effect.*loseHp.*action/)]);
		expect(validateCanonicalCard({ ...chance, combo: { key: 'strike', effect: { kind: 'damageAll', amount: 2 }, expiresAfterTurn: 1 } })).toEqual([]);
	});
});
