/**
 * Battle screen presentation (ticket 06). The full-window canvas surface is
 * composed from server-provided authoritative views only: a turn header,
 * enemy and ally panels, the center play area, the synergy strip, the hand,
 * and an end-turn control. The turn header, combatant panels, center play
 * area, synergy strip, and hand draw on the injected `BattleStage` (Konva in
 * the browser); the rest are DOM overlays
 * until they move onto the stage too. Effect summaries and expiry turns are
 * read from the shared canonical content catalog for rendering only.
 *
 * Presentation only: no rules resolver, no session, no battle simulation.
 * Every player intent leaves through one injected callback, and the document
 * is injected so component tests run headless under node:test with jsdom.
 * Input is ignored while the event-batch animator holds the presentation
 * lock; event playback drives the event log, floating damage numbers, and
 * the center play area's last played cards.
 */
import type { BattleView } from '../session/battle-session.js';
import type { CardDefinition, CardRow, Intent, ValidAction } from '../rules/types.js';
import type { PlayedEvent } from './event-batch-animator.js';
import { chooseTarget, computeBattleViewModel, computeCenterPlaySlots, computeHandCards, computeTurnState, computeVisualEffects, NO_HAND_INTERACTION, NO_LAST_PLAYED_CARDS, NOT_TARGETING, recordLastPlayedCard, selectCardToPlay, setHoveredCard, setSelectedCard, type BattleViewModel, type CenterPlaySlot, type CombatantPanel, type FloatEffect, type HandCardState, type HandInteraction, type HandRowState, type SynergySlotState, type TargetingState, type TargetingTransition, type TurnState } from './battle-view-model.js';

/**
 * The canvas side of the screen: draws view-model data and reports clicks.
 * The screen owns every state decision; the stage only maps data onto nodes.
 */
export interface BattleStage {
	renderTurn(turn: TurnState): void;
	/** Redraws every panel from scratch, dropping any floats shown on them. */
	renderPanels(panels: readonly CombatantPanel[]): void;
	/** Shows a float on its target panel until the next `renderPanels`. */
	showFloat(float: FloatEffect): void;
	/** Redraws the synergy strip from scratch, one slot per entry. */
	renderSynergyStrip(slots: readonly SynergySlotState[]): void;
	/** Redraws the center play area from scratch, one slot per entry. */
	renderCenterPlay(slots: readonly CenterPlaySlot[]): void;
	/**
	 * Redraws the hand from scratch, in hand order. Unplayable rows draw
	 * disabled; `inputBlocked` draws every row disabled.
	 */
	renderHand(hand: readonly HandCardState[], inputBlocked: boolean): void;
	/**
	 * Sets the one handler for stage clicks outside the hand: the combatant
	 * panel hit, or null for anywhere else.
	 */
	onClick(handler: (combatantIndex: number | null) => void): void;
	/** Sets the handlers for hand input: row clicks and pointer movement over cards. */
	onHandInput(handlers: HandInput): void;
}

/** Hand input the stage reports, keyed by hand card index. */
export interface HandInput {
	/** A row control was clicked, whether or not it is drawn enabled. */
	play(cardIndex: number, row: CardRow): void;
	enter(cardIndex: number): void;
	leave(cardIndex: number): void;
}

/** Hand input that ignores everything, until the screen sets its handlers. */
export const NO_HAND_INPUT: HandInput = Object.freeze({ play: () => {}, enter: () => {}, leave: () => {} });

export interface BattleScreenOptions {
	doc: Document;
	/** Where the canvas regions draw. */
	stage: BattleStage;
	/** Shared canonical content, used for card names, costs, and summaries. */
	cards: ReadonlyMap<string, CardDefinition>;
	/** The single exit for player intents; ignored while animation-locked. */
	onIntent: (intent: Intent) => void;
}

