/**
 * Battle screen view-model (battle-screen-view-model epic). Computes, as
 * plain data derived from the authoritative `BattleView`, everything the
 * battle screen's rendering layer draws — so that state is testable without
 * a DOM or canvas, and a DOM or Konva renderer only maps data onto nodes.
 *
 * Pure: no DOM, no Konva, no rules resolver. Screen-local UI state (the
 * animation lock, targeting mode) stays with the renderer.
 */
import type { BattleView } from '../session/battle-session.js';

export interface TurnState {
	turnNumber: number;
	/** Display name of the active combatant, or 'unknown' when absent. */
	activeName: string;
	/** Whether the active combatant is this seat. */
	isOwnTurn: boolean;
	/** Remaining turn time rounded up to whole seconds; null when untimed. */
	secondsRemaining: number | null;
	/** The turn header line exactly as the screen shows it. */
	headerText: string;
	/** This seat's MAIN-phase turn of a battle that is not over. */
	canEndTurn: boolean;
}

export interface BattleViewModelInput {
	view: BattleView;
	turnMsRemaining: number | null;
	seat: number;
}

export interface BattleViewModel {
	turn: TurnState;
}

/** The whole screen's view-model for one authoritative commit. */
export function computeBattleViewModel(input: BattleViewModelInput): BattleViewModel {
	return {
		turn: computeTurnState(input.view, input.seat, input.turnMsRemaining)
	};
}

export function computeTurnState(view: BattleView, seat: number, turnMsRemaining: number | null): TurnState {
	const activeName = view.combatants[view.activeIndex]?.name ?? 'unknown';
	const secondsRemaining = turnMsRemaining !== null ? Math.ceil(turnMsRemaining / 1000) : null;
	const isOwnTurn = view.activeIndex === seat;
	return {
		turnNumber: view.turnNumber,
		activeName,
		isOwnTurn,
		secondsRemaining,
		headerText: `Turn ${view.turnNumber} — ${activeName}'s turn`
			+ (secondsRemaining !== null ? ` (${secondsRemaining}s left)` : ''),
		canEndTurn: isOwnTurn && view.phase === 'MAIN' && view.winnerTeam === null
	};
}
