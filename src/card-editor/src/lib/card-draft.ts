// Card form draft model (ticket 01): bridges between the canonical card
// contract (canonical-card.ts — the shape src/content/catalog.ts consumes)
// and the mutable form state used by CardForm.svelte. Keeping this pure lets
// the form logic be unit-tested without a browser.
//
// In Synergy mode the primary effect is the card's fallback (its non-synergy
// powers) and the combo effect is `synergy.effect`. Unsupported canonical
// constructs (condition types the engine can't check, debuff_all, combos or
// conditions on Action cards, non-catalogue statuses) are surfaced as
// actionable FieldErrors, never silently dropped.
import {
	SUPPORTED_COLOURS,
	SUPPORTED_STATUS_KINDS,
	type CanonicalCard,
	type CanonicalCondition,
	type CanonicalEffect,
} from './canonical-card.js';
import { ALL_EFFECT_TYPES, type CardMode, type Condition, type EffectParams, type EffectType, type FieldError, validateCardMode, validateEffectParams } from './types.js';

export const PARAM_FIELDS: Record<EffectType, string[]> = {
	attack: ['damage'],
	attack_all: ['damage'],
	defend: ['block'],
	defend_other: ['block'],
	shield_team: ['block'],
	apply_status: ['status_type', 'magnitude', 'duration', 'target'],
	debuff_all: ['status_type', 'magnitude', 'duration', 'target'],
	heal_team: ['health'],
};

/** Effect types the canonical card contract can express. */
export const CANONICAL_EFFECT_TYPES: EffectType[] = ['attack', 'attack_all', 'defend', 'defend_other', 'apply_status', 'heal_team', 'shield_team'];

/** Condition types the canonical card contract can express (the rules engine checks these). */
export const CANONICAL_CONDITION_TYPES: Condition['type'][] = ['self_hp_below', 'did_not_defend_last_turn'];

export interface ConditionDraft {
	type: Condition['type'];
	threshold?: number;
	status?: string;
	color?: string;
}

export interface ModeDraft {
	cost: number;
	/** The mode's primary effect: the action in Action mode, the fallback in Synergy mode. */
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
	/** Whether the Synergy mode's primary effect is saved as the card's fallback. */
	synergyFallbackEnabled: boolean;
	action: ModeDraft;
	synergy: ModeDraft;
}

export type { FieldError } from './types.js';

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
		synergyFallbackEnabled: true,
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

