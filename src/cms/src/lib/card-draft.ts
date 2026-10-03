// Card form draft model (ticket 01): bridges between the canonical card
// contract (canonical-card.ts — the shape src/content/catalog.ts consumes)
// and the mutable form state used by CardForm.svelte. Keeping this pure lets
// the form logic be unit-tested without a browser.
//
// Action mode holds the card's ordered effect list (chance cards ticket 16).
// In Synergy mode the single primary effect is the card's fallback (its
// non-synergy powers) and the combo effect is `synergy.effect`. Unsupported
// canonical constructs (condition types the engine can't check, debuff_all,
// combos or conditions on Action cards, non-catalogue statuses, content the
// draft can't hold) are surfaced as actionable FieldErrors, never silently
// dropped.
import {
	SUPPORTED_COLOURS,
	SUPPORTED_STATUS_KINDS,
	type CanonicalCard,
	type CanonicalCondition,
	type CanonicalEffect,
	type CanonicalRoll,
} from './canonical-card.js';
import { DIE_SIDES, hitChance, isDieSides, isValidHitsOn } from '../../../rules/roll.js';
import { ALL_EFFECT_TYPES, type Condition, type EffectParams, type EffectType, type FieldError, validateEffectParams } from './types.js';

export const PARAM_FIELDS: Record<EffectType, string[]> = {
	attack: ['damage'],
	attack_all: ['damage'],
	defend: ['block'],
	defend_other: ['block'],
	shield_team: ['block'],
	apply_status: ['status_type', 'magnitude', 'duration', 'target'],
	debuff_all: ['status_type', 'magnitude', 'duration', 'target'],
	heal_team: ['health'],
	draw: ['amount'],
	lose_hp: ['amount'],
	disarm: ['duration'],
};

/** Effect types the canonical card contract can express. */
export const CANONICAL_EFFECT_TYPES: EffectType[] = ['attack', 'attack_all', 'defend', 'defend_other', 'apply_status', 'heal_team', 'shield_team', 'draw', 'lose_hp', 'disarm'];

/** Effect types a Roll branch item may be: every plain effect (a branch never holds a Roll). */
export const BRANCH_EFFECT_TYPES: EffectType[] = ALL_EFFECT_TYPES;

/** Effect types a Synergy fallback or combo may be: every plain effect except Lose HP (validateContent keeps HP loss to action lists). */
export const SYNERGY_EFFECT_TYPES: EffectType[] = ALL_EFFECT_TYPES.filter((type) => type !== 'lose_hp');

/** Condition types the canonical card contract can express (the rules engine checks these). */
export const CANONICAL_CONDITION_TYPES: Condition['type'][] = ['self_hp_below', 'did_not_defend_last_turn'];

export interface ConditionDraft {
	type: Condition['type'];
	threshold?: number;
	status?: string;
	color?: string;
}

/** One plain effect as the form edits it: an editor effect type and its params. */
export interface EffectDraft {
	effectType: EffectType;
	params: Record<string, string | number>;
}

/**
 * A Roll as the form edits it (chance cards ticket 17). Branch items are plain
 * effects only. An unticked failure branch keeps its contents here and is
 * omitted on save, so ticking it again loses nothing. `sides` and `hitsOn`
 * keep whatever the designer set, valid or not: validation reports, never clamps.
 */
export interface RollDraft {
	kind: 'roll';
	sides: number;
	hitsOn: number;
	success: EffectDraft[];
	failure: EffectDraft[];
	failureEnabled: boolean;
}

/**
 * One item in an Action card's ordered effect list, discriminated by `kind`.
 * - `effect`: a plain effect the form edits.
 * - `roll`: a Roll with its success and failure branches.
 * - `unsupported`: a canonical effect the editor can't show (e.g. a kind added
 *   to the rules before the editor learnt it). It is written back unchanged
 *   in its place, and raises a field error until the designer removes it.
 */
export type ActionItemDraft = ({ kind: 'effect' } & EffectDraft) | RollDraft | { kind: 'unsupported'; effect: CanonicalEffect };

