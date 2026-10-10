import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, validateSettings } from '../../../content/settings';
import { draftToSettings, settingsToDraft, validateSettingsDraft } from './settings-draft';

describe('settings draft', () => {
	it('round-trips the defaults with no errors', () => {
		const draft = settingsToDraft(DEFAULT_SETTINGS);
		expect(validateSettingsDraft(draft)).toEqual([]);
		expect(validateSettings(draftToSettings(draft))).toEqual(DEFAULT_SETTINGS);
	});

	it('reports each bad field against its own name', () => {
		const draft = settingsToDraft(DEFAULT_SETTINGS);
		draft.turnMs = '100';
		draft.eventMs = '';
		draft.aiThinkMs = '1.5';
		draft.initiativeDie = '7';
		draft.nodeBudget = 'lots';
		draft.weights.ownHp = '-1';
		const fields = validateSettingsDraft(draft).map((e) => e.field).sort();
		expect(fields).toEqual(['aiThinkMs', 'eventMs', 'initiativeDie', 'nodeBudget', 'turnMs', 'weights.ownHp']);
	});

	it('round-trips the Vulnerable percentage and rejects one outside 1 to 100 or fractional', () => {
		const draft = settingsToDraft({ ...DEFAULT_SETTINGS, vulnerablePercentPerStack: 40 });
		expect(draft.vulnerablePercentPerStack).toBe('40');
		expect(validateSettings(draftToSettings(draft)).vulnerablePercentPerStack).toBe(40);
		for (const text of ['0', '101', '12.5', '']) {
			draft.vulnerablePercentPerStack = text;
			expect(validateSettingsDraft(draft)).toEqual([{ field: 'vulnerablePercentPerStack', message: 'An integer from 1 to 100' }]);
		}
	});

	it('accepts fractional weights and a zero think delay', () => {
		const draft = settingsToDraft(DEFAULT_SETTINGS);
		draft.weights.blockStanding = '0.25';
		draft.aiThinkMs = '0';
		expect(validateSettingsDraft(draft)).toEqual([]);
	});
});
