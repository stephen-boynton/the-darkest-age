// Class editor draft model. Bridges between the ClassDefinition JSON shape
// (src/lib/types.ts) and the class form. Numbers stay as typed text so a
// blank or non-integer shows a field error instead of being dropped or
// clamped. Pure functions so the logic is unit-testable without a browser.
import { CLASS_TYPES, describeTrait, isSafeImageFilename, type ClassType } from '../../../content/classes.js';
import type { Trait, TraitKind } from '../../../rules/traits.js';
import type { CanonicalClassEntry, ClassDefinition, FieldError } from './types.js';

export interface ClassDraft {
	id: string;
	/** True once the id is set by hand or the class has been saved; stops auto-slug on blur. */
	idEdited: boolean;
	name: string;
	description: string;
	/** '' until picked: a new class has no class type. */
	classType: ClassType | '';
	maxHp: string;
	energy: string;
	handDraw: string;
	initiativeBonus: string;
	/** Blank means "Energy", and omits the key. */
	energyName: string;
	/** '' means no trait, and omits both trait keys. */
	traitKind: TraitKind | '';
	/** The startingBlock amount; ignored by every other kind. */
	traitAmount: string;
	/** The trait's player-facing name; ignored when there is no trait. */
	traitName: string;
	/** '' until picked: a new class has no default deck. */
	defaultDeck: string;
	smallImage: string;
	largeImage: string;
}

export function emptyClassDraft(): ClassDraft {
	return {
		id: '', idEdited: false, name: '', description: '', classType: '',
		maxHp: '', energy: '', handDraw: '', initiativeBonus: '0',
		energyName: '', traitKind: '', traitAmount: '', traitName: '', defaultDeck: '', smallImage: '', largeImage: '',
	};
}

const INTEGER = /^-?\d+$/;

/** The typed number, or NaN when the text isn't an integer. */
function integerOf(text: string): number {
	const trimmed = text.trim();
	return INTEGER.test(trimmed) ? Number(trimmed) : Number.NaN;
}

/** The draft's trait with exactly its kind's parameters, or undefined when none is picked. */
function traitOf(draft: ClassDraft): Trait | undefined {
	switch (draft.traitKind) {
		case '': return undefined;
		case 'startingBlock': return { kind: 'startingBlock', amount: integerOf(draft.traitAmount) };
		case 'firstDamageImmunity': return { kind: 'firstDamageImmunity' };
	}
}

/** The draft trait's generated rules text as typed, '?' standing in for an unfinished amount; '' when there is no trait. */
export function draftTraitText(draft: ClassDraft): string {
	const trait = traitOf(draft);
	if (!trait) return '';
	return trait.kind === 'startingBlock' && Number.isNaN(trait.amount) ? describeTrait({ ...trait, amount: 0 }).replace('0', '?') : describeTrait(trait);
}

export function classDraftToDefinition(draft: ClassDraft): ClassDefinition {
	const trait = traitOf(draft);
	const energyName = draft.energyName.trim();
	const smallImage = draft.smallImage.trim();
	const largeImage = draft.largeImage.trim();
	return {
		id: draft.id,
		name: draft.name.trim(),
		description: draft.description.trim(),
		classType: draft.classType as ClassType,
		maxHp: integerOf(draft.maxHp),
		energy: integerOf(draft.energy),
		...(energyName ? { energyName } : {}),
		handDraw: integerOf(draft.handDraw),
		initiativeBonus: integerOf(draft.initiativeBonus),
		...(trait ? { trait, traitName: draft.traitName.trim() } : {}),
		defaultDeck: draft.defaultDeck,
		...(smallImage ? { smallImage } : {}),
		...(largeImage ? { largeImage } : {}),
	};
}

/** Builds an editable document from a canonical classes.json entry. */
export function canonicalClassToDefinition(classId: string, entry: CanonicalClassEntry): ClassDefinition {
	return { id: classId, ...entry };
}

export function classDefinitionToDraft(def: ClassDefinition): ClassDraft {
	return {
		id: def.id,
		idEdited: true, // a saved class's id is locked: mode specs reference it in code
		name: def.name,
		description: def.description,
		classType: def.classType,
		maxHp: String(def.maxHp),
		energy: String(def.energy),
		handDraw: String(def.handDraw),
		initiativeBonus: String(def.initiativeBonus),
		energyName: def.energyName ?? '',
		traitKind: def.trait?.kind ?? '',
		traitAmount: def.trait?.kind === 'startingBlock' ? String(def.trait.amount) : '',
		traitName: def.traitName ?? '',
		defaultDeck: def.defaultDeck,
		smallImage: def.smallImage ?? '',
		largeImage: def.largeImage ?? '',
	};
}

export interface ClassDraftContext {
	/** Every other class's name, for the unique-name check. */
	otherNames: readonly string[];
	/** Every canonical deck id, for the default-deck check. */
	deckIds: readonly string[];
}

/**
 * Field-level validation matching the game's per-class rules
 * (`validateClass` in src/content/classes.ts), phrased for the form.
 */
export function validateClassDraft(draft: ClassDraft, context: ClassDraftContext): FieldError[] {
	const errors: FieldError[] = [];
	if (draft.id.trim() === '') errors.push({ field: 'id', message: 'ID is required' });
	else if (/[/\\]/.test(draft.id) || draft.id.includes('..')) errors.push({ field: 'id', message: 'ID may not contain path separators' });
	const name = draft.name.trim().toLowerCase();
	if (name === '') errors.push({ field: 'name', message: 'Name is required' });
	else if (context.otherNames.some((other) => other.trim().toLowerCase() === name)) errors.push({ field: 'name', message: 'Name is already used by another class' });
	if (draft.description.trim() === '') errors.push({ field: 'description', message: 'Description is required' });
	if (!CLASS_TYPES.includes(draft.classType as ClassType)) errors.push({ field: 'classType', message: 'Class type is required' });
	for (const [field, label] of [['maxHp', 'Max HP'], ['energy', 'Energy'], ['handDraw', 'Hand draw']] as const) {
		const value = integerOf(draft[field]);
		if (!(value >= 1)) errors.push({ field, message: `${label} must be a whole number of at least 1` });
	}
	if (Number.isNaN(integerOf(draft.initiativeBonus))) errors.push({ field: 'initiativeBonus', message: 'Initiative bonus must be a whole number (it may be negative)' });
	if (draft.traitKind !== '') {
		if (draft.traitName.trim() === '') errors.push({ field: 'traitName', message: 'Trait name is required when a trait is chosen' });
		if (draft.traitKind === 'startingBlock' && !(integerOf(draft.traitAmount) >= 1)) errors.push({ field: 'traitAmount', message: 'Starting block must be a whole number of at least 1' });
	}
	if (draft.defaultDeck === '') errors.push({ field: 'defaultDeck', message: 'Default deck is required' });
	else if (!context.deckIds.includes(draft.defaultDeck)) errors.push({ field: 'defaultDeck', message: `Default deck "${draft.defaultDeck}" doesn't exist` });
	for (const [field, label] of [['smallImage', 'Small image'], ['largeImage', 'Large image']] as const) {
		const value = draft[field].trim();
		if (value !== '' && !isSafeImageFilename(value)) errors.push({ field, message: `${label} must be a .jpg, .jpeg or .png portrait filename with no path separators, '..' or ':'` });
	}
	return errors;
}