/** Fields both modes carry. Conditions and the combo are Synergy-only; on an Action card they are field errors. */
interface ModeDraftBase {
	cost: number;
	conditions: ConditionDraft[];
	comboEnabled: boolean;
	comboEffectType: EffectType;
	comboParams: Record<string, string | number>;
}

export interface ActionModeDraft extends ModeDraftBase {
	/** The card's effects, fired in list order. */
	effects: ActionItemDraft[];
}

export interface SynergyModeDraft extends ModeDraftBase {
	/** The fallback effect (the card's non-synergy powers), saved when `synergyFallbackEnabled`. */
	effectType: EffectType;
	params: Record<string, string | number>;
	/**
	 * A loaded fallback the single fallback field can't hold (more than one
	 * effect, or a kind the editor can't show). Saved unchanged in place of the
	 * fallback field, with a field error, until the designer discards it.
	 */
	heldFallback?: CanonicalEffect[];
	/** A loaded combo effect of a kind the editor can't show; saved unchanged, with a field error, until discarded. */
	heldCombo?: CanonicalEffect;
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
	action: ActionModeDraft;
	synergy: SynergyModeDraft;
}

export type { FieldError } from './types.js';

// ---------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------

function emptyModeBase(): ModeDraftBase {
	return { cost: 1, conditions: [], comboEnabled: false, comboEffectType: 'attack', comboParams: { damage: 1 } };
}

/** A new Action list item: Deal 1. */
export function newActionEffect(): ActionItemDraft {
	return { kind: 'effect', effectType: 'attack', params: { damage: 1 } };
}

