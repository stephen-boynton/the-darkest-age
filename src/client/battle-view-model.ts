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

/**
 * Where a combatant's panel sits: the enemy row across the top, or the
 * own-status + ally cluster above the hand. Slots count left-to-right within
 * the region in seat order, living combatants only.
 */
export type PanelRegionKind = 'enemy-row' | 'own-cluster';

export interface PanelRegion {
	kind: PanelRegionKind;
	slot: number;
}

export interface PanelStatus {
	name: string;
	amount: number;
}

export interface CombatantPanel {
	/** Seat index into `BattleView.combatants`; targeting and floats key off it. */
	index: number;
	id: string;
	name: string;
	/** Whether this combatant is this seat. */
	isOwn: boolean;
	hp: number;
	maxHp: number;
	block: number;
	energy: number;
	maxEnergy: number;
	statuses: PanelStatus[];
	deckCount: number;
	discardCount: number;
	region: PanelRegion;
}

export interface BattleViewModelInput {
	view: BattleView;
	turnMsRemaining: number | null;
	seat: number;
}

export interface BattleViewModel {
	turn: TurnState;
	/** One panel per living combatant, in seat order. */
	panels: CombatantPanel[];
}

/** The whole screen's view-model for one authoritative commit. */
export function computeBattleViewModel(input: BattleViewModelInput): BattleViewModel {
	return {
		turn: computeTurnState(input.view, input.seat, input.turnMsRemaining),
		panels: computeCombatantPanels(input.view, input.seat)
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

/**
 * Panel data for every living combatant, split by team: the seat's own team
 * (itself plus any coop ally) goes to the own-status cluster, everyone else to
 * the enemy row. A seat with no combatant has no team, so all are enemies.
 */
export function computeCombatantPanels(view: BattleView, seat: number): CombatantPanel[] {
	const ownTeam = view.combatants[seat]?.team ?? -1;
	const nextSlot: Record<PanelRegionKind, number> = { 'enemy-row': 0, 'own-cluster': 0 };
	const panels: CombatantPanel[] = [];
	view.combatants.forEach((combatant, index) => {
		if (!combatant.alive) return;
		const kind: PanelRegionKind = combatant.team === ownTeam ? 'own-cluster' : 'enemy-row';
		panels.push({
			index,
			id: combatant.id,
			name: combatant.name,
			isOwn: index === seat,
			hp: combatant.hp,
			maxHp: combatant.maxHp,
			block: combatant.block,
			energy: combatant.energy,
			maxEnergy: combatant.maxEnergy,
			statuses: Object.entries(combatant.statuses).map(([name, value]) => ({ name, amount: value.amount })),
			deckCount: combatant.deckCount,
			discardCount: combatant.discard.length,
			region: { kind, slot: nextSlot[kind]++ }
		});
	});
	return panels;
}
