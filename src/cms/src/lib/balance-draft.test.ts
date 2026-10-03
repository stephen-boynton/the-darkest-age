import { describe, expect, it } from 'vitest';
import { BALANCE_PRESETS } from '../../../sim/presets';
import { draftToRequest, gamesInDraft, requestToDraft, validateBalanceDraft, type BalanceDraft } from './balance-draft';

describe('balance draft', () => {
	it.each(Object.keys(BALANCE_PRESETS))('round-trips the %s preset', (name) => {
		const preset = BALANCE_PRESETS[name]!;
		const draft = requestToDraft(preset);
		expect(draft.bothProfiles).toBe(true);
		expect(draftToRequest(draft)).toStrictEqual(preset);
	});

	const coop: BalanceDraft = {
		name: 'coop 2v3',
		teams: [
			[{ classId: 'warden', aiProfile: 'planner' }, { classId: 'pyrotechnik', deckId: 'pyro_alt', aiProfile: 'rules' }],
			[{ classId: 'spider_queen', aiProfile: 'rules' }, { classId: 'baby_spider', aiProfile: 'rules' }, { classId: 'baby_spider', aiProfile: 'planner' }],
		],
		bothProfiles: true,
		seedsFrom: 10,
		seedCount: 20,
		turnCap: 40,
		comboScope: 'any',
	};

	it('runs a both-profiles draft as one matchup per profile, every seat on that profile', () => {
		const request = draftToRequest(coop);
		expect(request.matchups.map((m) => m.name)).toEqual(['coop 2v3 (rules)', 'coop 2v3 (planner)']);
		expect(request.matchups[1]!.seats).toStrictEqual([
			{ team: 0, classId: 'warden', aiProfile: 'planner' },
			{ team: 0, classId: 'pyrotechnik', deckId: 'pyro_alt', aiProfile: 'planner' },
			{ team: 1, classId: 'spider_queen', aiProfile: 'planner' },
			{ team: 1, classId: 'baby_spider', aiProfile: 'planner' },
			{ team: 1, classId: 'baby_spider', aiProfile: 'planner' },
		]);
		expect(request.matchups.every((m) => m.comboScope === 'any')).toBe(true);
		expect(request.seeds).toEqual({ from: 10, count: 20 });
		expect(request.turnCap).toBe(40);
		expect(gamesInDraft(coop)).toBe(80);
	});

	it('runs a single-profile draft as one matchup keeping each seat\'s profile, and reads it back', () => {
		const draft: BalanceDraft = { ...coop, bothProfiles: false };
		const request = draftToRequest(draft);
		expect(request.matchups.map((m) => m.name)).toEqual(['coop 2v3']);
		expect(request.matchups[0]!.seats.map((s) => s.aiProfile)).toEqual(['planner', 'rules', 'rules', 'rules', 'planner']);
		expect(gamesInDraft(draft)).toBe(40);
		expect(requestToDraft(request)).toStrictEqual(draft);
	});

	const known = { classIds: ['warden', 'pyrotechnik', 'spider_queen', 'baby_spider'], deckIds: ['pyro_alt'] };

	it('accepts a complete draft', () => {
		expect(validateBalanceDraft(coop, known)).toEqual([]);
	});

	it('reports each bad field against its own path', () => {
		const draft: BalanceDraft = {
			...coop,
			name: ' ',
			bothProfiles: false,
			teams: [[{ classId: 'lich', deckId: 'nope', aiProfile: 'genius' as never }], []],
			seedsFrom: -1,
			seedCount: 0,
			turnCap: 1.5,
		};
		expect(validateBalanceDraft(draft, known).map((e) => e.field).sort()).toEqual([
			'name', 'seedCount', 'seedsFrom', 'teams.0.0.aiProfile', 'teams.0.0.classId', 'teams.0.0.deckId', 'teams.1', 'turnCap',
		]);
	});

	it('carries an opening onto every matchup and reads it back, single or both profiles', () => {
		for (const bothProfiles of [true, false]) {
			const draft: BalanceDraft = { ...coop, bothProfiles, opening: { kind: 'surprise', team: 1 } };
			const request = draftToRequest(draft);
			expect(request.matchups.every((m) => JSON.stringify(m.opening) === JSON.stringify({ kind: 'surprise', team: 1 }))).toBe(true);
			const read = requestToDraft(request);
			expect(read.bothProfiles).toBe(bothProfiles);
			expect(read.opening).toStrictEqual({ kind: 'surprise', team: 1 });
			if (!bothProfiles) expect(read).toStrictEqual(draft);
		}
		expect(draftToRequest(coop).matchups.every((m) => !('opening' in m))).toBe(true);
	});

	it('pairs both profiles only when their openings match', () => {
		const request = draftToRequest({ ...coop, opening: { kind: 'teamFirst', team: 0 } });
		request.matchups[1]!.opening = { kind: 'teamFirst', team: 1 };
		expect(requestToDraft(request).bothProfiles).toBe(false);
	});

	it('reports an opening team other than 0 or 1 under opening', () => {
		expect(validateBalanceDraft({ ...coop, opening: { kind: 'surprise', team: 2 } }, known).map((e) => e.field)).toEqual(['opening']);
		expect(validateBalanceDraft({ ...coop, opening: { kind: 'teamFirst', team: 1 } }, known)).toEqual([]);
	});

	it('ignores per-seat profiles while running under both', () => {
		const draft: BalanceDraft = { ...coop, teams: [[{ classId: 'warden', aiProfile: 'genius' as never }], coop.teams[1]] };
		expect(validateBalanceDraft(draft, known)).toEqual([]);
	});
});