/** A new Roll: d6, hits on 4+, success Deal 6, no failure branch. */
export function newRoll(): RollDraft {
	return { kind: 'roll', sides: 6, hitsOn: 4, success: [{ effectType: 'attack', params: { damage: 6 } }], failure: [], failureEnabled: false };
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
		action: { ...emptyModeBase(), effects: [newActionEffect()] },
		synergy: { ...emptyModeBase(), effectType: 'attack', params: { damage: 1 } },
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
		case 'draw':
			return { kind: 'draw', amount: (params as { amount: number }).amount };
		case 'lose_hp':
			return { kind: 'loseHp', amount: (params as { amount: number }).amount };
		case 'disarm':
			return { kind: 'disarm', duration: (params as { duration: number }).duration };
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

/** Maps a canonical effect back to an editor effect type and params; null for kinds the editor can't represent. */
function canonicalEffectToEditor(effect: CanonicalEffect): EffectDraft | null {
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
		case 'draw':
			return { effectType: 'draw', params: { amount: effect.amount } };
		case 'loseHp':
			return { effectType: 'lose_hp', params: { amount: effect.amount } };
		case 'disarm':
			return { effectType: 'disarm', params: { duration: effect.duration } };
		case 'poison':
		case 'strength':
		case 'frail':
			return {
				effectType: 'apply_status',
				params: { status_type: effect.kind, magnitude: effect.amount, duration: effect.duration, target: '' },
			};
		default:
			return null;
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

/** The canonical kind of a loaded effect, for error messages. */
const kindOf = (effect: CanonicalEffect) => String((effect as { kind?: unknown }).kind);

/** Maps the Action list to canonical effects in order, with a field error for each item the canonical contract (or the editor) can't express. */
function actionToCanonical(effects: ActionItemDraft[], errors: FieldError[]): CanonicalEffect[] {
	if (effects.length === 0) {
		errors.push({ field: 'action.effects', message: 'An Action card needs at least one effect' });
	}
	const out: CanonicalEffect[] = [];
	effects.forEach((item, i) => {
		const prefix = `action.effects[${i}]`;
		if (item.kind === 'unsupported') {
			const nested = nestedRollPaths(item.effect, prefix);
			if (nested.length > 0) {
				for (const field of nested) errors.push({ field, message: "Rolls can't be nested" });
			} else {
				errors.push({
					field: prefix,
					message: `Effect kind "${kindOf(item.effect)}" can't be edited here yet. Remove it from the list to save, or edit cards.json directly.`,
				});
			}
			out.push(item.effect);
			return;
		}
		if (item.kind === 'roll') {
			out.push(rollToCanonical(item, prefix, errors));
			return;
		}
		const effect = effectToCanonical(item.effectType, item.params, prefix, errors);
		if (effect) out.push(effect);
	});
	return out;
}

/** The branch-item paths of Rolls nested inside a held Roll (e.g. `action.effects[0].success[1]`). */
function nestedRollPaths(effect: CanonicalEffect, prefix: string): string[] {
	if (effect.kind !== 'roll') return [];
	return (['success', 'failure'] as const).flatMap((branch) =>
		(Array.isArray(effect[branch]) ? effect[branch] : []).flatMap((inner, j) => (inner.kind === 'roll' ? [`${prefix}.${branch}[${j}]`] : [])),
	);
}

/** Maps one Roll branch to canonical effects, with errors under `prefix` (e.g. `action.effects[1].success`). */
function branchToCanonical(branch: EffectDraft[], prefix: string, errors: FieldError[]): CanonicalEffect[] {
	return branch.flatMap((effect, i) => effectToCanonical(effect.effectType, effect.params, `${prefix}[${i}]`, errors) ?? []);
}

/** Maps a Roll draft to a canonical Roll; the failure branch is written only while ticked. */
function rollToCanonical(roll: RollDraft, prefix: string, errors: FieldError[]): CanonicalRoll {
	const success = branchToCanonical(roll.success, `${prefix}.success`, errors);
	const failure = roll.failureEnabled ? branchToCanonical(roll.failure, `${prefix}.failure`, errors) : undefined;
	return { kind: 'roll', sides: roll.sides, hitsOn: roll.hitsOn, success, ...(failure ? { failure } : {}) };
}

/** Roll and Lose HP belong only in an Action list (validateContent rejects them in a synergy combo or fallback). */
const NOT_A_SYNERGY_EFFECT = "Roll / Lose HP can't be a Synergy effect — move it to an Action card";

/** The Synergy fallback to save: a held fallback unchanged, else the fallback field when enabled. */
function fallbackToCanonical(draft: CardDraft, errors: FieldError[]): CanonicalEffect[] | null {
	const mode = draft.synergy;
	if (mode.heldFallback) {
		const held = mode.heldFallback;
		errors.push({
			field: 'synergy.fallback',
			message: held.some((e) => e.kind === 'roll')
				? NOT_A_SYNERGY_EFFECT
				: held.length > 1
					? `This card's fallback has ${held.length} effects; a Synergy fallback here holds one. Discard the loaded fallback to author a single effect, or edit cards.json directly.`
					: `Fallback effect kind "${held.map(kindOf).join(', ')}" can't be edited here. Discard the loaded fallback to author a new one, or edit cards.json directly.`,
		});
		return held;
	}
	if (!draft.synergyFallbackEnabled) return null;
	const fallback = effectToCanonical(mode.effectType, mode.params, 'synergy', errors);
	return fallback ? [fallback] : null;
}

/** The Synergy combo effect to save: a held combo unchanged, else the combo field. */
function comboToCanonical(mode: SynergyModeDraft, errors: FieldError[]): CanonicalEffect | null {
	if (mode.heldCombo) {
		errors.push({
			field: 'synergy.combo',
			message: mode.heldCombo.kind === 'roll' ? NOT_A_SYNERGY_EFFECT : `Combo effect kind "${kindOf(mode.heldCombo)}" can't be edited here. Discard the loaded combo effect to author a new one, or edit cards.json directly.`,
		});
		return mode.heldCombo;
	}
	if (!mode.comboEnabled) {
		errors.push({
			field: 'synergy.combo',
			message: 'A Synergy card needs a combo effect: it fires when an ally pairs with the staged card. Enable the combo effect to save.',
		});
		return null;
	}
	return effectToCanonical(mode.comboEffectType, mode.comboParams, 'synergy.combo', errors);
}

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
		const action = actionToCanonical(mode.effects, errors);
		if (action.length > 0) card.action = action;
	}
	if (draft.synergyEnabled) {
		const mode = draft.synergy;
		const conditions = conditionsToCanonical(mode.conditions, errors);
		const fallback = fallbackToCanonical(draft, errors);
		const effect = comboToCanonical(mode, errors);
		if (effect) {
			card.synergy = {
				...(conditions.length > 0 ? { conditions } : {}),
				...(fallback ? { fallback } : {}),
				effect,
				expiresAfterTurn: draft.synergyExpires,
			};
		}
	}
	return { card, errors };
}

