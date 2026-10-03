// Balance Lab form model: one matchup of two teams, edited as a draft and
// flattened into the BalanceRequest the balance CLI runs (src/sim/balance.ts).
import { gamesInRequest, type BalanceMatchup, type BalanceRequest, type BalanceSeat } from '../../../sim/balance.js';
import type { AiProfileId, BattleOpening, ComboScope } from '../../../rules/types.js';
import { isAiProfileId } from '../../../rules/ai-profiles.js';
import type { FieldError } from './types.js';

export interface BalanceDraftSeat {
	classId: string;
	/** Absent: the class's default deck. */
	deckId?: string;
	/** Ignored while the draft runs under both profiles. */
	aiProfile: AiProfileId;
}

export interface BalanceDraft {
	/** The matchup's name; under both profiles each matchup gets ` (rules)` / ` (planner)` appended. */
	name: string;
	teams: [BalanceDraftSeat[], BalanceDraftSeat[]];
	/** Run the same seats once under each AI profile, as the presets do. */
	bothProfiles: boolean;
	seedsFrom: number;
	seedCount: number;
	turnCap: number;
	/** Absent: the settings' combo scope. */
	comboScope?: ComboScope;
	/** How round 1 is ordered; absent: a plain initiative roll. */
	opening?: BattleOpening;
}

/** The profiles a both-profiles draft runs under, in the presets' order and naming (`underBothProfiles`). */
const BOTH_PROFILES: readonly AiProfileId[] = ['rules', 'planner'];

export function emptyBalanceDraft(): BalanceDraft {
	return { name: '', teams: [[], []], bothProfiles: false, seedsFrom: 0, seedCount: 100, turnCap: 60 };
}

/** Each seed plays twice (the second time with the teams' seats swapped), once per matchup. */
export function gamesInDraft(draft: BalanceDraft): number {
	return gamesInRequest(draftToRequest(draft));
}

export function draftToRequest(draft: BalanceDraft): BalanceRequest {
	const seats = (aiProfile?: AiProfileId): BalanceSeat[] =>
		draft.teams.flatMap((team, index) => team.map((seat) => ({
			team: index,
			classId: seat.classId,
			...(seat.deckId === undefined ? {} : { deckId: seat.deckId }),
			aiProfile: aiProfile ?? seat.aiProfile,
		})));
	const matchup = (name: string, aiProfile?: AiProfileId): BalanceMatchup => ({
		name,
		seats: seats(aiProfile),
		...(draft.comboScope === undefined ? {} : { comboScope: draft.comboScope }),
		...(draft.opening === undefined ? {} : { opening: { ...draft.opening } }),
	});
	return {
		matchups: draft.bothProfiles
			? BOTH_PROFILES.map((profile) => matchup(`${draft.name} (${profile})`, profile))
			: [matchup(draft.name)],
		seeds: { from: draft.seedsFrom, count: draft.seedCount },
		turnCap: draft.turnCap,
	};
}

/**
 * The draft a request was made from: a preset to load, or a past report to re-run. A rules/planner pair of the
 * same seats reads back as one both-profiles draft; otherwise the draft holds the first matchup only.
 */
export function requestToDraft(request: BalanceRequest): BalanceDraft {
	const first = request.matchups[0];
	if (!first) throw new Error('The request has no matchups');
	const pairName = bothProfilesName(request.matchups);
	const teamIds = [...new Set(first.seats.map((seat) => seat.team))].sort((a, b) => a - b);
	const team = (index: number): BalanceDraftSeat[] =>
		first.seats.filter((seat) => seat.team === teamIds[index]).map((seat) => ({
			classId: seat.classId,
			...(seat.deckId === undefined ? {} : { deckId: seat.deckId }),
			aiProfile: seat.aiProfile as AiProfileId,
		}));
	return {
		name: pairName ?? first.name,
		teams: [team(0), team(1)],
		bothProfiles: pairName !== undefined,
		seedsFrom: request.seeds.from,
		seedCount: request.seeds.count,
		turnCap: request.turnCap,
		...(first.comboScope === undefined ? {} : { comboScope: first.comboScope }),
		...(first.opening === undefined ? {} : { opening: { ...first.opening } }),
	};
}

/** Field errors, keyed `name`, `teams.<team>`, `teams.<team>.<seat>.<field>`, `opening`, `seedsFrom`, `seedCount`, `turnCap`. */
export function validateBalanceDraft(draft: BalanceDraft, known: { classIds: readonly string[]; deckIds: readonly string[] }): FieldError[] {
	const errors: FieldError[] = [];
	if (draft.name.trim() === '') errors.push({ field: 'name', message: 'Name the matchup' });
	draft.teams.forEach((team, t) => {
		if (team.length === 0) errors.push({ field: `teams.${t}`, message: `Team ${t} needs at least one seat` });
		team.forEach((seat, s) => {
			const at = `teams.${t}.${s}`;
			if (!known.classIds.includes(seat.classId)) errors.push({ field: `${at}.classId`, message: `Unknown class: ${seat.classId || '(none)'}` });
			if (seat.deckId !== undefined && !known.deckIds.includes(seat.deckId)) errors.push({ field: `${at}.deckId`, message: `Unknown deck: ${seat.deckId}` });
			if (!draft.bothProfiles && !isAiProfileId(seat.aiProfile)) errors.push({ field: `${at}.aiProfile`, message: `Unknown AI profile: ${seat.aiProfile}` });
		});
	});
	if (draft.opening !== undefined && draft.opening.kind !== 'initiative' && draft.opening.team !== 0 && draft.opening.team !== 1) {
		errors.push({ field: 'opening', message: 'The opening team must be team 0 or team 1' });
	}
	if (!Number.isInteger(draft.seedsFrom) || draft.seedsFrom < 0) errors.push({ field: 'seedsFrom', message: 'Seed start must be a whole number, 0 or more' });
	if (!Number.isInteger(draft.seedCount) || draft.seedCount < 1) errors.push({ field: 'seedCount', message: 'Seeds must be a whole number, 1 or more' });
	if (!Number.isInteger(draft.turnCap) || draft.turnCap < 1) errors.push({ field: 'turnCap', message: 'Turn cap must be a whole number, 1 or more' });
	return errors;
}

/** The shared base name when the matchups are the same seats under each profile, as `draftToRequest` writes them. */
function bothProfilesName(matchups: readonly BalanceMatchup[]): string | undefined {
	if (matchups.length !== BOTH_PROFILES.length) return undefined;
	const suffix = ` (${BOTH_PROFILES[0]})`;
	if (!matchups[0]!.name.endsWith(suffix)) return undefined;
	const name = matchups[0]!.name.slice(0, -suffix.length);
	const withoutProfile = (matchup: BalanceMatchup) =>
		JSON.stringify({ seats: matchup.seats.map((seat) => ({ team: seat.team, classId: seat.classId, deckId: seat.deckId })), comboScope: matchup.comboScope, opening: matchup.opening });
	const paired = matchups.every((matchup, index) =>
		matchup.name === `${name} (${BOTH_PROFILES[index]})`
		&& matchup.seats.every((seat) => seat.aiProfile === BOTH_PROFILES[index])
		&& withoutProfile(matchup) === withoutProfile(matchups[0]!));
	return paired ? name : undefined;
}
