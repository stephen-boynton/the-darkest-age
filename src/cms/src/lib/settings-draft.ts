// Settings form state: every number is typed as text and never clamped, so
// the validator can say what is wrong with what was typed. The ranges and the
// die list come from the game's own settings rules (src/content/settings.ts).
import { DIE_SIDES } from '../../../rules/roll.js';
import { SCORING_WEIGHT_KEYS, SETTING_RANGES, validateSettings, type NumericSettingSpec, type Settings } from '../../../content/settings.js';
import type { ScoringWeights } from '../../../rules/ai-profiles.js';
import type { FieldError } from './types';

export type ScalarSettingField = 'turnMs' | 'eventMs' | 'dieRolledMs' | 'aiThinkMs' | 'initiativeDie' | 'vulnerablePercentPerStack' | 'nodeBudget';

export interface SettingsDraft {
	turnMs: string;
	eventMs: string;
	dieRolledMs: string;
	aiThinkMs: string;
	initiativeDie: string;
	vulnerablePercentPerStack: string;
	nodeBudget: string;
	weights: Record<keyof ScoringWeights, string>;
}

export function settingsToDraft(settings: Settings): SettingsDraft {
	const weights = {} as Record<keyof ScoringWeights, string>;
	for (const key of SCORING_WEIGHT_KEYS) weights[key] = String(settings.planner.weights[key]);
	return {
		turnMs: String(settings.turnMs),
		eventMs: String(settings.eventMs),
		dieRolledMs: String(settings.dieRolledMs),
		aiThinkMs: String(settings.aiThinkMs),
		initiativeDie: String(settings.initiativeDie),
		vulnerablePercentPerStack: String(settings.vulnerablePercentPerStack),
		nodeBudget: String(settings.planner.nodeBudget),
		weights
	};
}

/** The text as a number; an empty or non-numeric text is NaN, which the validator rejects. */
const parse = (text: string): number => (text.trim() === '' ? Number.NaN : Number(text));

/** The document a draft saves: numbers parsed, nothing clamped. */
export function draftToSettings(draft: SettingsDraft): unknown {
	const weights: Record<string, number> = {};
	for (const key of SCORING_WEIGHT_KEYS) weights[key] = parse(draft.weights[key]);
	return {
		turnMs: parse(draft.turnMs),
		eventMs: parse(draft.eventMs),
		dieRolledMs: parse(draft.dieRolledMs),
		aiThinkMs: parse(draft.aiThinkMs),
		initiativeDie: parse(draft.initiativeDie),
		vulnerablePercentPerStack: parse(draft.vulnerablePercentPerStack),
		planner: { nodeBudget: parse(draft.nodeBudget), weights }
	};
}

function rangeError(field: string, text: string, range: NumericSettingSpec): FieldError | null {
	const value = parse(text);
	const ok = Number.isFinite(value) && (!range.integer || Number.isInteger(value)) && value >= range.min && value <= range.max;
	return ok ? null : { field, message: `${range.integer ? 'An integer' : 'A number'} from ${range.min} to ${range.max}` };
}

/** Per-field problems with a draft; empty exactly when the game's own validator accepts what it saves. */
export function validateSettingsDraft(draft: SettingsDraft): FieldError[] {
	const errors: FieldError[] = [];
	const push = (error: FieldError | null): void => { if (error) errors.push(error); };
	push(rangeError('turnMs', draft.turnMs, SETTING_RANGES.turnMs));
	push(rangeError('eventMs', draft.eventMs, SETTING_RANGES.eventMs));
	push(rangeError('dieRolledMs', draft.dieRolledMs, SETTING_RANGES.dieRolledMs));
	push(rangeError('aiThinkMs', draft.aiThinkMs, SETTING_RANGES.aiThinkMs));
	push(rangeError('vulnerablePercentPerStack', draft.vulnerablePercentPerStack, SETTING_RANGES.vulnerablePercentPerStack));
	push(rangeError('nodeBudget', draft.nodeBudget, SETTING_RANGES.nodeBudget));
	if (!(DIE_SIDES as readonly number[]).includes(parse(draft.initiativeDie))) errors.push({ field: 'initiativeDie', message: `One of ${DIE_SIDES.join(', ')}` });
	for (const key of SCORING_WEIGHT_KEYS) push(rangeError(`weights.${key}`, draft.weights[key], SETTING_RANGES.weight));
	if (errors.length === 0) {
		// Belt and braces: the per-field checks must never pass what the game's validator rejects.
		try { validateSettings(draftToSettings(draft)); } catch (e) { errors.push({ field: 'settings', message: (e as Error).message }); }
	}
	return errors;
}