/** A loaded action effect as a list item: a plain effect, a Roll, or held unchanged when the editor can't show it. */
function canonicalActionItem(effect: CanonicalEffect): ActionItemDraft {
	if (effect.kind === 'roll') return canonicalRollItem(effect) ?? { kind: 'unsupported', effect };
	const editor = canonicalEffectToEditor(effect);
	return editor ? { kind: 'effect', ...editor } : { kind: 'unsupported', effect };
}

/** A loaded Roll as a Roll draft, or null when a branch holds something the draft can't (a nested Roll, an unknown kind). */
function canonicalRollItem(roll: CanonicalRoll): RollDraft | null {
	const branch = (effects: unknown): EffectDraft[] | null => {
		const drafts = (Array.isArray(effects) ? (effects as CanonicalEffect[]) : []).map(canonicalEffectToEditor);
		return drafts.every((e) => e !== null) ? (drafts as EffectDraft[]) : null;
	};
	const success = branch(roll.success);
	const failure = branch(roll.failure);
	if (!success || !failure) return null;
	return { kind: 'roll', sides: roll.sides, hitsOn: roll.hitsOn, success, failure, failureEnabled: roll.failure !== undefined };
}

/**
 * Loads a canonical card into a draft. Nothing is silently dropped: every
 * action effect becomes a list item, and content the draft can't hold (a
 * multi-effect fallback, an unknown effect kind) is held unchanged and raises
 * a field error from validateDraft until the designer deals with it.
 */
export function canonicalCardToDraft(card: CanonicalCard): CardDraft {
	const draft = blankCard();
	draft.id = card.id;
	draft.name = card.name;
	draft.idEdited = true; // loaded cards keep their id unless explicitly changed
	draft.colour = card.colour;
	draft.exhaust = card.exhaust === true;
	draft.artFamily = card.art_family ?? '';
	draft.artTier = card.art_tier ?? 1;
	draft.actionEnabled = (card.action?.length ?? 0) > 0;
	if (card.action && draft.actionEnabled) draft.action.effects = card.action.map(canonicalActionItem);
	draft.action.cost = card.actionCost ?? 1;
	draft.synergyEnabled = card.synergy !== undefined;
	if (card.synergy) {
		const combo = canonicalEffectToEditor(card.synergy.effect);
		draft.synergy.comboEnabled = true;
		if (combo) Object.assign(draft.synergy, { comboEffectType: combo.effectType, comboParams: combo.params });
		else draft.synergy.heldCombo = card.synergy.effect;
	}
	const fallbackList = card.synergy?.fallback ?? [];
	draft.synergyFallbackEnabled = fallbackList.length > 0;
	const fallback = fallbackList.length === 1 ? canonicalEffectToEditor(fallbackList[0]!) : null;
	if (fallback) Object.assign(draft.synergy, fallback);
	else if (fallbackList.length > 0) draft.synergy.heldFallback = fallbackList;
	draft.synergy.conditions = (card.synergy?.conditions ?? []).map(canonicalConditionToDraft);
	draft.synergy.cost = card.synergyCost ?? 1;
	draft.synergyExpires = card.synergy?.expiresAfterTurn ?? 1;
	return draft;
}

