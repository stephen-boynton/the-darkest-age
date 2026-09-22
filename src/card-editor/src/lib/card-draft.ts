// Card form draft model (ticket 01): bridges between the canonical card
// contract (canonical-card.ts — the shape src/content/catalog.ts consumes)
// and the mutable form state used by CardForm.svelte. Keeping this pure lets
// the form logic be unit-tested without a browser.
//
// Unsupported canonical constructs (conditions, combos, AoE effect types,
// non-catalogue statuses) are surfaced as actionable FieldErrors, never
// silently dropped.
import {
	SUPPORTED_COLOURS,
	SUPPORTED_STATUS_KINDS,
	type CanonicalCard,
	type CanonicalEffect,
} from './canonical-card';
import { ALL_EFFECT_TYPES, type CardMode, type Condition, type EffectParams, type EffectType, type FieldError, validateCardMode } from './types';

export const PARAM_FIELDS: Record<EffectType, string[]> = {
	attack: ['damage'],
	attack_all: ['damage'],
	defend: ['block'],
	shield_team: ['block'],
	apply_status: ['status_type', 'magnitude', 'duration', 'target'],
	debuff_all: ['status_type', 'magnitude', 'duration', 'target'],
	heal_team: ['health'],
};

/** Effect types the canonical card contract can express. */
export const CANONICAL_EFFECT_TYPES: EffectType[] = ['attack', 'defend', 'apply_status', 'heal_team', 'shield_team'];

export interface ConditionDraft {
	type: Condition['type'];
	threshold?: number;
	status?: string;
	color?: string;
}

export interface ModeDraft {
	cost: number;
	effectType: EffectType;
	params: Record<string, string | number>;
	conditions: ConditionDraft[];
	comboEnabled: boolean;
	comboEffectType: EffectType;
	comboParams: Record<string, string | number>;
}

export interface CardDraft {
	id: string;
	name: string;
	/** True once the user has edited the id manually; stops auto-slug on blur. */
	idEdited: boolean;
	colour: string;
	actionEnabled: boolean;
	synergyEnabled: boolean;
	exhaust: boolean;
	artFamily: string;
	artTier: number;
	/** Canonical synergy expiry (turns). */
	synergyExpires: number;
	action: ModeDraft;
	synergy: ModeDraft;
}

export type { FieldError } from './types';

// ---------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------

function emptyMode(): ModeDraft {
	return {
		cost: 1,
		effectType: 'attack',
		params: { damage: 1 },
		conditions: [],
		comboEnabled: false,
		comboEffectType: 'attack',
		comboParams: { damage: 1 },
	};
}

export function blankCard(firstFamily = ''): CardDraft {
	return {
		id: '',
		name: '',
		idEdited: false,
		colour: 'red',
		actionEnabled: true,
		synergyEnabled: false,
		exhaust: false,
		artFamily: firstFamily,
		artTier: 1,
		synergyExpires: 1,
		action: emptyMode(),
		synergy: emptyMode(),
	};
}

// ---------------------------------------------------------------------------
// Canonical effect <-> editor effect-type conversion
// ---------------------------------------------------------------------------

function paramsForType(effectType: EffectType, params: Record<string, unknown>): EffectParams {
	const out: Record<string, unknown> = {};
	for (const field of PARAM_FIELDS[effectType]) {
		const value = params[field];
		if (field === 'target') {
			if (value === 'self' || value === 'enemy') out.target = value;
		} else if (value !== undefined && value !== '') {
			out[field] = value;
		}
	}
	return out as unknown as EffectParams;
}

/** Maps one editor mode's effect to a canonical effect, appending errors for anything the canonical contract cannot express. */
function effectToCanonical(
	mode: ModeDraft,
	prefix: string,
	errors: FieldError[],
): CanonicalEffect | null {
	if (!CANONICAL_EFFECT_TYPES.includes(mode.effectType)) {
		errors.push({
			field: `${prefix}.effect_type`,
			message: `Effect type "${mode.effectType}" is not supported by the canonical card contract. Supported: ${CANONICAL_EFFECT_TYPES.join(', ')}`,
		});
		return null;
	}
	if (mode.conditions.some((c) => c.type)) {
		errors.push({
			field: `${prefix}.conditions`,
			message: 'Conditions are not supported by the canonical card contract. Remove conditions to save.',
		});
	}
	if (mode.comboEnabled) {
		errors.push({
			field: `${prefix}.combo`,
			message: 'Combo effects are not supported by the canonical card contract. Disable the combo effect to save.',
		});
	}
	const params = paramsForType(mode.effectType, mode.params);
	switch (mode.effectType) {
		case 'attack':
			return { kind: 'damage', amount: (params as { damage: number }).damage };
		case 'defend':
			return { kind: 'defend', amount: (params as { block: number }).block };
		case 'heal_team':
			return { kind: 'heal', amount: (params as { health: number }).health };
		case 'shield_team':
			return { kind: 'shieldTeam', amount: (params as { block: number }).block };
		case 'apply_status': {
			const p = params as { status_type: string; magnitude: number; duration: number };
			if (!(SUPPORTED_STATUS_KINDS as readonly string[]).includes(p.status_type)) {
				errors.push({
					field: `${prefix}.params.status_type`,
					message: `Status "${p.status_type || '(empty)'}" is not supported by the canonical card contract. Supported statuses: ${SUPPORTED_STATUS_KINDS.join(', ')}`,
				});
				return null;
			}
			return { kind: p.status_type as 'poison' | 'strength' | 'frail', amount: p.magnitude, duration: p.duration };
		}
		default:
			return null;
	}
}

