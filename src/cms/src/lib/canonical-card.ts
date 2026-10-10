// The canonical card contract (ticket 01): the shape src/content/catalog.ts
// validates and consumes from src/content/data/cards.json. The card editor's
// draft conversion and validation seams adapt to THIS contract — there is no
// editor-owned parallel card format.
//
// Pure module: no node imports, safe to use from browser code.
import { DIE_SIDES, isDieSides, isValidHitsOn } from '../../../rules/roll.js';
import { CARD_TAGS, DAMAGE_TYPES, DERIVED_TAGS, cardTags, type CardTag } from '../../../rules/tags.js';
import { COMBO_KEYS, type CardDefinition, type ComboKey } from '../../../rules/types.js';

/** Effect kinds supported by the canonical rules/content contract. */
export const SUPPORTED_EFFECT_KINDS = [
	'damage',
	'defend',
	'heal',
	'draw',
	'poison',
	'strength',
	'frail',
	'shieldTeam',
	'defendOther',
	'damageAll',
	'loseHp',
	'disarm',
	'taunt',
	'tauntAll',
	'vulnerable',
	'roll',
] as const;

export type CanonicalEffect =
	| { kind: 'damage'; amount: number }
	| { kind: 'defend'; amount: number }
	| { kind: 'heal'; amount: number }
	| { kind: 'draw'; amount: number }
	| { kind: 'poison'; amount: number; duration: number }
	| { kind: 'strength'; amount: number; duration: number }
	| { kind: 'frail'; amount: number; duration: number }
	| { kind: 'shieldTeam'; amount: number }
	| { kind: 'defendOther'; amount: number }
	| { kind: 'damageAll'; amount: number }
	| { kind: 'loseHp'; amount: number }
	| { kind: 'disarm'; duration: number }
	| { kind: 'taunt'; duration: number }
	| { kind: 'tauntAll'; duration: number }
	| { kind: 'vulnerable'; tag: CardTag; amount: number; duration: number }
	| CanonicalRoll;

/** A Roll: one die roll; `success` fires on a face ≥ `hitsOn`, else `failure` (or nothing when absent). Only in an action list. */
export interface CanonicalRoll {
	kind: 'roll';
	sides: number;
	hitsOn: number;
	success: CanonicalEffect[];
	failure?: CanonicalEffect[];
}

/** Staging condition types supported by the canonical rules/content contract. */
export const SUPPORTED_CONDITION_TYPES = ['selfHpBelow', 'didNotDefendLastTurn'] as const;

/** A predicate on the staging combatant; selfHpBelow's threshold is a fraction of max HP in (0, 1]. */
export type CanonicalCondition = { type: 'selfHpBelow'; threshold: number } | { type: 'didNotDefendLastTurn' };

/** Status kinds the canonical contract can express via apply_status. */
export const SUPPORTED_STATUS_KINDS = ['poison', 'strength', 'frail'] as const;

/** Card colours the catalog recognises. Colour is cosmetic: combos match by combo key. */
export const SUPPORTED_COLOURS = ['red', 'blue', 'green'] as const;

/** A card's combo version (ADR 0014): its amplified form, which lets it stage and pair with a card sharing its key. */
export interface CanonicalCombo {
	key: ComboKey;
	/** Staging conditions; all must hold to stage or pair. Absent or empty means none. */
	conditions?: CanonicalCondition[];
	/** The combo effect, fired in place of the card's action when it pairs. */
	effect: CanonicalEffect;
	expiresAfterTurn: number;
}

export interface CanonicalCard {
	id: string;
	name: string;
	colour: string;
	actionCost: number;
	exhaust?: boolean;
	/** Authored card tags (ADR 0010); a card that deals damage carries at least one damage type (ADR 0016). */
	tags?: CardTag[];
	/** The card's normal play; also fired when a staged slot expires unpaired. */
	action: CanonicalEffect[];
	combo?: CanonicalCombo;
	// Art metadata. The canonical catalog ignores these for battle purposes but
	// they are part of the persisted contract so art survives the round trip.
	art_family?: string;
	art_tier?: number;
}

const CANONICAL_FIELDS = new Set([
	'id',
	'name',
	'colour',
	'actionCost',
	'exhaust',
	'tags',
	'action',
	'combo',
	'art_family',
	'art_tier',
]);

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

/**
 * Validates a candidate canonical card. Returns actionable error messages
 * (empty array = valid). `existingIds` enables duplicate-id detection.
 */