// ---------------------------------------------------------------------------
// Action list editing
// ---------------------------------------------------------------------------

/** Appends a new effect (Deal 1) to the end of the Action list. */
export function addActionEffect(draft: CardDraft): void {
	draft.action.effects = [...draft.action.effects, newActionEffect()];
}

/** Appends a new Roll (d6, 4+, Deal 6) to the end of the Action list. */
export function addActionRoll(draft: CardDraft): void {
	draft.action.effects = [...draft.action.effects, newRoll()];
}

/** Removes the Action list item at `index`. */
export function removeActionEffect(draft: CardDraft, index: number): void {
	draft.action.effects = draft.action.effects.filter((_, i) => i !== index);
}

/** Moves the Action list item at `from` to position `to`; out-of-range moves do nothing. */
export function moveActionEffect(draft: CardDraft, from: number, to: number): void {
	const effects = [...draft.action.effects];
	if (from < 0 || from >= effects.length || to < 0 || to >= effects.length || from === to) return;
	const [item] = effects.splice(from, 1);
	effects.splice(to, 0, item!);
	draft.action.effects = effects;
}

/** What an Action list item can be switched to: a plain effect type, or a Roll. */
export type ActionItemType = EffectType | 'roll';

/** Whether the card has no Roll yet, so the Action list may offer one. */
export function canAddRoll(draft: CardDraft): boolean {
	return !draft.action.effects.some((item) => item.kind === 'roll');
}

/** The Action list menu for the item at `index`: every plain effect type, and Roll unless another item is already a Roll. */
export function actionItemTypeOptions(draft: CardDraft, index: number): ActionItemType[] {
	const otherRoll = draft.action.effects.some((item, i) => i !== index && item.kind === 'roll');
	return otherRoll ? [...ALL_EFFECT_TYPES] : [...ALL_EFFECT_TYPES, 'roll'];
}

/** Starting params for a newly picked effect type: 1 for numbers, empty for status and target. */
export function defaultParams(effectType: EffectType): Record<string, string | number> {
	return Object.fromEntries(PARAM_FIELDS[effectType].map((field) => [field, field === 'target' || field === 'status_type' ? '' : 1]));
}

/** Replaces the Action list item at `index` with a new Roll or a plain effect of `type` with starting params. */
export function setActionItemType(draft: CardDraft, index: number, type: ActionItemType): void {
	const item: ActionItemDraft = type === 'roll' ? newRoll() : { kind: 'effect', effectType: type, params: defaultParams(type) };
	draft.action.effects = draft.action.effects.map((current, i) => (i === index ? item : current));
}

/** Appends a Deal 1 to a Roll's success or failure branch. */
export function addBranchEffect(roll: RollDraft, branch: 'success' | 'failure'): void {
	roll[branch] = [...roll[branch], { effectType: 'attack', params: { damage: 1 } }];
}

/** Removes the item at `index` from a Roll's success or failure branch. */
export function removeBranchEffect(roll: RollDraft, branch: 'success' | 'failure', index: number): void {
	roll[branch] = roll[branch].filter((_, i) => i !== index);
}

/** The inline odds next to the Hit number, e.g. "hits on 4+ · 50%"; empty while the die or Hit number is invalid. */
export function rollOddsHint(sides: number, hitsOn: number): string {
	if (!isDieSides(sides) || !isValidHitsOn(sides, hitsOn)) return '';
	return `hits on ${hitsOn}+ · ${Math.round(hitChance(sides, hitsOn) * 100)}%`;
}

// ---------------------------------------------------------------------------
// Validation — editor form checks plus canonical contract checks
// ---------------------------------------------------------------------------

function costErrors(cost: number, prefix: string): FieldError[] {
	if (!Number.isInteger(cost)) return [{ field: `${prefix}.cost`, message: 'cost must be an integer' }];
	if (cost < 0) return [{ field: `${prefix}.cost`, message: 'cost must be non-negative' }];
	return [];
}

