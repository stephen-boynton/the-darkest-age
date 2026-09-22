// The canonical card contract (ticket 01): the shape src/content/catalog.ts
// validates and consumes from src/content/data/cards.json. The card editor's
// draft conversion and validation seams adapt to THIS contract — there is no
// editor-owned parallel card format.
//
// Pure module: no node imports, safe to use from browser code.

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
] as const;

export type CanonicalEffect =
	| { kind: 'damage'; amount: number }
	| { kind: 'defend'; amount: number }
	| { kind: 'heal'; amount: number }
	| { kind: 'draw'; amount: number }
	| { kind: 'poison'; amount: number; duration: number }
	| { kind: 'strength'; amount: number; duration: number }
	| { kind: 'frail'; amount: number; duration: number }
	| { kind: 'shieldTeam'; amount: number };

/** Status kinds the canonical contract can express via apply_status. */
export const SUPPORTED_STATUS_KINDS = ['poison', 'strength', 'frail'] as const;

/** Colours the rules engine's synergy logic recognises. */
export const SUPPORTED_COLOURS = ['red', 'blue', 'green'] as const;

export interface CanonicalSynergy {
	effect: CanonicalEffect;
	expiresAfterTurn: number;
}

export interface CanonicalCard {
	id: string;
	name: string;
	colour: string;
	actionCost: number;
	synergyCost: number;
	exhaust?: boolean;
	action?: CanonicalEffect[];
	synergy?: CanonicalSynergy;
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
	'synergyCost',
	'exhaust',
	'action',
	'synergy',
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

	for (const field of ['actionCost', 'synergyCost'] as const) {
		const cost = card[field];
		if (typeof cost !== 'number' || !Number.isInteger(cost)) {
			errors.push(`${field} must be an integer`);
		} else if (cost < 0) {
			errors.push(`${field} must be non-negative`);
		}
	}

	for (const field of Object.keys(card)) {
		if (!CANONICAL_FIELDS.has(field)) {
			errors.push(`Unsupported field "${field}": not part of the canonical card contract (supported: ${[...CANONICAL_FIELDS].join(', ')})`);
		}
	}

	const actionList = Array.isArray(card.action) ? (card.action as unknown[]) : undefined;
	const hasAction = actionList !== undefined && actionList.length > 0;
	const hasSynergy = isObject(card.synergy);
	if (!hasAction && !hasSynergy) {
		errors.push('Card needs at least one of: action (list of effects) or synergy');
	}

	if (hasAction) {
		actionList!.forEach((effect, i) => {
			for (const error of validateCanonicalEffect(effect, `action[${i}]`)) errors.push(error);
		});
		if (actionList!.length > 1) {
			errors.push(
				`The card editor expresses a single action effect; this card has ${actionList!.length}. Edit it in cards.json directly or reduce it to one effect`,
			);
		}
	}
	if (hasSynergy) {
		const synergy = card.synergy as { effect: unknown; expiresAfterTurn: unknown };
		for (const error of validateCanonicalEffect(synergy.effect, 'synergy.effect')) errors.push(error);
		const expires = synergy.expiresAfterTurn;
		if (typeof expires !== 'number' || !Number.isInteger(expires) || expires < 0) {
			errors.push('synergy.expiresAfterTurn must be a non-negative integer');
		}
	}

	return errors;
}

function validateCanonicalEffect(effect: unknown, path: string): string[] {
	const errors: string[] = [];
	if (!isObject(effect)) return [`${path} is not an effect object`];
	const kind = effect.kind;
	if (typeof kind !== 'string' || !(SUPPORTED_EFFECT_KINDS as readonly string[]).includes(kind)) {
		return [
			`Unsupported effect kind "${String(kind)}" at ${path} (supported: ${SUPPORTED_EFFECT_KINDS.join(', ')})`,
		];
	}
	const amount = effect.amount;
	if (typeof amount !== 'number' || !Number.isInteger(amount)) {
		errors.push(`${path}.amount must be an integer`);
	} else if (amount < 0) {
		errors.push(`${path}.amount must be non-negative`);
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
