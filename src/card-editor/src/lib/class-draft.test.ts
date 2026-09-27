// Class draft model: field-level errors, never dropped or clamped values, and
// the conversions between the class form and the canonical classes.json entry.
import { describe, expect, it } from 'vitest';
import { canonicalClassToDefinition, classDefinitionToDraft, classDraftToDefinition, emptyClassDraft, validateClassDraft, type ClassDraft } from './class-draft';

const DECKS = { starter: 'Starter', brute: 'Brute' };
const complete = (): ClassDraft => ({
	...emptyClassDraft(),
	id: 'warden', name: 'Warden', description: 'Stands firm.', classType: 'player',
	maxHp: '40', energy: '3', handDraw: '4', defaultDeck: 'starter',
});
const fields = (draft: ClassDraft, otherNames: string[] = []) =>
	validateClassDraft(draft, { otherNames, deckIds: Object.keys(DECKS) }).map((e) => e.field);

describe('emptyClassDraft', () => {
	it('starts with no class type, no default deck, and initiative 0', () => {
		const draft = emptyClassDraft();
		expect([draft.classType, draft.defaultDeck, draft.initiativeBonus]).toEqual(['', '', '0']);
		expect(validateClassDraft(draft, { otherNames: [], deckIds: ['starter'] })).toEqual(expect.arrayContaining([
			{ field: 'classType', message: 'Class type is required' },
			{ field: 'defaultDeck', message: 'Default deck is required' },
		]));
	});
});

describe('validateClassDraft', () => {
	it('accepts a complete draft', () => {
		expect(fields(complete())).toEqual([]);
	});

	it('requires id, name and description, and a unique name ignoring case and surrounding space', () => {
		expect(fields({ ...complete(), id: '', name: ' ', description: '' })).toEqual(['id', 'name', 'description']);
		expect(fields(complete(), ['  WARDEN '])).toEqual(['name']);
		expect(fields({ ...complete(), id: '../x' })).toEqual(['id']);
	});

	it('reports non-integers and values below 1 for maxHp, energy and handDraw, never clamping them', () => {
		for (const field of ['maxHp', 'energy', 'handDraw'] as const) {
			for (const value of ['', '0', '-2', '1.5', 'abc']) {
				expect(fields({ ...complete(), [field]: value })).toEqual([field]);
			}
		}
		const big = { ...complete(), maxHp: '999' };
		expect(classDraftToDefinition(big).maxHp).toBe(999);
	});

	it('takes a signed integer initiative bonus', () => {
		for (const value of ['-3', '0', '5']) expect(fields({ ...complete(), initiativeBonus: value })).toEqual([]);
		for (const value of ['', '1.5', '+']) expect(fields({ ...complete(), initiativeBonus: value })).toEqual(['initiativeBonus']);
	});

	it('names a missing default deck by its raw id', () => {
		expect(validateClassDraft({ ...complete(), defaultDeck: 'gone' }, { otherNames: [], deckIds: ['starter'] }))
			.toEqual([{ field: 'defaultDeck', message: 'Default deck "gone" doesn\'t exist' }]);
	});

	it('checks image filenames for filename safety only', () => {
		expect(fields({ ...complete(), smallImage: 'warden_small.png', largeImage: 'Attack_Card_1_emblem_text_panel.png' })).toEqual([]);
		for (const bad of ['a/b.png', 'a\\b.png', '..x.png', 'c:x.png', 'x.gif']) {
			expect(fields({ ...complete(), smallImage: bad, largeImage: bad })).toEqual(['smallImage', 'largeImage']);
		}
	});
});

describe('conversions', () => {
	it('omits a blank energy name and blank images, and trims text', () => {
		const def = classDraftToDefinition({ ...complete(), name: ' Warden ', energyName: '  ', smallImage: '', largeImage: ' ' });
		expect(def).toEqual({ id: 'warden', name: 'Warden', description: 'Stands firm.', classType: 'player', maxHp: 40, energy: 3, handDraw: 4, initiativeBonus: 0, defaultDeck: 'starter' });
	});

	it('keeps a set energy name and images', () => {
		const def = classDraftToDefinition({ ...complete(), energyName: 'Rage', smallImage: 's.png', largeImage: 'l.png', initiativeBonus: '-2' });
		expect(def).toMatchObject({ energyName: 'Rage', smallImage: 's.png', largeImage: 'l.png', initiativeBonus: -2 });
	});

	it('round-trips a canonical entry through the draft', () => {
		const entry = { name: 'Brute', description: 'Hits.', classType: 'enemy' as const, maxHp: 60, energy: 2, energyName: 'Rage', handDraw: 3, initiativeBonus: -1, defaultDeck: 'brute', smallImage: 's.png' };
		const def = canonicalClassToDefinition('brute', entry);
		expect(def).toEqual({ id: 'brute', ...entry });
		const draft = classDefinitionToDraft(def);
		expect(draft.idEdited).toBe(true);
		expect(classDraftToDefinition(draft)).toEqual(def);
	});
});