/** Editor form checks for one effect, pinned under `prefix` (e.g. `action.effects[1]`, `synergy.combo`). */
function effectErrors(effectType: EffectType, params: Record<string, string | number>, prefix: string): FieldError[] {
	if (!ALL_EFFECT_TYPES.includes(effectType)) {
		return [{ field: `${prefix}.effect_type`, message: `effect_type must be one of: ${ALL_EFFECT_TYPES.join(', ')}` }];
	}
	return validateEffectParams(effectType, paramsForType(effectType, params)).map((message) => {
		const param = message.match(/'(\w+)'/)?.[1];
		return { field: param ? `${prefix}.params.${param}` : prefix, message };
	});
}

/** Mirrors validateContent's Roll rules as field errors pinned under `prefix` (e.g. `action.effects[1]`). */
function rollErrors(roll: RollDraft, prefix: string): FieldError[] {
	const errors: FieldError[] = [];
	if (!isDieSides(roll.sides)) {
		errors.push({ field: `${prefix}.sides`, message: `Die size must be ${DIE_SIDES.slice(0, -1).map((s) => `d${s}`).join(', ')} or d${DIE_SIDES.at(-1)}` });
	} else if (!isValidHitsOn(roll.sides, roll.hitsOn)) {
		errors.push({ field: `${prefix}.hitsOn`, message: `Hit number must be between 2 and ${roll.sides}` });
	}
	if (roll.success.length === 0) errors.push({ field: `${prefix}.success`, message: 'A Roll needs at least one success effect' });
	roll.success.forEach((effect, j) => errors.push(...effectErrors(effect.effectType, effect.params, `${prefix}.success[${j}]`)));
	if (roll.failureEnabled) {
		if (roll.failure.length === 0) errors.push({ field: `${prefix}.failure`, message: 'Add a failure effect or untick the failure branch' });
		roll.failure.forEach((effect, j) => errors.push(...effectErrors(effect.effectType, effect.params, `${prefix}.failure[${j}]`)));
	}
	return errors;
}

function validateActionMode(mode: ActionModeDraft): FieldError[] {
	const errors = costErrors(mode.cost, 'action');
	let rolls = 0;
	mode.effects.forEach((item, i) => {
		const prefix = `action.effects[${i}]`;
		if (item.kind === 'effect') errors.push(...effectErrors(item.effectType, item.params, prefix));
		if (item.kind === 'roll') {
			if (++rolls > 1) errors.push({ field: prefix, message: 'A card may have only one Roll' });
			errors.push(...rollErrors(item, prefix));
		}
	});
	return errors;
}

/** Editor checks for a Synergy fallback or combo effect: a plain effect that isn't Lose HP. */
function synergyEffectErrors(effectType: EffectType, params: Record<string, string | number>, prefix: string): FieldError[] {
	if (!SYNERGY_EFFECT_TYPES.includes(effectType)) return [{ field: `${prefix}.effect_type`, message: NOT_A_SYNERGY_EFFECT }];
	return effectErrors(effectType, params, prefix);
}

function validateSynergyMode(draft: CardDraft): FieldError[] {
	const mode = draft.synergy;
	const errors = costErrors(mode.cost, 'synergy');
	if (draft.synergyFallbackEnabled && !mode.heldFallback) errors.push(...synergyEffectErrors(mode.effectType, mode.params, 'synergy'));
	if (mode.comboEnabled && !mode.heldCombo) errors.push(...synergyEffectErrors(mode.comboEffectType, mode.comboParams, 'synergy.combo'));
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
	if (draft.actionEnabled) errors.push(...validateActionMode(draft.action));
	if (draft.synergyEnabled) errors.push(...validateSynergyMode(draft));

	// Canonical contract checks (unsupported fields/effects, structural rules).
	errors.push(...draftToCanonicalCard(draft).errors);

	return errors;
}

export function errorsForField(errors: FieldError[], field: string): string[] {
	return errors.filter((e) => e.field === field).map((e) => e.message);
}