/** Maps a canonical effect back to the editor representation. Unrepresentable kinds leave the mode disabled (e.g. 'draw'). */
function canonicalEffectToMode(effect: CanonicalEffect): ModeDraft | null {
	switch (effect.kind) {
		case 'damage':
			return { ...emptyMode(), effectType: 'attack', params: { damage: effect.amount } };
		case 'defend':
			return { ...emptyMode(), effectType: 'defend', params: { block: effect.amount } };
		case 'heal':
			return { ...emptyMode(), effectType: 'heal_team', params: { health: effect.amount } };
		case 'shieldTeam':
			return { ...emptyMode(), effectType: 'shield_team', params: { block: effect.amount } };
		case 'poison':
		case 'strength':
		case 'frail':
			return {
				...emptyMode(),
				effectType: 'apply_status',
				params: { status_type: effect.kind, magnitude: effect.amount, duration: effect.duration, target: '' },
			};
		default:
			return null; // e.g. 'draw' has no editor representation yet
	}
}

// ---------------------------------------------------------------------------
// Draft <-> canonical card conversion
// ---------------------------------------------------------------------------

export function draftToCanonicalCard(draft: CardDraft): { card: CanonicalCard; errors: FieldError[] } {
	const errors: FieldError[] = [];
	const card: CanonicalCard = {
		id: draft.id.trim(),
		name: draft.name.trim(),
		colour: draft.colour,
		actionCost: draft.action.cost,
		synergyCost: draft.synergy.cost,
	};
	if (draft.exhaust) card.exhaust = true;
	if (draft.artFamily) {
		card.art_family = draft.artFamily;
		card.art_tier = draft.artTier;
	}
	if (draft.actionEnabled) {
		const effect = effectToCanonical(draft.action, 'action', errors);
		if (effect) card.action = [effect];
	}
	if (draft.synergyEnabled) {
		const effect = effectToCanonical(draft.synergy, 'synergy', errors);
		if (effect) card.synergy = { effect, expiresAfterTurn: draft.synergyExpires };
	}
	return { card, errors };
}

export function canonicalCardToDraft(card: CanonicalCard): CardDraft {
	const draft = blankCard();
	draft.id = card.id;
	draft.name = card.name;
	draft.idEdited = true; // loaded cards keep their id unless explicitly changed
	draft.colour = card.colour;
	draft.exhaust = card.exhaust === true;
	draft.artFamily = card.art_family ?? '';
	draft.artTier = card.art_tier ?? 1;
	const action = card.action?.[0] ? canonicalEffectToMode(card.action[0]) : null;
	draft.actionEnabled = action !== null;
	if (action) draft.action = action;
	draft.action.cost = card.actionCost ?? 1;
	const synergy = card.synergy ? canonicalEffectToMode(card.synergy.effect) : null;
	draft.synergyEnabled = synergy !== null;
	if (synergy) draft.synergy = synergy;
	draft.synergy.cost = card.synergyCost ?? 1;
	draft.synergyExpires = card.synergy?.expiresAfterTurn ?? 1;
	return draft;
}

// ---------------------------------------------------------------------------
// Validation — editor form checks plus canonical contract checks
// ---------------------------------------------------------------------------

function modeFieldFor(message: string, prefix: string): string {
	const condition = message.match(/conditions\[(\d+)\]/);
	if (condition) {
		const inner = message.match(/'(\w+)'/);
		return `${prefix}.conditions[${condition[1]}]${inner ? `.params.${inner[1]}` : '.type'}`;
	}
	const params = message.match(/'(\w+)'/);
	if (params && PARAM_FIELDS_ALL.has(params[1])) return `${prefix}.params.${params[1]}`;
	if (/conditions/.test(message)) return `${prefix}.conditions`;
	if (/cost/.test(message)) return `${prefix}.cost`;
	if (/effect_type/.test(message)) return `${prefix}.effect_type`;
	return prefix;
}

const PARAM_FIELDS_ALL = new Set(
	ALL_EFFECT_TYPES.flatMap((t) => PARAM_FIELDS[t]).concat(['threshold', 'status']),
);

function validateMode(mode: ModeDraft, prefix: string): FieldError[] {
	const cardMode: CardMode = {
		cost: mode.cost,
		effect_type: mode.effectType,
		effect_params: paramsForType(mode.effectType, mode.params),
	};
	return validateCardMode(cardMode, '').map((message) => ({
		field: modeFieldFor(message, prefix),
		message: message.trim(),
	}));
}

export function validateDraft(draft: CardDraft): FieldError[] {
	const errors: FieldError[] = [];

	if (!draft.name.trim()) errors.push({ field: 'name', message: 'Name is required' });
	if (!draft.id.trim()) {
		errors.push({ field: 'id', message: 'ID is required' });
	} else if (!/^[a-z0-9_-]+$/i.test(draft.id)) {
		errors.push({ field: 'id', message: 'ID may only contain letters, numbers, dashes and underscores' });
	}

	if (!(SUPPORTED_COLOURS as readonly string[]).includes(draft.colour)) {
		errors.push({
			field: 'colour',
			message: `Colour must be one of: ${SUPPORTED_COLOURS.join(', ')}`,
		});
	}

	if (!draft.actionEnabled && !draft.synergyEnabled) {
		errors.push({ field: 'modes', message: 'Enable at least one mode (Action or Synergy)' });
	}
	if (draft.actionEnabled) {
		errors.push(...validateMode(draft.action, 'action'));
	}
	if (draft.synergyEnabled) {
		errors.push(...validateMode(draft.synergy, 'synergy'));
	}

	// Canonical contract checks (unsupported fields/effects, structural rules).
	errors.push(...draftToCanonicalCard(draft).errors);

	return errors;
}

export function errorsForField(errors: FieldError[], field: string): string[] {
	return errors.filter((e) => e.field === field).map((e) => e.message);
}
