/**
 * Battle screen presentation (ticket 06). The full-window canvas surface is
 * composed from server-provided authoritative views only: a turn header,
 * enemy and ally panels, the center play area, the combo strip, the hand,
 * the chrome (end-turn control, event log, battle-over note), and the aim
 * line while targeting or dragging, all drawn on the injected `BattleStage`
 * (Konva in the browser).
 * Effect summaries and expiry turns are read from the shared canonical
 * content catalog for rendering only.
 *
 * Presentation only: no rules resolver, no session, no battle simulation.
 * Every player intent leaves through one injected callback, and the stage is
 * injected so component tests run headless under node:test with a fake.
 * Input is ignored while the event-batch animator holds the presentation
 * lock; event playback drives the event log, floating damage numbers, the
 * HP and block of hit panels, the center play area's last played cards, and
 * the turn tracker (a new round's order, who is acting, who died).
 */
import type { BattleView } from '../session/battle-session.js';
import type { CardDefinition, CardRow, Intent, ValidAction } from '../rules/types.js';
import type { PlayedEvent } from './event-batch-animator.js';
import type { CanonicalClass } from '../content/classes.js';
import { applyPlayedEventToPanels, applyPlayedEventToTurnOrder, chooseTarget, computeBattleViewModel, computeCenterPlaySlots, computeHandCards, computeTurnState, computeTurnTracker, computeVisualEffects, NO_HAND_INTERACTION, NO_LAST_PLAYED_CARDS, NO_LAST_ROLLS, NOT_TARGETING, recordLastPlayedCard, recordLastRoll, resolveCardDrop, sameDropTarget, selectCardToPlay, setHoveredCard, setSelectedCard, snapAimTarget, startCardDrag, validDropTargets, type BattleViewModel, type CenterPlaySlot, type CombatantPanel, type DropTarget, type FloatEffect, type HandCardState, type HandInteraction, type HandRowState, type ComboSlotState, type TargetingState, type TargetingTransition, type TurnOrderView, type TurnState, type TurnTracker } from './battle-view-model.js';

/**
 * The canvas side of the screen: draws view-model data and reports clicks.
 * The screen owns every state decision; the stage only maps data onto nodes.
 */
export interface BattleStage {
	renderTurn(turn: TurnState): void;
	/** Redraws the turn tracker from scratch: its caption, then one row per entry in order. */
	renderTurnTracker(tracker: TurnTracker): void;
	/** Redraws every panel from scratch, dropping any floats shown on them. */
	renderPanels(panels: readonly CombatantPanel[]): void;
	/**
	 * Shows a float on its target panel, which reacts; the float fades out on
	 * its own, or with the panel at the next `renderPanels`.
	 */
	showFloat(float: FloatEffect): void;
	/** Redraws the combo strip from scratch, one slot per entry. */
	renderComboStrip(slots: readonly ComboSlotState[]): void;
	/** Redraws the center play area from scratch, one slot per entry. */
	renderCenterPlay(slots: readonly CenterPlaySlot[]): void;
	/**
	 * Redraws the hand from scratch, in hand order. Unplayable rows draw
	 * disabled; a blocked hand draws every row disabled.
	 */
	renderHand(hand: readonly HandCardState[], block: HandBlock): void;
	/**
	 * Sets the one handler for stage clicks outside the hand: the combatant
	 * panel hit, or null for anywhere else.
	 */
	onClick(handler: (combatantIndex: number | null) => void): void;
	/** Sets the handlers for hand input: row clicks and pointer movement over cards. */
	onHandInput(handlers: HandInput): void;
	/** Redraws the chrome: the end-turn control and the notice. */
	renderChrome(chrome: ChromeState): void;
	/** Redraws the event log, oldest entry first. */
	renderEventLog(lines: readonly string[]): void;
	/** Sets the one handler for end-turn clicks, whether or not it is drawn enabled. */
	onEndTurn(handler: () => void): void;
	/** Draws the aim line from a hand card to a drop target, or removes it for null. */
	renderAimLine(aim: AimLine | null): void;
	/**
	 * Sets the one handler for pointer movement over the stage, dragging or
	 * not: the combatant panel or combo strip under the pointer, or null.
	 */
	onPointerTarget(handler: (target: DropTarget | null) => void): void;
	/** Draws the end banner over the whole board, or removes it for null. */
	renderEndBanner(banner: EndBanner | null): void;
	/** Sets the one handler for the Leave button in the turn header. */
	onLeave(handler: () => void): void;
	/** Sets the one handler for the end banner's Return to lobby button. */
	onReturnToLobby(handler: () => void): void;
}