export function validateCanonicalCard(card: unknown, existingIds?: ReadonlySet<string>): string[] {
	const errors: string[] = [];
	if (!isObject(card)) return ['Card is not an object'];

	const id = card.id;
	if (typeof id !== 'string' || id === '') {
		errors.push('id is required');
	} else {
		if (/[/\\]/.test(id) || id.includes('..')) errors.push(`Invalid id "${id}": ids must not contain path separators`);
		if (existingIds?.has(id)) errors.push(`Duplicate card id "${id}": a card with this id already exists in cards.json`);
	}
	if (typeof card.name !== 'string' || card.name === '') errors.push('name is required');
	if (typeof card.colour !== 'string' || card.colour === '') {
		errors.push('colour is required (one of: ' + SUPPORTED_COLOURS.join(', ') + ')');
	} else if (!(SUPPORTED_COLOURS as readonly string[]).includes(card.colour)) {
		errors.push(`Unsupported colour "${card.colour}" (supported: ${SUPPORTED_COLOURS.join(', ')})`);
	}

	const cost = card.actionCost;
	if (typeof cost !== 'number' || !Number.isInteger(cost)) {
		errors.push('actionCost must be an integer');
	} else if (cost < 0) {
		errors.push('actionCost must be non-negative');
	}

	for (const field of Object.keys(card)) {
		if (!CANONICAL_FIELDS.has(field)) {
			errors.push(`Unsupported field "${field}": not part of the canonical card contract (supported: ${[...CANONICAL_FIELDS].join(', ')})`);
		}
	}

	if (card.tags !== undefined) errors.push(...validateCanonicalTags(card.tags));

	if (Object.hasOwn(card, 'synergy') || Object.hasOwn(card, 'synergyCost')) {
		errors.push('The synergy card kind is retired: author the action and a combo version instead');
	}
	if (!Array.isArray(card.action)) {
		errors.push('Card needs an action (list of effects): every card can be played');
	} else {
		const actionList = card.action as unknown[];
		actionList.forEach((effect, i) => {
			for (const error of validateCanonicalEffect(effect, `action[${i}]`, 'action')) errors.push(error);
		});
		if (actionList.filter((effect) => isObject(effect) && effect.kind === 'roll').length > 1) {
			errors.push('action has more than one Roll; a card may have only one Roll');
		}
	}
	if (card.combo !== undefined) {
		if (!isObject(card.combo)) {
			errors.push('combo must be an object');
			return errors;
		}
		const combo = card.combo as { key?: unknown; conditions?: unknown; effect: unknown; expiresAfterTurn: unknown };
		if (!(COMBO_KEYS as readonly unknown[]).includes(combo.key)) {
			errors.push(`combo.key must be one of: ${COMBO_KEYS.join(', ')}`);
		}
		if (combo.conditions !== undefined) {
			if (!Array.isArray(combo.conditions)) errors.push('combo.conditions must be a list of staging conditions');
			else combo.conditions.forEach((condition, i) => errors.push(...validateCanonicalCondition(condition, `combo.conditions[${i}]`)));
		}
		for (const error of validateCanonicalEffect(combo.effect, 'combo.effect', 'combo')) errors.push(error);
		const expires = combo.expiresAfterTurn;
		if (typeof expires !== 'number' || !Number.isInteger(expires) || expires < 0) {
			errors.push('combo.expiresAfterTurn must be a non-negative integer');
		}
	}
	if (errors.length === 0 && missingDamageType(card as unknown as CanonicalCard)) {
		errors.push(`A card that deals damage needs a damage type tag: ${DAMAGE_TYPES.slice(0, -1).join(', ')} or ${DAMAGE_TYPES.at(-1)}`);
	}

	return errors;
}

/** Whether a card deals damage (the derived damage tag) but carries no damage type (mirrors src/content/catalog.ts). */
export function missingDamageType(card: CanonicalCard): boolean {
	const tags = cardTags(card as unknown as CardDefinition);
	return tags.has('damage') && !DAMAGE_TYPES.some((type) => tags.has(type));
}

/** Authored tags (mirrors src/content/catalog.ts): a list of known tags, each once, never a derived tag. */
function validateCanonicalTags(tags: unknown): string[] {
	if (!Array.isArray(tags)) return ['tags must be a list of tags'];
	const errors: string[] = [];
	for (const tag of tags) {
		if (!(CARD_TAGS as readonly unknown[]).includes(tag)) errors.push(`Unknown tag "${String(tag)}" (supported: ${CARD_TAGS.filter((t) => !DERIVED_TAGS.includes(t)).join(', ')})`);
		else if (DERIVED_TAGS.includes(tag as CardTag)) errors.push(`The ${String(tag)} tag is derived from the effects; remove it`);
	}
	if (new Set(tags).size !== tags.length) errors.push('tags lists a tag more than once');
	return errors;
}

/** Where an effect sits: a card's action list, a Roll branch in it, or its combo effect. */
type EffectPlacement = 'action' | 'branch' | 'combo';