export interface BattleScreen {
	/** The screen's top-level element; the host appends it to the page. */
	root: HTMLElement;
	/** Commits one authoritative update after the animator finished its batch. */
	commit(view: BattleView, validActions: readonly ValidAction[], turnMsRemaining: number | null, seat: number): void;
	/** Renders one playing event: log line plus floating damage/effect numbers. */
	showEvent(played: PlayedEvent): void;
	/** Ticks the header's remaining turn time between commits (presentation only). */
	updateTurnTime(msRemaining: number | null): void;
	/** Toggles the animation lock; locked means every input is ignored. */
	setLocked(locked: boolean): void;
	isTargeting(): boolean;
	/** Leaves targeting mode without submitting anything. */
	cancelTargeting(): void;
}

export function createBattleScreen(options: BattleScreenOptions): BattleScreen {
	const { doc, stage, cards, onIntent } = options;

	const root = doc.createElement('div');
	root.id = 'battle-screen';

	// --- static structure ---

	const endTurn = doc.createElement('button');
	endTurn.type = 'button';
	endTurn.dataset.role = 'end-turn';
	endTurn.textContent = 'End Turn';
	endTurn.disabled = true;
	root.append(endTurn);

	const eventLog = doc.createElement('ol');
	eventLog.id = 'event-log';
	eventLog.dataset.role = 'event-log';
	root.append(eventLog);

	// --- mutable screen state ---

	let locked = false;
	let seat = 0;
	let targeting: TargetingState = NOT_TARGETING;
	let lastPlayedCards = NO_LAST_PLAYED_CARDS;
	let handInteraction: HandInteraction = NO_HAND_INTERACTION;

	/** Hand rows and end turn take no input while locked or targeting. */
	function inputBlocked(): boolean {
		return locked || targeting.isTargeting;
	}

	/** Redraws every interactive control, disabled while blocked or not actionable. */
	function refreshControls(): void {
		endTurn.disabled = inputBlocked() || !current?.model.turn.canEndTurn;
		renderHand();
	}

	let current: {
		view: BattleView;
		validActions: readonly ValidAction[];
		model: BattleViewModel;
	} | null = null;

	function handRow(cardIndex: number, row: CardRow): HandRowState | undefined {
		return current?.model.hand[cardIndex]?.rows[row];
	}

	/**
	 * Applies a hover/selection transition and re-derives the hand's flags.
	 * Returns whether anything changed.
	 */
	function updateHandInteraction(next: HandInteraction): boolean {
		if (next.hoveredIndex === handInteraction.hoveredIndex && next.selectedIndex === handInteraction.selectedIndex) return false;
		handInteraction = next;
		if (current) current.model.hand = computeHandCards({ view: current.view, seat, validActions: current.validActions, cards, interaction: handInteraction });
		return true;
	}

	// --- commit (authoritative view projection) ---

	function commit(view: BattleView, validActions: readonly ValidAction[], turnMsRemaining: number | null, seatIndex: number): void {
		seat = seatIndex;
		// A new hand invalidates hover and selection indices.
		handInteraction = NO_HAND_INTERACTION;
		const model = computeBattleViewModel({ view, turnMsRemaining, seat, lastPlayedCards, cards, validActions, handInteraction });
		current = { view, validActions, model };
		targeting = NOT_TARGETING;
		renderTargetingHint();

		stage.renderTurn(model.turn);
		stage.renderCenterPlay(model.centerPlay);
		stage.renderSynergyStrip(model.synergySlots);
		stage.renderPanels(model.panels);
		renderTurnEndState(view);
		refreshControls();
	}

	/** Battle-over projection: when the battle ended, only the outcome shows. */
	function renderTurnEndState(view: BattleView): void {
		const existing = root.querySelector('[data-role="battle-over"]');
		if (view.winnerTeam === null) {
			existing?.remove();
			return;
		}
		if (existing) return;
		const note = doc.createElement('p');
		note.dataset.role = 'battle-over';
		note.textContent = view.winnerTeam === -1 ? 'Battle over — mutual defeat' : `Battle over — team ${view.winnerTeam} wins`;
		root.append(note);
	}

	// --- hand ---

	function renderHand(): void {
		stage.renderHand(current?.model.hand ?? [], inputBlocked());
	}

	/** Redraws only on a real change: a redraw re-fires pointer enter on the new nodes. */
	function hoverCard(cardIndex: number | null): void {
		if (updateHandInteraction(setHoveredCard(handInteraction, cardIndex))) renderHand();
	}

	// --- targeting and intent submission ---

	function selectCard(cardIndex: number, row: CardRow): void {
		if (inputBlocked() || !handRow(cardIndex, row)?.playable || !current) return;
		applyTargeting(selectCardToPlay(current.validActions, cardIndex, row));
	}

	/**
	 * Adopts a targeting transition: the selected hand card follows the pending
	 * play and the hint follows targeting. A resulting intent is submitted with
	 * the controls left as they are until the next commit; otherwise the
	 * controls follow targeting.
	 */
	function applyTargeting({ state, intent }: TargetingTransition): void {
		targeting = state;
		updateHandInteraction(setSelectedCard(handInteraction, state.isTargeting ? state.cardIndex : null));
		renderTargetingHint();
		if (intent) submit(intent);
		else refreshControls();
	}

	function renderTargetingHint(): void {
		const existing = root.querySelector('[data-role="targeting-hint"]');
		if (!targeting.isTargeting) {
			existing?.remove();
			return;
		}
		if (existing) return;
		const hint = doc.createElement('p');
		hint.dataset.role = 'targeting-hint';
		hint.textContent = 'Choose a target (tap elsewhere to cancel)';
		root.append(hint);
	}

	function cancelTargeting(): void {
		if (targeting.isTargeting) applyTargeting({ state: NOT_TARGETING, intent: null });
	}

	function submit(intent: Intent): void {
		if (locked) return;
		onIntent(intent);
	}

	// --- event feedback ---

	function showEvent(played: PlayedEvent): void {
		const previous = lastPlayedCards;
		lastPlayedCards = recordLastPlayedCard(lastPlayedCards, played);
		// A played card shows in the center as it plays, not only on the next
		// commit; any other event returns the history unchanged, same reference.
		const cardWasPlayed = lastPlayedCards !== previous;
		if (cardWasPlayed && current) {
			current.model.lastPlayedCards = lastPlayedCards;
			current.model.centerPlay = computeCenterPlaySlots(current.view, lastPlayedCards, cards);
			stage.renderCenterPlay(current.model.centerPlay);
		}
		for (const effect of computeVisualEffects(played, current?.model.panels ?? [])) {
			if (effect.kind === 'log') {
				const item = doc.createElement('li');
				item.textContent = effect.text;
				eventLog.append(item);
				while (eventLog.children.length > 50) eventLog.firstChild?.remove();
			} else {
				stage.showFloat(effect);
			}
		}
	}

	function updateTurnTime(msRemaining: number | null): void {
		if (!current) return;
		current.model.turn = computeTurnState(current.view, seat, msRemaining);
		stage.renderTurn(current.model.turn);
	}

	// --- locking and wiring ---

	function setLocked(next: boolean): void {
		locked = next;
		if (locked) cancelTargeting();
		refreshControls();
	}

	// While targeting, clicking a combatant panel on the stage chooses it (a
	// non-target cancels) and clicking anywhere else but the hand cancels; the
	// stage reports hand clicks only as hand input.
	stage.onClick(combatantIndex => {
		if (!targeting.isTargeting) return;
		applyTargeting(combatantIndex === null ? { state: NOT_TARGETING, intent: null } : chooseTarget(targeting, combatantIndex));
	});
	root.addEventListener('click', cancelTargeting);
	stage.onHandInput({
		play: selectCard,
		enter: cardIndex => hoverCard(cardIndex),
		leave: cardIndex => {
			if (handInteraction.hoveredIndex === cardIndex) hoverCard(null);
		}
	});

	endTurn.addEventListener('click', () => submit({ kind: 'END_TURN' }));

	return { root, commit, showEvent, updateTurnTime, setLocked, isTargeting: () => targeting.isTargeting, cancelTargeting };
}