/** The banner over a finished battle's final board. */
export interface EndBanner {
	/** Victory, Defeat, or why the battle stopped. */
	title: string;
	/** The turn count, or empty. */
	detail: string;
}

/** The aim line: from the selected or dragged hand card to the target it would play on. */
export interface AimLine {
	cardIndex: number;
	target: DropTarget;
}

/** What the stage's chrome shows. */
export interface ChromeState {
	endTurnEnabled: boolean;
	/** The battle-over note, if it shows. */
	notice: string | null;
}

/**
 * Why the hand takes no input: `open` takes input, `targeting` waits for a
 * target (and, once one is chosen, for the next commit), `locked` waits for
 * the event-batch animation to finish.
 */
export type HandBlock = 'open' | 'targeting' | 'locked';

/** Hand input the stage reports, keyed by hand card index. */
export interface HandInput {
	/** A row control was clicked, whether or not it is drawn enabled. */
	play(cardIndex: number, row: CardRow): void;
	enter(cardIndex: number): void;
	leave(cardIndex: number): void;
	/** A drag-eligible card was lifted. */
	dragStart(cardIndex: number): void;
	/**
	 * A dragged card was dropped on a combatant panel or the combo strip,
	 * or anywhere else for null. Returns whether the drop played the card; if
	 * not, the stage returns the card to its hand slot.
	 */
	drop(cardIndex: number, target: DropTarget | null): boolean;
}

/** Hand input that ignores everything, until the screen sets its handlers. */
export const NO_HAND_INPUT: HandInput = Object.freeze({ play: () => {}, enter: () => {}, leave: () => {}, dragStart: () => {}, drop: () => false });

export interface BattleScreenOptions {
	/** Where the whole screen draws. */
	stage: BattleStage;
	/** Shared canonical content, used for card names, costs, and summaries. */
	cards: ReadonlyMap<string, CardDefinition>;
	/** Shared canonical classes, for each panel's class presentation. */
	classes: ReadonlyMap<string, CanonicalClass>;
	/** The single exit for player intents; ignored while animation-locked. */
	onIntent: (intent: Intent) => void;
	/** The Leave button was clicked; the caller confirms and leaves. */
	onLeave: () => void;
	/** The end banner's Return to lobby button was clicked. */
	onReturnToLobby: () => void;
	/** The `vulnerablePercentPerStack` setting, for Vulnerable status tooltips; the rules default when absent. */
	vulnerablePercentPerStack?: number;
}

export interface BattleScreen {
	/** Commits one authoritative update after the animator finished its batch. */
	commit(view: BattleView, validActions: readonly ValidAction[], turnMsRemaining: number | null, seat: number): void;
	/** Renders one playing event: log line, floating damage/effect numbers, hit panels, and the center play area. */
	showEvent(played: PlayedEvent): void;
	/** Ticks the header's remaining turn time between commits (presentation only). */
	updateTurnTime(msRemaining: number | null): void;
	/** Toggles the animation lock; locked means every input is ignored. */
	setLocked(locked: boolean): void;
	isTargeting(): boolean;
	/** Leaves targeting mode without submitting anything. */
	cancelTargeting(): void;
	/** Shows the end banner over the final board and locks every input, or removes it for null. */
	showEndBanner(banner: EndBanner | null): void;
	/** Clears everything the previous battle drew, ready for a new battle's first commit. */
	reset(): void;
}

/** The tracker before any battle is drawn. */
const NO_TURN_TRACKER: TurnTracker = Object.freeze({ caption: '', entries: [] });

/** How many of the most recent event log entries the screen keeps. */
const EVENT_LOG_LIMIT = 50;