/** Maps one editor effect to a canonical effect, appending errors under `prefix` for anything the canonical contract cannot express. */
function effectToCanonical(
	effectType: EffectType,
	rawParams: Record<string, string | number>,
	prefix: string,
	errors: FieldError[],
): CanonicalEffect | null {
	if (!CANONICAL_EFFECT_TYPES.includes(effectType)) {
		errors.push({
			field: `${prefix}.effect_type`,
			message: `Effect type "${effectType}" is not supported by the canonical card contract. Supported: ${CANONICAL_EFFECT_TYPES.join(', ')}`,
		});
		return null;
	}
	const params = paramsForType(effectType, rawParams);
	switch (effectType) {
		case 'attack':
			return { kind: 'damage', amount: (params as { damage: number }).damage };
		case 'attack_all':
			return { kind: 'damageAll', amount: (params as { damage: number }).damage };
		case 'defend':
			return { kind: 'defend', amount: (params as { block: number }).block };
		case 'defend_other':
			return { kind: 'defendOther', amount: (params as { block: number }).block };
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

/** Maps the Synergy mode's conditions to canonical staging conditions, with a field error for each one the contract cannot express. */
function conditionsToCanonical(conditions: ConditionDraft[], errors: FieldError[]): CanonicalCondition[] {
	const out: CanonicalCondition[] = [];
	conditions.forEach((condition, i) => {
		const field = `synergy.conditions[${i}]`;
		switch (condition.type) {
			case 'self_hp_below': {
				const threshold = condition.threshold;
				if (typeof threshold !== 'number' || !(threshold > 0 && threshold <= 1)) {
					errors.push({ field: `${field}.params.threshold`, message: "'threshold' must be a fraction of max HP greater than 0 and at most 1" });
				} else {
					out.push({ type: 'selfHpBelow', threshold });
				}
				break;
			}
			case 'did_not_defend_last_turn':
				out.push({ type: 'didNotDefendLastTurn' });
				break;
			default:
				errors.push({
					field: `${field}.type`,
					message: `Condition "${condition.type}" is not supported yet: the rules engine cannot check it. Supported: ${CANONICAL_CONDITION_TYPES.join(', ')}. Remove it to save.`,
				});
		}
	});
	return out;
}

/** Maps a canonical effect back to an editor effect type and params; null for kinds the editor can't represent (e.g. 'draw'). */
function canonicalEffectToEditor(effect: CanonicalEffect): { effectType: EffectType; params: Record<string, string | number> } | null {
	switch (effect.kind) {
		case 'damage':
			return { effectType: 'attack', params: { damage: effect.amount } };
		case 'damageAll':
			return { effectType: 'attack_all', params: { damage: effect.amount } };
		case 'defend':
			return { effectType: 'defend', params: { block: effect.amount } };
		case 'defendOther':
			return { effectType: 'defend_other', params: { block: effect.amount } };
		case 'heal':
			return { effectType: 'heal_team', params: { health: effect.amount } };
		case 'shieldTeam':
			return { effectType: 'shield_team', params: { block: effect.amount } };
		case 'poison':
		case 'strength':
		case 'frail':
			return {
				effectType: 'apply_status',
				params: { status_type: effect.kind, magnitude: effect.amount, duration: effect.duration, target: '' },
			};
		default:
			return null; // e.g. 'draw' has no editor representation yet
	}
}

function canonicalConditionToDraft(condition: CanonicalCondition): ConditionDraft {
	return condition.type === 'selfHpBelow'
		? { type: 'self_hp_below', threshold: condition.threshold }
		: { type: 'did_not_defend_last_turn' };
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
	if (draft.actionEnabled && draft.synergyEnabled) {
		errors.push({
			field: 'modes',
			message: 'A card is Action or Synergy, not both: a Synergy card is played only by staging it. Disable one mode to save.',
		});
	}
	if (draft.actionEnabled) {
		const mode = draft.action;
		if (mode.conditions.some((c) => c.type)) {
			errors.push({ field: 'action.conditions', message: 'Conditions apply only to Synergy cards. Remove them to save.' });
		}
		if (mode.comboEnabled) {
			errors.push({ field: 'action.combo', message: 'Combo effects apply only to Synergy cards. Disable the combo effect to save.' });
		}
		const effect = effectToCanonical(mode.effectType, mode.params, 'action', errors);
		if (effect) card.action = [effect];
	}
	if (draft.synergyEnabled) {
		const mode = draft.synergy;
		const conditions = conditionsToCanonical(mode.conditions, errors);
		const fallback = draft.synergyFallbackEnabled ? effectToCanonical(mode.effectType, mode.params, 'synergy', errors) : null;
		let effect: CanonicalEffect | null = null;
		if (mode.comboEnabled) {
			effect = effectToCanonical(mode.comboEffectType, mode.comboParams, 'synergy.combo', errors);
		} else {
			errors.push({
				field: 'synergy.combo',
				message: 'A Synergy card needs a combo effect: it fires when an ally pairs with the staged card. Enable the combo effect to save.',
			});
		}
		if (effect) {
			card.synergy = {
				...(conditions.length > 0 ? { conditions } : {}),
				...(fallback ? { fallback: [fallback] } : {}),
				effect,
				expiresAfterTurn: draft.synergyExpires,
			};
		}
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
	const action = card.action?.[0] ? canonicalEffectToEditor(card.action[0]) : null;
	draft.actionEnabled = action !== null;
	if (action) Object.assign(draft.action, action);
	draft.action.cost = card.actionCost ?? 1;
	const combo = card.synergy ? canonicalEffectToEditor(card.synergy.effect) : null;
	draft.synergyEnabled = combo !== null;
	if (combo) Object.assign(draft.synergy, { comboEnabled: true, comboEffectType: combo.effectType, comboParams: combo.params });
	const fallback = card.synergy?.fallback?.[0] ? canonicalEffectToEditor(card.synergy.fallback[0]) : null;
	draft.synergyFallbackEnabled = fallback !== null;
	if (fallback) Object.assign(draft.synergy, fallback);
	draft.synergy.conditions = (card.synergy?.conditions ?? []).map(canonicalConditionToDraft);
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
	const param = message.match(/'(\w+)'/)?.[1];
	if (param && PARAM_FIELDS_ALL.has(param)) return `${prefix}.params.${param}`;
	if (/conditions/.test(message)) return `${prefix}.conditions`;
	if (/cost/.test(message)) return `${prefix}.cost`;
	if (/effect_type/.test(message)) return `${prefix}.effect_type`;
	return prefix;
}

const PARAM_FIELDS_ALL = new Set(
	ALL_EFFECT_TYPES.flatMap((t) => PARAM_FIELDS[t]).concat(['threshold', 'status']),
);

/** Editor form checks for one mode: its cost, its primary effect when `withEffect`, and its combo effect when enabled. */
function validateMode(mode: ModeDraft, prefix: string, withEffect: boolean): FieldError[] {
	const cardMode: CardMode = {
		cost: mode.cost,
		effect_type: mode.effectType,
		effect_params: paramsForType(mode.effectType, mode.params),
	};
	const errors = validateCardMode(cardMode, '')
		.map((message) => ({ field: modeFieldFor(message, prefix), message: message.trim() }))
		// A Synergy card with no fallback has only its cost to check.
		.filter((error) => withEffect || error.field === `${prefix}.cost`);
	if (mode.comboEnabled && ALL_EFFECT_TYPES.includes(mode.comboEffectType)) {
		for (const message of validateEffectParams(mode.comboEffectType, paramsForType(mode.comboEffectType, mode.comboParams))) {
			const param = message.match(/'(\w+)'/);
			errors.push({ field: param ? `${prefix}.combo.params.${param[1]}` : `${prefix}.combo`, message });
		}
	}
	return errors;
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
		errors.push(...validateMode(draft.action, 'action', true));
	}
	if (draft.synergyEnabled) {
		errors.push(...validateMode(draft.synergy, 'synergy', draft.synergyFallbackEnabled));
	}

	// Canonical contract checks (unsupported fields/effects, structural rules).
	errors.push(...draftToCanonicalCard(draft).errors);

	return errors;
}

export function errorsForField(errors: FieldError[], field: string): string[] {
	return errors.filter((e) => e.field === field).map((e) => e.message);
}