/** A Roll's own checks (mirrors src/content/catalog.ts): only in an action list, an allowed die, a Hit number in range, non-empty branches. */
function validateCanonicalRoll(roll: Record<string, unknown>, path: string, placement: EffectPlacement): string[] {
	if (placement === 'branch') return [`${path} is a Roll inside a Roll's branch; Rolls can't be nested`];
	if (placement === 'combo') return [`${path} is a Roll; Roll / Lose HP can't be a combo effect — it belongs in the card's action`];
	const errors: string[] = [];
	if (!isDieSides(roll.sides)) {
		errors.push(`${path}.sides: the die must be ${DIE_SIDES.slice(0, -1).map((s) => `d${s}`).join(', ')} or d${DIE_SIDES.at(-1)}`);
	} else if (!isValidHitsOn(roll.sides, roll.hitsOn)) {
		errors.push(`${path}.hitsOn: the Hit number must be an integer between 2 and ${roll.sides}`);
	}
	if (!Array.isArray(roll.success) || roll.success.length === 0) {
		errors.push(`${path}.success: a Roll needs at least one success effect`);
	} else {
		roll.success.forEach((effect, i) => errors.push(...validateCanonicalEffect(effect, `${path}.success[${i}]`, 'branch')));
	}
	if (roll.failure !== undefined) {
		if (!Array.isArray(roll.failure) || roll.failure.length === 0) {
			errors.push(`${path}.failure: the failure branch is empty or not a list; add a failure effect or leave the branch out`);
		} else {
			roll.failure.forEach((effect, i) => errors.push(...validateCanonicalEffect(effect, `${path}.failure[${i}]`, 'branch')));
		}
	}
	return errors;
}

function validateCanonicalEffect(effect: unknown, path: string, placement: EffectPlacement): string[] {
	const errors: string[] = [];
	if (!isObject(effect)) return [`${path} is not an effect object`];
	const kind = effect.kind;
	if (typeof kind !== 'string' || !(SUPPORTED_EFFECT_KINDS as readonly string[]).includes(kind)) {
		return [
			`Unsupported effect kind "${String(kind)}" at ${path} (supported: ${SUPPORTED_EFFECT_KINDS.join(', ')})`,
		];
	}
	if (kind === 'roll') return validateCanonicalRoll(effect, path, placement);
	if (kind === 'loseHp' && placement === 'combo') {
		return [`${path} is loseHp; Roll / Lose HP can't be a combo effect — it belongs in the card's action`];
	}
	if (kind === 'disarm' || kind === 'taunt' || kind === 'tauntAll') {
		if (Object.hasOwn(effect, 'amount')) errors.push(`${path} is ${kind}, which takes only a duration; remove its amount`);
		const duration = effect.duration;
		if (typeof duration !== 'number' || !Number.isInteger(duration) || duration < 1) errors.push(`${path}.duration must be an integer of at least 1 for ${kind}`);
		return errors;
	}
	if (kind === 'vulnerable') {
		// Any known tag, the derived damage tag included (mirrors src/content/catalog.ts).
		if (!(CARD_TAGS as readonly unknown[]).includes(effect.tag)) errors.push(`${path}.tag must be one of: ${CARD_TAGS.join(', ')}`);
		for (const field of ['amount', 'duration'] as const) {
			const value = effect[field];
			if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) errors.push(`${path}.${field} must be an integer of at least 1 for vulnerable`);
		}
		return errors;
	}
	const amount = effect.amount;
	if (typeof amount !== 'number' || !Number.isInteger(amount)) {
		errors.push(`${path}.amount must be an integer`);
	} else if (amount < 0) {
		errors.push(`${path}.amount must be non-negative`);
	} else if (kind === 'damageAll' && amount === 0) {
		errors.push(`${path}.amount must be positive for damageAll`);
	} else if (kind === 'loseHp' && amount < 1) {
		errors.push(`${path}.amount must be at least 1 for loseHp`);
	}
	if (kind === 'poison' || kind === 'strength' || kind === 'frail') {
		const duration = effect.duration;
		if (typeof duration !== 'number' || !Number.isInteger(duration)) {
			errors.push(`${path}.duration must be an integer`);
		} else if (duration < 0) {
			errors.push(`${path}.duration must be non-negative`);
		}
	}
	return errors;
}

/** The fields each canonical condition type takes besides `type`. */
const CONDITION_FIELDS: Record<CanonicalCondition['type'], readonly string[]> = {
	selfHpBelow: ['threshold'],
	didNotDefendLastTurn: [],
};

function validateCanonicalCondition(condition: unknown, path: string): string[] {
	if (!isObject(condition) || typeof condition.type !== 'string' || !(SUPPORTED_CONDITION_TYPES as readonly string[]).includes(condition.type)) {
		const type = isObject(condition) ? String(condition.type) : String(condition);
		return [`Unsupported staging condition type "${type}" at ${path} (supported: ${SUPPORTED_CONDITION_TYPES.join(', ')})`];
	}
	const type = condition.type as CanonicalCondition['type'];
	const errors: string[] = [];
	for (const field of Object.keys(condition)) {
		if (field !== 'type' && !CONDITION_FIELDS[type].includes(field)) errors.push(`Unsupported field "${field}" on the ${type} staging condition at ${path}`);
	}
	if (type === 'selfHpBelow') {
		const threshold = condition.threshold;
		if (typeof threshold !== 'number' || !(threshold > 0 && threshold <= 1)) {
			errors.push(`${path}.threshold must be a fraction of max HP greater than 0 and at most 1`);
		}
	}
	return errors;
}