export function createBattleScreen(options: BattleScreenOptions): BattleScreen {
	const { stage, cards, classes, onIntent, vulnerablePercentPerStack } = options;

	// --- mutable screen state ---

	/** The animation lock, as the animator last set it. */
	let animating = false;
	/** The battle is over and its banner covers the board. */
	let ended = false;
	/** Every input is ignored: animating, or under the end banner. */
	let locked = false;
	let seat = 0;
	let targeting: TargetingState = NOT_TARGETING;
	let lastPlayedCards = NO_LAST_PLAYED_CARDS;
	let lastRolls = NO_LAST_ROLLS;
	let handInteraction: HandInteraction = NO_HAND_INTERACTION;
	let eventLogLines: readonly string[] = [];
	/** As last drawn: a submitted intent leaves it until the next commit. */
	let endTurnEnabled = false;
	/** The hand card being dragged, until it drops. */
	let draggingIndex: number | null = null;
	/** The drop target the pointer is over, as the stage last reported it. */
	let pointerTarget: DropTarget | null = null;
	let aimLine: AimLine | null = null;

	let current: {
		view: BattleView;
		validActions: readonly ValidAction[];
		model: BattleViewModel;
		/** What the turn tracker shows: the view, with events played since the commit folded in. */
		turnOrder: TurnOrderView;
	} | null = null;

	/** Hand rows and end turn take no input while locked or targeting. */
	function inputBlocked(): boolean {
		return locked || targeting.isTargeting;
	}

	/** Redraws every interactive control, disabled while blocked or not actionable. */
	function refreshControls(): void {
		endTurnEnabled = !inputBlocked() && !!current?.model.turn.canEndTurn;
		renderChrome();
		renderHand();
	}

	function renderChrome(): void {
		stage.renderChrome({ endTurnEnabled, notice: battleOverNote() });
	}

	/**
	 * Points the aim line from the dragged card, else the card being
	 * targeted, at its snapped target. Redraws only on a real change, since
	 * the pointer reports on every move.
	 */
	function renderAim(): void {
		const source = draggingIndex !== null && current
			? { cardIndex: draggingIndex, targets: validDropTargets(current.validActions, draggingIndex, seat) }
			: targeting.isTargeting
				? { cardIndex: targeting.cardIndex, targets: targeting.validTargets.map((combatantIndex): DropTarget => ({ kind: 'panel', combatantIndex })) }
				: null;
		const target = source ? snapAimTarget(source.targets, pointerTarget) : null;
		const next = source && target ? { cardIndex: source.cardIndex, target } : null;
		if (next?.cardIndex === aimLine?.cardIndex && sameDropTarget(next?.target ?? null, aimLine?.target ?? null)) return;
		aimLine = next;
		stage.renderAimLine(aimLine);
	}

	function battleOverNote(): string | null {
		const winnerTeam = current?.view.winnerTeam ?? null;
		if (winnerTeam === null) return null;
		return winnerTeam === -1 ? 'Battle over — mutual defeat' : `Battle over — team ${winnerTeam} wins`;
	}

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
		const model = computeBattleViewModel({ view, turnMsRemaining, seat, lastPlayedCards, lastRolls, cards, classes, validActions, handInteraction, vulnerablePercentPerStack });
		current = { view, validActions, model, turnOrder: view };
		targeting = NOT_TARGETING;

		stage.renderTurn(model.turn);
		stage.renderTurnTracker(model.turnTracker);
		stage.renderCenterPlay(model.centerPlay);
		stage.renderComboStrip(model.comboSlots);
		stage.renderPanels(model.panels);
		refreshControls();
		renderAim();
	}

	// --- hand ---

	function renderHand(): void {
		stage.renderHand(current?.model.hand ?? [], handBlock());
	}

	function handBlock(): HandBlock {
		if (locked) return 'locked';
		return targeting.isTargeting ? 'targeting' : 'open';
	}

	/**
	 * Redraws only on a real change: a redraw re-fires pointer enter on the new
	 * nodes. Hovering is input too, so it is ignored while locked; unhovering
	 * is not, or a card left during an animation would stay highlighted.
	 */
	function hoverCard(cardIndex: number | null): void {
		if (locked && cardIndex !== null) return;
		if (updateHandInteraction(setHoveredCard(handInteraction, cardIndex))) renderHand();
	}

	// --- targeting and intent submission ---

	function selectCard(cardIndex: number, row: CardRow): void {
		if (inputBlocked() || !handRow(cardIndex, row)?.playable || !current) return;
		applyTargeting(selectCardToPlay(current.validActions, cardIndex, row));
	}

	/**
	 * Adopts a targeting transition: the selected hand card follows the pending
	 * play and the aim line follows targeting. A resulting intent is submitted with
	 * the controls left as they are until the next commit; otherwise the
	 * controls follow targeting.
	 */
	function applyTargeting({ state, intent }: TargetingTransition): void {
		targeting = state;
		updateHandInteraction(setSelectedCard(handInteraction, state.isTargeting ? state.cardIndex : null));
		renderAim();
		if (intent) {
			renderChrome();
			submit(intent);
		} else {
			refreshControls();
		}
	}

	/**
	 * Lifting a card cancels any click-then-click targeting in progress and
	 * aims from the lifted card.
	 */
	function dragCard(cardIndex: number): void {
		if (locked) return;
		draggingIndex = cardIndex;
		if (targeting.isTargeting) applyTargeting(startCardDrag());
		renderAim();
	}

	/**
	 * Submits the play a drop resolves to, if any; reports whether it did.
	 * Either way the drag is over and the aim line clears.
	 */
	function dropCard(cardIndex: number, target: DropTarget | null): boolean {
		draggingIndex = null;
		renderAim();
		if (locked || !current) return false;
		const intent = resolveCardDrop(current.validActions, cardIndex, target, seat);
		if (!intent) return false;
		submit(intent);
		return true;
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
		const previous = { lastPlayedCards, lastRolls };
		lastPlayedCards = recordLastPlayedCard(lastPlayedCards, played);
		lastRolls = recordLastRoll(lastRolls, played);
		// A played card, and the die it rolls, show in the center as they play,
		// not only on the next commit; any other event returns both histories
		// unchanged, same reference.
		const centerChanged = lastPlayedCards !== previous.lastPlayedCards || lastRolls !== previous.lastRolls;
		if (centerChanged && current) {
			current.model.lastPlayedCards = lastPlayedCards;
			current.model.centerPlay = computeCenterPlaySlots(current.view, lastPlayedCards, cards, lastRolls);
			stage.renderCenterPlay(current.model.centerPlay);
		}
		// A new round's order, the turn starting, or a death shows in the
		// tracker as it plays; the next commit redraws it from the view.
		if (current) {
			const turnOrder = applyPlayedEventToTurnOrder(current.turnOrder, played);
			if (turnOrder !== current.turnOrder) {
				current.turnOrder = turnOrder;
				current.model.turnTracker = computeTurnTracker(turnOrder, classes);
				stage.renderTurnTracker(current.model.turnTracker);
			}
		}
		// A hit moves its target's panel as it lands; the next commit redraws
		// the authoritative panels. Redrawing rebuilds the panels, so it comes
		// before the floats that attach to them.
		if (current) {
			const panels = applyPlayedEventToPanels(current.model.panels, played);
			if (panels !== current.model.panels) {
				current.model.panels = panels;
				stage.renderPanels(panels);
			}
		}
		for (const effect of computeVisualEffects(played, current?.model.panels ?? [], current?.view.combatants.map(combatant => combatant.name) ?? [])) {
			if (effect.kind === 'log') {
				eventLogLines = [...eventLogLines, effect.text].slice(-EVENT_LOG_LIMIT);
				stage.renderEventLog(eventLogLines);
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
		animating = next;
		applyLock();
	}

	function applyLock(): void {
		locked = animating || ended;
		if (locked) cancelTargeting();
		refreshControls();
	}

	function showEndBanner(banner: EndBanner | null): void {
		ended = banner !== null;
		draggingIndex = null;
		stage.renderEndBanner(banner);
		applyLock();
		renderAim();
	}

	function reset(): void {
		current = null;
		targeting = NOT_TARGETING;
		lastPlayedCards = NO_LAST_PLAYED_CARDS;
		lastRolls = NO_LAST_ROLLS;
		handInteraction = NO_HAND_INTERACTION;
		eventLogLines = [];
		draggingIndex = null;
		pointerTarget = null;
		ended = false;
		stage.renderEndBanner(null);
		stage.renderTurnTracker(NO_TURN_TRACKER);
		stage.renderPanels([]);
		stage.renderCenterPlay([]);
		stage.renderComboStrip([]);
		stage.renderEventLog([]);
		applyLock();
		renderAim();
	}

	// While targeting, clicking a combatant panel on the stage chooses it (a
	// non-target cancels) and clicking anywhere else but the hand cancels; the
	// stage reports hand clicks only as hand input.
	stage.onClick(combatantIndex => {
		if (!targeting.isTargeting) return;
		applyTargeting(combatantIndex === null ? { state: NOT_TARGETING, intent: null } : chooseTarget(targeting, combatantIndex));
	});
	stage.onHandInput({
		play: selectCard,
		enter: cardIndex => hoverCard(cardIndex),
		leave: cardIndex => {
			if (handInteraction.hoveredIndex === cardIndex) hoverCard(null);
		},
		dragStart: dragCard,
		drop: dropCard
	});
	stage.onPointerTarget(target => {
		pointerTarget = target;
		renderAim();
	});
	stage.onLeave(options.onLeave);
	stage.onReturnToLobby(options.onReturnToLobby);
	stage.onEndTurn(() => {
		if (!endTurnEnabled) return;
		// One end turn per commit: the control stays disabled until the server answers.
		endTurnEnabled = false;
		renderChrome();
		submit({ kind: 'END_TURN' });
	});

	return { commit, showEvent, updateTurnTime, setLocked, isTargeting: () => targeting.isTargeting, cancelTargeting, showEndBanner, reset };
}
